'use client';

import { useState, useEffect } from 'react';
import { messagesApi } from '@/lib/api';

interface LinkPreviewProps {
  url: string;
}

export function LinkPreview({ url }: LinkPreviewProps) {
  const [preview, setPreview] = useState<{
    title: string;
    description: string;
    image: string;
    siteName: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const fetchPreview = async () => {
      setLoading(true);
      try {
        const data = await messagesApi.getLinkPreview(url);
        if (isMounted) setPreview(data);
      } catch (e) {
        console.error('Link preview failed:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchPreview();
    return () => { isMounted = false; };
  }, [url]);

  if (loading) {
    return (
      <div className="mt-2 rounded-lg border border-border bg-card p-3 animate-pulse">
        <div className="h-4 w-2/3 bg-surface rounded mb-2"></div>
        <div className="h-3 w-full bg-surface rounded mb-1"></div>
        <div className="h-3 w-1/2 bg-surface rounded"></div>
      </div>
    );
  }

  if (!preview || (!preview.title && !preview.image)) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 block max-w-[240px] max-[480px]:max-w-[50vw] rounded-lg border border-border bg-card overflow-hidden hover:bg-surface transition-colors group no-underline"
      onClick={(e) => e.stopPropagation()}
    >
      {preview.image && (
        <div className="w-full max-h-44 overflow-hidden border-b border-border bg-surface">
          <img
            src={preview.image}
            alt={preview.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        </div>
      )}
      <div className="p-3">
        {preview.siteName && (
          <p className="text-[10px] font-bold text-accent uppercase tracking-widest mb-1">
            {preview.siteName}
          </p>
        )}
        <h4 className="text-sm font-bold text-primary line-clamp-2 mb-1">
          {preview.title}
        </h4>
        {preview.description && (
          <p className="text-xs text-secondary line-clamp-2">
            {preview.description}
          </p>
        )}
      </div>
    </a>
  );
}
