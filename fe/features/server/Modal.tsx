'use client';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={wide ? 560 : 420}>
      <DialogHeader title={title} onOpenChange={(o) => { if (!o) onClose(); }} />
      <div className="flex flex-col gap-4 pt-4">{children}</div>
    </Dialog>
  );
}
