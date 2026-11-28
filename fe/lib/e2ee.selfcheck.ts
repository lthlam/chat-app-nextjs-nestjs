// Run: bun lib/e2ee.selfcheck.ts
import * as e from './e2ee';

const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ' + m); };
const fails = async (p: Promise<unknown>, m: string) => { try { await p; } catch { return ok(true, m); } throw new Error('FAIL: ' + m); };

const authA = await e.deriveAuthSecret('pw-a', 'A@x.com');
ok(authA === (await e.deriveAuthSecret('pw-a', ' a@x.com ')), 'authSecret deterministic + email normalised');
ok(authA !== (await e.deriveAuthSecret('pw-b', 'a@x.com')), 'authSecret depends on password');

const alice = await e.generateIdentity();
const bob = await e.generateIdentity();
const w = await e.wrapPrivateKey(alice.privateJwk, 'pw-a');
ok(JSON.stringify(await e.unwrapPrivateKey(w, 'pw-a')) === JSON.stringify(alice.privateJwk), 'private key wrap/unwrap');
await fails(e.unwrapPrivateKey(w, 'wrong'), 'wrong password cannot unwrap');

const aPriv = await e.importPrivate(alice.privateJwk);
const bPriv = await e.importPrivate(bob.privateJwk);
ok(aPriv.extractable === false, 'imported private key is non-extractable');
ok((await e.fingerprint(alice.publicJwk)).split(' ').length === 5 && (await e.fingerprint(alice.publicJwk)) !== (await e.fingerprint(bob.publicJwk)), 'fingerprint');

const room = 'room-1';
const k1 = await e.createRoomKey();
const wrapped = await e.wrapRoomKey(k1, aPriv, bob.publicJwk, room);
const k1b = await e.unwrapRoomKey(wrapped, bPriv, alice.publicJwk, room);
const m1 = await e.encryptMessage('hello', k1, 1);
ok(e.looksEncrypted(m1) && m1.startsWith('v1.1.'), 'message format');
ok((await e.decryptMessage(m1, k1b)) === 'hello', 'two users exchange room key, decrypt');
await fails(e.unwrapRoomKey(wrapped, bPriv, alice.publicJwk, 'other-room'), 'room key bound to room id');
const eve = await e.generateIdentity();
await fails(e.unwrapRoomKey(wrapped, await e.importPrivate(eve.privateJwk), alice.publicJwk, room), 'third party cannot unwrap');
await fails(e.decryptMessage(m1, await e.createRoomKey()), 'wrong key fails');
const p = e.parseMessage(m1);
await fails(e.decryptMessage(`v1.1.${p.iv}.${p.ct.slice(0, -6)}AAAA==`, k1), 'tampered ciphertext fails');

const k2 = await e.createRoomKey();
const m2 = await e.encryptMessage('after rotation', k2, 2);
const k2b = await e.unwrapRoomKey(await e.wrapRoomKey(k2, aPriv, bob.publicJwk, room), bPriv, alice.publicJwk, room);
const keys = new Map([[1, k1b], [2, k2b]]);
const read = (m: string) => e.decryptMessage(m, keys.get(e.parseMessage(m).version)!);
ok((await read(m1)) === 'hello' && (await read(m2)) === 'after rotation', 'rotation keeps old versions readable');
await fails(e.decryptMessage(m2, k1b), 'old key cannot read new version');
console.log('ALL OK');
