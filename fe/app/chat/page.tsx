'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { ChatLayout } from '@/components/layout/ChatLayout';

export default function ChatPage() {
  const router = useRouter();
  const { token, hasHydrated } = useAuthStore();

  useEffect(() => {
    if (!hasHydrated) return;
    if (!token) {
      router.push('/auth/login');
    }
  }, [hasHydrated, token, router]);

  if (!hasHydrated || !token) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-muted ">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-t-2 border-accent"></div>
      </div>
    );
  }

  return <ChatLayout />;
}

