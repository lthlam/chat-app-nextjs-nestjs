import { Elysia, t } from 'elysia';
import { and, eq, or } from 'drizzle-orm';
import { db, auth, bad, isBlockedEither, pub, U, uuid } from '../core';
import { friendRequests as fr } from '../schema';
import { hub } from '../hub';

const summary = (u: any) => ({ id: u.id, username: u.username, email: u.email, avatar_url: u.avatar_url, status: u.status });
const pair = (a: string, b: string, status?: string) => {
  const s = status ? [eq(fr.status, status)] : [];
  return or(and(eq(fr.sender_id, a), eq(fr.receiver_id, b), ...s), and(eq(fr.sender_id, b), eq(fr.receiver_id, a), ...s));
};
const withUsers = { sender: U, receiver: U } as const;
const shape = (r: any) => ({ ...r, sender: r.sender && pub(r.sender), receiver: r.receiver && pub(r.receiver) });
const load = async (id: string) => shape(await db.query.friendRequests.findFirst({ where: eq(fr.id, id), with: withUsers }));

const Uid = t.Object({ userId: t.String(uuid) });
const Rid = t.Object({ requestId: t.String(uuid) });

export const friends = new Elysia({ prefix: '/friends' })
  .use(auth)
  .get('/list', async ({ user }) => {
    const rows = await db.query.friendRequests.findMany({
      where: and(eq(fr.status, 'accepted'), or(eq(fr.sender_id, user.id), eq(fr.receiver_id, user.id))), with: withUsers,
    });
    return rows.map((r) => pub(r.sender_id === user.id ? r.receiver! : r.sender!));
  })
  .get('/pending', async ({ user }) =>
    (await db.query.friendRequests.findMany({ where: and(eq(fr.receiver_id, user.id), eq(fr.status, 'pending')), with: withUsers })).map(shape))
  .get('/check/:userId', async ({ user, params }) =>
    ({ areFriends: !!(await db.query.friendRequests.findFirst({ where: pair(user.id, params.userId, 'accepted') })) }), { params: Uid })
  .get('/status/:userId', async ({ user, params }) => {
    const r = await db.query.friendRequests.findFirst({ where: pair(user.id, params.userId) });
    return { isFriend: r?.status === 'accepted', isPending: r?.status === 'pending' };
  }, { params: Uid })
  .post('/request/:userId', async ({ user, params }) => {
    if (user.id === params.userId) throw bad('Không thể tự kết bạn');
    if (await isBlockedEither(user.id, params.userId)) throw bad('Bạn đã bị chặn');
    const existing = await db.query.friendRequests.findFirst({ where: pair(user.id, params.userId) });
    if (existing?.status === 'accepted') throw bad('Đã là bạn bè');
    if (existing?.status === 'pending') throw bad('Yêu cầu kết bạn không tồn tại');
    let id: string;
    if (existing) {
      id = existing.id; // previously rejected: re-open in the new direction
      await db.update(fr).set({ sender_id: user.id, receiver_id: params.userId, status: 'pending' }).where(eq(fr.id, id));
    } else {
      [{ id }] = await db.insert(fr).values({ sender_id: user.id, receiver_id: params.userId }).returning({ id: fr.id });
    }
    const saved = await load(id);
    hub.toUser(params.userId, 'friend-request-received', { requestId: id, sender: summary(saved.sender), created_at: saved.created_at });
    return saved;
  }, { params: Uid })
  .put('/request/:requestId/accept', async ({ user, params }) => {
    const r = await db.query.friendRequests.findFirst({ where: eq(fr.id, params.requestId), with: withUsers });
    if (!r) throw bad('Yêu cầu kết bạn không tồn tại');
    if (r.receiver_id !== user.id) throw bad('Không thể chấp nhận yêu cầu kết bạn này');
    if (r.status !== 'pending') throw bad('Yêu cầu kết bạn không tồn tại');
    await db.update(fr).set({ status: 'accepted' }).where(eq(fr.id, r.id));
    hub.toUser(r.sender_id!, 'friend-request-accepted', { requestId: r.id, friend: summary(r.receiver) });
    hub.toUser(r.receiver_id!, 'friend-request-accepted', { requestId: r.id, friend: summary(r.sender) });
    return load(r.id);
  }, { params: Rid })
  .put('/request/:requestId/reject', async ({ user, params }) => {
    const r = await db.query.friendRequests.findFirst({ where: eq(fr.id, params.requestId) });
    if (!r) throw bad('Yêu cầu kết bạn không tồn tại');
    if (r.receiver_id !== user.id) throw bad('Không thể từ chối yêu cầu kết bạn này');
    await db.update(fr).set({ status: 'rejected' }).where(eq(fr.id, r.id));
    return load(r.id);
  }, { params: Rid })
  .delete('/:userId', async ({ user, params }) => {
    if (user.id === params.userId) throw bad('Không thể tự xóa bản thân');
    const r = await db.query.friendRequests.findFirst({ where: pair(user.id, params.userId, 'accepted') });
    if (!r) throw bad('Không tồn tại bạn bè');
    await db.delete(fr).where(eq(fr.id, r.id));
    hub.toUser(params.userId, 'friend-removed', { friendId: user.id });
    hub.toUser(user.id, 'friend-removed', { friendId: params.userId });
    return { message: 'Xóa bạn thành công' };
  }, { params: Uid });
