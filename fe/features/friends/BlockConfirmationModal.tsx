'use client';

import { AlertDialog } from '@astryxdesign/core/AlertDialog';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}

export function ConfirmationModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  isDanger = false,
}: ConfirmationModalProps) {
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={title}
      description={message}
      actionLabel={confirmText}
      cancelLabel={cancelText}
      actionVariant={isDanger ? 'destructive' : 'primary'}
      onAction={() => {
        onConfirm();
        onClose();
      }}
    />
  );
}
