'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useServerStore } from '@/store/serverStore';

/** Floating player for the screen someone else shares in my voice channel (video + optional system audio). */
export function ScreenViewer() {
  const stream = useServerStore((s) => s.screenStream);
  const from = useServerStore((s) => s.screenFrom);
  const deafened = useServerStore((s) => s.deafened);
  const name = useServerStore((s) => Object.values(s.voice).flat().find((o) => o.user.id === s.screenFrom)?.user.username);
  const ref = useRef<HTMLVideoElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => { setHidden(false); }, [from]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = stream;
    if (stream) v.play().catch(() => {});
  }, [stream, hidden]);
  useEffect(() => { if (ref.current) ref.current.muted = deafened; }, [deafened, stream, hidden]);

  if (!stream || hidden) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[80] w-[min(640px,92vw)] overflow-hidden rounded-lg border border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between px-3 py-1.5 text-xs text-primary">
        <span className="truncate font-medium">Màn hình của {name ?? 'thành viên'}</span>
        <button title="Ẩn" onClick={() => setHidden(true)} className="rounded p-1 text-secondary hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <video ref={ref} data-testid="screen-video" autoPlay playsInline controls className="aspect-video w-full bg-black" />
    </div>
  );
}
