import { Elysia, t } from 'elysia';
import * as s from '../schema';
import { eq } from 'drizzle-orm';
import { db, jwtPlugin, users, isMember, isBlockedEither, roomMembersFull, findUser, uuid } from '../core';
import { hub } from '../hub';
import { SendBody, sendMessage, markDelivered, markRoomDelivered } from './messages';
import { userRoomIds } from './rooms';
import { joinServerRooms } from './servers';
import { voiceFrames, voiceHandle, leaveSocket } from './voice';

// Frames both ways: { e, d }. Payloads match the old Socket.io events.
const ev = <E extends string, D extends ReturnType<typeof t.Object>>(e: E, d: D) => t.Object({ e: t.Literal(e), d });
const Room = t.Object({ roomId: t.String(uuid) });
const any = t.Any();
const Frame = t.Union([
  ...voiceFrames,
  ev('join-room', t.Object({ roomId: t.String(uuid), userId: t.Optional(t.String()) })),
  ev('send-message', t.Composite([Room, SendBody])),
  ev('message-delivered', t.Object({ messageId: t.String(uuid) })),
  ev('typing', t.Object({ roomId: t.String(uuid), userId: t.Optional(t.String()), username: t.Optional(t.String()) })),
  ev('stop-typing', t.Object({ roomId: t.String(uuid), userId: t.Optional(t.String()) })),
  ev('audio-call-request', t.Object({ roomId: t.String(uuid), callType: t.Optional(t.String()) })),
  ev('audio-call-offer', t.Object({ roomId: t.String(uuid), offer: any, callType: t.Optional(t.String()) })),
  ev('audio-call-answer', t.Object({ roomId: t.String(uuid), answer: any })),
  ev('audio-call-ice-candidate', t.Object({ roomId: t.String(uuid), candidate: any })),
  ev('audio-call-ready', Room),
  ev('audio-call-end', t.Object({ roomId: t.String(uuid), duration: t.Optional(t.Number()), callType: t.Optional(t.String()) })),
]);

async function broadcastStatus(userId: string, status: 'online' | 'offline') {
  await db.update(users).set({ status, ...(status === 'offline' ? { last_seen: new Date() } : {}) }).where(eq(users.id, userId));
  const payload = { userId, status, last_seen: (await findUser(userId))?.last_seen };
  for (const r of await userRoomIds(userId)) hub.toRoom(r, 'user-status-changed', payload);
  hub.toUser(userId, 'user-status-changed', payload);
}

async function handle(raw: any, userId: string, username: string, { e, d }: { e: string; d: any }) {
  const err = (message: string) => hub.toSocket(raw, 'error', { message });
  // call signalling is relayed to the other members of a room the sender belongs to
  const relay = async (event: string, extra: object, withName = false) => {
    const members = await roomMembersFull(d.roomId);
    if (!members.some((m) => m.id === userId)) return null;
    const base = { roomId: d.roomId, ...extra, fromUserId: userId, ...(withName ? { fromUsername: username || 'Nguoi dung' } : {}) };
    for (const m of members) if (m.id !== userId) hub.toUser(m.id, event, base);
    return members;
  };
  if (e.startsWith('voice-')) return voiceHandle(raw, userId, e, d);
  switch (e) {
    case 'join-room':
      if (!(await isMember(d.roomId, userId))) { hub.leave(raw, d.roomId); return hub.toSocket(raw, 'room-removed', { roomId: d.roomId, reason: 'not-member' }); }
      hub.join(raw, d.roomId);
      return markRoomDelivered(d.roomId, userId).catch((x) => console.error('Auto-delivery sync failed:', x));
    case 'send-message':
      if (!(await isMember(d.roomId, userId))) { hub.leave(raw, d.roomId); return hub.toSocket(raw, 'room-removed', { roomId: d.roomId, reason: 'not-member' }); }
      return sendMessage({ ...d, senderId: userId });
    case 'message-delivered': return markDelivered(d.messageId, userId);
    case 'typing':
      if (!hub.inRoom(raw, d.roomId)) return;
      hub.toRoom(d.roomId, 'user-typing', { userId, username: d.username ?? username });
      clearTimeout(hub.typing.get(raw));
      hub.typing.set(raw, setTimeout(() => { hub.typing.delete(raw); hub.toRoom(d.roomId, 'user-stopped-typing', { userId }); }, 3000));
      return;
    case 'stop-typing':
      clearTimeout(hub.typing.get(raw)); hub.typing.delete(raw);
      if (hub.inRoom(raw, d.roomId)) hub.toRoom(d.roomId, 'user-stopped-typing', { userId });
      return;
    case 'audio-call-request': {
      const room = await db.query.rooms.findFirst({ where: eq(s.rooms.id, d.roomId) });
      const members = await roomMembersFull(d.roomId);
      if (!room || !members.some((m) => m.id === userId)) return;
      const other = members.find((m) => m.id !== userId);
      if (!room.is_group_chat && other && (await isBlockedEither(userId, other.id))) return err('Bạn không thể gọi cho người dùng này.');
      hub.activeCalls.set(d.roomId, userId);
      return relay('audio-call-request', { callType: d.callType || 'audio' }, true);
    }
    case 'audio-call-offer': return relay(e, { offer: d.offer, callType: d.callType || 'audio' }, true);
    case 'audio-call-answer': return relay(e, { answer: d.answer });
    case 'audio-call-ice-candidate': return relay(e, { candidate: d.candidate });
    case 'audio-call-ready': {
      const members = await relay(e, {});
      members?.forEach((m) => hub.usersInCall.set(m.id, d.roomId));
      return;
    }
    case 'audio-call-end': {
      if (!(await isMember(d.roomId, userId))) return;
      const caller = hub.activeCalls.get(d.roomId) ?? userId;
      // call log is plaintext (encrypted=false) by design
      await sendMessage({ roomId: d.roomId, senderId: caller, content: `CALL_LOG:${d.callType || 'audio'}:${d.duration || 0}`, type: 'call' });
      hub.activeCalls.delete(d.roomId);
      await relay(e, {});
      for (const [uid, rid] of hub.usersInCall) if (rid === d.roomId) hub.usersInCall.delete(uid);
    }
  }
}


const queues = new WeakMap<object, Promise<void>>();

export const wsModule = new Elysia().use(jwtPlugin).ws('/ws', {
  query: t.Object({ token: t.Optional(t.String()) }),
  body: Frame,
  async open(ws) {
    const payload = ws.data.query.token ? await ws.data.jwt.verify(ws.data.query.token) : false;
    const u = payload && typeof payload.sub === 'string' ? await findUser(payload.sub) : null;
    if (!u) return ws.close(4401, 'Unauthorized');
    if (hub.add(ws.raw, u.id, u.username)) await broadcastStatus(u.id, 'online');
    await joinServerRooms(ws.raw, u.id);
    hub.toSocket(ws.raw, 'connected', { userId: u.id });
  },
  message(ws, frame) {
    const who = hub.who(ws.raw);
    if (!who) return;
    // Handle one socket's frames strictly in arrival order: a burst of send-message frames would
    // otherwise run concurrently and be inserted out of order.
    const prev = queues.get(ws.raw) ?? Promise.resolve();
    const next = prev.then(async () => {
      try { await handle(ws.raw, who.userId, who.username, frame as any); }
      catch (x: any) { hub.toSocket(ws.raw, 'error', { message: x?.message || 'Failed' }); }
    });
    queues.set(ws.raw, next);
    return next;
  },
  async close(ws) {
    const r = hub.remove(ws.raw);
    if (!r) return;
    leaveSocket(ws.raw, r.userId);
    if (r.last) { hub.usersInCall.delete(r.userId); await broadcastStatus(r.userId, 'offline').catch(() => {}); }
  },
});
