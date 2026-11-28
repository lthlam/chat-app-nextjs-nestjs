import { useEffect } from 'react';
import { getSocket } from '@/lib/socket';
import { serversApi, type Channel } from '@/lib/api';
import { shareKeyWith, rotateAfterRemoval } from '@/lib/chatCrypto';
import { useServerStore } from '@/store/serverStore';
import { useUiStore } from '@/store/uiStore';

/** Wrap the current room key for members that still lack it (any key holder may do this; the PUT is idempotent). */
async function serveKeys(roomId: string) {
  try {
    for (const p of await serversApi.pendingKeys(roomId)) await shareKeyWith(roomId, String(p.user_id)).catch(() => {});
  } catch { /* not a member yet / no key held */ }
}

export async function loadServers() {
  const st = useServerStore.getState();
  const list = await serversApi.list();
  st.setServers(list);
  await Promise.all(list.map(async (s) => {
    const d = await serversApi.get(s.id);
    useServerStore.getState().setDetail(d);
    d.channels.filter((c) => c.type === 'text' && c.room_id).forEach((c) => serveKeys(c.room_id!));
  }));
}

/** Mount once. Keeps servers/channels/voice occupancy live from WS events and runs the E2EE key flow for text channels. */
export function useServerSocket(userId?: string) {
  useEffect(() => {
    if (!userId) return;
    const socket = getSocket();
    const S = () => useServerStore.getState();
    const toast = useUiStore.getState().showToast;
    const refresh = () => loadServers().catch((e) => console.error('[servers] load failed', e));
    const detail = (id: string) => serversApi.get(id).then((d) => S().setDetail(d)).catch(() => {});

    const on: Record<string, (d: any) => void> = {
      connect: refresh,
      'server-updated': ({ server }) => S().upsertServer(server),
      'channel-created': (p) => { const c: Channel = p.channel ?? p; S().upsertChannel(c); if (c.type === 'text' && c.room_id) serveKeys(c.room_id); },
      'channel-updated': (p) => S().upsertChannel(p.channel ?? p),
      'channel-deleted': (p) => S().removeChannel(p.serverId, p.channelId),
      'member-joined': (p) => { if (S().details[p.serverId]) S().addMember(p.serverId, { user: p.user, role: p.role }); else detail(p.serverId); },
      'member-left': (p) => S().removeMember(p.serverId, p.userId),
      'member-role-changed': (p) => S().setRole(p.serverId, p.userId, p.role),
      'server-removed': (p) => {
        S().removeServer(p.serverId);
        toast(p.reason === 'banned' ? 'Bạn đã bị cấm khỏi máy chủ.' : p.reason === 'kicked' ? 'Bạn đã bị đuổi khỏi máy chủ.' : p.reason === 'left' ? 'Bạn đã rời máy chủ.' : 'Máy chủ không còn khả dụng.', p.reason === 'left' ? 'success' : 'info');
      },
      'voice-user-joined': (p) => S().voiceJoin(p.channelId, { user: p.user, muted: !!p.muted, deafened: !!p.deafened, server_muted: !!p.server_muted, screen: !!p.screen }),
      'voice-user-left': (p) => S().voiceLeave(p.channelId, p.userId),
      'voice-state-changed': (p) => S().voiceState(p.channelId, p.userId, { muted: !!p.muted, deafened: !!p.deafened, server_muted: !!p.server_muted, screen: !!p.screen }),
      'room-key-needed': (p) => { if (String(p.userId) !== userId) shareKeyWith(String(p.roomId), String(p.userId)).catch(() => {}); },
      // Server owner rotates the key of a text-channel room after someone is removed (DM rooms are handled in GlobalSocketHandler).
      'room-member-removed': (p) => {
        const sid = Object.entries(S().details).find(([, d]) => d.channels.some((c) => c.room_id === String(p.roomId)))?.[0];
        const srv = S().servers.find((s) => s.id === sid);
        if (srv && srv.owner_id === userId && String(p.userId) !== userId) rotateAfterRemoval(String(p.roomId), String(p.userId)).catch(() => {});
      },
    };
    Object.entries(on).forEach(([e, h]) => socket.on(e, h));
    if (socket.connected) refresh();
    return () => Object.entries(on).forEach(([e, h]) => socket.off(e, h));
  }, [userId]);
}
