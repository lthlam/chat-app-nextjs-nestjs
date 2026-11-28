import { Elysia, t } from 'elysia';
import { and, eq, ilike, isNull, or } from 'drizzle-orm';
import { db, users, blockedUsers, auth, bad, forbidden, HttpError, pub, U, uuid, findUser } from '../core';
import { friendRequests } from '../schema';
import { hash } from './auth';
import { hub } from '../hub';

const Id = t.Object({ id: t.String(uuid) });
const Q = t.Object({ q: t.String({ minLength: 1 }) });
const username = t.String({ pattern: '^[a-z0-9]+$', error: 'Username chỉ được chứa chữ thường và số' });
const keyFields = { public_key: t.Optional(t.String()), wrapped_private_key: t.Optional(t.String()), key_salt: t.Optional(t.String()), key_iv: t.Optional(t.String()) };

const byUsernameOrEmail = (q: string) => or(eq(users.username, q), eq(users.email, q));

export const blockedOf = (col: 'blocker_id' | 'blocked_id', userId: string) => {
  const other = col === 'blocker_id' ? 'blocked' : 'blocker';
  return db.query.blockedUsers.findMany({ where: eq(blockedUsers[col], userId), with: { [other]: U } as any })
    .then((rows) => rows.map((r: any) => pub(r[other])));
};

export const usersModule = new Elysia({ prefix: '/users' })
  .use(auth)
  .get('/search', async ({ query }) => {
    const p = `%${query.q}%`;
    return (await db.query.users.findMany({ where: and(isNull(users.deleted_at), or(ilike(users.username, p), ilike(users.email, p))), ...U })).map(pub);
  }, { query: Q })
  .get('/find-exact', async ({ query }) => {
    const u = await db.query.users.findFirst({ where: and(isNull(users.deleted_at), byUsernameOrEmail(query.q)), ...U });
    return u ? pub(u) : null;
  }, { query: Q })
  .get('/blocked/list', ({ user }) => blockedOf('blocker_id', user.id))
  .get('/blocked-by/list', ({ user }) => blockedOf('blocked_id', user.id))
  .get('/:id/public-key', async ({ params }) => {
    const u = await findUser(params.id);
    return u ? { user_id: u.id, public_key: u.public_key } : null;
  }, { params: Id })
  .get('/:id', async ({ params }) => {
    const u = await findUser(params.id);
    return u ? pub(u) : null;
  }, { params: Id })
  .put('/:id', async ({ user, params, body }) => {
    if (params.id !== user.id) throw forbidden('Không thể cập nhật thông tin của người khác');
    const me = (await findUser(user.id))!;
    if (body.username) {
      const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.username, body.username));
      if (dup && dup.id !== user.id) throw new HttpError(409, 'Username đã tồn tại');
    }
    // Key material can only be set once (initial setup for legacy accounts); later changes go through change-password.
    const hasKeys = body.public_key !== undefined || body.wrapped_private_key !== undefined || body.key_salt !== undefined || body.key_iv !== undefined;
    if (hasKeys && me.public_key) throw new HttpError(409, 'Keys already set');
    if (hasKeys && !(body.public_key && body.wrapped_private_key && body.key_salt && body.key_iv)) throw bad('Cần cung cấp đầy đủ các trường khóa');
    await db.update(users).set({ ...body, updated_at: new Date() }).where(eq(users.id, user.id));
    return pub((await findUser(user.id))!);
  }, {
    params: Id,
    body: t.Object({ username: t.Optional(username), email: t.Optional(t.String({ format: 'email' })), avatar_url: t.Optional(t.Union([t.String(), t.Null()])), ...keyFields }),
  })
  .put('/:id/password', async ({ user, params, body }) => {
    if (params.id !== user.id) throw forbidden('Không thể thay đổi mật khẩu của người khác');
    const me = await findUser(user.id);
    if (!me) throw new HttpError(404, 'Không tìm thấy người dùng');
    if (!(await Bun.password.verify(body.currentPassword, me.password))) throw bad('Sai mật khẩu hiện tại');
    if (body.currentPassword === body.newPassword) throw bad('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    const { currentPassword, newPassword, ...keys } = body;
    const n = [keys.wrapped_private_key, keys.key_salt, keys.key_iv].filter(Boolean).length;
    if (n && n !== 3) throw bad('Cần cung cấp đầy đủ wrapped_private_key, key_salt và key_iv');
    await db.update(users).set({ ...keys, password: await hash(newPassword), updated_at: new Date() }).where(eq(users.id, user.id));
    return { message: 'Đổi mật khẩu thành công' };
  }, {
    params: Id,
    body: t.Object({ currentPassword: t.String(), newPassword: t.String({ minLength: 6 }), wrapped_private_key: t.Optional(t.String()), key_salt: t.Optional(t.String()), key_iv: t.Optional(t.String()) }),
  })
  .post('/:id/block', async ({ user, params }) => {
    if (user.id === params.id) throw bad('Không thể tự block bản thân');
    const target = await findUser(params.id);
    if (!target) throw new HttpError(404, 'Không tìm thấy người dùng');
    const existing = await db.query.blockedUsers.findFirst({ where: and(eq(blockedUsers.blocker_id, user.id), eq(blockedUsers.blocked_id, params.id)) });
    if (existing) return existing;
    const wasFriends = await db.transaction(async (tx) => {
      const del = await tx.delete(friendRequests).where(or(
        and(eq(friendRequests.sender_id, user.id), eq(friendRequests.receiver_id, params.id)),
        and(eq(friendRequests.sender_id, params.id), eq(friendRequests.receiver_id, user.id)),
      )).returning({ id: friendRequests.id });
      await tx.insert(blockedUsers).values({ blocker_id: user.id, blocked_id: params.id });
      return del.length > 0;
    });
    hub.toUser(params.id, 'user-blocked', { blockerId: user.id });
    if (wasFriends) {
      hub.toUser(params.id, 'friend-removed', { friendId: user.id });
      hub.toUser(user.id, 'friend-removed', { friendId: params.id });
    }
    const saved = await db.query.blockedUsers.findFirst({
      where: and(eq(blockedUsers.blocker_id, user.id), eq(blockedUsers.blocked_id, params.id)), with: { blocker: U, blocked: U },
    });
    return { ...saved, blocker: pub(saved!.blocker!), blocked: pub(saved!.blocked!) };
  }, { params: Id })
  .delete('/:id/block', async ({ user, params }) => {
    await db.delete(blockedUsers).where(and(eq(blockedUsers.blocker_id, user.id), eq(blockedUsers.blocked_id, params.id)));
    hub.toUser(params.id, 'user-unblocked', { blockerId: user.id });
    return { message: 'Đã bỏ chặn người dùng' };
  }, { params: Id });
