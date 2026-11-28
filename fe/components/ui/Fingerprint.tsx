'use client';

import { useState } from 'react';
import { Lock } from 'lucide-react';
import { usersApi } from '@/lib/api';

export function LockBadge() {
  return (
    <span title="Mã hóa đầu cuối" className="inline-flex shrink-0 text-success">
      <Lock className="w-3.5 h-3.5" aria-label="Mã hóa đầu cuối" />
    </span>
  );
}

/** Click-to-reveal key fingerprint, to compare out of band against key swaps by the server. */
export function Fingerprint({ userId }: { userId: string }) {
  const [fp, setFp] = useState<string | null>(null);
  const toggle = async () => {
    if (fp) return setFp(null);
    try {
      setFp(await usersApi.getFingerprint(userId));
    } catch {
      setFp('Không có khóa');
    }
  };
  return (
    <button type="button" onClick={toggle} className="mt-0.5 flex items-center gap-1 text-[10px] text-success hover:underline">
      <Lock className="w-3 h-3" />
      {fp ? <span className="font-mono tracking-wide">{fp}</span> : 'Vân tay khóa'}
    </button>
  );
}
