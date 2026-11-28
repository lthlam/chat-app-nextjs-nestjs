import { and, eq } from 'drizzle-orm';
import { db, forbidden, notFound } from './core';
import { serverMembers } from './schema';

// The one place rank/permission rules live. Every server REST handler and voice mod action calls authorize().
export type Role = 'owner' | 'admin' | 'mod' | 'member';
export const RANK: Record<Role, number> = { owner: 4, admin: 3, mod: 2, member: 1 };
const MIN = { edit: 3, channel: 3, ban: 3, role: 3, invite: 3, kick: 2, voice: 2, owner: 4 };
export type Action = keyof typeof MIN;

export const memberOf = (serverId: string, userId: string) =>
  db.query.serverMembers.findFirst({ where: and(eq(serverMembers.server_id, serverId), eq(serverMembers.user_id, userId)) });

// actor must be a member with rank >= the action's minimum; if a target is given, actor must outrank it
// (self only for voice actions); `grant` (new role) must be strictly below the actor's rank.
// Only `ban` may target a non-member (banning someone who already left); other targets must be members.
export async function authorize(serverId: string, actorId: string, action: Action, targetId?: string, grant?: Role) {
  const actor = await memberOf(serverId, actorId);
  if (!actor) throw forbidden('Bạn không phải thành viên của máy chủ này');
  if (RANK[actor.role] < MIN[action]) throw forbidden('Bạn không đủ quyền thực hiện thao tác này');
  if (targetId) {
    const target = await memberOf(serverId, targetId);
    if (!target && action !== 'ban') throw notFound('Target is not a member of this server');
    if (targetId === actorId ? action !== 'voice' : RANK[actor.role] <= (target ? RANK[target.role] : 0))
      throw forbidden('Người này có vai trò cao hơn bạn');
  }
  if (grant && RANK[grant] >= RANK[actor.role]) throw forbidden('Không thể cấp vai trò bằng hoặc cao hơn vai trò của bạn');
  return actor;
}
