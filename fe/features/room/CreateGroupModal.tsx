 'use client';

import { useState, useEffect } from 'react';
import { X, Plus } from 'lucide-react';
import { friendsApi, roomsApi } from '@/lib/api';
import { useChatStore } from '@/store/chatStore';
import { useUiStore } from '@/store/uiStore';

import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Avatar } from '@/components/ui/Avatar';

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGroupCreated?: () => void;
}

export function CreateGroupModal({ isOpen, onClose, onGroupCreated }: CreateGroupModalProps) {
  const rooms = useChatStore(s => s.rooms);
  const setRooms = useChatStore(s => s.setRooms);
  const setCurrentRoomId = useChatStore(s => s.setCurrentRoomId);
  const showToast = useUiStore((state) => state.showToast);
  const [groupName, setGroupName] = useState('');
  const [friends, setFriends] = useState<any[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const fetchFriends = async () => {
      try {
        setIsLoading(true);
        const friendList = (await friendsApi.getFriendList()) as any[];
        setFriends(friendList);
      } catch (error) {
        console.error('Failed to fetch friends:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchFriends();
  }, [isOpen]);

  const toggleMember = (friendId: string) => {
    setSelectedMembers((prev) => {
      const next = new Set(prev);
      if (next.has(friendId)) next.delete(friendId);
      else next.add(friendId);
      return next;
    });
  };

  const handleCreateGroup = async () => {
    if (!groupName.trim()) {
      showToast('Vui lòng nhập tên nhóm.', 'error');
      return;
    }

    if (selectedMembers.size < 2) {
      showToast('Vui lòng chọn ít nhất 2 thành viên.', 'error');
      return;
    }

    try {
      setIsCreating(true);
      const newRoom = await roomsApi.createRoom({
        name: groupName,
        members: Array.from(selectedMembers),
      });

      setRooms([...rooms, newRoom]);
      setCurrentRoomId(newRoom.id);

      // Reset form
      setGroupName('');
      setSelectedMembers(new Set());
      onClose();
      onGroupCreated?.();
      showToast('Tạo nhóm thành công.', 'success');
    } catch (error) {
      console.error('Failed to create group:', error);
      showToast('Tạo nhóm thất bại.', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const hasGroupName = groupName.trim().length > 0;
  const hasEnoughMembers = selectedMembers.size >= 2;

  return (
    <Dialog aria-label="Tạo nhóm" isOpen={isOpen} onOpenChange={(o) => { if (!o && !isCreating) onClose(); }} width={448} padding={0}>
      <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-border p-4">
              <h2 className="text-lg font-bold text-primary ">Tạo nhóm chat</h2>
              <IconButton variant="ghost" size="sm" label="Đóng" icon={<X size={16} />} onClick={onClose} isDisabled={isCreating} />
            </div>

            {/* Content */}
            <div className="p-4 space-y-4">
              {/* Group Name Input */}
              <div>
                <TextInput
                  label="Tên nhóm *"
                  width="100%"
                  value={groupName}
                  onChange={(v) => setGroupName(v)}
                  placeholder="Nhập tên nhóm…"
                  isDisabled={isCreating}
                />
                {!hasGroupName && (
                  <p className="mt-2 text-xs text-error">Bạn cần nhập tên nhóm trước khi tạo.</p>
                )}
              </div>

              {/* Members Selection */}
              <div>
                <label className="mb-2 block text-sm font-medium text-primary ">
                  Chọn thành viên ({selectedMembers.size} đã chọn, tối thiểu 2)
                </label>
                <div className="max-h-64 overflow-y-auto custom-scrollbar">

                  {isLoading ? (
                    <div className="p-4 text-center text-sm text-secondary ">Đang tải danh sách bạn bè…</div>
                  ) : friends.length === 0 ? (
                    <div className="p-4 text-center text-sm text-secondary ">Bạn chưa có bạn bè</div>
                  ) : (
                    friends.map((friend) => (
                      <label
                        key={friend.id}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition border-b border-border last:border-0 hover:bg-accent-muted cursor-pointer ${
                          selectedMembers.has(friend.id) ? 'bg-accent-muted ' : ''
                        }`}
                      >

                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={selectedMembers.has(friend.id)}
                            onChange={() => toggleMember(friend.id)}
                            disabled={isCreating}
                              className="h-4 w-4 rounded border-border text-accent focus:ring-accent "
                          />
                          <Avatar 
                            src={friend.avatar_url} 
                            name={friend.username} 
                            size="sm" 
                            status={friend.status} 
                            showStatus={false} 
                          />

                          <div className="flex-1 min-w-0">
                            <div className="truncate font-medium text-primary ">{friend.username}</div>
                            <div className="truncate text-xs text-secondary ">{friend.email}</div>
                          </div>
                        </div>
                      </label>
                    ))
                  )}
                </div>
                {!hasEnoughMembers && (
                  <p className="mt-2 text-xs text-error">
                    Hãy chọn ít nhất 2 thành viên để tạo nhóm.
                  </p>
                )}
              </div>

              {/* Selected Members Tags */}
              {selectedMembers.size > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Array.from(selectedMembers).map((memberId) => {
                    const friend = friends.find((f) => f.id === memberId);
                    return (
                      <div
                        key={memberId}
                        className="flex items-center gap-2 rounded-full border border-border bg-accent-muted px-3 py-1 text-sm font-medium text-primary"
                      >
                        {friend?.username}
                        <button
                          onClick={() => toggleMember(memberId)}
                          className="hover:text-primary/80"
                          disabled={isCreating}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex gap-3 border-t border-border p-4 ">
              <Button variant="secondary" width="100%" label="Hủy" isDisabled={isCreating} onClick={onClose} />
              <Button
                variant="primary"
                width="100%"
                icon={isCreating ? undefined : <Plus size={16} />}
                label={isCreating ? 'Đang tạo…' : 'Tạo nhóm'}
                isLoading={isCreating}
                isDisabled={!hasGroupName || !hasEnoughMembers}
                onClick={handleCreateGroup}
              />
            </div>

      </div>
    </Dialog>
  );
}
