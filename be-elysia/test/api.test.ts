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
const connect = (token: string, port: number) => new Promise<{ ws: WebSocket; frames: Frame[]; send: (e: string, d: any) => void; waitFor: (e: string, pred?: (d: any) => boolean) => Promise<any> }>((resolve, reject) => {
  const ws = new WebSocket(`ws://localhost:${port}/ws?token=${token}`);
  const frames: Frame[] = [];
  const waiters: (() => void)[] = [];
  ws.onmessage = (m) => { frames.push(JSON.parse(String(m.data))); waiters.forEach((w) => w()); };
  ws.onerror = reject;
  const waitFor = (e: string, pred: (d: any) => boolean = () => true) => new Promise<any>((res, rej) => {
    const check = () => { const f = frames.find((x) => x.e === e && pred(x.d)); if (f) { res(f.d); return true; } return false; };
    if (check()) return;
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${e}; got ${frames.map((f) => f.e)}`)), 4000);
    waiters.push(() => { if (check()) clearTimeout(t); });
  });
  ws.onopen = () => resolve({ ws, frames, send: (e, d) => ws.send(JSON.stringify({ e, d })), waitFor });
});

const keys = { public_key: '{"kty":"EC"}', wrapped_private_key: 'wpk', key_salt: 'salt', key_iv: 'iv' };
const reg = async (name: string) => {
  const r = await call('POST', '/auth/register', { username: name + sfx, email: `${name}${sfx}@Test.com`, password: 'secret-auth-secret', ...keys });
  expect(r.status).toBe(200);
  return { token: r.body.access_token as string, id: r.body.user.id as string };
};

let A: { token: string; id: string }, B: typeof A, C: typeof A, D: typeof A;
let port: number;
let server: ReturnType<typeof app.listen>;
beforeAll(async () => { server = app.listen(0); port = server.server!.port!; });
afterAll(() => { server.stop(); });

describe('auth', () => {
  test('register + login return wrapped key material on user and top level; email case-insensitive', async () => {
    A = await reg('alice'); B = await reg('bob'); C = await reg('carol'); D = await reg('dave');
    const r = await call('POST', '/auth/login', { email: `  ALICE${sfx}@test.com`.trim(), password: 'secret-auth-secret' });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ id: A.id, wrapped_private_key: 'wpk', key_salt: 'salt', key_iv: 'iv', public_key: keys.public_key });
    expect(r.body.wrapped_private_key).toBe('wpk');
    expect(r.body.user.password).toBeUndefined();
    expect((await call('POST', '/auth/login', { email: `alice${sfx}@test.com`, password: 'wrong-wrong' })).status).toBe(401);
    expect((await call('POST', '/auth/register', { username: 'x' + sfx, email: `alice${sfx}@test.com`, password: 'secret-auth-secret' })).status).toBe(409);
    expect((await call('GET', '/rooms')).status).toBe(401);
  });
  test('public key endpoint and user objects expose public_key but not wrapped key', async () => {
    const r = await call('GET', `/users/${A.id}/public-key`, undefined, B.token);
    expect(r.body).toEqual({ user_id: A.id, public_key: keys.public_key });
    const u = await call('GET', `/users/${A.id}`, undefined, B.token);
    expect(u.body.public_key).toBe(keys.public_key);
    expect(u.body.wrapped_private_key).toBeUndefined();
    expect(u.body.password).toBeUndefined();
  });
});

let dm: string;
describe('rooms + keys', () => {
  test('create DM WITHOUT keys, then creator uploads v1 keys for everyone via PUT', async () => {
    const r = await call('POST', '/rooms', { members: [B.id] }, A.token);
    expect(r.status).toBe(200);
    dm = r.body.id;
    expect(r.body.is_group_chat).toBe(false);
    expect(r.body.key_version).toBe(1);
    expect(r.body.members.map((m: any) => m.id).sort()).toEqual([A.id, B.id].sort());
    expect(r.body.owner.id).toBe(A.id);
    const put = await call('PUT', `/rooms/${dm}/keys`, { keys: [{ user_id: A.id, version: 1, wrapped_key: 'iv.ctA' }, { user_id: B.id, version: 1, wrapped_key: 'iv.ctB' }] }, A.token);
    expect(put.body).toEqual({ success: true });
    const mine = await call('GET', `/rooms/${dm}/keys`, undefined, B.token);
    expect(mine.body).toEqual([{ version: 1, wrapped_key: 'iv.ctB', wrapper_id: A.id }]);
    expect((await call('GET', `/rooms/${dm}/keys`, undefined, C.token)).status).toBe(403);
    // target must be a member
    expect((await call('PUT', `/rooms/${dm}/keys`, { keys: [{ user_id: C.id, version: 1, wrapped_key: 'x' }] }, A.token)).status).toBe(400);
  });
  test('create DM WITH keys (must cover exactly members)', async () => {
    const bad = await call('POST', '/rooms', { members: [C.id], keys: [{ user_id: A.id, wrapped_key: 'k' }] }, A.token);
    expect(bad.status).toBe(400);
    const ok = await call('POST', '/rooms', { members: [C.id], keys: [{ user_id: A.id, wrapped_key: 'ka' }, { user_id: C.id, wrapped_key: 'kc' }] }, A.token);
    expect(ok.status).toBe(200);
    expect((await call('GET', `/rooms/${ok.body.id}/keys`, undefined, C.token)).body[0].wrapped_key).toBe('kc');
  });
  test('GET /rooms lists nested owner/members/last_message shape', async () => {
    const r = await call('GET', '/rooms', undefined, B.token);
    const room = r.body.find((x: any) => x.id === dm);
    expect(room).toMatchObject({ members_count: 2, last_message: null, cleared_at: null });
    expect(room.members[0].password).toBeUndefined();
  });
});

describe('ws messaging', () => {
  test('encrypted message over WS arrives as new-message on the other socket, content untouched', async () => {
    const a = await connect(A.token, port), b = await connect(B.token, port);
    await a.waitFor('connected'); await b.waitFor('connected');
    a.send('join-room', { roomId: dm }); b.send('join-room', { roomId: dm });
    await Bun.sleep(200);
    const blob = 'v1.1.aXY=.Y3Q=';
    // a URL-looking blob must NOT be type-inferred as image
    a.send('send-message', { roomId: dm, content: blob, key_version: 1, type: 'text' });
    const got = await b.waitFor('new-message');
    expect(got).toMatchObject({ content: blob, encrypted: true, type: 'text', sender: { id: A.id }, room: { id: dm } });
    expect(got.sender.password).toBeUndefined();
    await a.waitFor('new-message');

    // stale key version is refused with an error frame
    a.send('send-message', { roomId: dm, content: 'v1.9.x.y', key_version: 9 });
    expect((await a.waitFor('error')).message).toMatch(/Khóa phòng/);

    // typing
    a.send('typing', { roomId: dm, username: 'alice' });
    expect(await b.waitFor('user-typing')).toMatchObject({ userId: A.id });

    // history over REST
    const h = await call('GET', `/messages/${dm}`, undefined, B.token);
    expect(h.body.data).toHaveLength(1);
    expect(h.body.data[0]).toMatchObject({ content: blob, encrypted: true });
    expect(h.body.pagination.olderCursor).toBe(got.id);

    // seen -> messages-seen to the room
    const seen = await call('POST', `/messages/${dm}/read`, undefined, B.token);
    expect(seen.body.updatedMessages).toHaveLength(1);
    expect((await a.waitFor('messages-seen')).user.id).toBe(B.id);

    // reactions toggle
    const r1 = await call('POST', `/messages/${got.id}/reactions`, { emoji: '👍' }, B.token);
    expect(r1.body.reactions).toHaveLength(1);
    expect(r1.body.reactions[0]).toMatchObject({ emoji: '👍', user: { id: B.id } });
    expect((await a.waitFor('reaction-updated')).reactions).toHaveLength(1);
    const r2 = await call('POST', `/messages/${got.id}/reactions`, { emoji: '👍' }, B.token);
    expect(r2.body.reactions).toHaveLength(0);

    // pin / edit / delete
    expect((await call('POST', `/messages/${got.id}/pin`, undefined, B.token)).body.is_pinned).toBe(true);
    expect((await call('GET', `/messages/${dm}/pinned`, undefined, B.token)).body).toHaveLength(1);
    expect((await call('PUT', `/messages/${got.id}`, { content: 'x' }, B.token)).status).toBe(403);
    const del = await call('DELETE', `/messages/${got.id}`, undefined, A.token);
    expect(del.body).toMatchObject({ encrypted: false, content: 'Tin nhắn này đã bị xoá', is_pinned: false });

    // search endpoints are gone
    expect((await call('GET', `/messages/${dm}/search?q=x`, undefined, A.token)).body).toEqual([]);

    // presence: b drops -> a sees offline
    b.ws.close();
    expect(await a.waitFor('user-status-changed', (d) => d.status === 'offline')).toMatchObject({ userId: B.id });
    expect((await call('GET', `/users/${B.id}`, undefined, A.token)).body.status).toBe('offline');
    a.ws.close();
  });
  test('presence: online broadcast on connect; bad token closes 4401', async () => {
    const a = await connect(A.token, port);
    await a.waitFor('connected');
    expect((await call('GET', `/users/${A.id}`, undefined, B.token)).body.status).toBe('online');
    a.ws.close();
    const code = await new Promise<number>((res) => {
      const ws = new WebSocket(`ws://localhost:${port}/ws?token=nope`);
      ws.onclose = (e) => res(e.code);
    });
    expect(code).toBe(4401);
  });
});

describe('blocking', () => {
  test('blocked DM cannot send; unblock restores', async () => {
    expect((await call('POST', `/users/${A.id}/block`, undefined, B.token)).status).toBe(200);
    expect((await call('GET', '/users/blocked/list', undefined, B.token)).body.map((u: any) => u.id)).toEqual([A.id]);
    const s1 = await call('POST', `/messages/${dm}`, { content: 'hi' }, A.token);
    expect(s1.status).toBe(403);
    expect(s1.body.statusCode).toBe(403);
    expect((await call('POST', `/messages/${dm}`, { content: 'hi' }, B.token)).status).toBe(403);
    expect((await call('DELETE', `/users/${A.id}/block`, undefined, B.token)).body).toEqual({ message: 'Đã bỏ chặn người dùng' });
    expect((await call('POST', `/messages/${dm}`, { content: 'plain legacy' }, A.token)).status).toBe(200);
  });
});

describe('group key rotation', () => {
  test('rotate must cover exactly current members; add-member key upload', async () => {
    const g = await call('POST', '/rooms', { name: 'g', members: [B.id, C.id] }, A.token);
    const id = g.body.id;
    expect(g.body.is_group_chat).toBe(true);
    const all = (ids: string[]) => ids.map((u) => ({ user_id: u, version: 1, wrapped_key: 'k' + u.slice(0, 4) }));
    await call('PUT', `/rooms/${id}/keys`, { keys: all([A.id, B.id, C.id]) }, A.token);

    // add member D: not in keys yet, owner uploads current key for D
    expect((await call('POST', `/rooms/${id}/members`, { user_id: D.id }, A.token)).status).toBe(200);
    expect((await call('GET', `/rooms/${id}/keys`, undefined, D.token)).body).toEqual([]);
    expect((await call('PUT', `/rooms/${id}/keys`, { keys: all([D.id]) }, A.token)).status).toBe(200);
    expect((await call('GET', `/rooms/${id}/keys`, undefined, D.token)).body).toHaveLength(1);
    // outsider cannot upload
    const outsider = await reg('eve' + Math.random().toString(36).slice(2, 5));
    expect((await call('PUT', `/rooms/${id}/keys`, { keys: all([A.id]) }, outsider.token)).status).toBe(403);

    // kick C, then rotate
    const owner = await connect(A.token, port), dWs = await connect(D.token, port);
    await owner.waitFor('connected'); await dWs.waitFor('connected');
    owner.send('join-room', { roomId: id }); dWs.send('join-room', { roomId: id });
    await Bun.sleep(200);
    expect((await call('DELETE', `/rooms/${id}/members/${C.id}`, undefined, B.token)).status).toBe(403);
    expect((await call('DELETE', `/rooms/${id}/members/${C.id}`, undefined, A.token)).status).toBe(200);
    const rot = (ids: string[]) => call('POST', `/rooms/${id}/rotate-key`, { keys: ids.map((u) => ({ user_id: u, wrapped_key: 'n' + u.slice(0, 4) })) }, A.token);
    expect((await rot([A.id, B.id, C.id, D.id])).status).toBe(400); // includes kicked member
    expect((await rot([A.id, B.id])).status).toBe(400); // misses D
    expect((await rot([A.id, B.id, B.id, D.id])).status).toBe(400); // duplicate
    expect((await call('POST', `/rooms/${id}/rotate-key`, { keys: [] }, B.token)).status).toBe(403); // not owner
    const ok = await rot([A.id, B.id, D.id]);
    expect(ok.body).toEqual({ version: 2 });
    expect(await dWs.waitFor('room-key-rotated')).toEqual({ roomId: id, version: 2 });
    expect((await call('GET', `/rooms/${id}/keys`, undefined, D.token)).body.map((k: any) => k.version)).toEqual([1, 2]);
    // old key version no longer accepted for sending
    const stale = await call('POST', `/messages/${id}`, { content: 'v1.1.a.b', key_version: 1 }, A.token);
    expect(stale.status).toBe(409);
    expect((await call('POST', `/messages/${id}`, { content: 'v1.2.a.b', key_version: 2 }, A.token)).body.encrypted).toBe(true);
    owner.ws.close(); dWs.ws.close();
  });
});

describe('nullable fields (frontend sends null)', () => {
  test('POST /rooms accepts name:null; PUT /rooms/:id accepts name + avatar_url:null; PUT /users/:id accepts avatar_url:null', async () => {
    const r = await call('POST', '/rooms', { name: null, members: [C.id] }, A.token);
    expect(r.status).toBe(200);
    expect(r.body.name).toBeNull();
    const u = await call('PUT', `/rooms/${r.body.id}`, { name: 'Đổi tên', avatar_url: null }, A.token);
    expect(u.status).toBe(200);
    expect(u.body.name).toBe('Đổi tên');
    expect(u.body.avatar_url).toBeNull();
    expect((await call('PUT', `/users/${A.id}`, { avatar_url: null }, A.token)).status).toBe(200);
  });
});
