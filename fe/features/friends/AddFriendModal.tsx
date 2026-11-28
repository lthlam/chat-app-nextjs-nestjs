'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Spinner } from '@astryxdesign/core/Spinner';
import { usersApi, User } from '@/lib/api';
import dynamic from 'next/dynamic';
const UserProfileModal = dynamic(() => import('@/features/profile/UserProfileModal').then(mod => mod.UserProfileModal), { ssr: false });
import { Avatar } from '@/components/ui/Avatar';

interface AddFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AddFriendModal({ isOpen, onClose }: AddFriendModalProps) {
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [foundUser, setFoundUser] = useState<User | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setFoundUser(null);
      setSearched(false);
      return;
    }

    const timer = setTimeout(() => {
      void handleSearch(query.trim());
    }, 500);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSearch = async (searchTerm: string) => {
    setIsSearching(true);
    setSearched(false);
    try {
      const user = await usersApi.findExact(searchTerm);
      setFoundUser(user);
      setSearched(true);
    } catch (error: any) {
      console.error('Search error:', error);
      // Don't show toast for every debounce error to avoid noise
    } finally {
      setIsSearching(false);
    }
  };

  const handleClose = () => {
    setQuery('');
    setFoundUser(null);
    setSearched(false);
    onClose();
  };

  return (
    <>
      <Dialog isOpen={isOpen} onOpenChange={(o) => { if (!o) handleClose(); }} width={440}>
        <DialogHeader title="Tìm kiếm bạn bè" onOpenChange={(o) => { if (!o) handleClose(); }} />
        <div className="p-4">
          <TextInput
            label="Tên người dùng hoặc email"
            isLabelHidden
            startIcon="search"
            hasAutoFocus
            isLoading={isSearching}
            value={query}
            onChange={setQuery}
            placeholder="Nhập chính xác username hoặc email…"
          />

          <div className="mt-4 min-h-[110px] flex flex-col items-center justify-center">
            {isSearching && !foundUser ? (
              <div className="flex flex-col items-center gap-3">
                <Spinner />
                <p className="text-xs text-secondary">Đang tìm người dùng…</p>
              </div>
            ) : foundUser ? (
              <div
                className="w-full flex items-center gap-4 p-3 rounded-lg bg-card border border-border hover:bg-surface transition cursor-pointer"
                onClick={() => setShowProfile(true)}
              >
                <Avatar src={foundUser.avatar_url} name={foundUser.username} size="lg" />
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-primary truncate">{foundUser.username}</h4>
                  <p className="text-xs text-secondary truncate">{foundUser.email}</p>
                </div>
              </div>
            ) : searched ? (
              <div className="text-center p-4">
                <p className="text-sm font-semibold text-secondary">Không tìm thấy người dùng</p>
                <p className="text-xs text-secondary mt-1">Vui lòng kiểm tra lại thông tin</p>
              </div>
            ) : null}
          </div>
        </div>
      </Dialog>

      <UserProfileModal isOpen={showProfile} user={foundUser} onClose={() => setShowProfile(false)} />
    </>
  );
}
