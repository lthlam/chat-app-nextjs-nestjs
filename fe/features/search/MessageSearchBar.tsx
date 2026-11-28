'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Message } from '@/lib/api';

interface MessageSearchBarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchResults: Message[];
  activeIndex: number;
  onNavigate: (direction: 'prev' | 'next') => void;
  onExit: () => void;
}

export function MessageSearchBar({
  searchQuery,
  setSearchQuery,
  searchResults,
  activeIndex,
  onNavigate,
  onExit,
}: MessageSearchBarProps) {
  return (
    <div className="px-4 py-2 max-[420px]:px-2.5 flex items-center gap-2 border-b border-border bg-surface">
      <div className="flex-1">
        <TextInput
          label="Tìm kiếm tin nhắn"
          isLabelHidden
          size="sm"
          startIcon="search"
          placeholder="Tìm kiếm tin nhắn…"
          value={searchQuery}
          onChange={setSearchQuery}
        />
      </div>
      {searchQuery.trim() && (
        <div className="flex items-center gap-1">
          <span className="px-2 text-sm max-[420px]:text-xs text-secondary whitespace-nowrap">
            {searchResults.length > 0 ? `${activeIndex + 1}/${searchResults.length}` : '0 results'}
          </span>
          <Button label="Kết quả trước" tooltip="Kết quả trước" variant="ghost" size="sm" isIconOnly icon={<ChevronLeft size={16} />} isDisabled={searchResults.length === 0} onClick={() => onNavigate('prev')} />
          <Button label="Kết quả sau" tooltip="Kết quả sau" variant="ghost" size="sm" isIconOnly icon={<ChevronRight size={16} />} isDisabled={searchResults.length === 0} onClick={() => onNavigate('next')} />
          <Button label="Thoát tìm kiếm" tooltip="Thoát tìm kiếm" variant="ghost" size="sm" isIconOnly icon={<X size={16} />} onClick={onExit} />
        </div>
      )}
    </div>
  );
}
