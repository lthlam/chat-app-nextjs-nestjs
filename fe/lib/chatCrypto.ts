// Stateful E2EE glue: identity session, room-key cache, message/room transforms, group key management.
import * as e2 from '@/lib/e2ee';
import { apiCall } from '@/lib/api';

export const UNDECRYPTABLE = '🔒 Không thể giải mã tin nhắn';
export const KEYS_UPDATED = 'e2ee-keys-updated';
const WRAP_KEY = 'e2ee_wrap';

type Me = { userId: string; priv: CryptoKey; pub: JsonWebKey };
let me: Me | null = null;
const roomKeys = new Map<string, { keys: Map<number, CryptoKey>; latest: number }>();
const pubCache = new Map<string, JsonWebKey>();
const inflight = new Map<string, Promise<unknown>>();
const dedupe = <T>(k: string, f: () => Promise<T>): Promise<T> => {
  if (!inflight.has(k)) inflight.set(k, f().finally(() => inflight.delete(k)));
  return inflight.get(k) as Promise<T>;
};

const parseJwk = (v: any): JsonWebKey | null => {
  if (!v) return null;
  if (typeof v === 'string') try { return JSON.parse(v); } catch { return null; }
  return v.public_key !== undefined ? parseJwk(v.public_key) : v;
};

// ---- session ----
export async function registerPayload(username: string, email: string, password: string) {
  const id = await e2.generateIdentity();
  return {
    body: {
      username, email,
      password: await e2.deriveAuthSecret(password, email),
      public_key: JSON.stringify(id.publicJwk),
      ...(await e2.wrapPrivateKey(id.privateJwk, password)),
    },
    id,
  };
}

/** After login/register: unwrap (or adopt, on register) the identity and cache it. */
export async function startSession(resp: any, password: string, fresh?: e2.Identity) {
  const u = { ...resp, ...resp.user };
  const publicJwk = fresh?.publicJwk ?? parseJwk(u.public_key);
  const wrapped = u.wrapped_private_key ? { wrapped_private_key: u.wrapped_private_key, key_salt: u.key_salt, key_iv: u.key_iv } : null;
  if (!publicJwk || (!fresh && !wrapped)) { console.warn('[E2EE] account has no key material'); return; }
  const privateJwk = fresh?.privateJwk ?? (await e2.unwrapPrivateKey(wrapped!, password));
  const priv = await e2.importPrivate(privateJwk);
  me = { userId: String(u.id), priv, pub: publicJwk };
  roomKeys.clear();
  await e2.saveIdentity({ userId: me.userId, privateKey: priv, publicJwk }).catch(() => {});
  if (wrapped) localStorage.setItem(WRAP_KEY, JSON.stringify(wrapped));
}

/** Change password: rewrap the private key under the new password. */
export async function changePasswordPayload(email: string, current: string, next: string) {
  const raw = localStorage.getItem(WRAP_KEY);
  if (!raw) throw new Error('Không tìm thấy khóa mã hóa');
  const jwk = await e2.unwrapPrivateKey(JSON.parse(raw), current); // also verifies the current password locally
  const w = await e2.wrapPrivateKey(jwk, next);
  localStorage.setItem(WRAP_KEY, JSON.stringify(w));
  return {
    currentPassword: await e2.deriveAuthSecret(current, email),
    newPassword: await e2.deriveAuthSecret(next, email),
    ...w,
  };
}

export async function endSession() {
  me = null;
  roomKeys.clear();
  pubCache.clear();
  try { localStorage.removeItem(WRAP_KEY); } catch {}
  await e2.clearIdentity().catch(() => {});
}

async function identity(): Promise<Me> {
  if (me) return me;
  const c = await e2.loadIdentity().catch(() => undefined);
  if (!c) throw new Error('Chưa có khóa mã hóa, hãy đăng nhập lại');
  return (me = { userId: c.userId, priv: c.privateKey, pub: c.publicJwk });
}

export async function getUserPublicKey(userId: string): Promise<JsonWebKey> {
  const have = pubCache.get(userId);
  if (have) return have;
  const jwk = parseJwk(await apiCall<any>(`/users/${userId}/public-key`));
  if (!jwk) throw new Error('Người dùng chưa có khóa công khai');
  pubCache.set(userId, jwk);
  return jwk;
}

export const getFingerprint = async (userId: string) => e2.fingerprint(await getUserPublicKey(userId));

// ---- room keys ----
async function loadRoom(roomId: string, force = false) {
  const entry = roomKeys.get(roomId) ?? { keys: new Map<number, CryptoKey>(), latest: 0 };
  if (!force && entry.latest > 0) return entry;
  return dedupe('load:' + roomId, async () => {
    const { priv } = await identity();
    const rows = await apiCall<{ version: number; wrapped_key: string; wrapper_id: string }[]>(`/rooms/${roomId}/keys`);
    for (const r of rows || []) {
      if (!entry.keys.has(r.version)) {
        try {
          entry.keys.set(r.version, await e2.unwrapRoomKey(r.wrapped_key, priv, await getUserPublicKey(r.wrapper_id), roomId));
        } catch (err) { console.warn('[E2EE] cannot unwrap room key', roomId, r.version, err); }
      }
      entry.latest = Math.max(entry.latest, r.version);
    }
    roomKeys.set(roomId, entry);
    return entry;
  });
}

export const invalidateRoom = (roomId: string) => roomKeys.delete(roomId);

async function keyFor(roomId: string, version: number) {
  let r = await loadRoom(roomId);
  if (!r.keys.has(version)) r = await loadRoom(roomId, true);
  const k = r.keys.get(version);
  if (!k) throw new Error('missing room key');
  return k;
}

export async function encryptForRoom(roomId: string, text: string) {
  let r = await loadRoom(roomId, !roomKeys.get(roomId)?.latest);
  if (!r.keys.has(r.latest)) r = await loadRoom(roomId, true);
  const key = r.keys.get(r.latest);
  if (!key) throw new Error('Phòng này chưa có khóa mã hóa');
  return { content: await e2.encryptMessage(text, key, r.latest), key_version: r.latest };
}

// ---- decrypt helpers ----
const wantsDecrypt = (m: any) => typeof m?.content === 'string' && (m.encrypted === true || (m.encrypted == null && e2.looksEncrypted(m.content)));

async function decryptField<T extends { content: string }>(m: T, roomId: string): Promise<T> {
  if (!wantsDecrypt(m)) return m;
  try {
    const k = await keyFor(roomId, e2.parseMessage(m.content).version);
    return { ...m, content: await e2.decryptMessage(m.content, k), encrypted: false };
  } catch {
    return { ...m, content: UNDECRYPTABLE, type: 'text', encrypted: false, decrypt_failed: true } as T;
  }
}

export async function decryptMsg<T>(m: T, fallbackRoomId?: string): Promise<T> {
  const x: any = m;
  if (!x || typeof x !== 'object') return m;
  const rid = String(x.room?.id ?? x.roomId ?? x.room_id ?? fallbackRoomId ?? '');
  if (!rid) return m;
  let out = await decryptField(x, rid);
  if (out.reply_to) out = { ...out, reply_to: await decryptField(out.reply_to, rid) };
  return out;
}

export const decryptMsgs = <T>(ms: T[] | undefined, rid?: string) => Promise.all((ms || []).map((m) => decryptMsg(m, rid)));

export async function decryptRoom<T>(room: T): Promise<T> {
  const r: any = room;
  if (!r?.last_message) return room;
  return { ...r, last_message: await decryptField(r.last_message, String(r.id)) };
}

// ---- socket transforms ----
export async function transformIn(ev: string, d: any) {
  switch (ev) {
    case 'new-message': case 'message-updated': case 'reaction-updated': return decryptMsg(d);
    case 'messages-seen': return d?.updatedMessages ? { ...d, updatedMessages: await decryptMsgs(d.updatedMessages, d.roomId) } : d;
    // the payload is { room }: decrypt the room's last_message, otherwise the sidebar preview shows raw v1.x ciphertext
    case 'room-added': return d?.room ? { ...d, room: await decryptRoom(d.room) } : decryptRoom(d);
    case 'room-key-rotated': if (d?.roomId) invalidateRoom(String(d.roomId)); return d;
    // a key was wrapped for me (new member / re-added): drop the cache and let the UI re-decrypt what it already loaded
    case 'room-keys-updated':
      if (d?.roomId) {
        invalidateRoom(String(d.roomId));
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(KEYS_UPDATED, { detail: { roomId: String(d.roomId) } }));
      }
      return d;
    default: return d;
  }
}

export async function transformOut(ev: string, d: any) {
  if (ev !== 'send-message' || !d || d.encrypted) return d;
  return { ...d, type: d.type ?? 'text', ...(await encryptForRoom(String(d.roomId), d.content)) };
}

// ---- group key management ----
type Member = { id: string };

async function wrapFor(roomId: string, key: CryptoKey, ids: string[]) {
  const { priv } = await identity();
  return Promise.all(ids.map(async (id) => ({ user_id: id, wrapped_key: await e2.wrapRoomKey(key, priv, await getUserPublicKey(id), roomId) })));
}

/** New room: create version-1 key and upload for all members (incl. me). Needs room id, so runs after create. */
export async function setupNewRoom(roomId: string, memberIds: string[]) {
  const { userId } = await identity();
  const ids = Array.from(new Set([userId, ...memberIds.map(String)]));
  const key = await e2.createRoomKey();
  const keys = (await wrapFor(roomId, key, ids)).map((k) => ({ ...k, version: 1 }));
  await apiCall(`/rooms/${roomId}/keys`, { method: 'PUT', body: JSON.stringify({ keys }) });
  invalidateRoom(roomId);
}

/** Owner wraps the current key for a newly added member. */
export async function shareKeyWith(roomId: string, userId: string) {
  const r = await loadRoom(roomId, true);
  const key = r.keys.get(r.latest);
  if (!key) throw new Error('missing room key');
  const keys = (await wrapFor(roomId, key, [userId])).map((k) => ({ ...k, version: r.latest }));
  await apiCall(`/rooms/${roomId}/keys`, { method: 'PUT', body: JSON.stringify({ keys }) });
}

/** After someone left/was removed: rotate to a fresh key for the remaining members. */
const rotated = new Set<string>(); // kick API call and the member-removed event both trigger this
export const rotateAfterRemoval = async (roomId: string, removedId: string) => {
  const k = `${roomId}:${removedId}`;
  if (rotated.has(k)) return;
  rotated.add(k);
  setTimeout(() => rotated.delete(k), 15_000);
  try {
    const members = await apiCall<Member[]>(`/rooms/${roomId}/members`);
    const ids = members.map((m) => String(m.id)).filter((id) => id !== removedId);
    const keys = await wrapFor(roomId, await e2.createRoomKey(), ids);
    await apiCall(`/rooms/${roomId}/rotate-key`, { method: 'POST', body: JSON.stringify({ keys }) });
    invalidateRoom(roomId);
  } catch (err) {
    rotated.delete(k);
    throw err;
  }
};
