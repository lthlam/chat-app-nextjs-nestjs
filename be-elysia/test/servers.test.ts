import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5544/chat_test';
process.env.AUTH_RATE_LIMIT = '10000';
const { app } = await import('../src/app');

const sfx = Math.random().toString(36).slice(2, 8);
const call = async (method: string, path: string, body?: unknown, token?: string) => {
  const res = await app.handle(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
type Frame = { e: string; d: any };
const connect = (token: string, port: number) => new Promise<{ ws: WebSocket; frames: Frame[]; send: (e: string, d: any) => void; waitFor: (e: string, pred?: (d: any) => boolean) => Promise<any>; has: (e: string, pred?: (d: any) => boolean) => boolean }>((resolve, reject) => {
  const ws = new WebSocket(`ws://localhost:${port}/ws?token=${token}`);
  const frames: Frame[] = [];
  const waiters: (() => void)[] = [];
  ws.onmessage = (m) => { frames.push(JSON.parse(String(m.data))); waiters.forEach((w) => w()); };
  ws.onerror = reject;
  const waitFor = (e: string, pred: (d: any) => boolean = () => true) => new Promise<any>((res, rej) => {
    const check = () => { const f = frames.find((x) => x.e === e && pred(x.d)); if (f) { res(f.d); return true; } return false; };
    if (check()) return;
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${e}; got ${frames.map((f) => f.e)}`)), 3000);
    waiters.push(() => { if (check()) clearTimeout(t); });
  });
  const has = (e: string, pred: (d: any) => boolean = () => true) => frames.some((f) => f.e === e && pred(f.d));
  // 'connected' is sent after the server-room joins, so waiting for it makes the socket ready
  ws.onopen = () => waitFor('connected').then(() => resolve({ ws, frames, send: (e, d) => ws.send(JSON.stringify({ e, d })), waitFor, has }));
});
const settle = () => new Promise((r) => setTimeout(r, 150));

type U = { token: string; id: string };
const reg = async (name: string): Promise<U> => {
  const r = await call('POST', '/auth/register', { username: name + sfx, email: `${name}${sfx}@test.com`, password: 'secret-auth-secret', public_key: `pk-${name}`, wrapped_private_key: 'w', key_salt: 's', key_iv: 'i' });
  expect(r.status).toBe(200);
  return { token: r.body.access_token, id: r.body.user.id };
};

let O: U, AD: U, MO: U, M1: U, M2: U, X: U;
let port: number, server: ReturnType<typeof app.listen>;
beforeAll(async () => {
  server = app.listen(0); port = server.server!.port!;
  [O, AD, MO, M1, M2, X] = await Promise.all(['own', 'adm', 'mod', 'mem1', 'mem2', 'out'].map(reg));
});
afterAll(() => { server.stop(); });

const mk = async (owner: U, members: U[] = []) => {
  const r = await call('POST', '/servers', { name: 'S' }, owner.token);
  expect(r.status).toBe(200);
  const id = r.body.server.id as string;
  for (const m of members) expect((await call('POST', '/servers/join', { invite_code: r.body.server.invite_code }, m.token)).status).toBe(200);
  return { id, code: r.body.server.invite_code as string, channels: r.body.channels as any[] };
};
const setRole = (sid: string, by: U, to: U, role: string) => call('PUT', `/servers/${sid}/members/${to.id}/role`, { role }, by.token);

describe('servers REST', () => {
  test('create makes default categories/channels, text channel has a group room; GET /rooms excludes it', async () => {
    const s = await mk(O);
    expect(s.channels.map((c) => [c.name, c.type])).toEqual([['Text', 'category'], ['general', 'text'], ['Voice', 'category'], ['Lobby', 'voice']]);
    const general = s.channels[1];
    expect(general.parent_id).toBe(s.channels[0].id);
    expect(general.max_users).toBe(8);
    const room = await call('GET', `/rooms/${general.room_id}`, undefined, O.token);
    expect(room.body).toMatchObject({ is_group_chat: true, server_id: s.id, owner_id: O.id });
    expect((await call('GET', '/rooms', undefined, O.token)).body.some((r: any) => r.id === general.room_id)).toBe(false);
    const list = await call('GET', '/servers', undefined, O.token);
    expect(list.body.find((x: any) => x.id === s.id)).toMatchObject({ my_role: 'owner', member_count: 1 });
    const detail = await call('GET', `/servers/${s.id}`, undefined, O.token);
    expect(detail.body.members).toHaveLength(1);
    expect(detail.body.members[0]).toMatchObject({ role: 'owner', nickname: null });
    expect(detail.body.members[0].user.password).toBeUndefined();
    expect(detail.body.voice).toEqual({});
    expect((await call('GET', `/servers/${s.id}`, undefined, X.token)).status).toBe(403);
  });

  test('join by invite: 409 twice, 404 bad code, banned cannot join, joins every text room', async () => {
    const s = await mk(O);
    const j = await call('POST', '/servers/join', { invite_code: s.code }, M1.token);
    expect(j.body.server.id).toBe(s.id);
    expect(j.body.channels).toHaveLength(4);
    expect((await call('POST', '/servers/join', { invite_code: s.code }, M1.token)).status).toBe(409);
    expect((await call('POST', '/servers/join', { invite_code: 'nope' }, M1.token)).status).toBe(404);
    expect((await call('GET', `/rooms/${s.channels[1].room_id}`, undefined, M1.token)).status).toBe(200);
    expect((await call('GET', '/rooms', undefined, M1.token)).body.some((r: any) => r.server_id)).toBe(false);
    expect((await call('POST', `/servers/${s.id}/bans`, { user_id: M1.id, reason: 'spam' }, O.token)).status).toBe(200);
    expect((await call('POST', '/servers/join', { invite_code: s.code }, M1.token)).status).toBe(403);
    expect((await call('GET', `/rooms/${s.channels[1].room_id}`, undefined, M1.token)).status).toBe(403);
    const bans = await call('GET', `/servers/${s.id}/bans`, undefined, O.token);
    expect(bans.body).toHaveLength(1);
    expect(bans.body[0]).toMatchObject({ user_id: M1.id, reason: 'spam', banned_by: O.id });
    expect((await call('DELETE', `/servers/${s.id}/bans/${M1.id}`, undefined, O.token)).status).toBe(200);
    expect((await call('POST', '/servers/join', { invite_code: s.code }, M1.token)).status).toBe(200);
  });

  test('permission matrix: member / mod / admin / owner', async () => {
    const s = await mk(O, [AD, MO, M1, M2, X]);
    expect((await setRole(s.id, O, AD, 'admin')).status).toBe(200);
    expect((await setRole(s.id, O, MO, 'mod')).status).toBe(200);
    const chan = (u: U) => call('POST', `/servers/${s.id}/channels`, { name: 'c', type: 'text' }, u.token);
    const kick = (by: U, who: U) => call('DELETE', `/servers/${s.id}/members/${who.id}`, undefined, by.token);
    const ban = (by: U, who: U) => call('POST', `/servers/${s.id}/bans`, { user_id: who.id }, by.token);

    // member: nothing
    expect((await chan(M1)).status).toBe(403);
    expect((await call('PUT', `/servers/${s.id}`, { name: 'x' }, M1.token)).status).toBe(403);
    expect((await kick(M1, M2)).status).toBe(403);
    expect((await ban(M1, M2)).status).toBe(403);
    expect((await setRole(s.id, M1, M2, 'mod')).status).toBe(403);
    expect((await call('POST', `/servers/${s.id}/invite/regenerate`, undefined, M1.token)).status).toBe(403);
    expect((await call('DELETE', `/servers/${s.id}`, undefined, M1.token)).status).toBe(403);
    expect((await call('GET', `/servers/${s.id}/bans`, undefined, M1.token)).status).toBe(403);
    expect((await call('POST', `/servers/${s.id}/leave`, undefined, X.token)).status).toBe(200); // member may leave
    // outsider (non-member) is rejected too
    expect((await chan(X)).status).toBe(403);

    // mod: can kick members, not channels/bans/roles; ties and superiors blocked
    expect((await chan(MO)).status).toBe(403);
    expect((await ban(MO, M2)).status).toBe(403);
    expect((await setRole(s.id, MO, M2, 'member')).status).toBe(403);
    expect((await kick(MO, AD)).status).toBe(403);
    expect((await kick(MO, O)).status).toBe(403);
    expect((await kick(MO, MO)).status).toBe(403); // self
    expect((await kick(MO, M2)).status).toBe(200);
    expect((await call('POST', '/servers/join', { invite_code: s.code }, M2.token)).status).toBe(200); // kick is not a ban

    // admin: channels, edit, ban, roles below own; cannot touch peers or owner, cannot grant admin
    const made = await chan(AD);
    expect(made.status).toBe(200);
    expect((await call('PUT', `/channels/${made.body.id}`, { name: 'renamed', position: 3 }, AD.token)).body).toMatchObject({ name: 'renamed', position: 3 });
    expect((await call('PUT', `/servers/${s.id}`, { name: 'Renamed' }, AD.token)).body.name).toBe('Renamed');
    expect((await call('POST', `/servers/${s.id}/invite/regenerate`, undefined, AD.token)).body.invite_code).not.toBe(s.code);
    expect((await setRole(s.id, AD, M1, 'admin')).status).toBe(403); // granting own rank
    expect((await setRole(s.id, AD, M1, 'mod')).status).toBe(200);
    expect((await setRole(s.id, AD, MO, 'member')).status).toBe(200); // demote lower
    expect((await setRole(s.id, AD, O, 'member')).status).toBe(403);
    expect((await setRole(s.id, AD, AD, 'member')).status).toBe(403);
    expect((await setRole(s.id, O, MO, 'mod')).status).toBe(200);
    expect((await ban(AD, O)).status).toBe(403);
    expect((await kick(AD, O)).status).toBe(403);
    expect((await call('DELETE', `/servers/${s.id}`, undefined, AD.token)).status).toBe(403);
    expect((await call('POST', `/servers/${s.id}/transfer`, { user_id: M2.id }, AD.token)).status).toBe(403);
    expect((await ban(AD, M2)).status).toBe(200);
    expect((await call('DELETE', `/channels/${made.body.id}`, undefined, AD.token)).status).toBe(200);
    expect((await call('PUT', `/servers/${s.id}/members/${M2.id}/role`, { role: 'owner' }, O.token)).status).toBe(400); // owner not grantable

    // owner: can ban an admin, grant admin; cannot leave; transfer then old owner is admin
    expect((await setRole(s.id, O, MO, 'admin')).status).toBe(200);
    expect((await call('POST', `/servers/${s.id}/leave`, undefined, O.token)).status).toBe(403);
    expect((await call('POST', `/servers/${s.id}/transfer`, { user_id: MO.id }, O.token)).status).toBe(200);
    expect((await call('GET', `/servers/${s.id}`, undefined, O.token)).body.members.find((m: any) => m.user.id === O.id).role).toBe('admin');
    expect((await ban(MO, O)).status).toBe(200); // new owner bans the old
    expect((await call('DELETE', `/servers/${s.id}`, undefined, MO.token)).status).toBe(200);
    expect((await call('GET', `/servers/${s.id}`, undefined, MO.token)).status).toBe(403);
  });

  test('channel rules: parent must be category; delete category moves children to root; delete text deletes its room', async () => {
    const s = await mk(O, [M1]);
    const [cat, general] = s.channels;
    expect((await call('POST', `/servers/${s.id}/channels`, { name: 'x', type: 'voice', parent_id: general.id }, O.token)).status).toBe(400);
    expect((await call('POST', `/servers/${s.id}/channels`, { name: 'x', type: 'voice', max_users: 9 }, O.token)).status).toBe(400);
    expect((await call('DELETE', `/channels/${cat.id}`, undefined, O.token)).status).toBe(200);
    const detail = await call('GET', `/servers/${s.id}`, undefined, M1.token);
    expect(detail.body.channels.find((c: any) => c.id === general.id).parent_id).toBeNull();
    expect((await call('DELETE', `/channels/${general.id}`, undefined, O.token)).status).toBe(200);
    expect((await call('GET', `/rooms/${general.room_id}`, undefined, O.token)).status).toBe(404);
  });

  test('server text rooms are managed by the server, not /rooms member routes', async () => {
    const s = await mk(O, [M1]);
    const rid = s.channels[1].room_id;
    expect((await call('POST', `/rooms/${rid}/leave`, undefined, M1.token)).status).toBe(403);
    expect((await call('POST', `/rooms/${rid}/members`, { user_id: X.id }, M1.token)).status).toBe(403);
    expect((await call('DELETE', `/rooms/${rid}/members/${M1.id}`, undefined, O.token)).status).toBe(403);
  });
});

describe('text channel E2EE flow', () => {
  test('room-key-needed on join, pending-keys lists newcomer, PUT keys idempotent; kick emits room-member-removed', async () => {
    const s = await mk(O);
    const rid = s.channels[1].room_id;
    const ownerWs = await connect(O.token, port);
    ownerWs.send('join-room', { roomId: rid });
    await settle();
    // nobody has a key yet: owner uploads v1 for himself
    expect((await call('GET', `/rooms/${rid}/pending-keys`, undefined, O.token)).body).toEqual([{ user_id: O.id, public_key: 'pk-own', version: 1 }]);
    expect((await call('GET', `/rooms/${rid}/pending-keys`, undefined, X.token)).status).toBe(403);
    await call('PUT', `/rooms/${rid}/keys`, { keys: [{ user_id: O.id, version: 1, wrapped_key: 'k-o' }] }, O.token);
    expect((await call('GET', `/rooms/${rid}/pending-keys`, undefined, O.token)).body).toEqual([]);

    await call('POST', '/servers/join', { invite_code: s.code }, M1.token);
    const needed = await ownerWs.waitFor('room-key-needed');
    expect(needed).toEqual({ roomId: rid, userId: M1.id });
    expect((await call('GET', `/rooms/${rid}/pending-keys`, undefined, O.token)).body).toEqual([{ user_id: M1.id, public_key: 'pk-mem1', version: 1 }]);
    const put = (wrapped_key: string, by: U) => call('PUT', `/rooms/${rid}/keys`, { keys: [{ user_id: M1.id, version: 1, wrapped_key }] }, by.token);
    expect((await put('first', O)).status).toBe(200);
    expect((await put('second', O)).status).toBe(200); // racing client: no error, first write wins
    expect((await call('GET', `/rooms/${rid}/keys`, undefined, M1.token)).body).toEqual([{ version: 1, wrapped_key: 'first', wrapper_id: O.id }]);
    expect((await call('GET', `/rooms/${rid}/pending-keys`, undefined, O.token)).body).toEqual([]);

    await call('DELETE', `/servers/${s.id}/members/${M1.id}`, undefined, O.token);
    expect(await ownerWs.waitFor('room-member-removed', (d) => d.userId === M1.id)).toMatchObject({ roomId: rid });
    expect((await call('GET', `/rooms/${rid}`, undefined, M1.token)).status).toBe(403);
    ownerWs.ws.close();
  });

  test('leave removes the member from the room and emits events; ban emits server-removed to the target', async () => {
    const s = await mk(O, [M1, M2]);
    const rid = s.channels[1].room_id;
    const ow = await connect(O.token, port), w2 = await connect(M2.token, port), w1 = await connect(M1.token, port);
    ow.send('join-room', { roomId: rid }); await settle();
    await call('POST', `/servers/${s.id}/leave`, undefined, M1.token);
    expect(await ow.waitFor('room-member-removed', (d) => d.userId === M1.id)).toMatchObject({ roomId: rid });
    expect(await ow.waitFor('member-left', (d) => d.userId === M1.id)).toMatchObject({ serverId: s.id, reason: 'left' });
    expect(await w1.waitFor('server-removed')).toEqual({ serverId: s.id, reason: 'left' });
    await call('POST', `/servers/${s.id}/bans`, { user_id: M2.id }, O.token);
    expect(await w2.waitFor('server-removed')).toEqual({ serverId: s.id, reason: 'banned' });
    expect(await ow.waitFor('member-left', (d) => d.userId === M2.id)).toMatchObject({ reason: 'banned' });
    [ow, w1, w2].forEach((c) => c.ws.close());
  });
});

describe('voice', () => {
  test('join/leave/state/speaking broadcasts, peers, signalling only inside a channel', async () => {
    const s = await mk(O, [M1, M2, X]);
    const lobby = s.channels[3].id;
    const [wo, w1, w2, wx] = await Promise.all([O, M1, M2, X].map((u) => connect(u.token, port)));
    wo.send('voice-join', { channelId: lobby });
    expect(await wo.waitFor('voice-joined')).toEqual({ channelId: lobby, peers: [] });
    w1.send('voice-join', { channelId: lobby });
    const j = await w1.waitFor('voice-joined');
    expect(j.peers).toEqual([{ userId: O.id, muted: false, deafened: false, server_muted: false, screen: false }]);
    const uj = await wo.waitFor('voice-user-joined', (d) => d.user.id === M1.id);
    expect(uj).toMatchObject({ serverId: s.id, channelId: lobby, user: { id: M1.id, username: 'mem1' + sfx }, muted: false });
    // server audience includes non-voice members
    expect(await w2.waitFor('voice-user-joined', (d) => d.user.id === M1.id)).toBeTruthy();
    expect((await call('GET', `/servers/${s.id}`, undefined, M2.token)).body.voice[lobby].map((v: any) => v.user.id).sort()).toEqual([O.id, M1.id].sort());

    // state: deafen implies muted
    w1.send('voice-state', { deafened: true });
    expect(await wo.waitFor('voice-state-changed', (d) => d.userId === M1.id)).toEqual({ serverId: s.id, channelId: lobby, userId: M1.id, muted: true, deafened: true, server_muted: false, screen: false });
    // speaking goes only to the channel's other peers
    w1.send('voice-speaking', { speaking: true });
    expect(await wo.waitFor('voice-speaking')).toEqual({ userId: M1.id, speaking: true });
    await settle();
    expect(w1.has('voice-speaking')).toBe(false);
    expect(w2.has('voice-speaking')).toBe(false);

    // signal: same channel relays, outsider to the channel is dropped, and so is signalling an outsider
    wo.send('voice-signal', { to: M1.id, data: { type: 'offer', sdp: 'x' } });
    expect(await w1.waitFor('voice-signal')).toEqual({ from: O.id, data: { type: 'offer', sdp: 'x' } });
    w2.send('voice-signal', { to: M1.id, data: { type: 'offer', sdp: 'evil' } }); // w2 not in voice
    wo.send('voice-signal', { to: M2.id, data: { type: 'offer', sdp: 'evil2' } }); // M2 not in voice
    wx.send('voice-signal', { to: O.id, data: { type: 'offer', sdp: 'evil3' } });
    await settle();
    expect(w1.frames.filter((f) => f.e === 'voice-signal')).toHaveLength(1);
    expect(w2.has('voice-signal')).toBe(false);
    expect(wo.has('voice-signal')).toBe(false);

    // leave
    w1.send('voice-leave', {});
    expect(await wo.waitFor('voice-user-left')).toEqual({ serverId: s.id, channelId: lobby, userId: M1.id });
    [wo, w1, w2, wx].forEach((c) => c.ws.close());
  });

  test('max_users limit, one voice channel per user (join elsewhere leaves first), non-member and non-voice rejected', async () => {
    const s = await mk(O, [M1, M2]);
    const v = (await call('POST', `/servers/${s.id}/channels`, { name: 'duo', type: 'voice', max_users: 2 }, O.token)).body.id;
    const v2 = (await call('POST', `/servers/${s.id}/channels`, { name: 'other', type: 'voice' }, O.token)).body.id;
    const [wo, w1, w2, wx] = await Promise.all([O, M1, M2, X].map((u) => connect(u.token, port)));
    wo.send('voice-join', { channelId: v }); w1.send('voice-join', { channelId: v });
    await w1.waitFor('voice-joined');
    w2.send('voice-join', { channelId: v });
    expect((await w2.waitFor('error')).message).toMatch(/đầy/);
    wx.send('voice-join', { channelId: v });
    expect((await wx.waitFor('error')).message).toMatch(/thành viên/);
    w2.send('voice-join', { channelId: s.channels[1].id }); // text channel
    await settle();
    expect(w2.frames.filter((f) => f.e === 'error')).toHaveLength(2);
    // one channel per user
    wo.send('voice-join', { channelId: v2 });
    expect(await w1.waitFor('voice-user-left', (d) => d.userId === O.id && d.channelId === v)).toBeTruthy();
    await wo.waitFor('voice-joined', (d) => d.channelId === v2);
    const detail = (await call('GET', `/servers/${s.id}`, undefined, O.token)).body.voice;
    expect(detail[v2]).toHaveLength(1);
    expect(detail[v]).toHaveLength(1);
    // space freed: w2 can now join v
    w2.send('voice-join', { channelId: v });
    expect((await w2.waitFor('voice-joined')).peers).toHaveLength(1);
    [wo, w1, w2, wx].forEach((c) => c.ws.close());
  });

  test('mod actions: move, server-mute, kick; ranks enforced; kicked/banned/deleted channel force-leave', async () => {
    const s = await mk(O, [MO, M1, M2]);
    await setRole(s.id, O, MO, 'mod');
    const lobby = s.channels[3].id;
    const room2 = (await call('POST', `/servers/${s.id}/channels`, { name: 'room2', type: 'voice' }, O.token)).body.id;
    const [wo, wm, w1, w2] = await Promise.all([O, MO, M1, M2].map((u) => connect(u.token, port)));
    for (const w of [wo, wm, w1, w2]) { w.send('voice-join', { channelId: lobby }); await w.waitFor('voice-joined'); }

    // member cannot act on anyone; mod cannot act on owner
    w2.send('voice-server-mute', { userId: M1.id, muted: true });
    expect((await w2.waitFor('error')).message).toMatch(/vai trò|quyền/);
    wm.send('voice-kick', { userId: O.id });
    expect((await wm.waitFor('error')).message).toMatch(/cao hơn/);

    // server-mute
    wm.send('voice-server-mute', { userId: M1.id, muted: true });
    expect(await wo.waitFor('voice-state-changed', (d) => d.userId === M1.id && d.server_muted)).toMatchObject({ channelId: lobby, server_muted: true, muted: false });
    // move keeps flags; peers see left + joined; target gets forced-move
    wm.send('voice-move', { userId: M1.id, channelId: room2 });
    expect(await w1.waitFor('voice-forced-move')).toMatchObject({ channelId: room2, by: MO.id, peers: [] });
    expect(await wo.waitFor('voice-user-left', (d) => d.userId === M1.id)).toMatchObject({ channelId: lobby });
    expect(await wo.waitFor('voice-user-joined', (d) => d.user.id === M1.id && d.channelId === room2)).toMatchObject({ server_muted: true });
    // kick from voice
    wm.send('voice-kick', { userId: M1.id });
    expect(await w1.waitFor('voice-kicked')).toEqual({ by: MO.id });
    await wo.waitFor('voice-user-left', (d) => d.userId === M1.id && d.channelId === room2);

    // REST kick force-leaves voice
    await call('DELETE', `/servers/${s.id}/members/${M2.id}`, undefined, MO.token);
    expect(await wo.waitFor('voice-user-left', (d) => d.userId === M2.id)).toBeTruthy();
    // deleting the channel force-leaves occupants
    await call('DELETE', `/channels/${lobby}`, undefined, O.token);
    expect(await wo.waitFor('voice-user-left', (d) => d.userId === MO.id)).toBeTruthy();
    expect((await call('GET', `/servers/${s.id}`, undefined, O.token)).body.voice).toEqual({});
    [wo, wm, w1, w2].forEach((c) => c.ws.close());
  });

  test('auto-leave when the voice socket closes; server delete clears voice and notifies members', async () => {
    const s = await mk(O, [M1]);
    const lobby = s.channels[3].id;
    const wo = await connect(O.token, port), w1 = await connect(M1.token, port);
    w1.send('voice-join', { channelId: lobby }); await w1.waitFor('voice-joined');
    wo.send('voice-join', { channelId: lobby }); await wo.waitFor('voice-joined');
    w1.ws.close();
    expect(await wo.waitFor('voice-user-left', (d) => d.userId === M1.id)).toEqual({ serverId: s.id, channelId: lobby, userId: M1.id });
    expect((await call('GET', `/servers/${s.id}`, undefined, O.token)).body.voice[lobby]).toHaveLength(1);

    const rid = s.channels[1].room_id;
    expect((await call('DELETE', `/servers/${s.id}`, undefined, M1.token)).status).toBe(403);
    expect((await call('DELETE', `/servers/${s.id}`, undefined, O.token)).status).toBe(200);
    expect(await wo.waitFor('server-removed')).toEqual({ serverId: s.id, reason: 'deleted' });
    expect(await wo.waitFor('voice-user-left', (d) => d.userId === O.id)).toBeTruthy();
    expect((await call('GET', `/servers/${s.id}`, undefined, O.token)).status).toBe(403);
    expect((await call('GET', `/rooms/${rid}`, undefined, O.token)).status).toBe(404);
    expect((await call('GET', '/servers', undefined, M1.token)).body.some((x: any) => x.id === s.id)).toBe(false);
    wo.ws.close();
  });
});

describe('screen share', () => {
  test('screen share: one sharer per channel, flag broadcast, cleared on leave', async () => {
    const s = await mk(O, [M1, M2, X]);
    const lobby = s.channels[3].id;
    const [wo, w1] = await Promise.all([O, M1].map((u) => connect(u.token, port)));
    wo.send('voice-join', { channelId: lobby }); await wo.waitFor('voice-joined');
    w1.send('voice-join', { channelId: lobby }); await w1.waitFor('voice-joined');
    wo.send('voice-screen', { sharing: true });
    expect(await w1.waitFor('voice-state-changed', (d) => d.userId === O.id && d.screen === true)).toMatchObject({ channelId: lobby, screen: true });
    w1.send('voice-screen', { sharing: true });
    expect((await w1.waitFor('error')).message).toMatch(/đang chia sẻ/);
    expect((await call('GET', `/servers/${s.id}`, undefined, M1.token)).body.voice[lobby].filter((v: any) => v.screen).map((v: any) => v.user.id)).toEqual([O.id]);
    wo.send('voice-leave', {});
    await w1.waitFor('voice-user-left', (d) => d.userId === O.id);
    w1.send('voice-screen', { sharing: true }); // free again once the sharer is gone
    expect(await w1.waitFor('voice-state-changed', (d) => d.userId === M1.id && d.screen === true)).toBeTruthy();
  });
});

describe('server text channels: live delivery without opening the channel', () => {
  test('fresh socket is in every text room; key-needed reaches it; PUT keys notifies the recipient', async () => {
    const s = await mk(O);
    const rid = s.channels[1].room_id as string;
    const ownerWs = await connect(O.token, port); // connected AFTER the server exists, never emitted join-room
    await call('PUT', `/rooms/${rid}/keys`, { keys: [{ user_id: O.id, version: 1, wrapped_key: 'k-o' }] }, O.token);
    const m1Ws = await connect(M1.token, port);
    await call('POST', '/servers/join', { invite_code: s.code }, M1.token);
    expect(await ownerWs.waitFor('room-key-needed')).toEqual({ roomId: rid, userId: M1.id });
    // a message from the newcomer reaches the owner although the owner never opened the channel
    await call('POST', `/messages/${rid}`, { content: 'v1.1.a.b', key_version: 1 }, M1.token);
    expect(await ownerWs.waitFor('new-message')).toBeTruthy();
    await call('PUT', `/rooms/${rid}/keys`, { keys: [{ user_id: M1.id, version: 1, wrapped_key: 'k-m1' }] }, O.token);
    expect(await m1Ws.waitFor('room-keys-updated')).toEqual({ roomId: rid, version: 1 });
  });

  test('leaving a server sends a single server-level removal, room-removed uses reason "server"', async () => {
    const s = await mk(O, [M2]);
    const w2 = await connect(M2.token, port);
    await call('POST', `/servers/${s.id}/leave`, undefined, M2.token);
    expect(await w2.waitFor('server-removed')).toEqual({ serverId: s.id, reason: 'left' });
    expect((await w2.waitFor('room-removed')).reason).toBe('server');
    expect(w2.has('room-removed', (d) => d.reason === 'kicked')).toBe(false);
  });
});
