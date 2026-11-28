// WebCrypto-only E2EE primitives (see docs/CONTRACT.md). No I/O except the IndexedDB identity cache.
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERS = 600_000;

export const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function pbkdf2Bits(password: string, salt: Uint8Array<ArrayBuffer>, bits = 256) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERS }, base, bits);
}

/** Sent to the server as `password`; the server never sees the raw password. */
export async function deriveAuthSecret(password: string, email: string): Promise<string> {
  return b64(await pbkdf2Bits(password, enc.encode('auth:' + email.trim().toLowerCase())));
}

// ---- identity key (ECDH P-256) ----
export type Identity = { publicJwk: JsonWebKey; privateJwk: JsonWebKey };

export async function generateIdentity(): Promise<Identity> {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { publicJwk: await subtle.exportKey('jwk', kp.publicKey), privateJwk: await subtle.exportKey('jwk', kp.privateKey) };
}

export type WrappedPrivateKey = { wrapped_private_key: string; key_salt: string; key_iv: string };

async function wrapKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  return subtle.importKey('raw', await pbkdf2Bits(password, salt), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function wrapPrivateKey(privateJwk: JsonWebKey, password: string): Promise<WrappedPrivateKey> {
  const salt = rand(16), iv = rand(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(password, salt), enc.encode(JSON.stringify(privateJwk)));
  return { wrapped_private_key: b64(ct), key_salt: b64(salt), key_iv: b64(iv) };
}

export async function unwrapPrivateKey(w: WrappedPrivateKey, password: string): Promise<JsonWebKey> {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.key_iv) }, await wrapKey(password, unb64(w.key_salt)), unb64(w.wrapped_private_key));
  return JSON.parse(dec.decode(pt));
}

/** Non-extractable CryptoKey for ECDH, suitable for IndexedDB caching. */
export const importPrivate = (jwk: JsonWebKey) => subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
export const importPublic = (jwk: JsonWebKey) => subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []);

/** SHA-256 of the canonical public JWK as 5 groups of 4 hex chars. */
export async function fingerprint(pub: JsonWebKey): Promise<string> {
  const canon = JSON.stringify({ crv: pub.crv, kty: pub.kty, x: pub.x, y: pub.y });
  const h = new Uint8Array(await subtle.digest('SHA-256', enc.encode(canon)));
  const hex = Array.from(h.subarray(0, 10), (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.match(/.{4}/g)!.join(' ');
}

// ---- room keys ----
export const createRoomKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

async function sharedKey(myPriv: CryptoKey, theirPub: CryptoKey, roomId: string) {
  const bits = await subtle.deriveBits({ name: 'ECDH', public: theirPub }, myPriv, 256);
  const hk = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(roomId) },
    hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** -> `b64(iv).b64(ct)` */
export async function wrapRoomKey(roomKey: CryptoKey, myPriv: CryptoKey, memberPubJwk: JsonWebKey, roomId: string) {
  const k = await sharedKey(myPriv, await importPublic(memberPubJwk), roomId);
  const iv = rand(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, k, await subtle.exportKey('raw', roomKey));
  return `${b64(iv)}.${b64(ct)}`;
}

export async function unwrapRoomKey(wrapped: string, myPriv: CryptoKey, wrapperPubJwk: JsonWebKey, roomId: string) {
  const [iv, ct] = wrapped.split('.');
  const k = await sharedKey(myPriv, await importPublic(wrapperPubJwk), roomId);
  const raw = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, k, unb64(ct));
  return subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
}

// ---- messages: v1.<keyVersion>.<iv>.<ct> ----
export async function encryptMessage(text: string, key: CryptoKey, version: number): Promise<string> {
  const iv = rand(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return `v1.${version}.${b64(iv)}.${b64(ct)}`;
}

export const looksEncrypted = (s: string) => /^v1\.\d+\.[^.]+\.[^.]+$/.test(s);

export function parseMessage(s: string): { version: number; iv: string; ct: string } {
  const m = /^v1\.(\d+)\.([^.]+)\.([^.]+)$/.exec(s);
  if (!m) throw new Error('bad ciphertext format');
  return { version: Number(m[1]), iv: m[2], ct: m[3] };
}

export async function decryptMessage(s: string, key: CryptoKey): Promise<string> {
  const { iv, ct } = parseMessage(s);
  return dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct)));
}

// ---- IndexedDB cache of the unwrapped (non-extractable) identity ----
export type CachedIdentity = { userId: string; privateKey: CryptoKey; publicJwk: JsonWebKey };
const idb = (): Promise<IDBDatabase> =>
  new Promise((res, rej) => {
    const r = indexedDB.open('e2ee', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('identity');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
const idbDo = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await idb();
  return new Promise((res, rej) => {
    const r = f(db.transaction('identity', mode).objectStore('identity'));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
};
export const saveIdentity = (id: CachedIdentity) => idbDo('readwrite', (s) => s.put(id, 'me')).then(() => undefined);
export const loadIdentity = () => idbDo<CachedIdentity | undefined>('readonly', (s) => s.get('me'));
export const clearIdentity = () => idbDo('readwrite', (s) => s.delete('me')).then(() => undefined);
