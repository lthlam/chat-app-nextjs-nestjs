'use client';

import { Moon, Sun } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { useThemeStore } from '@/store/themeStore';

export function ThemeToggle() {
  const mode = useThemeStore((s) => s.mode);
  const toggle = useThemeStore((s) => s.toggle);
  const label = mode === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
  return (
    <Button
      label={label}
      tooltip={label}
      variant="ghost"
      isIconOnly
      icon={mode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      onClick={toggle}
    />
  );
}
