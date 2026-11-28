'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Theme } from '@astryxdesign/core/theme';
import { LinkProvider } from '@astryxdesign/core/Link';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import viVN from '@astryxdesign/core/locales/vi-VN.json';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { AppPopupHost } from '@/components/layout/AppPopupHost';
import { GlobalSocketHandler } from '@/components/layout/GlobalSocketHandler';

export function ClientProvider({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const { hasHydrated, hydrate } = useAuthStore();
  const mode = useThemeStore((s) => s.mode);
  const hydrateTheme = useThemeStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
    hydrateTheme();
    setMounted(true);
  }, [hydrate, hydrateTheme]);

  if (!mounted || !hasHydrated) {
    return null;
  }

  return (
    <InternationalizationProvider locale="vi-VN" messages={{ 'vi-VN': viVN }}>
      <Theme theme={neutralTheme} mode={mode}>
        <LinkProvider component={Link}>
          {children}
          <AppPopupHost />
          <GlobalSocketHandler />
        </LinkProvider>
      </Theme>
    </InternationalizationProvider>
  );
}

