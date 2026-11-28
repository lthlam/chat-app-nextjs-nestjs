import { Elysia, t } from 'elysia';
import { and, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { db, auth, bad, forbidden, notFound, HttpError, isMember, memberIdsOf, uuid, U, users, rooms, roomMembers, roomKeys } from '../core';
import * as s from '../schema';
import { hub } from '../hub';

const roomFull = async (id: string) => {
  const r = await db.query.rooms.findFirst({ where: eq(rooms.id, id), with: { owner: U, members: { with: { user: U } } } });
  return r && { ...r, members: r.members.map((m) => m.user) };
};

// Rooms of a user with last_message / cleared_at / members, newest activity first.
export async function getRooms(userId: string, onlyRoomId?: string) {
  const mine = db.select({ id: roomMembers.room_id }).from(roomMembers).where(eq(roomMembers.user_id, userId));
  const list = await db.query.rooms.findMany({
    where: and(inArray(rooms.id, mine), onlyRoomId ? eq(rooms.id, onlyRoomId) : isNull(rooms.server_id)),
    with: { owner: U, members: { with: { user: U } } },
  });
  if (!list.length) return [];
  const ids = list.map((r) => r.id);
  const M = s.messages;
  const latest = await db.selectDistinctOn([M.room_id], { id: M.id }).from(M).where(inArray(M.room_id, ids)).orderBy(M.room_id, desc(M.created_at), desc(M.id));
  const msgs = latest.length
    ? await db.query.messages.findMany({ where: inArray(M.id, latest.map((l) => l.id)), with: { sender: U, reads: { with: { user: U } } } })
    : [];
  const lastByRoom = new Map(msgs.map((m) => [m.room_id, m]));
  const cleared = new Map((await db.query.clearedHistory.findMany({ where: and(eq(s.clearedHistory.user_id, userId), inArray(s.clearedHistory.room_id, ids)) })).map((c) => [c.room_id, c.cleared_at]));

  return list.map((r) => {
    const clearedAt = cleared.get(r.id) ?? null;
    let m = lastByRoom.get(r.id) ?? null;
    if (m && clearedAt && m.created_at <= clearedAt) m = null;
    return {
      ...r, members: r.members.map((x) => x.user), members_count: r.members.length,
      cleared_at: clearedAt?.toISOString() ?? null,
      last_message: m && {
        id: m.id, content: m.content, created_at: m.created_at, sender_id: m.sender?.id, sender_name: m.sender?.username, type: m.type,
        encrypted: m.encrypted, deleted_at: m.deleted_at, is_unread_for_me: m.sender?.id !== userId && !m.reads.some((x) => x.user?.id === userId),
      },
    };
  })
    // a cleared DM with nothing newer disappears from the list; groups always stay
    .filter((r) => r.is_group_chat || !r.cleared_at || r.last_message)
    .sort((a, b) => +(b.last_message?.created_at ?? b.updated_at) - +(a.last_message?.created_at ?? a.updated_at));
}
export const userRoomIds = async (userId: string) =>
  (await db.select({ id: roomMembers.room_id }).from(roomMembers).where(eq(roomMembers.user_id, userId))).map((r) => r.id);

// ---- socket notifications ----
async function notifyAdded(userId: string, roomId: string) {
  const room = (await getRooms(userId, roomId))[0];
  if (!room) return;
  for (const sock of hub.socketsOf(userId)) { hub.join(sock, roomId); hub.toSocket(sock, 'room-added', { room }); }
  hub.toRoom(roomId, 'room-member-added', { roomId, user: room.members.find((m) => m.id === userId) ?? { id: userId } });
}
export function notifyRemoved(roomId: string, userId: string, reason: string, newOwner: unknown) {
  for (const sock of hub.socketsOf(userId)) { hub.leave(sock, roomId); hub.toSocket(sock, 'room-removed', { roomId, reason }); }
  hub.toRoom(roomId, 'room-member-removed', { roomId, userId, newOwner });
}

// Removes a member; last one out deletes the room; owner leaving hands ownership to a remaining member.
async function drop(roomId: string, userId: string, reason: 'left' | 'kicked') {
  const room = await roomFull(roomId);
  if (!room) throw notFound('Không tìm thấy phòng');
  const left = room.members.filter((m) => m.id !== userId);
  if (!left.length) {
    await db.delete(rooms).where(eq(rooms.id, roomId));
    return { ...room, members: [] };
  }
  const owner = room.owner_id === userId ? left[0] : room.owner;
  await db.transaction(async (tx) => {
    await tx.delete(roomMembers).where(and(eq(roomMembers.room_id, roomId), eq(roomMembers.user_id, userId)));
    if (owner!.id !== room.owner_id) await tx.update(rooms).set({ owner_id: owner!.id, updated_at: new Date() }).where(eq(rooms.id, roomId));
  });
  notifyRemoved(roomId, userId, reason, owner);
  return { ...room, owner, owner_id: owner!.id, members: left };
}

const requireMember = async (roomId: string, userId: string) => {
  if (!(await isMember(roomId, userId))) throw forbidden('Bạn không phải thành viên của phòng này');
};
// server text-channel rooms are managed through /servers (membership follows server membership)
const notServerRoom = async (roomId: string) => {
  if ((await db.query.rooms.findFirst({ where: eq(rooms.id, roomId) }))?.server_id) throw forbidden('Phòng này do máy chủ quản lý');
};
const Id = t.Object({ id: t.String(uuid) });
const NullableStr = t.Optional(t.Union([t.String(), t.Null()])); // the frontend sends null for 'no name' / 'no avatar', as NestJS accepted
const Key = t.Object({ user_id: t.String(uuid), wrapped_key: t.String({ minLength: 1 }) });
const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));

export const roomsModule = new Elysia({ prefix: '/rooms' })
  .use(auth)
  .get('/', ({ user }) => getRooms(user.id))
  .get('/:id', async ({ user, params }) => {
    const room = await roomFull(params.id);
    if (!room) throw notFound('Không tìm thấy phòng');
    if (!room.members.some((m) => m.id === user.id)) throw forbidden('Bạn không phải thành viên của phòng này');
    return room;
  }, { params: Id })
  .get('/:id/members', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return (await roomFull(params.id))!.members;
  }, { params: Id })
  .post('/', async ({ user, body }) => {
    const invited = [...new Set(body.members)].filter((m) => m !== user.id);
    const found = invited.length ? (await db.select({ id: users.id }).from(users).where(inArray(users.id, invited))).map((u) => u.id) : [];
    const everyone = [user.id, ...found];
    if (body.keys && !sameSet(body.keys.map((k) => k.user_id), everyone)) throw bad('Khóa phải bao gồm đúng các thành viên của phòng');
    const roomId = await db.transaction(async (tx) => {
      const [{ id }] = await tx.insert(rooms).values({ name: body.name ?? null, is_group_chat: body.members.length > 1, owner_id: user.id }).returning({ id: rooms.id });
      await tx.insert(roomMembers).values(everyone.map((user_id) => ({ room_id: id, user_id })));
      if (body.keys) await tx.insert(roomKeys).values(body.keys.map((k) => ({ room_id: id, user_id: k.user_id, version: 1, wrapped_key: k.wrapped_key, wrapper_id: user.id })));
      return id;
    });
    await Promise.all(found.map((id) => notifyAdded(id, roomId)));
    return roomFull(roomId);
  }, { body: t.Object({ name: NullableStr, members: t.Array(t.String(uuid), { minItems: 1 }), keys: t.Optional(t.Array(Key)) }) })
  .put('/:id', async ({ user, params, body }) => {
    const room = await db.query.rooms.findFirst({ where: eq(rooms.id, params.id) });
    if (!room) throw notFound('Không tìm thấy phòng');
    if (room.owner_id !== user.id) throw forbidden('Chỉ chủ nhóm mới có quyền cập nhật nhóm');
    await db.update(rooms).set({ ...body, updated_at: new Date() }).where(eq(rooms.id, params.id));
    return roomFull(params.id);
  }, { params: Id, body: t.Object({ name: NullableStr, avatar_url: NullableStr }) })
  .post('/:id/members', async ({ user, params, body }) => {
    await notServerRoom(params.id);
    await requireMember(params.id, user.id); // tightened vs NestJS, which let anyone add anyone
    const target = await db.query.users.findFirst({ where: eq(users.id, body.user_id) });
    if (!target) throw notFound('Không tìm thấy người dùng');
    const added = await db.insert(roomMembers).values({ room_id: params.id, user_id: body.user_id }).onConflictDoNothing().returning();
    if (added.length) await notifyAdded(body.user_id, params.id);
    return roomFull(params.id);
  }, { params: Id, body: t.Object({ user_id: t.String(uuid) }) })
  .delete('/:id/members/:userId', async ({ user, params }) => {
    const room = await db.query.rooms.findFirst({ where: eq(rooms.id, params.id) });
    if (!room) throw notFound('Không tìm thấy phòng');
    if (room.owner_id !== user.id) throw forbidden('Chỉ có chủ nhóm mới có quyền kick thành viên.');
    await notServerRoom(params.id);
    return drop(params.id, params.userId, 'kicked');
  }, { params: t.Object({ id: t.String(uuid), userId: t.String(uuid) }) })
  .post('/:id/leave', async ({ user, params }) => {
    await notServerRoom(params.id);
    await requireMember(params.id, user.id);
    return drop(params.id, user.id, 'left');
  }, { params: Id })
  .delete('/:id/history', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    const C = s.clearedHistory, now = new Date();
    const upd = await db.update(C).set({ cleared_at: now }).where(and(eq(C.room_id, params.id), eq(C.user_id, user.id))).returning();
    const [saved] = upd.length ? upd : await db.insert(C).values({ room_id: params.id, user_id: user.id, cleared_at: now }).returning();
    hub.toUser(user.id, 'history-cleared', { roomId: params.id });
    return saved;
  }, { params: Id })
  // ---- E2EE room keys ----
  .get('/:id/pending-keys', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    const room = (await db.query.rooms.findFirst({ where: eq(rooms.id, params.id) }))!;
    const have = db.select({ id: roomKeys.user_id }).from(roomKeys).where(and(eq(roomKeys.room_id, params.id), eq(roomKeys.version, room.key_version)));
    return (await db.select({ user_id: users.id, public_key: users.public_key }).from(roomMembers).innerJoin(users, eq(users.id, roomMembers.user_id))
      .where(and(eq(roomMembers.room_id, params.id), notInArray(roomMembers.user_id, have)))).map((r) => ({ ...r, version: room.key_version }));
  }, { params: Id })
  .get('/:id/keys', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return db.select({ version: roomKeys.version, wrapped_key: roomKeys.wrapped_key, wrapper_id: roomKeys.wrapper_id })
      .from(roomKeys).where(and(eq(roomKeys.room_id, params.id), eq(roomKeys.user_id, user.id))).orderBy(roomKeys.version);
  }, { params: Id })
  .put('/:id/keys', async ({ user, params, body }) => {
    await requireMember(params.id, user.id);
    const room = (await db.query.rooms.findFirst({ where: eq(rooms.id, params.id) }))!;
    const members = await memberIdsOf(params.id);
    for (const k of body.keys) {
      if (!members.includes(k.user_id)) throw bad('Người này không phải thành viên của phòng');
      if (k.version > room.key_version) throw bad('Phiên bản khóa không tồn tại');
    }
    // idempotent: two clients racing to wrap the same key for a newcomer is harmless
    if (body.keys.length) await db.insert(roomKeys).values(body.keys.map((k) => ({ ...k, room_id: params.id, wrapper_id: user.id }))).onConflictDoNothing();
    // tell the recipients a key is now available so they can re-decrypt what they already loaded
    for (const k of body.keys) if (k.user_id !== user.id) hub.toUser(k.user_id, 'room-keys-updated', { roomId: params.id, version: k.version });
    return { success: true };
  }, { params: Id, body: t.Object({ keys: t.Array(t.Object({ user_id: t.String(uuid), version: t.Integer({ minimum: 1 }), wrapped_key: t.String({ minLength: 1 }) })) }) })
  .post('/:id/rotate-key', async ({ user, params, body }) => {
    const room = await db.query.rooms.findFirst({ where: eq(rooms.id, params.id) });
    if (!room) throw notFound('Không tìm thấy phòng');
    if (room.owner_id !== user.id) throw forbidden('Chỉ chủ nhóm mới có quyền đổi khóa phòng');
    const members = await memberIdsOf(params.id);
    if (!sameSet(body.keys.map((k) => k.user_id), members)) throw bad('Khóa phải bao gồm đúng các thành viên hiện tại');
    const version = await db.transaction(async (tx) => {
      const [{ v }] = await tx.update(rooms).set({ key_version: sql`${rooms.key_version} + 1` }).where(eq(rooms.id, params.id)).returning({ v: rooms.key_version });
      await tx.insert(roomKeys).values(body.keys.map((k) => ({ room_id: params.id, user_id: k.user_id, version: v, wrapped_key: k.wrapped_key, wrapper_id: user.id })));
      return v;
    });
    hub.toRoom(params.id, 'room-key-rotated', { roomId: params.id, version });
    return { version };
  }, { params: Id, body: t.Object({ keys: t.Array(Key) }) });
