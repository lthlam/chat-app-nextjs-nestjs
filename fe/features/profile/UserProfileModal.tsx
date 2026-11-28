'use client';

import { useState, useEffect } from 'react';
import { Unlock, UserPlus, UserMinus, Ban } from 'lucide-react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Button } from '@astryxdesign/core/Button';
import { usersApi, friendsApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { Avatar } from '@/components/ui/Avatar';

interface UserProfileModalProps {
  user: {
    id: string;
    username: string;
    email: string;
    avatar_url?: string;
    status?: string;
  } | null;
  isOpen: boolean;
  onClose: () => void;
  onBlockSuccess?: () => void;
}

export function UserProfileModal({ user, isOpen, onClose, onBlockSuccess }: UserProfileModalProps) {
  const blockedUsers = useAuthStore(s => s.blockedUsers);
  const setBlockedUsers = useAuthStore(s => s.setBlockedUsers);
  const [isFriend, setIsFriend] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const showToast = useUiStore((state) => state.showToast);
  const requestConfirm = useUiStore((state) => state.requestConfirm);

  const isBlocked = user ? blockedUsers.includes(user.id) : false;

  useEffect(() => {
    if (!user || !isOpen) return;

    const checkRelation = async () => {
      try {
        const { isFriend, isPending } = await friendsApi.checkStatus(user.id);
        setIsFriend(isFriend);
        setIsPending(isPending);
      } catch (error) {
        console.error('Failed to check friendship:', error);
      }
    };

    checkRelation();
  }, [user, isOpen]);

  const handleBlock = async () => {
    if (!user) return;
    
    const confirm = await requestConfirm({
      title: 'Chặn người dùng?',
      message: `Bạn sẽ không nhận được tin nhắn từ ${user.username}. Đồng ý?`,
      confirmText: 'Chặn ngay',
      cancelText: 'Bỏ qua'
    });

    if (!confirm) return;

    setIsLoading(true);
    try {
      await usersApi.blockUser(user.id);
      setBlockedUsers([...blockedUsers, user.id]);
      showToast(`Đã chặn ${user.username}`, 'success');
      onBlockSuccess?.();
      onClose();
    } catch (error) {
      console.error(error);
      showToast('Không thể chặn người dùng', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUnblock = async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      await usersApi.unblockUser(user.id);
      setBlockedUsers(blockedUsers.filter(id => id !== user.id));
      showToast(`Đã bỏ chặn ${user.username}`, 'success');
    } catch (error) {
      console.error(error);
      showToast('Không thể bỏ chặn', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddFriend = async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      await friendsApi.sendRequest(user.id);
      setIsPending(true);
      showToast('Đã gửi lời mời kết bạn', 'success');
    } catch (error: any) {
      showToast(error.message || 'Không thể gửi lời mời', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!user) return;

    const confirm = await requestConfirm({
      title: 'Hủy kết bạn?',
      message: `Bạn có chắc chắn muốn xóa ${user.username} khỏi danh sách bạn bè?`,
      confirmText: 'Hủy bạn',
      cancelText: 'Để sau'
    });

    if (!confirm) return;

    setIsLoading(true);
    try {
      await friendsApi.removeFriend(user.id);
      setIsFriend(false);
      showToast('Đã hủy kết bạn', 'info');
    } catch (error) {
      console.error(error);
      showToast('Không thể hủy kết bạn', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog isOpen={isOpen && !!user} onOpenChange={(o) => { if (!o) onClose(); }} width={340}>
      <DialogHeader title="Hồ sơ" onOpenChange={(o) => { if (!o) onClose(); }} />
      {user && (
        <div className="flex flex-col items-center gap-5 p-4">
          <div className="flex flex-col items-center gap-3">
            <Avatar src={user.avatar_url} name={user.username} size={72} />
            <div className="text-center">
              <h3 className="text-lg font-semibold text-primary">{user.username}</h3>
              <p className="text-xs text-secondary">{user.email}</p>
            </div>
          </div>

          <div className="w-full flex gap-2">
            {!isFriend && !isPending && !isBlocked && (
              <Button label="Kết bạn" variant="primary" icon={<UserPlus size={16} />} isDisabled={isLoading} onClick={handleAddFriend} width="100%" />
            )}
            {isPending && <Button label="Đã gửi" variant="secondary" isDisabled width="100%" />}
            {isFriend && (
              <Button label="Hủy kết bạn" variant="secondary" icon={<UserMinus size={16} />} isDisabled={isLoading} onClick={handleRemoveFriend} width="100%" />
            )}
            {isBlocked ? (
              <Button label="Bỏ chặn" variant="primary" icon={<Unlock size={16} />} isDisabled={isLoading} onClick={handleUnblock} width="100%" />
            ) : (
              <Button label="Chặn" variant="secondary" icon={<Ban size={16} />} isDisabled={isLoading} onClick={handleBlock} width="100%" />
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
