'use client';
import { useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { serversApi, type ServerRole } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useServerStore } from '@/store/serverStore';
import { useUiStore } from '@/store/uiStore';
import { can, grantable } from '@/lib/voice';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Badge } from '@astryxdesign/core/Badge';
import { Modal } from './Modal';

const roleVariant = { owner: 'warning', admin: 'error', mod: 'info', member: 'neutral' } as const;
const iconBtn = 'rounded-lg p-2 text-secondary transition hover:bg-muted hover:text-primary';
const head = 'mb-1 text-sm font-medium text-primary';

export function ServerSettingsModal({ serverId, onClose }: { serverId: string; onClose: () => void }) {
  const me = useAuthStore((s) => s.user?.id);
  const server = useServerStore((s) => s.servers.find((x) => x.id === serverId))!;
  const members = useServerStore((s) => s.details[serverId]?.members ?? []);
  const toast = useUiStore((s) => s.showToast);
  const confirm = useUiStore((s) => s.requestConfirm);
  const myRole = members.find((m) => m.user.id === me)?.role ?? server.my_role;
  const admin = can(myRole, 'edit');
  const [name, setName] = useState(server.name);
  const [bans, setBans] = useState<Awaited<ReturnType<typeof serversApi.bans>>>([]);
  const guard = (f: () => Promise<unknown>) => f().catch((e) => toast(e.message || 'Thất bại', 'error'));
  const loadBans = () => admin && serversApi.bans(serverId).then(setBans).catch(() => {});
  useEffect(() => { loadBans(); }, [serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title="Cài đặt máy chủ" onClose={onClose} wide>
      <div className="flex gap-2">
        <div className="flex-1"><TextInput label="Tên máy chủ" isLabelHidden value={name} onChange={setName} isDisabled={!admin} /></div>
        {admin && <Button variant="primary" label="Lưu" isDisabled={!name.trim() || name === server.name} onClick={() => guard(async () => { useServerStore.getState().upsertServer(await serversApi.rename(serverId, name.trim())); })} />}
      </div>
      <div>
        <div className={head}>Mã mời</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-primary">{server.invite_code}</code>
          <button title="Sao chép" className={iconBtn} onClick={() => navigator.clipboard.writeText(server.invite_code).then(() => toast('Đã sao chép', 'success'))}><Copy className="h-4 w-4" /></button>
          {can(myRole, 'invite') && <button title="Tạo mã mới" className={iconBtn} onClick={() => guard(async () => { const r = await serversApi.regenerateInvite(serverId); useServerStore.getState().upsertServer({ id: serverId, invite_code: r?.invite_code ?? r?.server?.invite_code ?? server.invite_code }); })}><RefreshCw className="h-4 w-4" /></button>}
        </div>
      </div>
      <div>
        <div className={head}>Thành viên ({members.length})</div>
        <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
          {members.map((m) => (
            <div key={m.user.id} className="flex items-center gap-2 text-sm text-primary">
              <span className="flex-1 truncate">{m.user.username}</span>
              {can(myRole, 'role', m.role) && m.user.id !== me
                ? <select value={m.role} onChange={(e) => guard(() => serversApi.setRole(serverId, m.user.id, e.target.value as ServerRole))} className="rounded-md border border-border bg-card px-1 py-0.5 text-xs text-primary">
                    {[m.role, ...grantable(myRole).filter((r) => r !== m.role)].map((r) => <option key={r}>{r}</option>)}
                  </select>
                : <Badge variant={roleVariant[m.role as keyof typeof roleVariant] ?? 'neutral'} label={m.role} />}
            </div>
          ))}
        </div>
      </div>
      {admin && (
        <div>
          <div className={head}>Danh sách cấm ({bans.length})</div>
          {bans.length === 0 && <p className="text-xs text-secondary">Trống</p>}
          {bans.map((b) => (
            <div key={b.user_id} className="flex items-center gap-2 text-sm text-primary">
              <span className="flex-1 truncate">{b.user?.username ?? b.user_id}{b.reason ? ` — ${b.reason}` : ''}</span>
              <Button size="sm" label="Bỏ cấm" onClick={() => guard(async () => { await serversApi.unban(serverId, b.user_id); loadBans(); })} />
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2 border-t border-border pt-3">
        {myRole !== 'owner' && <Button label="Rời máy chủ" onClick={() => guard(async () => { if (await confirm({ message: 'Rời máy chủ này?' })) { await serversApi.leave(serverId); useServerStore.getState().removeServer(serverId); onClose(); } })} />}
        {can(myRole, 'delete') && <Button variant="destructive" label="Xóa máy chủ" onClick={() => guard(async () => { if (await confirm({ message: 'Xóa máy chủ vĩnh viễn?' })) { await serversApi.remove(serverId); useServerStore.getState().removeServer(serverId); onClose(); } })} />}
      </div>
    </Modal>
  );
}
