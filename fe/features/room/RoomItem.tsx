'use client';

import { memo } from 'react';
import { Users, Trash2 } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { formatLastMessageTime } from '@/utils/timeAgo';
import { ListItem } from '@astryxdesign/core/List';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Badge } from '@astryxdesign/core/Badge';
import { Avatar } from '@/components/ui/Avatar';

interface RoomItemProps {
  room: any;
  currentRoomId: string | null;
  onSelect: (roomId: string) => void;
  onDeleteChat?: (roomId: string, e: React.MouseEvent) => void;
  getRoomDisplayName: (room: any) => string;
  getLastMessagePreview: (room: any) => string;
}

export const RoomItem = memo(function RoomItem({ room, currentRoomId, onSelect, onDeleteChat, getRoomDisplayName, getLastMessagePreview }: RoomItemProps) {
  const user = useAuthStore(s => s.user);
  const otherUser = !room.is_group_chat
    ? room.members?.find((m: any) => m.id !== user?.id)
    : null;
  const displayRoomName = getRoomDisplayName(room);
  const dmStatus = otherUser?.status || 'offline';
  const isUnread = Boolean(room.last_message?.is_unread_for_me);

  return (
    <div className="group">
      <ListItem
        isSelected={currentRoomId === room.id}
        onClick={() => onSelect(room.id)}
        startContent={
          <Avatar
            src={otherUser?.avatar_url || room.avatar_url}
            name={displayRoomName}
            size="md"
            status={dmStatus}
            showStatus={!room.is_group_chat}
          />
        }
        label={
          <span className={`flex items-center gap-1 ${isUnread ? 'font-bold' : 'font-medium'} text-primary`}>
            {room.is_group_chat && <Users className="w-3.5 h-3.5 text-secondary flex-shrink-0" />}
            <span className="truncate">{displayRoomName}</span>
          </span>
        }
        description={
          <span className={isUnread ? 'font-semibold text-primary' : 'text-secondary'}>{getLastMessagePreview(room)}</span>
        }
        endContent={
          <span className="flex flex-col items-end gap-1">
            <span className="relative flex h-6 items-center justify-end">
              {room.last_message && (
                <span className="text-[10px] text-secondary whitespace-nowrap transition-opacity group-hover:opacity-0">
                  {formatLastMessageTime(room.last_message.created_at)}
                </span>
              )}
              {onDeleteChat && (
                <span className="absolute right-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                  <IconButton
                    variant="ghost"
                    size="sm"
                    label="Xóa cuộc trò chuyện"
                    tooltip="Xóa cuộc trò chuyện"
                    icon={<Trash2 size={14} />}
                    onClick={(e) => { e.stopPropagation(); onDeleteChat?.(room.id, e as unknown as React.MouseEvent); }}
                  />
                </span>
              )}
            </span>
            {isUnread && <Badge variant="info" label="Mới" />}
          </span>
        }
      />
    </div>
  );
});
