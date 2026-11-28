import { t } from 'elysia';
import { and, eq } from 'drizzle-orm';
import { db, findUser, uuid, bad, notFound, forbidden } from '../core';
import { channels as channelsT } from '../schema';
import { hub } from '../hub';
import { authorize, memberOf } from '../perm';

// Voice state is in memory only: channelId -> occupants, one voice channel per user across all servers.
// ponytail: mesh P2P, switch to an SFU if channels need >8
type Occ = { socket: any; user: { id: string; username: string; avatar_url: string | null }; muted: boolean; deafened: boolean; server_muted: boolean; screen: boolean };
const chans = new Map<string, { serverId: string; users: Map<string, Occ> }>();
const where = new Map<string, string>(); // userId -> channelId

const flags = (o: Occ) => ({ muted: o.muted, deafened: o.deafened, server_muted: o.server_muted, screen: o.screen });
const toServer = (serverId: string, e: string, d: unknown) => hub.toRoom(`server-${serverId}`, e, d);

export const voiceOf = (serverId: string) => {
  const out: Record<string, unknown[]> = {};
  for (const [cid, c] of chans) if (c.serverId === serverId && c.users.size) out[cid] = [...c.users.values()].map((o) => ({ user: o.user, ...flags(o) }));
  return out;
};

export function leaveVoice(userId: string) {
  const cid = where.get(userId);
  const c = cid && chans.get(cid);
  if (!c || !cid) return;
  where.delete(userId);
  c.users.delete(userId);
  if (!c.users.size) chans.delete(cid);
  toServer(c.serverId, 'voice-user-left', { serverId: c.serverId, channelId: cid, userId });
}
export const leaveVoiceIf = (userId: string, pred: (serverId: string, channelId: string) => boolean) => {
  const cid = where.get(userId);
  if (cid && pred(chans.get(cid)!.serverId, cid)) leaveVoice(userId);
};
export const clearChannel = (channelId: string) => { for (const u of [...(chans.get(channelId)?.users.keys() ?? [])]) leaveVoice(u); };
export const clearServer = (serverId: string) => { for (const [cid, c] of chans) if (c.serverId === serverId) clearChannel(cid); };
export const leaveSocket = (socket: unknown, userId: string) => {
  const c = chans.get(where.get(userId) ?? '');
  if (c?.users.get(userId)?.socket === socket) leaveVoice(userId);
};

// Puts `occ.user` into channelId (checks max_users), leaving any previous channel. Returns the new peers.
async function enter(channelId: string, userId: string, mk: () => Omit<Occ, 'user'>, skipMemberCheck = false) {
  const ch = await db.query.channels.findFirst({ where: eq(channelsT.id, channelId) });
  if (!ch || ch.type !== 'voice') throw notFound('Không tìm thấy kênh thoại');
  if (!skipMemberCheck && !(await memberOf(ch.server_id, userId))) throw forbidden('Bạn không phải thành viên của máy chủ này'); // banned users are never members
  const cur = chans.get(channelId);
  if (cur && !cur.users.has(userId) && cur.users.size >= ch.max_users) throw bad('Kênh đã đầy');
  const u = (await findUser(userId))!;
  const user = { id: u.id, username: u.username, avatar_url: u.avatar_url };
  leaveVoice(userId);
  const c = chans.get(channelId) ?? chans.set(channelId, { serverId: ch.server_id, users: new Map() }).get(channelId)!;
  const peers = [...c.users.values()].map((o) => ({ userId: o.user.id, ...flags(o) }));
  const occ = { user, ...mk() } as Occ;
  c.users.set(userId, occ);
  where.set(userId, channelId);
  toServer(ch.server_id, 'voice-user-joined', { serverId: ch.server_id, channelId, user, ...flags(occ) });
  return { ch, peers };
}

const ev = <E extends string, D extends ReturnType<typeof t.Object>>(e: E, d: D) => t.Object({ e: t.Literal(e), d });
export const voiceFrames = [
  ev('voice-join', t.Object({ channelId: t.String(uuid) })),
  ev('voice-leave', t.Object({})),
  ev('voice-state', t.Object({ muted: t.Optional(t.Boolean()), deafened: t.Optional(t.Boolean()) })),
  ev('voice-speaking', t.Object({ speaking: t.Boolean() })),
  ev('voice-screen', t.Object({ sharing: t.Boolean() })),
  ev('voice-signal', t.Object({ to: t.String(uuid), data: t.Any() })),
  ev('voice-move', t.Object({ userId: t.String(uuid), channelId: t.String(uuid) })),
  ev('voice-server-mute', t.Object({ userId: t.String(uuid), muted: t.Boolean() })),
  ev('voice-kick', t.Object({ userId: t.String(uuid) })),
];

export async function voiceHandle(raw: any, userId: string, e: string, d: any) {
  const mine = chans.get(where.get(userId) ?? '');
  const me = mine?.users.get(userId);
  // mod actions: target must be in voice; permission is checked against that channel's server
  const target = async () => {
    const c = chans.get(where.get(d.userId) ?? '');
    if (!c) throw notFound('Người dùng không ở trong kênh thoại');
    await authorize(c.serverId, userId, 'voice', d.userId);
    return { c, o: c.users.get(d.userId)! };
  };
  switch (e) {
    case 'voice-join': {
      const { peers } = await enter(d.channelId, userId, () => ({ socket: raw, muted: false, deafened: false, server_muted: false, screen: false }));
      return hub.toSocket(raw, 'voice-joined', { channelId: d.channelId, peers });
    }
    case 'voice-leave': return leaveVoice(userId);
    case 'voice-state': {
      if (!me || !mine) return;
      me.deafened = d.deafened ?? me.deafened;
      me.muted = me.deafened || (d.muted ?? me.muted); // deafen implies muted
      return toServer(mine.serverId, 'voice-state-changed', { serverId: mine.serverId, channelId: where.get(userId), userId, ...flags(me) });
    }
    case 'voice-screen': {
      if (!me || !mine) return;
      // one screen share per channel; the media itself is P2P, this only arbitrates and informs the UI
      if (d.sharing && [...mine.users.values()].some((o) => o !== me && o.screen)) throw bad('Đã có người đang chia sẻ màn hình');
      me.screen = d.sharing;
      return toServer(mine.serverId, 'voice-state-changed', { serverId: mine.serverId, channelId: where.get(userId), userId, ...flags(me) });
    }
    case 'voice-speaking':
      for (const [uid, o] of mine?.users ?? []) if (uid !== userId) hub.toSocket(o.socket, 'voice-speaking', { userId, speaking: d.speaking });
      return;
    case 'voice-signal': {
      const to = mine?.users.get(d.to);
      if (me && to) hub.toSocket(to.socket, 'voice-signal', { from: userId, data: d.data });
      return;
    }
    case 'voice-server-mute': {
      const { c, o } = await target();
      o.server_muted = d.muted;
      return toServer(c.serverId, 'voice-state-changed', { serverId: c.serverId, channelId: where.get(d.userId), userId: d.userId, ...flags(o) });
    }
    case 'voice-kick': {
      const { o } = await target();
      hub.toSocket(o.socket, 'voice-kicked', { by: userId });
      return leaveVoice(d.userId);
    }
    case 'voice-move': {
      const { c, o } = await target();
      const dest = await db.query.channels.findFirst({ where: and(eq(channelsT.id, d.channelId), eq(channelsT.server_id, c.serverId)) });
      if (!dest) throw notFound('Không tìm thấy kênh thoại');
      const { peers } = await enter(d.channelId, d.userId, () => ({ socket: o.socket, muted: o.muted, deafened: o.deafened, server_muted: o.server_muted, screen: false }), true);
      return hub.toSocket(o.socket, 'voice-forced-move', { channelId: d.channelId, by: userId, peers });
    }
  }
}
