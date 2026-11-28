// Run: bun lib/voice.selfcheck.ts
import { can, grantable, rank, vadDecision, rmsLevel, diffPeers } from './voice';

const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ' + m); };

ok(rank('owner') > rank('admin') && rank('admin') > rank('mod') && rank('mod') > rank('member') && rank('x') === 0, 'rank order');
ok(can('mod', 'voice-kick', 'member') && !can('mod', 'voice-kick', 'mod') && !can('member', 'voice-kick', 'member'), 'mod+ can voice-kick lower ranks only');
ok(can('admin', 'ban', 'mod') && !can('admin', 'ban', 'admin') && !can('mod', 'ban', 'member'), 'ban needs admin and strictly higher rank');
ok(can('admin', 'edit') && !can('mod', 'edit') && can('owner', 'delete') && !can('admin', 'delete'), 'server-wide actions');
ok(JSON.stringify(grantable('admin')) === '["mod","member"]' && grantable('owner').join() === 'admin,mod,member' && grantable('mod').length === 0, 'grantable roles below own rank');

const base = { threshold: 0.05, allowed: true, prevSpeaking: false, lastAbove: 0, hangMs: 250 };
let r = vadDecision({ ...base, level: 0.01, now: 1000 });
ok(!r.speaking, 'below threshold = silent');
r = vadDecision({ ...base, level: 0.2, now: 1000 });
ok(r.speaking && r.lastAbove === 1000, 'above threshold = speaking');
ok(vadDecision({ ...base, level: 0.0, now: 1200, lastAbove: 1000 }).speaking, 'hangover keeps gate open');
ok(!vadDecision({ ...base, level: 0.0, now: 1300, lastAbove: 1000 }).speaking, 'gate closes after hangover');
ok(!vadDecision({ ...base, level: 0.9, now: 1000, allowed: false }).speaking, 'muted never speaks');

ok(rmsLevel([128, 128, 128]) === 0 && rmsLevel([255, 1, 255, 1]) > 0.9, 'rms level');

const d = diffPeers(['a', 'b'], ['b', 'c', 'me'], 'me');
ok(d.add.join() === 'c' && d.remove.join() === 'a', 'diffPeers adds newcomers, removes leavers, ignores self');
console.log('ALL OK');
