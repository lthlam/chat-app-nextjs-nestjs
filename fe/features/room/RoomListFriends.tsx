'use client';

import { useMemo, useCallback } from 'react';
import { useRoomList } from './RoomListContext';
import { useChatStore } from '@/store/chatStore';
import { FriendItem } from '@/features/friends/FriendItem';
import { mutate } from 'swr';
import { friendsApi, roomsApi } from '@/lib/api';
import { PENDING_KEY } from '@/hooks/usePendingRequests';
import { Dialog } from '@astryxdesign/core/Dialog';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ListItem } from '@astryxdesign/core/List';
import { Badge } from '@astryxdesign/core/Badge';
import { Check, X } from 'lucide-react';

export function RoomListFriends() {
  const { deferredSearch, showRequests, setShowRequests, pendingRequests, setPendingRequests, friends, setFriends, onRoomSelected } = useRoomList();
  const rooms = useChatStore(s => s.rooms);
  const setRooms = useChatStore(s => s.setRooms);
  const setCurrentRoomId = useChatStore(s => s.setCurrentRoomId);
  const markRoomAsRead = useChatStore(s => s.markRoomAsRead);
  const { setTab } = useRoomList();

  const filteredFriends = useMemo(() => {
    return friends.filter((friend) =>
      (friend.username || '').toLowerCase().includes(deferredSearch),
    );
  }, [friends, deferredSearch]);

  const handleStartChat = useCallback(async (friend: any) => {
    try {
      const existingRoom = rooms.find(
        (room) =>
          room.name === null &&
          (((room as any).members_count ?? (room as any).members?.length) === 2) &&
          (room as any).members?.some((m: any) => m.id === friend.id),
      );

      if (existingRoom) {
        markRoomAsRead(existingRoom.id);
        setCurrentRoomId(existingRoom.id);
        setTab('chats');
        onRoomSelected?.();
        return;
      }

      const newRoom = await roomsApi.createRoom({
        name: null,
        members: [friend.id],
      });

      setRooms([...rooms, newRoom]);
      setCurrentRoomId(newRoom.id);
      setTab('chats');
      onRoomSelected?.();
    } catch (error) {
      console.error('Failed to start chat:', error);
    }
  }, [rooms, markRoomAsRead, setCurrentRoomId, setTab, onRoomSelected, setRooms]);

  // keep the SWR cache in step, otherwise a remount re-applies the stale list and the handled request reappears
  const dropFromPendingCache = (requestId: string) =>
    mutate(PENDING_KEY, (cur?: any[]) => (cur ?? []).filter((r) => String(r.id) !== String(requestId)), { revalidate: false });

  const handleAcceptRequest = async (requestId: string) => {
    try {
      const acceptedRequest = pendingRequests.find((request) => request.id === requestId);
      await friendsApi.acceptRequest(requestId);

      setPendingRequests(pendingRequests.filter((request) => request.id !== requestId));
      dropFromPendingCache(requestId);

      if (acceptedRequest?.sender) {
        setFriends([...friends.filter((f) => f.id !== acceptedRequest.sender.id), acceptedRequest.sender]);
      }
    } catch (error) {
      console.error('Failed to accept request:', error);
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    try {
      await friendsApi.rejectRequest(requestId);
      setPendingRequests(pendingRequests.filter((r) => r.id !== requestId));
      dropFromPendingCache(requestId);
    } catch (error) {
      console.error('Failed to reject request:', error);
    }
  };


  return (
    <>
      <div className="flex flex-col h-full overflow-hidden">
        {pendingRequests.length > 0 && (
          <div className="p-3 border-b border-border shrink-0">
            <ListItem
              onClick={() => setShowRequests(!showRequests)}
              startContent={<span className="text-xl">📬</span>}
              label="Lời mời kết bạn"
              description={`Bạn có ${pendingRequests.length} yêu cầu đang chờ`}
              endContent={<Badge variant="info" label={String(pendingRequests.length)} />}
            />
          </div>
        )}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {filteredFriends.length === 0 ? (
            <div className="p-4 text-center text-secondary text-sm">Chưa có bạn bè</div>
          ) : (
            filteredFriends.map((friend) => (
              <FriendItem
                key={friend.id}
                friend={friend}
                onStartChat={handleStartChat}
              />
            ))
          )}
        </div>
      </div>

      <Dialog aria-label="Lời mời kết bạn" isOpen={showRequests} onOpenChange={setShowRequests} width={448} padding={0}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="text-base font-bold text-primary">
            Lời mời kết bạn ({pendingRequests.length})
          </h3>
          <IconButton variant="ghost" size="sm" label="Đóng" icon={<X size={16} />} onClick={() => setShowRequests(false)} />
        </div>
        <div className="max-h-96 overflow-y-auto custom-scrollbar">
          {pendingRequests.length === 0 ? (
            <div className="p-4 text-center text-sm text-secondary">
              Không có lời mời kết bạn mới
            </div>
          ) : (
            pendingRequests.map((req) => (
              <ListItem
                key={req.id}
                label={req.sender.username}
                description={req.sender.email}
                endContent={
                  <span className="flex items-center gap-1">
                    <IconButton variant="ghost" size="sm" label="Chấp nhận" tooltip="Chấp nhận" icon={<Check size={16} className="text-success" />} onClick={() => handleAcceptRequest(req.id)} />
                    <IconButton variant="ghost" size="sm" label="Từ chối" tooltip="Từ chối" icon={<X size={16} className="text-error" />} onClick={() => handleRejectRequest(req.id)} />
                  </span>
                }
              />
            ))
          )}
        </div>
      </Dialog>
    </>
  );
}
