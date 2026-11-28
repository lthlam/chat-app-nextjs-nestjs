'use client';

import { UserPlus, Users } from 'lucide-react';
import { TextInput } from '@astryxdesign/core/TextInput';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useRoomList } from './RoomListContext';
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useChatStore } from '@/store/chatStore';

const CreateGroupModal = dynamic(() => import('@/features/room/CreateGroupModal').then(mod => mod.CreateGroupModal), { ssr: false });
const AddFriendModal = dynamic(() => import('@/features/friends/AddFriendModal').then(mod => mod.AddFriendModal), { ssr: false });

export function RoomListHeader() {
  const { search, setSearch } = useRoomList();
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [isAddFriendOpen, setIsAddFriendOpen] = useState(false);
  const { setTab } = useRoomList();

  return (
    <div className="p-2 border-b border-border">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <TextInput
            label="Tìm kiếm"
            isLabelHidden
            size="sm"
            width="100%"
            startIcon="search"
            placeholder="Tìm kiếm…"
            value={search}
            onChange={(v) => setSearch(v)}
          />
        </div>
        <div className="flex shrink-0 items-center gap-0.5 ml-1">
          <IconButton variant="ghost" label="Thêm bạn" tooltip="Thêm bạn"
            icon={<UserPlus size={18} />} onClick={() => setIsAddFriendOpen(true)} />
          <IconButton variant="ghost" label="Tạo nhóm" tooltip="Tạo nhóm"
            icon={<Users size={18} />} onClick={() => setIsCreateGroupOpen(true)} />
        </div>
      </div>

      <CreateGroupModal
        isOpen={isCreateGroupOpen}
        onClose={() => setIsCreateGroupOpen(false)}
        onGroupCreated={() => setTab('chats')}
      />
      <AddFriendModal
        isOpen={isAddFriendOpen}
        onClose={() => setIsAddFriendOpen(false)}
      />
    </div>
  );
}

export function RoomListTabs() {
  const { tab, setTab, pendingRequests } = useRoomList();

  return (
    <div className="p-2 border-b border-border">
      <SegmentedControl label="Danh mục" layout="fill" value={tab} onChange={(v) => setTab(v as 'chats' | 'friends')}>
        <SegmentedControlItem value="chats" label="Trò chuyện" />
        <SegmentedControlItem
          value="friends"
          label={pendingRequests.length > 0 ? 'Bạn bè •' : 'Bạn bè'}
        />
      </SegmentedControl>
    </div>
  );
}

export function RoomListSubTabs() {
  const { tab, chatFilter, setChatFilter } = useRoomList();
  const rooms = useChatStore(s => s.rooms);

  if (tab !== 'chats') return null;
  const hasUnread = rooms.some((r: any) => r.last_message?.is_unread_for_me);

  return (
    <div className="px-2 py-2 border-b border-border">
      <SegmentedControl label="Bộ lọc" size="sm" layout="fill" value={chatFilter} onChange={(v) => setChatFilter(v as 'all' | 'unread' | 'groups')}>
        <SegmentedControlItem value="all" label="Tất cả" />
        <SegmentedControlItem value="unread" label={hasUnread ? 'Chưa đọc •' : 'Chưa đọc'} />
        <SegmentedControlItem value="groups" label="Nhóm" />
      </SegmentedControl>
    </div>
  );
}
