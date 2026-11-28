'use client';

import { LockBadge } from '@/components/ui/Fingerprint';
import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useChatStore } from '@/store/chatStore';
import { useAuthStore } from '@/store/authStore';
import { usersApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Phone, Settings, Video, Menu, ChevronLeft, Search } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Navbar } from '@/components/layout/Navbar';
import { RoomList } from '@/features/room/RoomList';
import { ChatMessages } from '@/features/chat/ChatMessages';
import dynamic from 'next/dynamic';
import { MessageInput } from '@/features/chat/MessageInput';
const GroupSettingsModal = dynamic(() => import('@/features/room/GroupSettingsModal').then(mod => mod.GroupSettingsModal), { ssr: false });
const UserProfileModal = dynamic(() => import('@/features/profile/UserProfileModal').then(mod => mod.UserProfileModal), { ssr: false });
const RoomDetailsSidebar = dynamic(() => import('@/features/room/RoomDetailsSidebar').then(mod => mod.RoomDetailsSidebar), { ssr: false });
import { ServerRail } from '@/features/server/ServerRail';
import { ScreenViewer } from '@/features/server/ScreenViewer';
import { ChannelTree } from '@/features/server/ChannelTree';
import { VoiceCtx } from '@/features/server/VoiceContext';
import { useServerStore } from '@/store/serverStore';
import { useServerSocket } from '@/hooks/useServerSocket';
import { useVoiceChannel } from '@/hooks/useVoiceChannel';
import { useUiStore } from '@/store/uiStore';
import { formatTimeAgo } from '@/utils/timeAgo';
import { Avatar } from '@/components/ui/Avatar';

export function ChatLayout() {
  const rooms = useChatStore((s) => s.rooms);
  const currentRoomId = useChatStore((s) => s.currentRoomId);
  const setCurrentRoomId = useChatStore((s) => s.setCurrentRoomId);
  const removeRoom = useChatStore((s) => s.removeRoom);
  const updateUserStatus = useChatStore((s) => s.updateUserStatus);
  const isSearchOpen = useChatStore((s) => s.isSearchOpen);
  const setIsSearchOpen = useChatStore((s) => s.setIsSearchOpen);
  const selectedUserProfileUser = useChatStore((s) => s.selectedUserProfileUser);
  const setSelectedUserProfileUser = useChatStore((s) => s.setSelectedUserProfileUser);

  const user = useAuthStore((s) => s.user);
  const setBlockedUsers = useAuthStore((s) => s.setBlockedUsers);
  const blockedUsers = useAuthStore((s) => s.blockedUsers);
  const blockedByUsers = useAuthStore((s) => s.blockedByUsers);
  const setBlockedByUsers = useAuthStore((s) => s.setBlockedByUsers);
  const addBlockedByUser = useAuthStore((s) => s.addBlockedByUser);
  const removeBlockedByUser = useAuthStore((s) => s.removeBlockedByUser);
  const activeServerId = useServerStore((s) => s.activeServerId);
  const activeChannel = useServerStore((s) => Object.values(s.details).flatMap((d) => d.channels).find((c) => c.id === s.activeChannelId));
  const addRoom = useChatStore((s) => s.addRoom);
  useServerSocket(user?.id);
  const voice = useVoiceChannel(user?.id);
  const [showSettings, setShowSettings] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const [isMobileRoomListOpen, setIsMobileRoomListOpen] = useState(true);
  const showToast = useUiStore((state) => state.showToast);

  const loadBlocked = useCallback(async () => {
    try {
      const [blocked, blockedBy] = await Promise.all([
        usersApi.getBlockedUsers(),
        usersApi.getBlockedByUsers()
      ]);
      setBlockedUsers(blocked.map(u => u.id));
      setBlockedByUsers(blockedBy.map(u => u.id));
    } catch (e) {
      console.error('Failed to load blocked lists', e);
    }
  }, [setBlockedUsers, setBlockedByUsers]);

  useEffect(() => {
    if (!user) return;
    loadBlocked();

    const socket = getSocket();
    socket.on('user-status-changed', ({ userId, status, last_seen }: { userId: string, status: 'online' | 'offline' | 'away', last_seen?: string }) => {
      updateUserStatus(userId, status, last_seen);
    });
    socket.on('user-blocked', ({ blockerId }: { blockerId: string }) => {
      addBlockedByUser(blockerId);
    });
    socket.on('user-unblocked', ({ blockerId }: { blockerId: string }) => {
      removeBlockedByUser(blockerId);
    });

    return () => {
      socket.off('user-status-changed');
      socket.off('user-blocked');
      socket.off('user-unblocked');
    };
  }, [user, loadBlocked, updateUserStatus, addBlockedByUser, removeBlockedByUser]);

  // Server text channels reuse the encrypted chat view; the room is not in /rooms, so register a local stub (hidden from the DM list).
  useEffect(() => {
    if (activeChannel?.room_id && !rooms.some((r) => r.id === activeChannel.room_id)) {
      addRoom({ id: activeChannel.room_id, name: `# ${activeChannel.name}`, is_group_chat: true, server_id: activeChannel.server_id, created_at: '' });
    }
  }, [activeChannel, rooms, addRoom]);
  const currentRoom = rooms.find((r) => r.id === currentRoomId);
  const otherPerson = currentRoom?.members?.find((m: any) => String(m.id) !== String(user?.id));
  const isTargetBlocked = otherPerson && (blockedUsers.includes(otherPerson.id) || blockedByUsers.includes(otherPerson.id));

  const displayName = currentRoom?.is_group_chat
    ? currentRoom.name
    : otherPerson?.username || 'Direct Message';


  useEffect(() => {
    if (currentRoomId) {
      setIsMobileRoomListOpen(false);
      return;
    }
    setIsMobileRoomListOpen(true);
  }, [currentRoomId]);

  const openCallWindow = (roomId: string, role: 'offerer' | 'answerer', type: 'audio' | 'video' = 'audio') => {
    const url = `/chat/call/${roomId}?role=${role}&type=${type}`;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    
    if (isMobile) {
      window.open(url, '_blank');
    } else {
      const features = 'width=450,height=650,menubar=no,toolbar=no,location=no,status=no';
      window.open(url, `call_${roomId}`, features);
    }
  };

  useEffect(() => {
    const socket = getSocket();
    const onRoomRemoved = (payload: { roomId?: string; reason?: string }) => {
      if (!payload?.roomId) return;
      removeRoom(payload.roomId);
      if (payload.reason === 'kicked') {
        showToast('Bạn đã bị xóa khỏi nhóm này.', 'info');
      }
    };
    socket.on('room-removed', onRoomRemoved);
    return () => {
      socket.off('room-removed', onRoomRemoved);
    };
  }, [removeRoom, showToast]);

  return (
    <VoiceCtx.Provider value={voice}>
    <ScreenViewer />
    <div className="flex h-screen max-[480px]:h-[100dvh] flex-col bg-body text-primary">
      <Navbar />
      <div className="flex flex-1 overflow-hidden relative">
        {/* Column 1: Server rail + room / channel list */}
        <div className={`${isMobileRoomListOpen ? 'flex' : 'hidden'} md:flex h-full w-full md:w-auto shrink-0 border-r border-border`}>
          <ServerRail />
          {activeServerId ? <ChannelTree /> : <RoomList onRoomSelected={() => setIsMobileRoomListOpen(false)} />}
        </div>

        {/* Column 2 & 3: Chat area + details sidebar (slides over the list on mobile) */}
        <motion.div
          layout
          className={`
            absolute inset-0 z-40 bg-body flex transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]
            ${isMobileRoomListOpen ? 'translate-x-full' : 'translate-x-0'}
            md:relative md:inset-auto md:translate-x-0 md:z-0 md:flex-1 min-w-0
          `}
        >
          <motion.div layout className="flex-1 flex flex-col min-w-0 border-r border-border">
           {currentRoom ? (
             <>
               <div className="px-4 max-[480px]:px-2 py-2 border-b border-border bg-surface flex items-center justify-between shrink-0">
                 <div className="flex items-center gap-3 min-w-0">
                   <span className="md:hidden">
                     <Button
                       label="Quay lại"
                       tooltip="Quay lại"
                       variant="ghost"
                       isIconOnly
                       icon={<ChevronLeft size={20} />}
                       onClick={() => {
                         setIsMobileRoomListOpen(true);
                         setCurrentRoomId(null);
                       }}
                     />
                   </span>
                   <Avatar
                     src={currentRoom.is_group_chat ? (currentRoom as any).avatar_url : otherPerson?.avatar_url}
                     name={displayName}
                     size="sm"
                     status={!currentRoom.is_group_chat ? otherPerson?.status : undefined}
                     showStatus={!currentRoom.is_group_chat}
                   />

                   <div className="min-w-0 flex flex-col">
                     <h2 className="flex items-center gap-1.5 font-semibold text-primary truncate leading-tight"><span className="truncate">{displayName}</span><LockBadge /></h2>
                     {!currentRoom.is_group_chat && otherPerson && (
                       <span className="text-xs text-secondary">
                         {otherPerson.status === 'online' ? 'Đang hoạt động' : formatTimeAgo(otherPerson.last_seen)}
                       </span>
                     )}
                   </div>
                 </div>

                 <div className="flex items-center gap-1">
                    {currentRoom.is_group_chat && !(currentRoom as any).server_id && (
                      <Button label="Cài đặt nhóm" tooltip="Cài đặt nhóm" variant="ghost" isIconOnly icon={<Settings size={18} />} onClick={() => setShowSettings(true)} />
                    )}

                    {!currentRoom.is_group_chat && currentRoomId && (
                      <>
                        <Button
                          label="Gọi video"
                          tooltip={isTargetBlocked ? 'Bạn đã chặn người dùng này' : 'Gọi video'}
                          variant="ghost"
                          isIconOnly
                          icon={<Video size={18} />}
                          isDisabled={!!isTargetBlocked}
                          onClick={() => openCallWindow(currentRoomId, 'offerer', 'video')}
                        />
                        <Button
                          label="Gọi thoại"
                          tooltip={isTargetBlocked ? 'Bạn đã chặn người dùng này' : 'Gọi thoại'}
                          variant="ghost"
                          isIconOnly
                          icon={<Phone size={18} />}
                          isDisabled={!!isTargetBlocked}
                          onClick={() => openCallWindow(currentRoomId, 'offerer', 'audio')}
                        />
                      </>
                    )}

                    <Button
                      label="Tìm kiếm tin nhắn"
                      tooltip="Tìm kiếm tin nhắn"
                      variant={isSearchOpen ? 'secondary' : 'ghost'}
                      isIconOnly
                      icon={<Search size={18} />}
                      onClick={() => setIsSearchOpen(!isSearchOpen)}
                    />
                    <Button
                      label="Thông tin cuộc trò chuyện"
                      tooltip="Thông tin cuộc trò chuyện"
                      variant={isSidebarOpen ? 'secondary' : 'ghost'}
                      isIconOnly
                      icon={<Menu size={18} />}
                      onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    />
                  </div>
               </div>
               <ChatMessages />
               <MessageInput />
             </>
           ) : (
             <div className="flex-1 flex flex-col items-center justify-center p-8 bg-body">
               <h3 className="text-xl font-semibold text-primary mb-2">Chào mừng bạn!</h3>
               <p className="text-secondary text-center max-w-sm">Hãy chọn một đoạn hội thoại bên trái để bắt đầu nhắn tin.</p>
             </div>
           )}
          </motion.div>
          {/* Column 3: Room Details Sidebar (Drawer on mobile, Sidebar on desktop) */}
          <AnimatePresence>
            {currentRoomId && isSidebarOpen && (
              <RoomDetailsSidebar 
                roomId={currentRoomId} 
                isGroup={currentRoom?.is_group_chat}
                onClose={() => setIsSidebarOpen(false)}
              />
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      <AnimatePresence>
        {showSettings && (
          <GroupSettingsModal
            roomId={currentRoomId}
            roomName={currentRoom?.name || null}
            roomAvatar={(currentRoom as any)?.avatar_url || null}
            isOpen={showSettings}
            onClose={() => setShowSettings(false)}
            onLeaveSuccess={() => {
              setShowSettings(false);
              setIsSidebarOpen(false);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedUserProfileUser && (
          <UserProfileModal
            user={selectedUserProfileUser}
            isOpen={!!selectedUserProfileUser}
            onClose={() => setSelectedUserProfileUser(null)}
            onBlockSuccess={() => {
              loadBlocked();
              setSelectedUserProfileUser(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
    </VoiceCtx.Provider>
  );
}
