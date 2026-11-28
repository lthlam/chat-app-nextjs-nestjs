'use client';

import React, { useState, useRef } from 'react';
import { Message } from '@/lib/api';
import { Video, Phone, PhoneIncoming, PhoneOutgoing, MapPin, Play } from 'lucide-react';

import { LinkPreview } from '@/components/ui/LinkPreview';

interface MessageMediaPreviewProps {
  message: Message;
  isCurrentUser: boolean;
  onJumpToMessage: (id: string) => void;
  renderHighlightedText: (text: string, highlight: boolean, mentions?: any[]) => React.ReactNode;
  isActiveSearchTarget: boolean;
}

export function MessageMediaPreview({
  message,
  isCurrentUser,
  onJumpToMessage,
  renderHighlightedText,
  isActiveSearchTarget,
}: MessageMediaPreviewProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  const isImageLikeContent = (content?: string) => {
    if (!content || typeof content !== 'string') return false;
    return (
      content.startsWith('data:image/') ||
      /\/uploads\/chat\/.+\.(jpg|jpeg|png|gif|webp|svg)$/i.test(content) ||
      /\.(jpg|jpeg|png|gif|webp|svg)(\?.*)?$/i.test(content)
    );
  };

  const isImageMessage = message.type === 'image' || isImageLikeContent(message.content);
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
  const firstUrl = message.type === 'text' ? message.content.match(urlRegex)?.[0] : null;

  const replyToMessage = message.reply_to;
  const replyPreviewSender = replyToMessage?.sender?.username || 'Tin nhắn';
  const replyIsImage = replyToMessage?.type === 'image' || isImageLikeContent(replyToMessage?.content);
  const replyIsAlbum = replyToMessage?.type === 'album';
  const replyIsVideo = replyToMessage?.type === 'video';
  const replyIsVoice = replyToMessage?.type === 'voice';
  const replyIsCall = replyToMessage?.type === 'call';
  const replyIsLocation = replyToMessage?.type === 'location';

  const replyPreviewContent = (() => {
    if (!replyToMessage) return 'Tin nhắn';
    if (replyToMessage.deleted_at) return 'Tin nhắn đã bị xóa';
    if (replyIsAlbum) return '[Album ảnh]';
    if (replyIsImage) return '[Hình ảnh]';
    if (replyIsVideo) return '[Video]';
    if (replyIsVoice) return '[Tin nhắn thoại]';
    if (replyIsLocation) return '[Vị trí]';
    if (replyIsCall) {
      const content = replyToMessage.content || '';
      return content.includes(':video:') ? '[Cuộc gọi video]' : '[Cuộc gọi thoại]';
    }
    return replyToMessage.content || 'Tin nhắn';
  })();

  const replyQuoteClass = isCurrentUser
    ? 'border-l-2 border-on-dark/60 bg-on-dark/10 text-on-dark hover:bg-on-dark/20'
    : 'border-l-2 border-purple-vivid bg-purple-subtle text-purple-vivid hover:bg-purple-subtle';

  if (message.deleted_at) {
    return <span className="text-secondary italic text-sm text-[10px]">Tin nhắn đã bị xóa</span>;
  }

  if (isImageMessage) {
    return (
      <>
        {replyToMessage && (
          <button
            type="button"
            onClick={() => onJumpToMessage(replyToMessage.id)}
            className={`mx-2 mt-2 mb-2 w-[calc(100%-1rem)] text-left text-xs transition rounded-r-lg px-2 py-1 ${replyQuoteClass}`}
          >
            <div className="flex gap-2 items-center">
              <div className="flex-1 min-w-0">
                <p className={`truncate font-bold ${isCurrentUser ? 'text-on-dark' : 'text-purple-vivid '}`}>
                  {replyPreviewSender}
                </p>
                <p className="truncate opacity-80">{replyPreviewContent}</p>
              </div>
              {(replyIsImage || replyIsAlbum || replyIsVideo) && replyToMessage.content && (
                <div className="shrink-0 w-10 h-10 rounded overflow-hidden bg-on-light/10 relative">
                  {replyIsVideo ? (
                    <div className="w-full h-full relative border border-on-dark/10">
                      <video src={`${replyToMessage.content}#t=0.1`} className="w-full h-full object-cover" preload="metadata" />
                      <div className="absolute inset-0 flex items-center justify-center bg-on-light/20">
                        <Play className="w-4 h-4 text-on-dark fill-current" />
                      </div>
                    </div>
                  ) : replyIsImage ? (
                    <img width={400} height={400} src={replyToMessage.content} alt="Ảnh được trả lời" className="h-full w-full object-cover" />
                  ) : (
                    (() => {
                      try {
                        const urls = JSON.parse(replyToMessage.content);
                        return <img width={400} height={400} src={urls[0]} alt="Ảnh được trả lời" className="h-full w-full object-cover" />;
                      } catch {
                        return null;
                      }
                    })()
                  )}
                </div>
              )}

            </div>
          </button>
        )}
        <button
          type="button"
          onClick={() => window.open(message.content, '_blank')}
          className="block w-full max-w-[240px] max-h-[300px] max-[480px]:max-w-[50vw] rounded-md overflow-hidden shadow-md focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <img width={400} height={400}
            src={message.content}
            alt="Chat image"
            className="w-full h-full object-cover hover:opacity-95 transition-opacity"
          />
        </button>
      </>
    );
  }

  if (message.type === 'voice') {
    return (
      <div className="flex items-center gap-3 min-w-[140px] py-0.5">
        <button 
          onClick={() => {
            if (audioRef.current) {
              if (isPlaying) audioRef.current.pause();
              else audioRef.current.play();
              setIsPlaying(!isPlaying);
            }
          }}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${isCurrentUser ? 'bg-on-dark/20 hover:bg-on-dark/30' : 'bg-purple-subtle hover:bg-purple-subtle '}`}
        >
          <span className="text-lg">{isPlaying ? '⏸️' : '▶️'}</span>
        </button>
        <div className="flex-1">
          <div className="h-1.5 w-full bg-on-light/10 rounded-full relative overflow-hidden">
            <div 
              className={`absolute inset-y-0 left-0 transition duration-100 ${isCurrentUser ? 'bg-surface' : 'bg-purple-subtle'}`} 
              style={{ width: `${progress}%` }} 
            />
          </div>
          <div className="flex justify-between items-center mt-1.5">
            <p className="text-[10px] font-medium opacity-70">Tin nhắn thoại</p>
            <p className="text-[10px] font-mono opacity-50">
              {duration ? `${Math.floor(duration)}s` : ''}
            </p>
          </div>
        </div>
        <audio 
          ref={audioRef}
          src={message.content} 
          className="hidden" 
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onTimeUpdate={(e) => {
            const audio = e.currentTarget;
            setProgress((audio.currentTime / audio.duration) * 100);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setProgress(0);
          }}
        />
      </div>
    );
  }

  if (message.type === 'video') {
    return (
      <video
        src={message.content}
        controls
        controlsList="nodownload"
        className="max-w-[180px] md:max-w-[220px] max-[480px]:max-w-[50vw] rounded-md shadow-md overflow-hidden bg-on-light"
      />
    );
  }

  if (message.type === 'album') {
    return (
      <div className="grid grid-cols-2 gap-1 max-w-[240px] max-[480px]:max-w-[50vw] rounded-md overflow-hidden shadow-md">
        {(() => {
          try {
            const urls = JSON.parse(message.content);
            return urls.map((url: string, idx: number) => (
              <button
                key={idx}
                type="button"
                onClick={() => window.open(url, '_blank')}
                className="w-full h-28 block focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <img width={400} height={400}
                  src={url}
                  alt={`Album ${idx}`}
                  className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                />
              </button>
            ));
          } catch {
            return <p className="p-2 text-xs opacity-50">Invalid Album</p>;
          }
        })()}
      </div>
    );
  }

  if (message.type === 'call') {
    const safeContent = message.content || ':video:0';
    return (
      <div className="flex items-center gap-3 py-1 min-w-[140px]">
        <div className={`p-2.5 rounded-full flex items-center justify-center ${isCurrentUser ? 'bg-on-dark/20' : 'bg-accent-muted text-accent '}`}>
          {isCurrentUser ? (
            <PhoneOutgoing className="w-4 h-4" />
          ) : (
            <PhoneIncoming className="w-4 h-4 text-accent" />
          )}
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-semibold whitespace-nowrap">
            {isCurrentUser ? 'Cuộc gọi đi' : 'Cuộc gọi đến'}
          </span>
          <span className="text-[11px] opacity-70 flex items-center gap-1">
            {safeContent.includes(':video:') ? (
              <Video className="w-2.5 h-2.5" />
            ) : (
              <Phone className="w-2.5 h-2.5" />
            )}
            {(() => {
              const parts = safeContent.split(':');
              const durationStr = parts[parts.length - 1];
              const callDuration = parseInt(durationStr || '0', 10);
              if (isNaN(callDuration) || callDuration === 0) return 'Cuộc gọi nhỡ';
              const mins = Math.floor(callDuration / 60);
              const secs = callDuration % 60;
              return `${mins}:${secs.toString().padStart(2, '0')}`;
            })()}
          </span>
        </div>
      </div>
    );
  }
  
  if (message.type === 'location') {
    const [lat, lng] = (message.content || '0,0').split(',');
    return (
      <div className="flex flex-col gap-2 min-w-[200px] py-1">
        <div className="flex items-center gap-2 font-semibold text-xs">
          <MapPin className="w-4 h-4 text-error" />
          <span className="opacity-90">Vị trí</span>
        </div>

        <button 
          type="button" 
          aria-label="Mở Google Maps" 
          onClick={() => window.open(`https://www.google.com/maps?q=${lat},${lng}`, '_blank')}
          className="rounded-xl overflow-hidden border border-border h-32 w-full relative group/map bg-accent-muted flex flex-col items-center justify-center gap-2 hover:bg-accent-muted transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <div className="w-12 h-12 rounded-full bg-error-muted flex items-center justify-center group-hover/map:scale-110 transition-transform">
            <MapPin className="w-6 h-6 text-error" />
          </div>
          <span className="text-xs font-semibold text-accent ">Xem trên bản đồ</span>
        </button>
      </div>
    );
  }

  return (
    <>
      {replyToMessage && (
        <button
          type="button"
          onClick={() => onJumpToMessage(replyToMessage.id)}
          className={`mb-2 w-full text-left text-xs transition rounded-r-lg px-2 py-1 ${replyQuoteClass}`}
        >
          <div className="flex gap-2 items-center">
            <div className="flex-1 min-w-0">
              <p className={`truncate font-bold ${isCurrentUser ? 'text-on-dark' : 'text-purple-vivid '}`}>
                {replyPreviewSender}
              </p>
              <p className="truncate opacity-80">{replyPreviewContent}</p>
            </div>
            {(replyIsImage || replyIsAlbum || replyIsVideo) && replyToMessage.content && (
              <div className="shrink-0 w-10 h-10 rounded overflow-hidden bg-on-light/10 relative">
                {replyIsVideo ? (
                  <div className="w-full h-full relative border border-on-dark/10">
                    <video src={`${replyToMessage.content}#t=0.1`} className="w-full h-full object-cover" preload="metadata" />
                    <div className="absolute inset-0 flex items-center justify-center bg-on-light/20">
                      <Play className="w-4 h-4 text-on-dark fill-current" />
                    </div>
                  </div>
                ) : replyIsImage ? (
                  <img width={400} height={400} src={replyToMessage.content} alt="Ảnh được trả lời" className="h-full w-full object-cover" />
                ) : (
                  (() => {
                    try {
                      const urls = JSON.parse(replyToMessage.content);
                      return <img width={400} height={400} src={urls[0]} alt="Ảnh được trả lời" className="h-full w-full object-cover" />;
                    } catch {
                      return null;
                    }
                  })()
                )}
              </div>
            )}

          </div>
        </button>
      )}
      <div className={`flex flex-col gap-1 ${firstUrl ? 'max-w-[240px] max-[480px]:max-w-[50vw]' : ''}`}>
        <div className="leading-relaxed break-words text-sm">
          {renderHighlightedText(message.content || '', isActiveSearchTarget, message.mentions)}
        </div>
        {firstUrl && <LinkPreview url={firstUrl.startsWith('http') ? firstUrl : `https://${firstUrl}`} />}
      </div>
    </>
  );
}
