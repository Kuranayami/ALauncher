import { type PointerEvent as ReactPointerEvent, useRef } from 'react';

interface WindowResizeHandlesProps {
  enabled: boolean;
}

const EDGES: Array<{ edge: string; className: string }> = [
  { edge: 'n', className: 'top-0 left-3 right-[140px] h-[4px] cursor-ns-resize' },
  { edge: 's', className: 'bottom-0 left-3 right-3 h-[5px] cursor-ns-resize' },
  { edge: 'w', className: 'left-0 top-3 bottom-3 w-[5px] cursor-ew-resize' },
  { edge: 'e', className: 'right-0 top-[44px] bottom-3 w-[5px] cursor-ew-resize' },
  { edge: 'nw', className: 'top-0 left-0 w-3 h-3 cursor-nwse-resize' },
  { edge: 'sw', className: 'bottom-0 left-0 w-3 h-3 cursor-nesw-resize' },
  { edge: 'se', className: 'bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize' },
];

export function WindowResizeHandles({ enabled }: WindowResizeHandlesProps) {
  const activeEdgeRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  if (!enabled) return null;

  const onPointerDown = (edge: string) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activeEdgeRef.current = edge;
    window.pywebview?.api?.begin_resize?.(edge).catch(() => {});
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeEdgeRef.current) return;
    e.preventDefault();
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (activeEdgeRef.current) {
        window.pywebview?.api?.step_resize?.().catch(() => {});
      }
    });
  };

  const finishResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeEdgeRef.current) return;
    activeEdgeRef.current = null;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    window.pywebview?.api?.end_resize?.().catch(() => {});
  };

  return (
    <>
      {EDGES.map(({ edge, className }) => (
        <div
          key={edge}
          onPointerDown={onPointerDown(edge)}
          onPointerMove={onPointerMove}
          onPointerUp={finishResize}
          onPointerCancel={finishResize}
          className={`fixed z-[60] select-none ${className}`}
          aria-hidden="true"
        />
      ))}
    </>
  );
}
