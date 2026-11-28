'use client';
import { useState } from 'react';
import { Home, Plus } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { serversApi } from '@/lib/api';
import { useServerStore } from '@/store/serverStore';
import { useUiStore } from '@/store/uiStore';
import { loadServers } from '@/hooks/useServerSocket';
import { Modal } from './Modal';

function CreateJoinModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useUiStore((s) => s.showToast);

  const submit = async () => {
    if (!val.trim()) return;
    setBusy(true);
    try {
      const r = mode === 'create' ? await serversApi.create(val.trim()) : await serversApi.join(val.trim());
      await loadServers();
      const id = r?.server?.id ?? r?.id ?? r?.server_id;
      if (id) useServerStore.getState().set({ activeServerId: id });
      onClose();
    } catch (e: any) {
      toast(e.message || 'Thất bại', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={mode === 'create' ? 'Tạo máy chủ' : 'Tham gia máy chủ'} onClose={onClose}>
      <div className="flex gap-2">
        {(['create', 'join'] as const).map((m) => (
          <div key={m} className="flex-1">
            <Button width="100%" variant={mode === m ? 'primary' : 'secondary'} label={m === 'create' ? 'Tạo mới' : 'Nhập mã mời'} onClick={() => { setMode(m); setVal(''); }} />
          </div>
        ))}
      </div>
      <TextInput hasAutoFocus label={mode === 'create' ? 'Tên máy chủ' : 'Mã mời'} isLabelHidden value={val} onChange={setVal} onEnter={submit} placeholder={mode === 'create' ? 'Tên máy chủ' : 'Mã mời'} />
      <Button width="100%" variant="primary" label={mode === 'create' ? 'Tạo' : 'Tham gia'} isDisabled={busy || !val.trim()} onClick={submit} />
    </Modal>
  );
}

export function ServerRail() {
  const servers = useServerStore((s) => s.servers);
  const active = useServerStore((s) => s.activeServerId);
  const set = useServerStore((s) => s.set);
  const [open, setOpen] = useState(false);
  const tile = (on: boolean) => `flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold transition-all hover:rounded-lg ${on ? 'bg-accent text-on-accent' : 'bg-card text-primary hover:bg-muted'}`;
  const pill = (on: boolean) => <span className={`absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r bg-accent transition-all ${on ? 'h-6' : 'h-0'}`} />;

  return (
    <div className="flex h-full w-14 shrink-0 flex-col items-center gap-2 overflow-y-auto border-r border-border bg-surface py-2">
      <div className="relative">{pill(!active)}<button title="Tin nhắn" onClick={() => set({ activeServerId: null })} className={tile(!active)}><Home className="h-5 w-5" /></button></div>
      <div className="h-px w-6 bg-border" />
      {servers.map((s) => (
        <div key={s.id} className="relative">
          {pill(active === s.id)}
          <button title={s.name} onClick={() => set({ activeServerId: s.id })} className={tile(active === s.id)}>{s.name.slice(0, 2).toUpperCase()}</button>
        </div>
      ))}
      <button title="Tạo / tham gia máy chủ" onClick={() => setOpen(true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-dashed border-border text-success transition hover:bg-muted"><Plus className="h-5 w-5" /></button>
      {open && <CreateJoinModal onClose={() => setOpen(false)} />}
    </div>
  );
}
