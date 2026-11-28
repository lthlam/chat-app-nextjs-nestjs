'use client';

import { Dialog } from '@astryxdesign/core/Dialog';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useState, useEffect } from 'react';
import { X, LogOut, Pencil } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { roomsApi, friendsApi, User } from '@/lib/api';
import {
  GroupSettingsInfoTab,
  GroupMembersTab,
  GroupAddTab,
  GroupRemoveTab,
} from '@/features/room/GroupSettingsTabs';
import { useChatStore } from '@/store/chatStore';
import { useUiStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { Avatar } from '@/components/ui/Avatar';
import { getSocket } from '@/lib/socket';

interface GroupSettingsModalProps {
  roomId: string | null;
  roomName: string | null;
  roomAvatar: string | null;
  isOpen: boolean;
  onClose: () => void;
  onLeaveSuccess?: () => void;
}

export function GroupSettingsModal({
  roomId,
  roomName,
  roomAvatar,
  isOpen,
  onClose,
  onLeaveSuccess,
}: GroupSettingsModalProps) {
  const setCurrentRoomId = useChatStore(s => s.setCurrentRoomId);
  const setRooms = useChatStore(s => s.setRooms);
  const rooms = useChatStore(s => s.rooms);
  const user = useAuthStore(s => s.user);
  const showToast = useUiStore((state) => state.showToast);
  const requestConfirm = useUiStore((state) => state.requestConfirm);
  const [members, setMembers] = useState<User[]>([]);
  const [friends, setFriends] = useState<User[]>([]);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [pendingFriendIds, setPendingFriendIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingGroupInfo, setIsSavingGroupInfo] = useState(false);
  const [tab, setTab] = useState<'members' | 'add' | 'remove' | 'settings'>('settings');
  const [newGroupName, setNewGroupName] = useState('');
  const [groupAvatarUrl, setGroupAvatarUrl] = useState('');
  const currentRoom = rooms.find((room) => String(room.id) === String(roomId));
  const isOwner = String((currentRoom as any)?.owner?.id || '') === String(user?.id || '');
  const ownerId = String((currentRoom as any)?.owner?.id || '');

  useEffect(() => {
    if (!isOpen || !roomId) return;

    const loadData = async () => {
      setIsLoading(true);
      try {
        const membersList = await roomsApi.getMembers(roomId);
        setMembers(membersList);

        const friendsList = (await friendsApi.getFriendList()) as any as User[];
        setFriendIds(new Set((friendsList || []).map((friend) => String(friend.id))));
        // Filter out members already in the room
        const nonMembers = (friendsList || []).filter(
          (f) => !membersList.find((m) => m.id === f?.id),
        );
        setFriends(nonMembers);
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
  }, [isOpen, roomId]);

  useEffect(() => {
    if (!isOpen) return;
    setNewGroupName(roomName || '');
    setGroupAvatarUrl(roomAvatar || '');
  }, [isOpen, roomName, roomAvatar]);

  const groupDisplayName = (newGroupName || roomName || 'Nhom').trim();

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast('Ảnh quá lớn (tối đa 5MB).', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setGroupAvatarUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateGroupInfo = async () => {
    if (!roomId) return;
    if (!newGroupName.trim()) {
      showToast('Tên nhóm không được để trống.', 'error');
      return;
    }

    try {
      setIsSavingGroupInfo(true);
      const updatedRoom = await roomsApi.updateRoom(roomId, {
        name: newGroupName.trim(),
        avatar_url: groupAvatarUrl.trim() || null,
      });

      setRooms((prevRooms: any[]) =>
        prevRooms.map((room) =>
          room.id === roomId
            ? {
                ...room,
                name: updatedRoom.name,
                avatar_url: (updatedRoom as any).avatar_url,
              }
            : room,
        ),
      );
      showToast('Cập nhật thông tin nhóm thành công.', 'success');
    } catch (error) {
      console.error('Failed to update group info:', error);
      showToast('Cập nhật thông tin nhóm thất bại.', 'error');
    } finally {
      setIsSavingGroupInfo(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!roomId) return;
    if (!isOwner) {
      showToast('Chỉ chủ nhóm mới có quyền xóa thành viên.', 'error');
      return;
    }
    if (String(userId) === String(user?.id)) {
      showToast('Bạn không thể tự đuổi chính mình. Hãy dùng nút rời nhóm.', 'info');
      return;
    }

    const targetMember = members.find((member) => member.id === userId);
    const accepted = await requestConfirm({
      title: 'Xóa thành viên',
      message: `Bạn có chắc chắn muốn xóa ${targetMember?.username || 'thành viên'} khỏi nhóm?`,
      confirmText: 'Xóa',
      cancelText: 'Hủy',
    });
    if (!accepted) return;

    try {
      await roomsApi.removeMember(roomId, userId);
      setMembers(members.filter((m) => m.id !== userId));
      setRooms((prevRooms: any[]) =>
        prevRooms.map((room) =>
          room.id === roomId
            ? {
                ...room,
                members_count: Math.max((room.members_count || members.length) - 1, 0),
              }
            : room,
        ),
      );
      // Add to friends list
      if (targetMember) setFriends([...friends, targetMember]);
      showToast('Đã xóa thành viên khỏi nhóm.', 'success');
    } catch (error) {
      console.error('Failed to remove member:', error);
      showToast('Xóa thành viên thất bại.', 'error');
    }
  };

  const handleAddMember = async (userId: string) => {
    if (!roomId) return;
    try {
      await roomsApi.addMember(roomId, userId);
      const user = friends.find((f) => f.id === userId);
      if (user) {
        setMembers([...members, user]);
        setFriends(friends.filter((f) => f.id !== userId));
        setRooms((prevRooms: any[]) =>
          prevRooms.map((room) =>
            room.id === roomId
              ? {
                  ...room,
                  members_count: (room.members_count || members.length) + 1,
                }
              : room,
          ),
        );
        showToast('Đã thêm thành viên vào nhóm.', 'success');
      }
    } catch (error) {
      console.error('Failed to add member:', error);
      showToast('Thêm thành viên thất bại.', 'error');
    }
  };

  const handleSendFriendRequest = async (targetUserId: string, username: string) => {
    if (!targetUserId || String(targetUserId) === String(user?.id)) return;

    try {
      await friendsApi.sendRequest(targetUserId);
      setPendingFriendIds((prev) => {
        const next = new Set(prev);
        next.add(String(targetUserId));
        return next;
      });
      showToast(`Đã gửi lời mời kết bạn tới ${username}.`, 'success');
    } catch (error: any) {
      const message = String(error?.message || 'Gui loi moi ket ban that bai.');
      showToast(message, 'error');
    }
  };

  const handleLeaveRoom = async () => {
    if (!roomId) return;

    const accepted = await requestConfirm({
      title: 'Rời nhóm',
      message: 'Bạn có chắc chắn muốn rời nhóm này?',
      confirmText: 'Rời nhóm',
      cancelText: 'Ở lại',
    });
    if (!accepted) return;

    try {
      await roomsApi.leaveRoom(roomId);
      // Remove room from list
      setRooms(rooms.filter((r) => r.id !== roomId));
      setCurrentRoomId(null);
      onLeaveSuccess?.();
      onClose();
      showToast('Bạn đã rời nhóm.', 'success');
    } catch (error) {
      console.error('Failed to leave room:', error);
      showToast('Không thể rời nhóm lúc này.', 'error');
    }
  };

  useEffect(() => {
    if (!isOpen || !roomId) return;

    const socket = getSocket();
    
    const onMemberAdded = (payload: { roomId: string; user: User }) => {
      if (String(payload.roomId) === String(roomId)) {
        setMembers(prev => {
          if (prev.some(m => m.id === payload.user.id)) return prev;
          return [...prev, payload.user];
        });
        setFriends(prev => prev.filter(f => f.id !== payload.user.id));
      }
    };

    const onMemberRemoved = (payload: { roomId: string; userId: string; newOwner?: User }) => {
      if (String(payload.roomId) === String(roomId)) {
        setMembers(prev => prev.filter(m => String(m.id) !== String(payload.userId)));
        
        // Globally update the room info (owner, members count)
        setRooms(prev => prev.map(r => {
          if (String(r.id) !== String(payload.roomId)) return r;
          return {
            ...r,
            owner: payload.newOwner || r.owner,
            members_count: Math.max((r.members_count || 0) - 1, 0)
          };
        }));
      }
    };

    socket.on('room-member-added', onMemberAdded);
    socket.on('room-member-removed', onMemberRemoved);

    return () => {
      socket.off('room-member-added', onMemberAdded);
      socket.off('room-member-removed', onMemberRemoved);
    };
  }, [isOpen, roomId, setRooms]);

  if (!roomId) return null;

  return (
    <Dialog aria-label="Cài đặt nhóm" isOpen={isOpen} onOpenChange={(o) => { if (!o) onClose(); }} width={448} maxHeight="90dvh" padding={0}>
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between p-4 shrink-0 border-b border-border">
          <h2 className="text-lg font-bold text-primary ">Cài đặt nhóm</h2>
          <IconButton variant="ghost" size="sm" label="Đóng" icon={<X size={16} />} onClick={onClose} />
        </div>

        {/* Scrollable Content Container */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {/* Group info */}
          <div className="px-4 py-4">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="relative">
                <Avatar 
                  src={groupAvatarUrl || '/group.png'} 
                  name={groupDisplayName} 
                  size={80} 
                  className="ring-4 ring-surface shadow-lg" 
                />
                {tab === 'settings' && (
                  <>
                    <input
                      id="group-avatar-upload"
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <label
                      htmlFor="group-avatar-upload"
                      title="Chọn ảnh nhóm"
                      aria-label="Chọn ảnh nhóm"
                      className="absolute bottom-0 right-0 inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent text-on-accent shadow-xl transition hover:bg-accent/90 cursor-pointer border-2 border-surface "
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </label>
                  </>
                )}
              </div>
              <h3 className="font-bold text-primary ">{roomName || 'Nhóm chưa đặt tên'}</h3>
            </div>
            <p className="mt-1 text-center text-sm text-primary ">{members.length} thành viên</p>
          </div>

          {/* Tabs */}
          <div className="px-4 pt-3">
            <SegmentedControl label="Cài đặt nhóm" layout="fill" value={tab} onChange={(v) => setTab(v as typeof tab)}>
              <SegmentedControlItem value="settings" label="Thông tin" />
              <SegmentedControlItem value="members" label="Thành viên" />
              <SegmentedControlItem value="add" label="Thêm" />
              <SegmentedControlItem value="remove" label="Xóa" />
            </SegmentedControl>
          </div>

          {/* Tab Content */}
          <div className="p-4 overflow-x-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                {isLoading ? (
                  <div className="py-4 text-center text-secondary ">Đang tải…</div>
                ) : tab === 'settings' ? (
                  <GroupSettingsInfoTab
                    newGroupName={newGroupName}
                    setNewGroupName={setNewGroupName}
                    isSavingGroupInfo={isSavingGroupInfo}
                    handleUpdateGroupInfo={handleUpdateGroupInfo}
                  />
                ) : tab === 'members' ? (
                  <GroupMembersTab
                    members={members}
                    ownerId={ownerId}
                    user={user}
                    friendIds={friendIds}
                    pendingFriendIds={pendingFriendIds}
                    handleSendFriendRequest={handleSendFriendRequest}
                  />
                ) : tab === 'add' ? (
                  <GroupAddTab friends={friends} handleAddMember={handleAddMember} />
                ) : (
                  <GroupRemoveTab
                    isOwner={isOwner}
                    members={members}
                    ownerId={ownerId}
                    user={user}
                    handleRemoveMember={handleRemoveMember}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Leave button */}
        <div className="p-4 shrink-0 border-t border-border">
          <Button variant="secondary" width="100%" label="Rời nhóm" icon={<LogOut size={16} />} onClick={handleLeaveRoom} />
        </div>


      </div>
    </Dialog>
  );
}
