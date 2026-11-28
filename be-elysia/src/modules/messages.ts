import { Elysia, t } from 'elysia';
import { and, asc, desc, eq, gt, inArray, isNull, ne, notExists, sql } from 'drizzle-orm';
import { v2 as cloudinary } from 'cloudinary';
import { db, auth, bad, forbidden, notFound, HttpError, isBlockedEither, isMember, memberIdsOf, uuid, U, users, rooms } from '../core';
import * as s from '../schema';
import { hub } from '../hub';

const { messages: M } = s;
const { room: _room, ...listWith } = { room: true, sender: U, reply_to: { with: { sender: U } }, mentions: { with: { user: U } }, reactions: { with: { user: U } }, reads: { with: { user: U } } } as const;
const fullWith = { room: true, ...listWith } as const;
const HIDDEN = 'Tin nhắn không hiển thị';

// mentions are a join table in the DB but a plain user array in the API
const shape = (m: any) => (m ? { ...m, mentions: m.mentions?.map((x: any) => x.user) } : m);
// ponytail: scrubbed reply placeholders are plaintext, so they must stop claiming to be encrypted
const scrub = (m: any, clearedAt: Date | null) => {
  if (m.reply_to && clearedAt && m.reply_to.created_at <= clearedAt) Object.assign(m.reply_to, { content: HIDDEN, type: 'text', encrypted: false });
  return m;
};

export const fullMessage = async (id: string) => shape(await db.query.messages.findFirst({ where: eq(M.id, id), with: fullWith }));
const clearedAtOf = async (roomId: string, userId: string) =>
  (await db.query.clearedHistory.findFirst({ where: and(eq(s.clearedHistory.room_id, roomId), eq(s.clearedHistory.user_id, userId)) }))?.cleared_at ?? null;
const requireMember = async (roomId: string, userId: string) => {
  if (!(await isMember(roomId, userId))) throw forbidden('Không phải là thành viên của phòng');
};
const cmp = (op: '<' | '>' | '<=', id: string) => sql`(${M.created_at}, ${M.id}) ${sql.raw(op)} (select created_at, id from messages where id = ${id})`;

// ---- send / edit / delete / pin ----
const isImage = (c: string) => c.startsWith('data:image/') || /\.(jpg|jpeg|png|gif|webp|svg)(\?.*)?$/i.test(c);

export type SendInput = {
  roomId: string; senderId: string; content: string; replyToMessageId?: string; type?: typeof M.$inferInsert['type'];
  mentions?: string[]; key_version?: number; is_forwarded?: boolean;
};
export async function sendMessage(i: SendInput) {
  const room = await db.query.rooms.findFirst({ where: eq(rooms.id, i.roomId) });
  if (!room) throw notFound('Không tìm thấy phòng');
  const members = await memberIdsOf(i.roomId);
  if (!members.includes(i.senderId)) throw forbidden('Không phải là thành viên của phòng');
  if (!room.is_group_chat) {
    const other = members.find((m) => m !== i.senderId);
    if (other && (await isBlockedEither(i.senderId, other))) throw forbidden('Bạn không thể gửi tin nhắn cho người này.');
  }
  // key_version present => content is an opaque E2EE blob: never inspect it. Stale versions (e.g. a kicked member's key) are refused.
  const encrypted = i.key_version != null;
  if (encrypted && i.key_version !== room.key_version) throw new HttpError(409, 'Khóa phòng đã thay đổi, vui lòng thử lại');
  const reply = i.replyToMessageId
    ? await db.query.messages.findFirst({ where: and(eq(M.id, i.replyToMessageId), eq(M.room_id, i.roomId)) })
    : null;
  let type = i.type ?? 'text';
  if (!encrypted && type === 'text' && isImage(i.content)) type = 'image';
  const mentionIds = i.mentions?.length ? (await db.select({ id: users.id }).from(users).where(inArray(users.id, i.mentions))).map((u) => u.id) : [];

  const id = await db.transaction(async (tx) => {
    const [{ id }] = await tx.insert(M).values({
      room_id: i.roomId, sender_id: i.senderId, content: i.content, type, encrypted,
      reply_to_id: reply?.id ?? null, is_forwarded: i.is_forwarded ?? false,
    }).returning({ id: M.id });
    if (mentionIds.length) await tx.insert(s.messageMentions).values(mentionIds.map((user_id) => ({ message_id: id, user_id })));
    return id;
  });
  const msg = await fullMessage(id);
  hub.toRoom(i.roomId, 'new-message', msg);
  return msg;
}

const ownMessage = async (id: string, userId: string, verb: string) => {
  const m = await db.query.messages.findFirst({ where: eq(M.id, id) });
  if (!m) throw notFound('Không tìm thấy tin nhắn');
  if (m.sender_id !== userId) throw forbidden(`Bạn chỉ có thể ${verb} tin nhắn của chính mình`);
  return m;
};
const update = async (id: string, set: Partial<typeof M.$inferInsert>, event = 'message-updated') => {
  await db.update(M).set({ ...set, updated_at: new Date() }).where(eq(M.id, id));
  const msg = await fullMessage(id);
  hub.toRoom(msg.room_id, event, msg);
  return msg;
};

export async function markDelivered(messageId: string, userId: string) {
  const m = await db.query.messages.findFirst({ where: eq(M.id, messageId) });
  if (!m || m.delivered_at || !m.room_id || !(await isMember(m.room_id, userId))) return null;
  return update(messageId, { delivered_at: new Date() });
}

export async function markRoomDelivered(roomId: string, userId: string) {
  await requireMember(roomId, userId);
  const ids = await db.update(M).set({ delivered_at: new Date() })
    .where(and(eq(M.room_id, roomId), ne(M.sender_id, userId), isNull(M.delivered_at))).returning({ id: M.id });
  for (const { id } of ids) hub.toRoom(roomId, 'message-updated', await fullMessage(id));
}

async function markSeen(roomId: string, userId: string) {
  await requireMember(roomId, userId);
  const me = (await db.query.users.findFirst({ where: eq(users.id, userId), ...U }))!;
  const user = { id: me.id, username: me.username, avatar_url: me.avatar_url };
  const unread = await db.select({ id: M.id }).from(M).where(and(
    eq(M.room_id, roomId), ne(M.sender_id, userId),
    notExists(db.select({ x: s.reads.id }).from(s.reads).where(and(eq(s.reads.message_id, M.id), eq(s.reads.user_id, userId)))),
  ));
  if (!unread.length) return { roomId, user, updatedMessages: [] };
  await db.insert(s.reads).values(unread.map((m) => ({ message_id: m.id, user_id: userId })));
  const updatedMessages = (await db.query.messages.findMany({ where: inArray(M.id, unread.map((m) => m.id)), with: fullWith, orderBy: asc(M.created_at) })).map(shape);
  const payload = { roomId, user, updatedMessages };
  hub.toRoom(roomId, 'messages-seen', payload);
  return payload;
}

async function toggleReaction(messageId: string, userId: string, emoji: string) {
  const m = await db.query.messages.findFirst({ where: eq(M.id, messageId) });
  if (!m) throw notFound('Không tìm thấy tin nhắn');
  await requireMember(m.room_id!, userId);
  const R = s.reactions;
  const removed = await db.delete(R).where(and(eq(R.message_id, messageId), eq(R.user_id, userId), eq(R.emoji, emoji))).returning({ id: R.id });
  if (!removed.length) await db.insert(R).values({ message_id: messageId, user_id: userId, emoji }).onConflictDoNothing();
  const msg = await fullMessage(messageId);
  hub.toRoom(m.room_id!, 'reaction-updated', msg);
  return msg;
}

// ---- reads (history) ----
async function getMessages(userId: string, roomId: string, limit: number, beforeId?: string, afterId?: string) {
  await requireMember(roomId, userId);
  const clearedAt = await clearedAtOf(roomId, userId);
  const rows = await db.query.messages.findMany({
    where: and(eq(M.room_id, roomId), clearedAt ? gt(M.created_at, clearedAt) : undefined,
      afterId ? cmp('>', afterId) : beforeId ? cmp('<', beforeId) : undefined),
    orderBy: afterId ? [asc(M.created_at), asc(M.id)] : [desc(M.created_at), desc(M.id)],
    limit, with: listWith,
  });
  const data = (afterId ? rows : rows.reverse()).map((m) => scrub(shape(m), clearedAt));
  return { data, pagination: { limit, olderCursor: data[0]?.id ?? null, newerCursor: data.at(-1)?.id ?? null } };
}

async function getAround(userId: string, roomId: string, messageId: string, limit: number, direction: string) {
  await requireMember(roomId, userId);
  const clearedAt = await clearedAtOf(roomId, userId);
  const target = await db.query.messages.findFirst({ where: and(eq(M.id, messageId), eq(M.room_id, roomId)) });
  if (!target) throw notFound('Không tìm thấy tin nhắn');
  if (clearedAt && target.created_at <= clearedAt) throw forbidden(HIDDEN);
  let nBefore = Math.floor(limit / 2) + 1, nAfter = Math.floor(limit / 2);
  if (direction === 'forward') [nBefore, nAfter] = [1, limit - 1];
  else if (direction === 'backward') [nBefore, nAfter] = [limit, 0];
  const page = (n: number, op: '<=' | '>', order: any[]) => n > 0 ? db.query.messages.findMany({
    where: and(eq(M.room_id, roomId), clearedAt ? gt(M.created_at, clearedAt) : undefined, cmp(op, messageId)), orderBy: order, limit: n + 1, with: listWith,
  }) : Promise.resolve([]);
  const [b, a] = await Promise.all([page(nBefore, '<=', [desc(M.created_at), desc(M.id)]), page(nAfter, '>', [asc(M.created_at), asc(M.id)])]);
  const hasOlder = b.length > nBefore, hasNewer = a.length > nAfter;
  const data = [...b.slice(0, nBefore).reverse(), ...a.slice(0, nAfter)].map((m) => scrub(shape(m), clearedAt));
  return { data, pagination: { limit, olderCursor: data[0]?.id, newerCursor: data.at(-1)?.id, hasOlder, hasNewer } };
}

async function getPinned(userId: string, roomId: string) {
  await requireMember(roomId, userId);
  const clearedAt = await clearedAtOf(roomId, userId);
  const rows = await db.query.messages.findMany({ where: and(eq(M.room_id, roomId), eq(M.is_pinned, true), isNull(M.deleted_at)), orderBy: desc(M.created_at), with: listWith });
  return rows.map((m) => {
    const x = scrub(shape(m), clearedAt);
    return clearedAt && x.created_at <= clearedAt ? { ...x, content: HIDDEN, type: 'text', encrypted: false } : x;
  });
}

async function getMedia(userId: string, roomId: string) {
  await requireMember(roomId, userId);
  const clearedAt = await clearedAtOf(roomId, userId);
  const rows = await db.query.messages.findMany({
    where: and(eq(M.room_id, roomId), inArray(M.type, ['image', 'video', 'album', 'voice']), isNull(M.deleted_at), clearedAt ? gt(M.created_at, clearedAt) : undefined),
    orderBy: desc(M.created_at), with: { sender: U, reply_to: { with: { sender: U } } },
  });
  return rows.map((m) => scrub(m, clearedAt));
}

// ---- uploads (Cloudinary) ----
const uploader = (folder: string, key: string, maxSize: any, re: RegExp) => ({
  handler: async ({ body }: { body: { file: File } }) => {
    if (!re.test(body.file.type)) throw bad('Định dạng file không hợp lệ');
    if (!process.env.CLOUDINARY_CLOUD_NAME) { // ponytail: temporary local disk fallback for LAN testing; delete this block + /uploads route in app.ts
      const name = `${crypto.randomUUID()}${(body.file.name.match(/\.[a-z0-9]{1,5}$/i) ?? [''])[0]}`;
      await Bun.write(`uploads/${name}`, body.file);
      return { [key]: `${process.env.UPLOAD_BASE_URL}/uploads/${name}` };
    }
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
    const buf = Buffer.from(await body.file.arrayBuffer());
    const r = await new Promise<any>((res, rej) =>
      cloudinary.uploader.upload_stream({ folder, resource_type: 'auto', quality: 'auto', fetch_format: 'auto' }, (e, out) => (e ? rej(e) : res(out))).end(buf));
    return { [key]: r.secure_url };
  },
  schema: { body: t.Object({ file: t.File({ maxSize }) }) },
});
const image = uploader('chat/images', 'imageUrl', '5m', /^image\/(jpe?g|png|gif|webp)$/);
const voice = uploader('chat/voices', 'voiceUrl', '10m', /^audio\/(webm|ogg|mpeg|mp3|wav|x-wav|mp4|x-m4a|m4a)/);
const video = uploader('chat/videos', 'videoUrl', '50m', /^video\/(mp4|quicktime|x-msvideo|x-matroska|webm)/);

// ponytail: regex OG parsing + hostname denylist; redirects are refused. Use a real parser/egress proxy for stricter SSRF defence.
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1|\[?f[cd])/i;
async function linkPreview(url: string) {
  const empty = { url, title: url, description: '', image: '', siteName: '' };
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname)) return empty;
    const html = (await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000), redirect: 'error' })).text()).slice(0, 500_000);
    const meta = (k: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1]
      ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i'))?.[1];
    return {
      url, title: meta('og:title') || html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() || url,
      description: meta('og:description') || meta('description') || '', image: meta('og:image') || meta('twitter:image') || '', siteName: meta('og:site_name') || '',
    };
  } catch { return empty; }
}

// ---- routes ----
const Room = t.Object({ id: t.String(uuid) });
const Msg = Room;
const type = t.Union(['text', 'image', 'call', 'voice', 'album', 'video', 'location'].map((v) => t.Literal(v)));
export const SendBody = t.Object({
  content: t.String({ minLength: 1 }), replyToMessageId: t.Optional(t.String(uuid)), type: t.Optional(type),
  mentions: t.Optional(t.Array(t.String(uuid))), key_version: t.Optional(t.Integer({ minimum: 1 })), is_forwarded: t.Optional(t.Boolean()),
});
const lim = (v: string | undefined, d: number) => Math.min(Math.max(Number.parseInt(v ?? '') || d, 1), 200);

export const messagesModule = new Elysia({ prefix: '/messages' })
  .use(auth)
  .post('/upload-image', image.handler, image.schema)
  .post('/upload-voice', voice.handler, voice.schema)
  .post('/upload-video', video.handler, video.schema)
  .get('/link-preview', ({ query }) => linkPreview(query.url), { query: t.Object({ url: t.String({ minLength: 1 }) }) })
  .get('/global-search', () => [], { query: t.Object({ q: t.Optional(t.String()) }) }) // search is client-side (E2EE)
  .delete('/reactions/:reactionId', async ({ user, params }) => {
    const r = await db.query.reactions.findFirst({ where: eq(s.reactions.id, params.reactionId), with: { message: true } });
    if (!r) throw notFound('Không tìm thấy reaction');
    if (r.user_id !== user.id) throw forbidden('Bạn chỉ có thể xóa reaction của chính mình');
    await db.delete(s.reactions).where(eq(s.reactions.id, r.id));
    const msg = await fullMessage(r.message_id!);
    hub.toRoom(msg.room_id, 'reaction-updated', msg);
    return msg;
  }, { params: t.Object({ reactionId: t.String(uuid) }) })
  .get('/:id', ({ user, params, query }) => getMessages(user.id, params.id, lim(query.limit, 50), query.beforeId, query.afterId), {
    params: Room, query: t.Object({ limit: t.Optional(t.String()), beforeId: t.Optional(t.String(uuid)), afterId: t.Optional(t.String(uuid)) }),
  })
  .get('/:id/search', () => [], { params: Room, query: t.Object({ q: t.Optional(t.String()) }) })
  .get('/:id/pinned', ({ user, params }) => getPinned(user.id, params.id), { params: Room })
  .get('/:id/media', ({ user, params }) => getMedia(user.id, params.id), { params: Room })
  .get('/:id/around/:messageId', ({ user, params, query }) =>
    getAround(user.id, params.id, params.messageId, lim(query.limit, 20), query.direction ?? 'around'), {
    params: t.Object({ id: t.String(uuid), messageId: t.String(uuid) }),
    query: t.Object({ limit: t.Optional(t.String()), direction: t.Optional(t.Union([t.Literal('around'), t.Literal('forward'), t.Literal('backward')])) }),
  })
  .post('/:id', ({ user, params, body }) => sendMessage({ ...body, roomId: params.id, senderId: user.id }), { params: Room, body: SendBody })
  .post('/:id/read', ({ user, params }) => markSeen(params.id, user.id), { params: Room })
  .post('/:id/delivered', ({ user, params }) => markDelivered(params.id, user.id), { params: Msg })
  .put('/:id', async ({ user, params, body }) => {
    const m = await ownMessage(params.id, user.id, 'chỉnh sửa');
    if (m.deleted_at) throw bad('Tin nhắn đã bị xoá');
    const room = await db.query.rooms.findFirst({ where: eq(rooms.id, m.room_id!) });
    const encrypted = body.key_version != null;
    if (encrypted && body.key_version !== room?.key_version) throw new HttpError(409, 'Khóa phòng đã thay đổi, vui lòng thử lại');
    return update(m.id, { content: body.content, encrypted });
  }, { params: Msg, body: t.Object({ content: t.String({ minLength: 1 }), key_version: t.Optional(t.Integer({ minimum: 1 })) }) })
  .delete('/:id', async ({ user, params }) => {
    await ownMessage(params.id, user.id, 'xoá');
    return update(params.id, { deleted_at: new Date(), content: 'Tin nhắn này đã bị xoá', is_pinned: false, encrypted: false });
  }, { params: Msg })
  .post('/:id/reactions', ({ user, params, body }) => toggleReaction(params.id, user.id, body.emoji), {
    params: Msg, body: t.Object({ emoji: t.String({ minLength: 1 }) }),
  })
  .post('/:id/pin', ({ user, params }) => pin(params.id, user.id, true), { params: Msg })
  .delete('/:id/pin', ({ user, params }) => pin(params.id, user.id, false), { params: Msg });

async function pin(messageId: string, userId: string, is_pinned: boolean) {
  const m = await db.query.messages.findFirst({ where: eq(M.id, messageId) });
  if (!m) throw notFound('Không tìm thấy tin nhắn');
  await requireMember(m.room_id!, userId);
  return update(messageId, { is_pinned });
}
