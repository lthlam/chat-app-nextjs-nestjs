'use client';

import { memo } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { useChatStore } from '@/store/chatStore';
import { Avatar } from '@/components/ui/Avatar';

interface FriendItemProps {
  friend: any;
  onStartChat: (friend: any) => void;
}

export const FriendItem = memo(function FriendItem({ friend, onStartChat }: FriendItemProps) {
  const setSelectedUserProfileUser = useChatStore(s => s.setSelectedUserProfileUser);

  return (
    <div className="w-full text-left px-4 py-3 max-[420px]:px-3 max-[420px]:py-2 hover:bg-surface transition">
      <div className="flex items-center gap-3 max-[420px]:gap-2">
        <div
          className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer hover:opacity-80 transition"
          onClick={() => setSelectedUserProfileUser(friend)}
        >
          <Avatar src={friend.avatar_url} name={friend.username} size="md" />
          <div className="flex-1 min-w-0">
            <div className="font-medium text-primary truncate">{friend.username}</div>
            <div className="text-sm text-secondary truncate">{friend.email}</div>
          </div>
        </div>
        <div className="ml-auto">
          <Button label="Nhắn tin" tooltip="Nhắn tin" variant="ghost" isIconOnly icon={<Send size={16} />} onClick={() => onStartChat(friend)} />
        </div>
      </div>
    </div>
  );
});
