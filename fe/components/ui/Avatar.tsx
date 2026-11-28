'use client';

import React from 'react';
import { Avatar as AstryxAvatar, AvatarStatusDot } from '@astryxdesign/core/Avatar';

interface AvatarProps {
  src?: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | number;
  className?: string;
  status?: 'online' | 'offline' | 'away';
  showStatus?: boolean;
}

const sizes = [16, 20, 24, 32, 36, 40, 48, 60, 64, 72, 96, 128, 144, 180] as const;
const sizeMap = { xs: 24, sm: 32, md: 40, lg: 48, xl: 64, '2xl': 72 } as const;

export function Avatar({ src, name, size = 'md', className = '', status, showStatus = false }: AvatarProps) {
  const px = typeof size === 'number' ? size : sizeMap[size];
  const snapped = sizes.reduce((a, b) => (Math.abs(b - px) < Math.abs(a - px) ? b : a));
  return (
    <span className={`inline-flex shrink-0 ${className}`}>
      <AstryxAvatar
        src={src || undefined}
        name={name || '?'}
        size={snapped}
        tooltip={false}
        status={
          showStatus && status ? (
            <AvatarStatusDot variant={status === 'online' ? 'success' : 'neutral'} label={status} />
          ) : undefined
        }
      />
    </span>
  );
}
