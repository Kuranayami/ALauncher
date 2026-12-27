import { AlertTriangle, X } from 'lucide-react';
import { ModalShell } from './ModalShell';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  tone?: 'danger' | 'warning';
  onConfirm: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  secondaryLabel,
  tone = 'danger',
  onConfirm,
  onSecondary,
  onCancel,
}: ConfirmModalProps) {
  const isDanger = tone === 'danger';

  return (
    <ModalShell open={open} onClose={onCancel} maxWidth="max-w-md">
      <div className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                isDanger
                  ? 'bg-[#f43f5e]/15 text-[#fb7185] border border-[#f43f5e]/25'
                  : 'bg-[#f59e0b]/15 text-[#fcd34d] border border-[#f59e0b]/25'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold text-white">{title}</h3>
              <p className="text-xs text-[#98a2b3] mt-1 leading-relaxed whitespace-pre-line">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-[#737c8e] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className="btn-danger px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              isDanger
                ? 'bg-[#e11d48] hover:bg-[#f43f5e] text-white shadow-[0_6px_16px_-4px_rgba(244,63,94,0.6)]'
                : 'bg-[#f59e0b] hover:bg-[#fbbf24] text-[#140d02] shadow-[0_6px_16px_-4px_rgba(245,158,11,0.5)]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
