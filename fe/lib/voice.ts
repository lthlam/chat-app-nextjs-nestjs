// Pure helpers for servers/voice (no DOM, no React) so they can be self-checked with bun.
export type Role = 'owner' | 'admin' | 'mod' | 'member';
const RANK: Record<Role, number> = { owner: 4, admin: 3, mod: 2, member: 1 };
export const rank = (r?: string | null) => RANK[r as Role] ?? 0;

export type Action = 'edit' | 'ban' | 'role' | 'kick' | 'voice-kick' | 'voice-move' | 'voice-mute' | 'delete' | 'invite';
const MIN: Record<Action, number> = { edit: 3, ban: 3, role: 3, invite: 3, kick: 2, 'voice-kick': 2, 'voice-move': 2, 'voice-mute': 2, delete: 4 };

/** Server-side rules mirrored for UI gating only (the server enforces). Server-wide actions (edit/invite/delete) ignore target. */
export function can(actor: string | null | undefined, action: Action, target?: string | null): boolean {
  if (rank(actor) < MIN[action]) return false;
  if (action === 'edit' || action === 'invite' || action === 'delete') return true;
  return rank(actor) > rank(target);
}

/** Roles `actor` may grant: strictly below own rank (never owner). */
export const grantable = (actor?: string | null): Role[] =>
  rank(actor) < MIN.role ? [] : (['admin', 'mod', 'member'] as Role[]).filter((r) => rank(r) < rank(actor));

export interface VadIn { level: number; threshold: number; allowed: boolean; prevSpeaking: boolean; lastAbove: number; now: number; hangMs?: number }
/** Decides whether we are "speaking" (and thus whether the mic track is open). Keeps the gate open for hangMs after last loud frame. */
export function vadDecision(i: VadIn): { speaking: boolean; lastAbove: number } {
  if (!i.allowed) return { speaking: false, lastAbove: i.lastAbove };
  const lastAbove = i.level >= i.threshold ? i.now : i.lastAbove;
  return { speaking: i.now - lastAbove <= (i.hangMs ?? 250) && lastAbove > 0, lastAbove };
}

/** RMS of byte time-domain samples (128 = silence), 0..1. */
export function rmsLevel(buf: ArrayLike<number>): number {
  let s = 0;
  for (let k = 0; k < buf.length; k++) { const v = (buf[k] - 128) / 128; s += v * v; }
  return buf.length ? Math.sqrt(s / buf.length) : 0;
}

/** Peer bookkeeping: which peers to open/close when the member set changes. */
export function diffPeers(have: Iterable<string>, want: Iterable<string>, me: string) {
  const h = new Set(have), w = new Set(want);
  w.delete(me);
  return { add: [...w].filter((x) => !h.has(x)), remove: [...h].filter((x) => !w.has(x)) };
}
