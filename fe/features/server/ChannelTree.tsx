'use client';
import { useEffect, useState } from 'react';
import { Hash, Volume2, Settings, Mic, MicOff, Headphones, VolumeX, PhoneOff, Plus, ScreenShare, ScreenShareOff, MonitorUp } from 'lucide-react';
import { serversApi, type Channel, type ServerRole, type VoiceOccupant } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useChatStore } from '@/store/chatStore';
import { useAuthStore } from '@/store/authStore';
import { useServerStore } from '@/store/serverStore';
import { useUiStore } from '@/store/uiStore';
import { can, grantable } from '@/lib/voice';
import { Avatar } from '@/components/ui/Avatar';
import { useVoice } from './VoiceContext';
import { ServerSettingsModal } from './ServerSettingsModal';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Badge } from '@astryxdesign/core/Badge';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Modal } from './Modal';

const roleVariant = { owner: 'warning', admin: 'error', mod: 'info', member: 'neutral' } as const;
const ROLE_ORDER = ['owner', 'admin', 'mod', 'member'] as const;
const rowCls = 'flex items-center gap-2 rounded-lg px-2 py-1 text-sm text-secondary transition hover:bg-muted hover:text-primary';
const iconBtn = (on?: boolean) => `rounded-lg p-2 transition ${on ? 'bg-error-muted text-error' : 'text-secondary hover:bg-muted hover:text-primary'}`;

type Target = { x: number; y: number; userId: string; channelId?: string };

function MemberMenu({ t, serverId, onClose }: { t: Target; serverId: string; onClose: () => void }) {
  const me = useAuthStore((s) => s.user?.id);
  const d = useServerStore((s) => s.details[serverId]);
  const volumes = useServerStore((s) => s.volumes);
  const occ = useServerStore((s) => (t.channelId ? s.voice[t.channelId]?.find((o) => o.user.id === t.userId) : undefined));
  const set = useServerStore((s) => s.set);
  const toast = useUiStore((s) => s.showToast);
  const confirm = useUiStore((s) => s.requestConfirm);
  const myRole = d?.members.find((m) => m.user.id === me)?.role;
  const target = d?.members.find((m) => m.user.id === t.userId);
  const self = t.userId === me;
  const run = (f: () => Promise<unknown>) => f().catch((e) => toast(e.message || 'Thất bại', 'error')).finally(onClose);
  const emit = (e: string, p: object) => { getSocket().emit(e, { userId: t.userId, ...p }); onClose(); };
  const item = 'block w-full px-3 py-1.5 text-left text-sm text-primary hover:bg-muted';
  const voiceChans = (d?.channels ?? []).filter((c) => c.type === 'voice' && c.id !== t.channelId);
  const ok = (a: Parameters<typeof can>[1]) => !self && can(myRole, a, target?.role);

  return (
    <div className="fixed inset-0 z-[90]" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div style={{ left: Math.min(t.x, window.innerWidth - 220), top: Math.min(t.y, window.innerHeight - 320) }} onClick={(e) => e.stopPropagation()}
        role="menu" className="fixed w-56 overflow-hidden rounded-lg border border-border bg-card py-1 text-primary shadow-xl">
        <div className="px-3 py-1 text-xs font-bold text-secondary">{target?.user.username ?? 'Thành viên'}</div>
        {occ && !self && (
          <label className="block px-3 py-1 text-xs text-secondary">Âm lượng
            <input type="range" min={0} max={1} step={0.05} value={volumes[t.userId] ?? 1} className="w-full accent-[var(--color-accent)]"
              onChange={(e) => set({ volumes: { ...volumes, [t.userId]: +e.target.value } })} />
          </label>
        )}
        {occ && ok('voice-mute') && <button className={item} onClick={() => emit('voice-server-mute', { muted: !occ.server_muted })}>{occ.server_muted ? 'Bỏ tắt tiếng (máy chủ)' : 'Tắt tiếng (máy chủ)'}</button>}
        {occ && ok('voice-kick') && <button className={item} onClick={() => emit('voice-kick', {})}>Đuổi khỏi kênh thoại</button>}
        {occ && ok('voice-move') && voiceChans.length > 0 && (
          <div className="border-t border-border">
            <div className="px-3 pt-1 text-xs text-secondary">Chuyển tới</div>
            {voiceChans.map((c) => <button key={c.id} className={item} onClick={() => emit('voice-move', { channelId: c.id })}>🔊 {c.name}</button>)}
          </div>
        )}
        {!self && target && grantable(myRole).length > 0 && can(myRole, 'role', target.role) && (
          <div className="border-t border-border">
            <div className="px-3 pt-1 text-xs text-secondary">Vai trò: {target.role}</div>
            {grantable(myRole).filter((r) => r !== target.role).map((r) => <button key={r} className={item} onClick={() => run(() => serversApi.setRole(serverId, t.userId, r as ServerRole))}>Đặt {r}</button>)}
          </div>
        )}
        {ok('kick') && <button className={`${item} text-error`} onClick={() => run(async () => (await confirm({ message: 'Đuổi thành viên khỏi máy chủ?' })) && serversApi.kick(serverId, t.userId))}>Đuổi khỏi máy chủ</button>}
        {ok('ban') && <button className={`${item} text-error`} onClick={() => run(async () => (await confirm({ message: 'Cấm thành viên này?' })) && serversApi.ban(serverId, t.userId))}>Cấm</button>}
      </div>
    </div>
  );
}

function Occupant({ o, onMenu }: { o: VoiceOccupant; onMenu: (e: React.MouseEvent) => void }) {
  const speaking = useServerStore((s) => !!s.speaking[o.user.id]);
  return (
    <div onContextMenu={onMenu} className={`ml-6 ${rowCls}`}>
      <span className={`rounded-full ring-2 transition ${speaking ? 'ring-success' : 'ring-transparent'}`}><Avatar src={o.user.avatar_url} name={o.user.username} size="xs" /></span>
      <span className="min-w-0 flex-1 truncate">{o.user.username}</span>
      {o.server_muted ? <MicOff className="h-3.5 w-3.5 text-error" /> : o.muted && <MicOff className="h-3.5 w-3.5 text-secondary" />}
      {o.deafened && <VolumeX className="h-3.5 w-3.5 text-secondary" />}
      {o.screen && <span title="Đang chia sẻ màn hình"><MonitorUp className="h-3.5 w-3.5 text-success" /></span>}
    </div>
  );
}

function VoiceBar() {
  const st = useServerStore();
  const { leave, startShare, stopShare } = useVoice();
  const [open, setOpen] = useState(false);
  const [devs, setDevs] = useState<MediaDeviceInfo[]>([]);
  const chan = Object.values(st.details).flatMap((d) => d.channels).find((c) => c.id === st.voiceChannelId);
  useEffect(() => { if (open) navigator.mediaDevices.enumerateDevices().then(setDevs).catch(() => {}); }, [open]);
  if (!chan) return null;
  const btn = iconBtn;
  const sel = (kind: MediaDeviceKind, key: 'micId' | 'speakerId') => (
    <select value={st[key]} onChange={(e) => st.set({ [key]: e.target.value })} className="mt-0.5 w-full rounded-md border border-border bg-card px-2 py-1 text-xs text-primary">
      <option value="">Mặc định</option>
      {devs.filter((d) => d.kind === kind).map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>)}
    </select>
  );
  return (
    <div className="shrink-0 border-t border-border bg-card p-2">
      <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-success"><Volume2 className="h-3.5 w-3.5" /><span className="truncate">Đã kết nối: {chan.name}</span></div>
      <div className="flex items-center gap-1">
        <button title="Tắt mic" className={btn(st.muted)} onClick={() => st.set({ muted: !st.muted })}>{st.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
        <button title="Tắt loa" className={btn(st.deafened)} onClick={() => st.set(st.deafened ? { deafened: false, muted: false } : { deafened: true, muted: true })}>{st.deafened ? <VolumeX className="h-5 w-5" /> : <Headphones className="h-5 w-5" />}</button>
        <button title={st.sharing ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'} className={`rounded-lg p-2 transition ${st.sharing ? 'bg-muted text-success' : 'text-secondary hover:bg-muted hover:text-primary'}`} onClick={st.sharing ? stopShare : startShare}>{st.sharing ? <ScreenShareOff className="h-5 w-5" /> : <ScreenShare className="h-5 w-5" />}</button>
        <button title="Cài đặt âm thanh" className={btn(false)} onClick={() => setOpen(!open)}><Settings className="h-5 w-5" /></button>
        <button title="Ngắt kết nối" className="ml-auto rounded-lg p-2 text-error transition hover:bg-error-muted" onClick={leave}><PhoneOff className="h-5 w-5" /></button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 text-xs text-secondary">
          <label className="block">Micro{sel('audioinput', 'micId')}<span className="text-[10px] text-secondary">Áp dụng ở lần kết nối tiếp theo</span></label>
          <label className="block">Loa{sel('audiooutput', 'speakerId')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-[var(--color-accent)]" checked={st.shareAudio} onChange={(e) => st.set({ shareAudio: e.target.checked })} />Kèm âm thanh khi chia sẻ màn hình</label>
          <label className="block">Ngưỡng phát hiện giọng nói ({Math.round(st.vadThreshold * 100)}%)
            <input type="range" min={0} max={0.2} step={0.005} value={st.vadThreshold} onChange={(e) => st.set({ vadThreshold: +e.target.value })} className="w-full accent-[var(--color-accent)]" />
          </label>
        </div>
      )}
    </div>
  );
}

export function ChannelTree() {
  const serverId = useServerStore((s) => s.activeServerId)!;
  const server = useServerStore((s) => s.servers.find((x) => x.id === serverId));
  const d = useServerStore((s) => s.details[serverId]);
  const voice = useServerStore((s) => s.voice);
  const activeChannelId = useServerStore((s) => s.activeChannelId);
  const voiceChannelId = useServerStore((s) => s.voiceChannelId);
  const set = useServerStore((s) => s.set);
  const setCurrentRoomId = useChatStore((s) => s.setCurrentRoomId);
  const me = useAuthStore((s) => s.user?.id);
  const toast = useUiStore((s) => s.showToast);
  const { join } = useVoice();
  const [menu, setMenu] = useState<Target | null>(null);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState<{ type: 'text' | 'voice' | 'category'; parent?: string } | null>(null);
  const [name, setName] = useState('');
  const myRole = d?.members.find((m) => m.user.id === me)?.role ?? server?.my_role;
  const channels = d?.channels ?? [];
  const sorted = (l: Channel[]) => [...l].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const cats = sorted(channels.filter((c) => c.type === 'category'));
  const children = (pid: string | null) => sorted(channels.filter((c) => c.type !== 'category' && (c.parent_id ?? null) === pid && (pid || !cats.some((k) => k.id === c.parent_id))));
  const canEdit = can(myRole, 'edit');

  const openChannel = (c: Channel) => {
    if (c.type === 'voice') return join(c.id);
    if (c.room_id) { set({ activeChannelId: c.id }); setCurrentRoomId(c.room_id); }
  };

  const row = (c: Channel) => (
    <div key={c.id}>
      <button onClick={() => openChannel(c)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm transition ${activeChannelId === c.id || voiceChannelId === c.id ? 'bg-accent-muted font-semibold text-primary' : 'text-secondary hover:bg-muted hover:text-primary'}`}>
        {c.type === 'text' ? <Hash className="h-4 w-4 shrink-0" /> : <Volume2 className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{c.name}</span>
        {c.type === 'voice' && <span className="text-[10px] text-secondary">{voice[c.id]?.length ?? 0}/{c.max_users}</span>}
      </button>
      {c.type === 'voice' && (voice[c.id] ?? []).map((o) => <Occupant key={o.user.id} o={o} onMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, userId: o.user.id, channelId: c.id }); }} />)}
    </div>
  );

  const create = async () => {
    if (!adding || !name.trim()) return;
    try {
      await serversApi.createChannel(serverId, { name: name.trim(), type: adding.type, parent_id: adding.parent, ...(adding.type === 'voice' ? { max_users: 8 } : {}) });
      setAdding(null); setName('');
    } catch (e: any) { toast(e.message || 'Thất bại', 'error'); }
  };

  if (!server) return <div className="w-full md:w-[260px]" />;
  return (
    <div className="flex h-full w-full flex-col border-r border-border bg-surface md:w-[260px]">
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <h2 className="truncate font-bold text-primary">{server.name}</h2>
        <button title="Cài đặt máy chủ" onClick={() => setSettings(true)} className="rounded-lg p-1.5 text-secondary hover:bg-muted hover:text-primary"><Settings className="h-4 w-4" /></button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {children(null).map(row)}
        {cats.map((k) => (
          <Collapsible key={k.id} defaultIsOpen chevronPosition="start" trigger={<span className="text-[11px] font-bold uppercase tracking-wide text-secondary">{k.name}</span>}>
            {canEdit && <button title="Thêm kênh" className="ml-auto flex items-center gap-1 rounded px-2 py-0.5 text-xs text-secondary hover:bg-muted" onClick={() => setAdding({ type: k.name.toLowerCase().includes('voice') ? 'voice' : 'text', parent: k.id })}><Plus className="h-3.5 w-3.5" /></button>}
            {children(k.id).map(row)}
          </Collapsible>
        ))}
        <div className="px-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-secondary">THÀNH VIÊN — {d?.members.length ?? 0}</div>
        {ROLE_ORDER.map((r) => {
          const list = (d?.members ?? []).filter((m) => m.role === r);
          return list.map((m) => (
            <div key={m.user.id} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, userId: m.user.id }); }} className={rowCls}>
              <Avatar src={m.user.avatar_url} name={m.user.username} size="xs" /><span className="min-w-0 flex-1 truncate">{m.nickname || m.user.username}</span><Badge variant={roleVariant[r]} label={r} />
            </div>
          ));
        })}
      </div>
      <VoiceBar />
      {menu && <MemberMenu t={menu} serverId={serverId} onClose={() => setMenu(null)} />}
      {settings && <ServerSettingsModal serverId={serverId} onClose={() => setSettings(false)} />}
      {adding && (
        <Modal title="Tạo kênh" onClose={() => setAdding(null)}>
          <div className="flex gap-2">{(['text', 'voice'] as const).map((t) => <div key={t} className="flex-1"><Button width="100%" variant={adding.type === t ? 'primary' : 'secondary'} label={t === 'text' ? '# Văn bản' : 'Thoại'} onClick={() => setAdding({ ...adding, type: t })} /></div>)}</div>
          <TextInput hasAutoFocus label="Tên kênh" isLabelHidden value={name} onChange={setName} onEnter={create} placeholder="Tên kênh" />
          <Button width="100%" variant="primary" label="Tạo" onClick={create} />
        </Modal>
      )}
      {canEdit && <button onClick={() => setAdding({ type: 'text' })} className="shrink-0 border-t border-border px-3 py-1.5 text-left text-xs text-secondary hover:bg-muted hover:text-primary">+ Kênh mới</button>}
    </div>
  );
}
