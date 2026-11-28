'use client';

interface TypingIndicatorProps {
  typingUsers: { userId: string; username: string }[];
}

export function TypingIndicator({ typingUsers }: TypingIndicatorProps) {
  if (typingUsers.length === 0) return null;

  return (
    <div className="flex gap-2 items-center text-secondary text-sm mt-2 animate-fade-in">
      <div className="flex gap-1 items-center px-2 py-1 bg-card rounded-full border border-border">
        <div className="w-1.5 h-1.5 bg-secondary rounded-full animate-bounce [animation-delay:-0.3s]" />
        <div className="w-1.5 h-1.5 bg-secondary rounded-full animate-bounce [animation-delay:-0.15s]" />
        <div className="w-1.5 h-1.5 bg-secondary rounded-full animate-bounce" />
      </div>
      <span className="italic">
        {typingUsers.map((u) => u.username).join(', ')} đang gõ…
      </span>
    </div>
  );
}
