'use client';

import { useEffect } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useToast } from '@astryxdesign/core/Toast';
import { useUiStore } from '@/store/uiStore';

export function AppPopupHost() {
  const toasts = useUiStore((state) => state.toasts);
  const removeToast = useUiStore((state) => state.removeToast);
  const confirmDialog = useUiStore((state) => state.confirmDialog);
  const resolveConfirm = useUiStore((state) => state.resolveConfirm);
  const showToast = useToast();

  // Hand each queued store toast to Astryx once, then drop it from the store.
  useEffect(() => {
    toasts.forEach((t) => {
      showToast({
        body: t.message,
        type: t.type === 'error' ? 'error' : 'info',
        isAutoHide: true,
        autoHideDuration: 2600,
      });
      removeToast(t.id);
    });
  }, [toasts, removeToast, showToast]);

  return (
    <AlertDialog
      isOpen={confirmDialog.isOpen}
      onOpenChange={(open) => {
        if (!open) resolveConfirm(false);
      }}
      title={confirmDialog.title}
      description={confirmDialog.message}
      actionLabel={confirmDialog.confirmText}
      cancelLabel={confirmDialog.cancelText}
      actionVariant="primary"
      onAction={() => resolveConfirm(true)}
    />
  );
}
