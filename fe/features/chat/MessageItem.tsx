'use client';

import { Message, User } from '@/lib/api';
import { Pin, Forward } from 'lucide-react';
import React, { memo } from 'react';
import { useChatStore } from '@/store/chatStore';
import { useUiStore } from '@/store/uiStore';
import { MessageMediaPreview } from '@/features/chat/MessageMediaPreview';
import { MessageActionMenu } from '@/features/chat/MessageActionMenu';
import { Avatar } from '@/components/ui/Avatar';
import { ChatMessage, ChatMessageBubble, ChatMessageMetadata } from '@astryxdesign/core/Chat';

interface MessageItemProps {
  message: Message;
  currentUser: User | null;
  isLatestOwnMessage: boolean;
  highlightedMessageId: string | null;

  isActiveSearchTarget: boolean;
  deferredSearchQuery: string;
  onJumpToMessage: (id: string) => void;
  onOpenActionMenu: (id: string) => void;
  onScheduleCloseActionMenu: (id: string) => void;
  onScheduleOpenReactionPicker: (id: string) => void;
  onScheduleCloseReactionPicker: (id: string) => void;
  onOpenReactionPicker: (id: string) => void;
  onReactionSelect: (id: string, emoji: string) => void;
  onReply: (message: Message) => void;
  onDelete: (id: string) => void;
  onForward?: (id: string) => void;
  onTogglePin: (id: string, isPinned: boolean) => void;
  onRemoveReaction: (messageId: string, reactionId: string) => void;
  renderHighlightedText: (text: string, highlight: boolean, mentions?: any[]) => React.ReactNode;
  lastSeenByUsers?: User[];
  /** First message of a same-sender run: the avatar and name are shown here. */
  isFirstInGroup?: boolean;
}

const MessageItemBase = memo(function MessageItemBase({
  message,
  currentUser,
  isLatestOwnMessage,
  highlightedMessageId,

  isActiveSearchTarget,
  onJumpToMessage,
  onOpenActionMenu,
  onScheduleCloseActionMenu,
  onScheduleOpenReactionPicker,
  onScheduleCloseReactionPicker,
  onOpenReactionPicker,
  onReactionSelect,
  onReply,
  onDelete,
  onForward,
  onTogglePin,
  onRemoveReaction,
  renderHighlightedText,
  lastSeenByUsers = [],
  variant = 'default',
  isFirstInGroup = true,
}: MessageItemProps & { variant?: 'default' | 'grouped' }) {
  // Only animate messages that just arrived; history rendered on open/prepend appears instantly.
  const isFresh = Date.now() - new Date(message.created_at).getTime() < 4000;
  const hideTimestamp = variant === 'grouped';
  const hideAvatar = !isFirstInGroup;
  // Derived booleans: hovering one message must not re-render every other message in the list.
  const isActionMenuActive = useUiStore(s => s.activeActionMenuMessageId === message.id);
  const isReactionPickerActive = useUiStore(s => s.reactionPickerFor === message.id);
  const activeActionMenuMessageId = isActionMenuActive ? message.id : null;
  const reactionPickerFor = isReactionPickerActive ? message.id : null;

  const isCurrentUser = currentUser?.id === message.sender.id;
  
  const isImageLikeContent = (content?: string) => {
    if (!content || typeof content !== 'string') return false;
    return (
      content.startsWith('data:image/') ||
      /\/uploads\/chat\/.+\.(jpg|jpeg|png|gif|webp|svg)$/i.test(content) ||
      /\.(jpg|jpeg|png|gif|webp|svg)(\?.*)?$/i.test(content)
    );
  };

  const isImageMessage = message.type === 'image' || isImageLikeContent(message.content);
  const isVideoMessage = message.type === 'video';
  const isAlbumMessage = message.type === 'album';
  const isMediaMessage = isImageMessage || isVideoMessage || isAlbumMessage;

  const formattedTime = (() => {
    const d = new Date(message.created_at);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.floor((today.getTime() - msgDay.getTime()) / (1000 * 60 * 60 * 24));
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    if (diffDays === 0) return time;
    if (diffDays === 1) return `Hôm qua ${time}`;
    if (diffDays < 7) {
      const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
      return `${days[d.getDay()]} ${time}`;
    }
    return `${d.getDate().toString().padStart(2,'0')}/${(d.getMonth()+1).toString().padStart(2,'0')} ${time}`;
  })();

  const setSelectedUserProfileUser = useChatStore(s => s.setSelectedUserProfileUser);

  const seen = isCurrentUser && lastSeenByUsers.length > 0;
  const status = isCurrentUser && isLatestOwnMessage && !seen
    ? (message.delivered_at ? 'delivered' : message.id.startsWith('temp-') ? 'sending' : 'sent')
    : seen ? 'read' : undefined;

  const metadata = (!hideTimestamp || seen || status) ? (
    <ChatMessageMetadata
      timestamp={hideTimestamp ? undefined : formattedTime}
      status={seen ? undefined : status}
      footer={seen ? (
        <span className="flex -space-x-1.5">
          {lastSeenByUsers.slice(0, 3).map((u) => (
            <span key={u.id} title={u.username} className="inline-flex rounded-full ring-2 ring-surface">
              <Avatar src={u.avatar_url} name={u.username} size={16} />
            </span>
          ))}
          {lastSeenByUsers.length > 3 && (
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[9px] font-bold text-primary ring-2 ring-surface">
              +{lastSeenByUsers.length - 3}
            </span>
          )}
        </span>
      ) : undefined}
    />
  ) : undefined;

  const reactionGroups = (() => {
    const emojiGroups = new Map<string, { users: string[]; userReacted: boolean; reactionId?: string }>();
    (message.reactions || []).forEach((reaction) => {
      if (!emojiGroups.has(reaction.emoji)) emojiGroups.set(reaction.emoji, { users: [], userReacted: false });
      const group = emojiGroups.get(reaction.emoji)!;
      group.users.push(reaction.user.username);
      if (reaction.user.id === currentUser?.id) {
        group.userReacted = true;
        group.reactionId = reaction.id;
      }
    });
    return Array.from(emojiGroups);
  })();

  return (
    <div
      className={`relative group${isFresh ? ' msg-enter' : ''}`}
      style={{ zIndex: (isActionMenuActive || isReactionPickerActive) ? 200 : 'auto' }}
      data-message-id={message.id}
    >
      <ChatMessage
        sender={isCurrentUser ? 'user' : 'assistant'}
        density="compact"
        name={!isCurrentUser && isFirstInGroup ? message.sender.username : undefined}
        avatar={!isCurrentUser ? (
          <div className="w-8 cursor-pointer hover:opacity-80 transition" onClick={() => setSelectedUserProfileUser(message.sender)}>
            {!hideAvatar && <Avatar src={message.sender.avatar_url} name={message.sender.username} size="sm" />}
          </div>
        ) : undefined}
        metadata={metadata}
      >
        <div
          className={`relative max-w-full cursor-context-menu ${message.deleted_at ? 'opacity-60 grayscale' : ''} ${
            highlightedMessageId === String(message.id) ? 'rounded-xl ring-4 ring-accent ring-offset-2 ring-offset-body' : ''
          } transition duration-300`}
          onMouseEnter={() => onOpenActionMenu(message.id)}
          onMouseLeave={() => onScheduleCloseActionMenu(message.id)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onOpenActionMenu(message.id);
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            onOpenActionMenu(message.id);
          }}
        >
          {message.is_pinned && (
            <div
              className={`absolute -top-1.5 ${isCurrentUser ? '-left-1.5' : '-right-1.5'} z-10 w-5 h-5 bg-warning rounded-full flex items-center justify-center shadow-md border-2 border-surface`}
              title="Tin nhắn đã ghim"
            >
              <Pin className="h-2.5 w-2.5 text-on-dark fill-current" />
            </div>
          )}

          <ChatMessageBubble variant={isMediaMessage ? 'ghost' : 'filled'}>
            <div className={message.type === 'text' ? 'break-words' : 'break-all'}>
              {message.is_forwarded && (
                <div className="flex items-center gap-1 mb-1 text-[11px] text-secondary font-medium italic">
                  <Forward className="w-3 h-3" />
                  <span>Chuyển tiếp</span>
                </div>
              )}
              <MessageMediaPreview
                message={message}
                isCurrentUser={isCurrentUser}
                onJumpToMessage={onJumpToMessage}
                renderHighlightedText={renderHighlightedText}
                isActiveSearchTarget={isActiveSearchTarget}
              />
            </div>
          </ChatMessageBubble>

          <MessageActionMenu
            message={message}
            isCurrentUser={isCurrentUser}
            activeActionMenuMessageId={activeActionMenuMessageId}
            reactionPickerFor={reactionPickerFor}
            onOpenActionMenu={onOpenActionMenu}
            onScheduleCloseActionMenu={onScheduleCloseActionMenu}
            onScheduleOpenReactionPicker={onScheduleOpenReactionPicker}
            onScheduleCloseReactionPicker={onScheduleCloseReactionPicker}
            onOpenReactionPicker={onOpenReactionPicker}
            onReactionSelect={onReactionSelect}
            onReply={onReply}
            onDelete={onDelete}
            onForward={onForward}
            onTogglePin={onTogglePin}
          />
        </div>

        {reactionGroups.length > 0 && (
          <div className={`flex flex-wrap gap-1 mt-1 ${isCurrentUser ? 'justify-end' : 'justify-start'}`}>
            {reactionGroups.map(([emoji, group]) => (
              <button
                key={emoji}
                onClick={() => group.reactionId && group.userReacted && onRemoveReaction(message.id, group.reactionId)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border transition-colors ${
                  group.userReacted
                    ? 'bg-accent-muted text-accent border-accent'
                    : 'bg-surface text-secondary border-border hover:bg-tint-hover'
                }`}
                title={group.users.join(', ')}
              >
                <span>{emoji}</span>
                <span>{group.users.length}</span>
              </button>
            ))}
          </div>
        )}
      </ChatMessage>
    </div>
  );
});

export const MessageItem = Object.assign(MessageItemBase, {
  Grouped: (props: MessageItemProps) => (
    <MessageItemBase {...props} variant="grouped" />
  ),
});

MessageItem.displayName = 'MessageItem';
