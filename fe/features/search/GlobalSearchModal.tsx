'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { MessageSquare, ChevronDown, ChevronRight } from 'lucide-react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Badge } from '@astryxdesign/core/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { useChatStore } from '@/store/chatStore';
import { messagesApi } from '@/lib/api';

interface SearchResult {
  id: string;
  content: string;
  created_at: string;
  sender: { id: string; username: string; avatar_url?: string };
  room?: { id: string; name?: string; is_group_chat?: boolean; avatar_url?: string; members?: Array<{ id: string; username: string; avatar_url?: string }> };
}

interface RoomGroup {
  roomId: string;
  roomName: string;
  roomAvatar?: string;
  isGroup: boolean;
  messages: SearchResult[];
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ isOpen, onClose }: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [expandedRoomId, setExpandedRoomId] = useState<string | null>(null);
  const setCurrentRoomId = useChatStore(s => s.setCurrentRoomId);
  const setPendingJumpMessageId = useChatStore(s => s.setPendingJumpMessageId);
  const markRoomAsRead = useChatStore(s => s.markRoomAsRead);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setResults([]);
      setExpandedRoomId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setExpandedRoomId(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const hits = await messagesApi.globalSearch(query);
        setResults(hits as unknown as SearchResult[]);
        setExpandedRoomId(null);
      } catch (err) {
        console.error('Failed to global search', err);
      } finally {
        setIsLoading(false);
      }
    }, 500);

    return () => { if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current); };
  }, [query]);

  // Group results by room
  const roomGroups = useMemo<RoomGroup[]>(() => {
    const map = new Map<string, RoomGroup>();

    for (const msg of results) {
      const roomId = msg.room?.id || 'unknown';
      if (!map.has(roomId)) {
        const room = msg.room;
        // For DM: show other person's name
        const roomName = room?.is_group_chat
          ? (room?.name || 'Nhóm chat')
          : (room?.members?.find((m) => m.id !== msg.sender.id)?.username || msg.sender.username);

        const roomAvatar = room?.is_group_chat
          ? room?.avatar_url
          : (room?.members?.find((m) => m.id !== msg.sender.id)?.avatar_url || msg.sender.avatar_url);

        map.set(roomId, {
          roomId,
          roomName,
          roomAvatar,
          isGroup: room?.is_group_chat || false,
          messages: [],
        });
      }
      map.get(roomId)!.messages.push(msg);
    }

    return Array.from(map.values());
  }, [results]);

  const handleResultClick = (msg: SearchResult) => {
    const roomId = msg.room?.id;
    if (!roomId) return;

    markRoomAsRead(roomId);
    setCurrentRoomId(roomId);
    setPendingJumpMessageId(msg.id);
    onClose();
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={(o) => { if (!o) onClose(); }} width={560}>
      <DialogHeader
        title="Tra cứu toàn cục"
        subtitle="Tìm kiếm tin nhắn trong tất cả đoạn chat"
        onOpenChange={(o) => { if (!o) onClose(); }}
      />
      <div className="pt-3">
        <TextInput
          label="Từ khóa"
          isLabelHidden
          startIcon="search"
          hasAutoFocus
          hasClear
          isLoading={isLoading}
          value={query}
          onChange={setQuery}
          placeholder="Nhập từ khóa cần tìm…"
        />
      </div>

      <div className="max-h-[60vh] overflow-y-auto overscroll-contain">
        {query && !isLoading && results.length === 0 && (
          <div className="p-8 text-center text-sm text-secondary">Không tìm thấy kết quả nào.</div>
        )}

        {!query && (
          <div className="p-8 text-center text-sm text-secondary flex flex-col items-center gap-3">
            <MessageSquare className="w-10 h-10 opacity-30" />
            Bắt đầu gõ để tìm kiếm tin nhắn
          </div>
        )}

        {roomGroups.length > 0 && (
          <div className="p-2 space-y-1">
            <div className="px-3 py-2 text-xs text-secondary font-semibold">
              Tìm thấy {results.length} kết quả trong {roomGroups.length} đoạn chat
            </div>

            {roomGroups.map((group) => {
              const isExpanded = expandedRoomId === group.roomId;
              return (
                <div key={group.roomId} className="rounded-lg overflow-hidden">
                  <button
                    onClick={() => setExpandedRoomId(isExpanded ? null : group.roomId)}
                    className="w-full text-left px-3 py-2.5 flex items-center gap-3 hover:bg-surface transition-colors rounded-lg"
                  >
                    <Avatar src={group.roomAvatar} name={group.roomName} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-primary truncate">{group.roomName}</span>
                        {group.isGroup && <Badge label="Nhóm" />}
                      </div>
                      <p className="text-xs text-secondary mt-0.5">{group.messages.length} kết quả trùng khớp</p>
                    </div>
                    <div className="shrink-0 text-secondary">
                      {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="ml-6 border-l-2 border-border pl-3 pb-2 space-y-0.5">
                      {group.messages.map((msg) => (
                        <button
                          key={msg.id}
                          onClick={() => handleResultClick(msg)}
                          className="w-full text-left px-3 py-2 rounded-lg hover:bg-surface transition-colors flex items-start gap-3"
                        >
                          <Avatar src={msg.sender.avatar_url} name={msg.sender.username} size="xs" className="mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="font-semibold text-xs text-primary">{msg.sender.username}</span>
                              <span className="text-[10px] text-secondary">
                                {new Date(msg.created_at).toLocaleDateString('vi-VN')}
                              </span>
                            </div>
                            <p className="text-sm text-secondary line-clamp-2 leading-snug">{msg.content}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
