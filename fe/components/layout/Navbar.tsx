'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import { TopNav } from '@astryxdesign/core/TopNav';
import { Button } from '@astryxdesign/core/Button';
import { useAuthStore } from '@/store/authStore';
import { Logo } from '@/components/ui/Logo';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { Avatar } from '@/components/ui/Avatar';
const MyProfileModal = dynamic(() => import('@/features/profile/MyProfileModal').then(mod => mod.MyProfileModal), { ssr: false });
const GlobalSearchModal = dynamic(() => import('@/features/search/GlobalSearchModal').then(mod => mod.GlobalSearchModal), { ssr: false });

export function Navbar() {
  const router = useRouter();
  const user = useAuthStore(s => s.user);
  const logout = useAuthStore(s => s.logout);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);

  const handleLogout = () => {
    logout();
    router.push('/auth/login');
  };

  return (
    <>
      <TopNav
        heading={<Logo />}
        centerContent={
          <button
            type="button"
            onClick={() => setIsGlobalSearchOpen(true)}
            className="hidden md:flex w-full min-w-[320px] items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-secondary hover:bg-card transition"
          >
            <Search className="w-4 h-4" />
            <span>Tìm kiếm tất cả tin nhắn</span>
          </button>
        }
        endContent={
          <div className="flex items-center gap-1">
            <span className="md:hidden">
              <Button
                label="Tìm kiếm tất cả tin nhắn"
                tooltip="Tìm kiếm tất cả tin nhắn"
                variant="ghost"
                isIconOnly
                icon={<Search size={18} />}
                onClick={() => setIsGlobalSearchOpen(true)}
              />
            </span>
            <button
              type="button"
              onClick={() => setIsProfileOpen(true)}
              aria-label="Hồ sơ"
              className="rounded-full hover:opacity-80 transition"
            >
              <Avatar src={user?.avatar_url} name={user?.username} size="sm" />
            </button>
            <ThemeToggle />
            <Button label="Đăng xuất" tooltip="Đăng xuất" variant="ghost" isIconOnly icon={<LogOut size={18} />} onClick={handleLogout} />
          </div>
        }
      />
      <MyProfileModal isOpen={isProfileOpen} onClose={() => setIsProfileOpen(false)} />
      <GlobalSearchModal isOpen={isGlobalSearchOpen} onClose={() => setIsGlobalSearchOpen(false)} />
    </>
  );
}
