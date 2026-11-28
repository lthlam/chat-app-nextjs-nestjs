'use client';

import { useState, useEffect, useCallback } from 'react';
import { Image as ImageIcon, Link as LinkIcon, ChevronRight, Play, Mic, ChevronLeft, Ban, ShieldAlert } from 'lucide-react';
import { messagesApi, Message, roomsApi, usersApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';


import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { motion, useIsPresent } from 'framer-motion';

const URL_REGEX = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;

interface RoomDetailsSidebarProps {
  roomId: string | null;
  isGroup?: boolean;
  onClose?: () => void;
}

export function RoomDetailsSidebar({ roomId, isGroup, onClose }: RoomDetailsSidebarProps) {
  const user = useAuthStore(s => s.user);
  const blockedUsers = useAuthStore(s => s.blockedUsers);
  const addBlockedUser = useAuthStore(s => s.addBlockedUser);
  const removeBlockedUser = useAuthStore(s => s.removeBlockedUser);
  const showToast = useUiStore(state => state.showToast);
  const requestConfirm = useUiStore(state => state.requestConfirm);

  const [activeTab, setActiveTab] = useState<'media' | 'links'>('media');
  const [media, setMedia] = useState<Message[]>([]);
  const [links, setLinks] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [roomMembers, setRoomMembers] = useState<any[]>([]);
  const [isAnimationFinished, setIsAnimationFinished] = useState(false);
  const isPresent = useIsPresent();


  useEffect(() => {
    if (!roomId) return;
    roomsApi.getMembers(roomId).then(setRoomMembers).catch(console.error);
  }, [roomId]);

  const otherPerson = !isGroup ? roomMembers.find(m => m.id !== user?.id) : null;
  const isBlocked = otherPerson && blockedUsers.includes(otherPerson.id);

  const handleBlockConfirm = async () => {
    if (!otherPerson) return;
    
    const accepted = await requestConfirm({
      title: isBlocked ? "Bỏ chặn người dùng" : "Chặn người dùng",
      message: isBlocked 
        ? `Bạn có chắc muốn bỏ chặn ${otherPerson.username}?` 
        : `Bạn có chắc muốn chặn ${otherPerson.username}? Hai bạn sẽ tự động hủy kết bạn và không thể nhắn tin/gọi điện cho nhau.`,
      confirmText: isBlocked ? "Bỏ chặn" : "Chặn ngay",
      cancelText: "Hủy",
    });

    if (!accepted) return;

    try {
      if (isBlocked) {
        await usersApi.unblockUser(otherPerson.id);
        removeBlockedUser(otherPerson.id);
        showToast('Đã bỏ chặn người dùng này', 'success');
      } else {
        await usersApi.blockUser(otherPerson.id);
        addBlockedUser(otherPerson.id);
        showToast('Đã chặn người dùng này', 'success');
      }
    } catch {
      showToast('Thao tác thất bại', 'error');
    }
  };


  const loadData = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    try {
      const [mediaData, msgData] = await Promise.all([
        messagesApi.getMedia(roomId),
        messagesApi.getMessages(roomId, 100)
      ]);
      setMedia(mediaData);
      const foundLinks: string[] = [];
      msgData.data.forEach(m => {
        if (m.type === 'text') {
          const mLinks = m.content.match(URL_REGEX);
          if (mLinks) foundLinks.push(...mLinks);
        }
      });
      setLinks(Array.from(new Set(foundLinks)));
    } catch (e) {
      console.error('Failed to load room details:', e);
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!roomId) return;
    const socket = getSocket();

    const handleNewMessage = (msg: Message) => {
      const msgRoomId = (msg as any).roomId || (msg as any).room?.id;
      if (msgRoomId !== roomId) return;

      if (['image', 'video', 'album', 'voice'].includes(msg.type)) {
        setMedia(prev => {
          if (prev.some(m => m.id === msg.id)) return prev;
          return [msg, ...prev];
        });
      } else if (msg.type === 'text') {
        const mLinks = msg.content.match(URL_REGEX);
        if (mLinks) {
          setLinks(prev => {
            const newLinks = mLinks.filter(l => !prev.includes(l));
            if (newLinks.length === 0) return prev;
            return [...newLinks, ...prev];
          });
        }
      }
    };

    socket.on('new-message', handleNewMessage);
    return () => {
      socket.off('new-message', handleNewMessage);
    };
  }, [roomId]);

  if (!roomId) return null;

  return (
    <>
      {/* Backdrop for mobile */}
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-on-light/30 z-40 xl:hidden"
        onClick={onClose}
      />

      <motion.div 
        initial={{ x: '100%', opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: '100%', opacity: 0 }}
        transition={{ duration: 0.25, ease: [0.33, 1, 0.68, 1] }}
        onAnimationComplete={() => setIsAnimationFinished(true)}
        className="relative h-full shrink-0 border-border bg-surface border-l flex flex-col z-50 shadow-2xl md:shadow-none overflow-hidden w-[320px] will-change-transform"
      >
        {/* Header with Back Arrow */}
        <div className="px-3 py-1 flex items-center">
          <IconButton variant="ghost" size="sm" label="Quay lại" tooltip="Quay lại" icon={<ChevronLeft size={18} />} onClick={onClose} />
        </div>

        {/* Tabs */}
        <div className="m-3">
          <SegmentedControl label="Media và liên kết" layout="fill" value={activeTab} onChange={(v) => setActiveTab(v as 'media' | 'links')}>
            <SegmentedControlItem value="media" label="Ảnh/Video" icon={<ImageIcon size={14} />} />
            <SegmentedControlItem value="links" label="Liên kết" icon={<LinkIcon size={14} />} />
          </SegmentedControl>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 xl:p-4 custom-scrollbar">
          {!isPresent || !isAnimationFinished || loading ? (
            <div className="flex items-center justify-center h-32">
              <Spinner size="lg" />
            </div>
          ) : activeTab === 'media' ? (
            media.length === 0 ? (
              <div className="text-center py-10 text-secondary text-sm">Chưa có media nào</div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {media.flatMap((item) => {
                  if (item.type === 'album') {
                    try {
                      const urls = JSON.parse(item.content);
                      return urls.map((url: string, idx: number) => ({
                        id: `media-album-${item.id}-${idx}`,
                        content: url,
                        type: 'image'
                      }));
                    } catch {
                      return [];
                    }
                  }
                  return [{ ...item, id: `media-item-${item.id}` }];
                }).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="relative aspect-square rounded-lg overflow-hidden border border-border group bg-on-light flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-accent"
                    onClick={() => window.open(item.content, '_blank')}
                  >
                    {item.type === 'voice' ? (
                      <div className="w-full h-full bg-purple-subtle flex flex-col items-center justify-center gap-1 text-purple-vivid">
                        <Mic className="w-6 h-6" />
                        <span className="text-[8px] font-bold uppercase">Ghi âm</span>
                      </div>

                    ) : item.type === 'video' ? (
                      <video src={item.content} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                    ) : (
                      <img width={400} height={400} src={item.content} alt="media" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                    )}
                    {item.type === 'video' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-on-light/30 group-hover:bg-on-light/20 transition-colors">
                        <div className="w-8 h-8 rounded-full bg-on-dark/30 backdrop-blur-sm flex items-center justify-center text-on-dark">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {links.length === 0 ? (
                <div className="text-center py-10 text-secondary text-sm">Chưa có link nào</div>
              ) : (
                links.map((link, i) => (
                  <a
                    key={`sidebar-link-${i}-${link.substring(0, 10)}`}
                    href={link.startsWith('http') ? link : `https://${link}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-3.5 rounded-2xl bg-surface hover:bg-tint-hover transition border border-border hover:border-border-strong group shadow-sm"
                  >
                    <div className="w-10 h-10 rounded-full bg-accent-muted flex items-center justify-center text-accent shrink-0">
                      <LinkIcon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-primary truncate group-hover:text-accent transition-colors">
                        {link}
                      </p>
                      <p className="text-[10px] text-secondary truncate tracking-tight font-extrabold uppercase">Mở liên kết</p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-secondary group-hover:text-accent transition-transform group-hover:translate-x-0.5" />
                  </a>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        {!isGroup && otherPerson && (
          <div className="p-4 border-t border-border">
            <Button
              variant={isBlocked ? 'primary' : 'secondary'}
              width="100%"
              label={isBlocked ? 'Bỏ chặn người dùng' : 'Chặn người dùng'}
              icon={isBlocked ? <ShieldAlert size={16} /> : <Ban size={16} />}
              onClick={handleBlockConfirm}
            />
            <p className="mt-2 text-[10px] text-center text-secondary ">
              {isBlocked 
                ? "Bạn có thể bỏ chặn để tiếp tục trò chuyện." 
                : "Khi chặn, hai bạn sẽ không thể nhắn tin hay gọi điện cho nhau."}
            </p>
          </div>
        )}
      </motion.div>
    </>
  );
}

