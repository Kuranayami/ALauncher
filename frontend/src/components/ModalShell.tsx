import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

const MAX_WIDTH_MAP: Record<string, string> = {
  'max-w-sm': '24rem',
  'max-w-md': '28rem',
  'max-w-lg': '34rem',
  'max-w-xl': '38rem',
  'max-w-2xl': '44rem',
  'max-w-3xl': '52rem',
  'max-w-4xl': '58rem',
  'max-w-5xl': '64rem',
};

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  maxWidth?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: ReactNode;
}

export function ModalShell({
  open,
  onClose,
  maxWidth = 'max-w-xl',
  ariaLabel,
  ariaLabelledBy,
  children,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open) {
        try {
          el.showModal();
        } catch {
          // Fallback if already open in another state
        }
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    const handleClose = () => {
      if (open) onClose();
    };
    el.addEventListener('cancel', handleCancel);
    el.addEventListener('close', handleClose);
    return () => {
      el.removeEventListener('cancel', handleCancel);
      el.removeEventListener('close', handleClose);
    };
  }, [onClose, open]);

  const isOutsideCard = (clientX: number, clientY: number) => {
    const el = dialogRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutsideCard(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutsideCard(e.clientX, e.clientY)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`alauncher-dialog ${maxWidth}`}
      style={
        {
          '--dialog-max-w': MAX_WIDTH_MAP[maxWidth] || '38rem',
        } as CSSProperties
      }
    >
      {open && (
        <div className="w-full max-h-[88vh] flex flex-col overflow-hidden rounded-2xl modal-surface text-[var(--text-primary)]">
          {children}
        </div>
      )}
    </dialog>
  );
}
