import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Channel, ServerDetail, ServerInfo, ServerMember, VoiceOccupant } from '@/lib/api';

export interface VoicePrefs {
  vadThreshold: number; // 0..1 RMS
  micId: string;
  speakerId: string;
  volumes: Record<string, number>; // local per-user volume 0..1
  shareAudio: boolean; // include system/tab audio when sharing the screen
}

interface ServerState extends VoicePrefs {
  servers: ServerInfo[];
  details: Record<string, { channels: Channel[]; members: ServerMember[] }>;
  voice: Record<string, VoiceOccupant[]>; // channelId -> occupants
  speaking: Record<string, boolean>;
  activeServerId: string | null;
  activeChannelId: string | null; // text channel shown in chat view
  voiceChannelId: string | null; // channel I am connected to
  muted: boolean;
  deafened: boolean;
  sharing: boolean; // I am sharing my screen
  screenStream: MediaStream | null; // someone else's screen I am watching
  screenFrom: string | null;

  setServers: (s: ServerInfo[]) => void;
  upsertServer: (s: Partial<ServerInfo> & { id: string }) => void;
  removeServer: (id: string) => void;
  setDetail: (d: ServerDetail) => void;
  upsertChannel: (c: Channel) => void;
  removeChannel: (serverId: string, channelId: string) => void;
  addMember: (serverId: string, m: ServerMember) => void;
  removeMember: (serverId: string, userId: string) => void;
  setRole: (serverId: string, userId: string, role: ServerMember['role']) => void;
  voiceJoin: (channelId: string, o: VoiceOccupant) => void;
  voiceLeave: (channelId: string, userId: string) => void;
  voiceState: (channelId: string, userId: string, p: Partial<VoiceOccupant>) => void;
  setSpeaking: (userId: string, v: boolean) => void;
  set: (p: Partial<ServerState>) => void;
}

const channelOf = (serverId: string) => (s: ServerState) => s.details[serverId];

export const useServerStore = create<ServerState>()(
  persist(
    (set) => ({
      vadThreshold: 0.02, micId: '', speakerId: '', volumes: {}, shareAudio: true,
      servers: [], details: {}, voice: {}, speaking: {},
      activeServerId: null, activeChannelId: null, voiceChannelId: null, muted: false, deafened: false, sharing: false, screenStream: null, screenFrom: null,

      setServers: (servers) => set({ servers }),
      upsertServer: (p) => set((s) => ({
        servers: s.servers.some((x) => x.id === p.id) ? s.servers.map((x) => (x.id === p.id ? { ...x, ...p } : x)) : [...s.servers, p as ServerInfo],
      })),
      removeServer: (id) => set((s) => {
        const { [id]: gone, ...details } = s.details;
        const ids = new Set((gone?.channels ?? []).map((c) => c.id));
        return {
          servers: s.servers.filter((x) => x.id !== id), details,
          voice: Object.fromEntries(Object.entries(s.voice).filter(([k]) => !ids.has(k))),
          activeServerId: s.activeServerId === id ? null : s.activeServerId,
          activeChannelId: s.activeChannelId && ids.has(s.activeChannelId) ? null : s.activeChannelId,
        };
      }),
      setDetail: (d) => set((s) => ({
        details: { ...s.details, [d.server.id]: { channels: d.channels, members: d.members } },
        voice: { ...Object.fromEntries(Object.entries(s.voice).filter(([k]) => !d.channels.some((c) => c.id === k))), ...d.voice },
        servers: s.servers.map((x) => (x.id === d.server.id ? { ...x, ...d.server } : x)),
      })),
      upsertChannel: (c) => set((s) => {
        const d = channelOf(c.server_id)(s) ?? { channels: [], members: [] };
        const channels = d.channels.some((x) => x.id === c.id) ? d.channels.map((x) => (x.id === c.id ? c : x)) : [...d.channels, c];
        return { details: { ...s.details, [c.server_id]: { ...d, channels } } };
      }),
      removeChannel: (serverId, channelId) => set((s) => {
        const d = s.details[serverId];
        if (!d) return s;
        const voice = { ...s.voice }; delete voice[channelId];
        return {
          details: { ...s.details, [serverId]: { ...d, channels: d.channels.filter((c) => c.id !== channelId).map((c) => (c.parent_id === channelId ? { ...c, parent_id: null } : c)) } },
          voice,
          activeChannelId: s.activeChannelId === channelId ? null : s.activeChannelId,
        };
      }),
      addMember: (serverId, m) => set((s) => {
        const d = s.details[serverId];
        if (!d || d.members.some((x) => x.user.id === m.user.id)) return s;
        return { details: { ...s.details, [serverId]: { ...d, members: [...d.members, m] } } };
      }),
      removeMember: (serverId, userId) => set((s) => {
        const d = s.details[serverId];
        return d ? { details: { ...s.details, [serverId]: { ...d, members: d.members.filter((m) => m.user.id !== userId) } } } : s;
      }),
      setRole: (serverId, userId, role) => set((s) => {
        const d = s.details[serverId];
        return d ? { details: { ...s.details, [serverId]: { ...d, members: d.members.map((m) => (m.user.id === userId ? { ...m, role } : m)) } } } : s;
      }),
      voiceJoin: (channelId, o) => set((s) => ({
        voice: { ...s.voice, [channelId]: [...(s.voice[channelId] ?? []).filter((x) => x.user.id !== o.user.id), o] },
      })),
      voiceLeave: (channelId, userId) => set((s) => ({
        voice: { ...s.voice, [channelId]: (s.voice[channelId] ?? []).filter((x) => x.user.id !== userId) },
        speaking: { ...s.speaking, [userId]: false },
      })),
      voiceState: (channelId, userId, p) => set((s) => ({
        voice: { ...s.voice, [channelId]: (s.voice[channelId] ?? []).map((x) => (x.user.id === userId ? { ...x, ...p } : x)) },
      })),
      setSpeaking: (userId, v) => set((s) => (!!s.speaking[userId] === v ? s : { speaking: { ...s.speaking, [userId]: v } })),
      set: (p) => set(p),
    }),
    {
      name: 'voice-prefs',
      partialize: (s) => ({ vadThreshold: s.vadThreshold, micId: s.micId, speakerId: s.speakerId, volumes: s.volumes, shareAudio: s.shareAudio }),
    },
  ),
);
