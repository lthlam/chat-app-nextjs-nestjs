import { Elysia, t } from 'elysia';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db, auth, HttpError, bad, forbidden, notFound, uuid, U, users } from '../core';
import * as s from '../schema';
import { hub } from '../hub';
import { authorize, memberOf } from '../perm';
import { clearChannel, clearServer, leaveVoiceIf, voiceOf } from './voice';
import { notifyRemoved } from './rooms';

const { servers, serverMembers, serverBans, channels, rooms, roomMembers } = s;
const aud = (id: string) => `server-${id}`;
const code = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const getServer = async (id: string) => (await db.query.servers.findFirst({ where: eq(servers.id, id) })) ?? (() => { throw notFound('Server not found'); })();
const channelsOf = (id: string) => db.query.channels.findMany({ where: eq(channels.server_id, id), orderBy: [asc(channels.position), asc(channels.created_at)] });
const textRoomIds = async (id: string) =>
  (await db.select({ r: channels.room_id }).from(channels).where(and(eq(channels.server_id, id), eq(channels.type, 'text')))).flatMap((x) => (x.r ? [x.r] : []));
const userOf = (id: string) => db.query.users.findFirst({ where: eq(users.id, id), ...U });

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// Creates a channel; a text channel also gets its own group room containing every current server member.
async function mkChannel(tx: Tx, server: { id: string; owner_id: string }, b: { name: string; type: 'category' | 'text' | 'voice'; parent_id?: string | null; max_users?: number }) {
  let room_id: string | null = null;
  if (b.type === 'text') {
    const [r] = await tx.insert(rooms).values({ name: b.name, is_group_chat: true, owner_id: server.owner_id, server_id: server.id }).returning({ id: rooms.id });
    room_id = r.id;
    const ids = await tx.select({ id: serverMembers.user_id }).from(serverMembers).where(eq(serverMembers.server_id, server.id));
    if (ids.length) await tx.insert(roomMembers).values(ids.map((m) => ({ room_id: r.id, user_id: m.id })));
  }
  const [ch] = await tx.insert(channels).values({ server_id: server.id, name: b.name, type: b.type, parent_id: b.parent_id ?? null, max_users: b.max_users ?? 8, room_id }).returning();
  return ch;
}
async function checkParent(serverId: string, parentId: string | null | undefined, selfId?: string) {
  if (!parentId) return;
  const p = await db.query.channels.findFirst({ where: and(eq(channels.id, parentId), eq(channels.server_id, serverId)) });
  if (!p || p.type !== 'category' || p.id === selfId) throw bad('parent_id phải là một danh mục của máy chủ này');
}

async function addMember(serverId: string, userId: string, role: 'member' | 'owner' = 'member') {
  await db.insert(serverMembers).values({ server_id: serverId, user_id: userId, role });
  const rids = await textRoomIds(serverId);
  if (rids.length) await db.insert(roomMembers).values(rids.map((room_id) => ({ room_id, user_id: userId }))).onConflictDoNothing();
  hub.toRoom(aud(serverId), 'member-joined', { serverId, user: await userOf(userId), role });
  // existing members holding the room key wrap it for the newcomer (they PUT /rooms/:id/keys).
  // Sent on the server audience: members who never opened a channel are not in its room, but are always in the audience.
  for (const r of rids) hub.toRoom(aud(serverId), 'room-key-needed', { roomId: r, userId });
  for (const sock of hub.socketsOf(userId)) { hub.join(sock, aud(serverId)); for (const r of rids) hub.join(sock, r); }
}
async function removeMember(serverId: string, userId: string, reason: 'left' | 'kicked' | 'banned') {
  await db.delete(serverMembers).where(and(eq(serverMembers.server_id, serverId), eq(serverMembers.user_id, userId)));
  const rids = await textRoomIds(serverId);
  if (rids.length) await db.delete(roomMembers).where(and(inArray(roomMembers.room_id, rids), eq(roomMembers.user_id, userId)));
  leaveVoiceIf(userId, (sid) => sid === serverId);
  for (const r of rids) notifyRemoved(r, userId, 'server', null); // 'server': the client shows a single server-level notice
  for (const sock of hub.socketsOf(userId)) { hub.leave(sock, aud(serverId)); hub.toSocket(sock, 'server-removed', { serverId, reason }); }
  hub.toRoom(aud(serverId), 'member-left', { serverId, userId, reason });
}
// every connected socket of a user joins the audience room of each of their servers
export const joinServerRooms = async (socket: any, userId: string) => {
  for (const m of await db.select({ id: serverMembers.server_id }).from(serverMembers).where(eq(serverMembers.user_id, userId))) {
    hub.join(socket, aud(m.id));
    for (const r of await textRoomIds(m.id)) hub.join(socket, r);
  }
};

const Id = t.Object({ id: t.String(uuid) });
const Member = t.Object({ id: t.String(uuid), userId: t.String(uuid) });
const Name = t.String({ minLength: 1, maxLength: 100 });
const Type = t.Union([t.Literal('category'), t.Literal('text'), t.Literal('voice')]);

export const serversModule = new Elysia()
  .use(auth)
  .post('/servers', async ({ user, body }) => {
    const out = await db.transaction(async (tx) => {
      const [server] = await tx.insert(servers).values({ name: body.name, owner_id: user.id, invite_code: code() }).returning();
      await tx.insert(serverMembers).values({ server_id: server.id, user_id: user.id, role: 'owner' });
      const text = await mkChannel(tx, server, { name: 'Text', type: 'category' });
      const voice = await mkChannel(tx, server, { name: 'Voice', type: 'category' });
      const made = [text, await mkChannel(tx, server, { name: 'general', type: 'text', parent_id: text.id }), voice, await mkChannel(tx, server, { name: 'Lobby', type: 'voice', parent_id: voice.id })];
      return { server, channels: made };
    });
    for (const sock of hub.socketsOf(user.id)) { hub.join(sock, aud(out.server.id)); for (const c of out.channels) if (c.room_id) hub.join(sock, c.room_id); }
    return out;
  }, { body: t.Object({ name: Name }) })
  .get('/servers', async ({ user }) => {
    const mine = await db.select({ server: servers, my_role: serverMembers.role }).from(serverMembers).innerJoin(servers, eq(servers.id, serverMembers.server_id)).where(eq(serverMembers.user_id, user.id));
    const ids = mine.map((m) => m.server.id);
    const counts = ids.length ? await db.select({ id: serverMembers.server_id, n: sql<number>`count(*)::int` }).from(serverMembers).where(inArray(serverMembers.server_id, ids)).groupBy(serverMembers.server_id) : [];
    return mine.map((m) => ({ ...m.server, my_role: m.my_role, member_count: counts.find((c) => c.id === m.server.id)?.n ?? 0 }));
  })
  .post('/servers/join', async ({ user, body }) => {
    const server = await db.query.servers.findFirst({ where: eq(servers.invite_code, body.invite_code) });
    if (!server) throw notFound('Mã mời không hợp lệ');
    if (await memberOf(server.id, user.id)) throw new HttpError(409, 'Bạn đã là thành viên');
    if (await db.query.serverBans.findFirst({ where: and(eq(serverBans.server_id, server.id), eq(serverBans.user_id, user.id)) })) throw forbidden('Bạn đã bị cấm khỏi máy chủ này');
    await addMember(server.id, user.id);
    return { server, channels: await channelsOf(server.id) };
  }, { body: t.Object({ invite_code: t.String({ minLength: 1 }) }) })
  .get('/servers/:id', async ({ user, params }) => {
    if (!(await memberOf(params.id, user.id))) throw forbidden('Bạn không phải thành viên của máy chủ này');
    const members = await db.query.serverMembers.findMany({ where: eq(serverMembers.server_id, params.id), with: { user: U } });
    return {
      server: await getServer(params.id), channels: await channelsOf(params.id),
      members: members.map((m) => ({ user: m.user, role: m.role, nickname: m.nickname })), voice: voiceOf(params.id),
    };
  }, { params: Id })
  .post('/servers/:id/leave', async ({ user, params }) => {
    const me = await memberOf(params.id, user.id);
    if (!me) throw forbidden('Bạn không phải thành viên của máy chủ này');
    if (me.role === 'owner') throw forbidden('Chủ máy chủ phải chuyển quyền sở hữu hoặc xóa máy chủ');
    await removeMember(params.id, user.id, 'left');
    return { success: true };
  }, { params: Id })
  .put('/servers/:id', async ({ user, params, body }) => {
    await authorize(params.id, user.id, 'edit');
    const [server] = await db.update(servers).set({ name: body.name }).where(eq(servers.id, params.id)).returning();
    hub.toRoom(aud(params.id), 'server-updated', { server });
    return server;
  }, { params: Id, body: t.Object({ name: Name }) })
  .delete('/servers/:id', async ({ user, params }) => {
    await authorize(params.id, user.id, 'owner');
    const ids = (await db.select({ id: serverMembers.user_id }).from(serverMembers).where(eq(serverMembers.server_id, params.id))).map((m) => m.id);
    clearServer(params.id);
    await db.delete(rooms).where(eq(rooms.server_id, params.id)); // messages/keys cascade; channels.room_id -> null
    await db.delete(servers).where(eq(servers.id, params.id));
    for (const id of ids) for (const sock of hub.socketsOf(id)) { hub.leave(sock, aud(params.id)); hub.toSocket(sock, 'server-removed', { serverId: params.id, reason: 'deleted' }); }
    return { success: true };
  }, { params: Id })
  .post('/servers/:id/invite/regenerate', async ({ user, params }) => {
    await authorize(params.id, user.id, 'invite');
    const [server] = await db.update(servers).set({ invite_code: code() }).where(eq(servers.id, params.id)).returning();
    hub.toRoom(aud(params.id), 'server-updated', { server });
    return server;
  }, { params: Id })
  .post('/servers/:id/transfer', async ({ user, params, body }) => { // additive: contract lists "transfer owner" without a route
    await authorize(params.id, user.id, 'owner', body.user_id);
    await db.transaction(async (tx) => {
      const M = serverMembers, at = (uid: string) => and(eq(M.server_id, params.id), eq(M.user_id, uid));
      await tx.update(M).set({ role: 'admin' }).where(at(user.id));
      await tx.update(M).set({ role: 'owner' }).where(at(body.user_id));
      await tx.update(servers).set({ owner_id: body.user_id }).where(eq(servers.id, params.id));
      await tx.update(rooms).set({ owner_id: body.user_id }).where(eq(rooms.server_id, params.id)); // the owner client rotates room keys
    });
    hub.toRoom(aud(params.id), 'member-role-changed', { serverId: params.id, userId: user.id, role: 'admin' });
    hub.toRoom(aud(params.id), 'member-role-changed', { serverId: params.id, userId: body.user_id, role: 'owner' });
    const server = await getServer(params.id);
    hub.toRoom(aud(params.id), 'server-updated', { server });
    return server;
  }, { params: Id, body: t.Object({ user_id: t.String(uuid) }) })
  // ---- channels ----
  .post('/servers/:id/channels', async ({ user, params, body }) => {
    await authorize(params.id, user.id, 'channel');
    if (body.type === 'category' && body.parent_id) throw bad('Danh mục không thể có danh mục cha');
    await checkParent(params.id, body.parent_id);
    const server = await getServer(params.id);
    const channel = await db.transaction((tx) => mkChannel(tx, server, body));
    if (channel.room_id) {
      for (const m of await db.select({ id: serverMembers.user_id }).from(serverMembers).where(eq(serverMembers.server_id, params.id)))
        for (const sock of hub.socketsOf(m.id)) hub.join(sock, channel.room_id);
    }
    hub.toRoom(aud(params.id), 'channel-created', { channel });
    return channel;
  }, { params: Id, body: t.Object({ name: Name, type: Type, parent_id: t.Optional(t.String(uuid)), max_users: t.Optional(t.Integer({ minimum: 1, maximum: 8 })) }) })
  .put('/channels/:id', async ({ user, params, body }) => {
    const ch = await db.query.channels.findFirst({ where: eq(channels.id, params.id) });
    if (!ch) throw notFound('Không tìm thấy kênh');
    await authorize(ch.server_id, user.id, 'channel');
    if (ch.type === 'category' && body.parent_id) throw bad('Danh mục không thể có danh mục cha');
    await checkParent(ch.server_id, body.parent_id, ch.id);
    const [channel] = await db.update(channels).set(body).where(eq(channels.id, ch.id)).returning();
    if (body.name && ch.room_id) await db.update(rooms).set({ name: body.name, updated_at: new Date() }).where(eq(rooms.id, ch.room_id));
    hub.toRoom(aud(ch.server_id), 'channel-updated', { channel });
    return channel;
  }, { params: Id, body: t.Object({ name: t.Optional(Name), parent_id: t.Optional(t.Union([t.String(uuid), t.Null()])), position: t.Optional(t.Integer()), max_users: t.Optional(t.Integer({ minimum: 1, maximum: 8 })) }) })
  .delete('/channels/:id', async ({ user, params }) => {
    const ch = await db.query.channels.findFirst({ where: eq(channels.id, params.id) });
    if (!ch) throw notFound('Không tìm thấy kênh');
    await authorize(ch.server_id, user.id, 'channel');
    clearChannel(ch.id);
    const orphans = ch.type === 'category' ? await db.update(channels).set({ parent_id: null }).where(eq(channels.parent_id, ch.id)).returning() : [];
    await db.delete(channels).where(eq(channels.id, ch.id));
    if (ch.room_id) await db.delete(rooms).where(eq(rooms.id, ch.room_id));
    hub.toRoom(aud(ch.server_id), 'channel-deleted', { serverId: ch.server_id, channelId: ch.id });
    for (const channel of orphans) hub.toRoom(aud(ch.server_id), 'channel-updated', { channel });
    return { success: true };
  }, { params: Id })
  // ---- members, roles, bans ----
  .put('/servers/:id/members/:userId/role', async ({ user, params, body }) => {
    await authorize(params.id, user.id, 'role', params.userId, body.role);
    await db.update(serverMembers).set({ role: body.role }).where(and(eq(serverMembers.server_id, params.id), eq(serverMembers.user_id, params.userId)));
    hub.toRoom(aud(params.id), 'member-role-changed', { serverId: params.id, userId: params.userId, role: body.role });
    return { userId: params.userId, role: body.role };
  }, { params: Member, body: t.Object({ role: t.Union([t.Literal('admin'), t.Literal('mod'), t.Literal('member')]) }) })
  .delete('/servers/:id/members/:userId', async ({ user, params }) => {
    await authorize(params.id, user.id, 'kick', params.userId);
    await removeMember(params.id, params.userId, 'kicked');
    return { success: true };
  }, { params: Member })
  .get('/servers/:id/bans', async ({ user, params }) => {
    await authorize(params.id, user.id, 'ban');
    return db.query.serverBans.findMany({ where: eq(serverBans.server_id, params.id), with: { user: U } });
  }, { params: Id })
  .post('/servers/:id/bans', async ({ user, params, body }) => {
    await authorize(params.id, user.id, 'ban', body.user_id);
    if (!(await userOf(body.user_id))) throw notFound('Không tìm thấy người dùng');
    const [ban] = await db.insert(serverBans).values({ server_id: params.id, user_id: body.user_id, banned_by: user.id, reason: body.reason ?? null })
      .onConflictDoUpdate({ target: [serverBans.server_id, serverBans.user_id], set: { banned_by: user.id, reason: body.reason ?? null } }).returning();
    if (await memberOf(params.id, body.user_id)) await removeMember(params.id, body.user_id, 'banned');
    return ban;
  }, { params: Id, body: t.Object({ user_id: t.String(uuid), reason: t.Optional(t.String()) }) })
  .delete('/servers/:id/bans/:userId', async ({ user, params }) => {
    await authorize(params.id, user.id, 'ban');
    await db.delete(serverBans).where(and(eq(serverBans.server_id, params.id), eq(serverBans.user_id, params.userId)));
    return { success: true };
  }, { params: Member });
