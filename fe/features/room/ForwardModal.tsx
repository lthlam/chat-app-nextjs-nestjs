'use client';

import { useState, useDeferredValue } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { ListItem } from '@astryxdesign/core/List';
import { useChatStore } from '@/store/chatStore';
import { useAuthStore } from '@/store/authStore';
import { getSocket } from '@/lib/socket';
import { X, Forward as ForwardIcon, Check } from 'lucide-react';
import { useUiStore } from '@/store/uiStore';
import { Avatar } from '@/components/ui/Avatar';

interface ForwardModalProps {
  isOpen: boolean;
  onClose: () => void;
  messageId: string;
}

export function ForwardModal({ isOpen, onClose, messageId }: ForwardModalProps) {
  const rooms = useChatStore(s => s.rooms);
  const user = useAuthStore(s => s.user);
  const showToast = useUiStore((state) => state.showToast);
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);

  const getRoomName = (room: any) => {
    if (room.is_group_chat) {
      return `[Nhóm] ${room.name || room.members?.map((m: any) => m.username).join(', ') || 'Chưa đặt tên'}`;
    }
    return room.members?.find((m: any) => m.id !== user?.id)?.username || 'Người dùng';
  };

  const filteredRooms = rooms.filter(room => {
    const name = getRoomName(room);
    return name.toLowerCase().includes(deferredSearch.toLowerCase());
  });

  const toggleRoom = (roomId: string) => {
    setSelectedRooms(prev => 
      prev.includes(roomId) ? prev.filter(r => r !== roomId) : [...prev, roomId]
    );
  };

  const handleForward = async () => {
    if (selectedRooms.length === 0) return;
    setIsLoading(true);
    try {
      // Forwarding is client-side: the decrypted message is re-encrypted for each target room on send.
      const msg = useChatStore.getState().messages.find((m) => m.id === messageId);
      if (!msg || msg.decrypt_failed) throw new Error('cannot forward');
      const socket = getSocket();
      for (const targetRoomId of selectedRooms) {
        socket.emit('send-message', {
          roomId: targetRoomId,
          content: msg.content,
          type: msg.type,
          is_forwarded: true,
        });
      }
      showToast('Đã chuyển tiếp tin nhắn', 'success');
      setSelectedRooms([]);
      onClose();
    } catch {
      showToast('Chuyển tiếp thất bại', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog aria-label="Chuyển tiếp tin nhắn" isOpen={isOpen} onOpenChange={(o) => { if (!o) onClose(); }} width={448} padding={0}>
      <div className="flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h2 className="text-lg font-semibold text-primary flex items-center gap-2">
            <ForwardIcon className="w-5 h-5 text-secondary" />
            Chuyển tiếp đến
          </h2>
          <IconButton variant="ghost" size="sm" label="Đóng" icon={<X size={16} />} onClick={onClose} />
        </div>

        <div className="p-3 border-b border-border">
          <TextInput
            label="Tìm kiếm"
            isLabelHidden
            width="100%"
            startIcon="search"
            placeholder="Tìm kiếm cuộc trò chuyện…"
            value={searchTerm}
            onChange={(v) => setSearchTerm(v)}
          />
        </div>

        <div className="overflow-y-auto overscroll-contain max-h-80 p-1">
          {filteredRooms.length === 0 ? (
            <p className="text-center text-secondary py-8">Không tìm thấy cuộc trò chuyện nào</p>
          ) : (
            filteredRooms.map((room) => (
              <ListItem
                key={room.id}
                isDisabled={isLoading}
                isSelected={selectedRooms.includes(room.id)}
                onClick={() => toggleRoom(room.id)}
                startContent={
                  <Avatar
                    src={room.avatar_url || room.members?.find((m: any) => m.id !== user?.id)?.avatar_url}
                    name={getRoomName(room)}
                    size="md"
                  />
                }
                label={getRoomName(room)}
                endContent={selectedRooms.includes(room.id) ? <Check size={16} className="text-accent" /> : undefined}
              />
            ))
          )}
        </div>

        <div className="p-3 border-t border-border flex justify-end">
          <Button
            variant="primary"
            label={`Chuyển tiếp ${selectedRooms.length > 0 ? `(${selectedRooms.length})` : ''}`.trim()}
            isDisabled={selectedRooms.length === 0 || isLoading}
            onClick={handleForward}
          />
        </div>
      </div>
    </Dialog>
  );
}
