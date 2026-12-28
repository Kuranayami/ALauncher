import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  mono?: boolean;
  ariaLabel?: string;
}

/**
 * Theme-aware portal dropdown replacing native <select> elements.
 * Prevents WebKit2GTK on Linux from rendering cream GTK popups with broken/tofu font glyphs,
 * while staying crisp and unclipped inside scrollable modals across all OSes.
 */
export function CustomSelect({
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Select...',
  className = '',
  mono = false,
  ariaLabel,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUp: boolean;
  } | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const updatePosition = () => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const desiredHeight = Math.min(260, Math.max(88, options.length * 36 + 12));
    const openUp = spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(100, Math.min(260, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, 140);
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const top = openUp ? Math.max(8, rect.top - 6) : rect.bottom + 6;
    setCoords({ top, left, width, maxHeight, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const curIdx = options.findIndex((o) => o.value === value);
    setHighlightIdx(curIdx >= 0 ? curIdx : 0);

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResizeOrScroll = () => updatePosition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length, value]);

  const selectIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightIdx >= 0) selectIndex(highlightIdx);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`input-field flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
          mono ? 'font-mono' : ''
        } ${className}`}
      >
        <span className="truncate min-w-0 flex-1 text-[var(--text-primary)]">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--accent)]' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 250,
            }}
            className="modal-surface rounded-xl p-1.5 overflow-y-auto shadow-2xl border border-[var(--border-strong)]"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[var(--text-muted)]">No options</div>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => selectIndex(idx)}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      mono ? 'font-mono' : ''
                    } ${
                      isSelected
                        ? 'bg-[rgba(var(--accent-rgb),0.18)] text-[var(--text-primary)] font-semibold'
                        : isHighlighted
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 accent-text shrink-0" />}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
}
