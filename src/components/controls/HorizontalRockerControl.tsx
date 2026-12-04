import { useRef, type FC, type MouseEvent, type PointerEvent } from 'react';
import type { AmcButtonId } from '../../types/amc';

type HorizontalDirection = 'left' | 'right';

type HorizontalRockerControlProps = {
  width?: number;
  height?: number;
  pressed: Readonly<Record<AmcButtonId, boolean>>;
  onButtonChange: (button: HorizontalDirection, isDown: boolean) => void;
  disabled?: boolean;
};

export const HorizontalRockerControl: FC<HorizontalRockerControlProps> = ({
  width = 148,
  height = 68,
  pressed,
  onButtonChange,
  disabled = false,
}) => {
  const activeDirRef = useRef<HorizontalDirection | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const resolveDirection = (clientX: number): HorizontalDirection | null => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    if (Math.abs(dx) < rect.width * 0.04) {
      return activeDirRef.current;
    }
    return dx < 0 ? 'left' : 'right';
  };

  const applyDirection = (next: HorizontalDirection | null): void => {
    const prev = activeDirRef.current;
    if (prev === next) return;
    if (prev) {
      onButtonChange(prev, false);
    }
    activeDirRef.current = next;
    if (next) {
      onButtonChange(next, true);
    }
  };

  const handleContainerPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      applyDirection(resolveDirection(e.clientX));
      return;
    }
    applyDirection(resolveDirection(e.clientX));
  };

  const handleContainerPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    applyDirection(resolveDirection(e.clientX));
  };

  const handleContainerPointerEnd = (e: PointerEvent<HTMLDivElement>): void => {
    if (pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    applyDirection(null);
  };

  const bindKey = (dir: HorizontalDirection) => ({
    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => e.preventDefault(),
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.stopPropagation();
      e.preventDefault();
      pointerIdRef.current = e.pointerId;
      try {
        containerRef.current?.setPointerCapture(e.pointerId);
      } catch {
        applyDirection(dir);
        return;
      }
      applyDirection(dir);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      pointerIdRef.current = null;
      applyDirection(null);
    },
    onPointerCancel: () => {
      pointerIdRef.current = null;
      applyDirection(null);
    },
  });

  return (
    <div
      ref={containerRef}
      style={{ width, height }}
      className="relative flex items-center justify-between gap-2.5 select-none touch-none shrink-0"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handleContainerPointerDown}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerEnd}
      onPointerCancel={handleContainerPointerEnd}
      onLostPointerCapture={() => {
        pointerIdRef.current = null;
        applyDirection(null);
      }}
      role="group"
      aria-label="Horizontal directional rocker"
    >
      <button
        type="button"
        aria-label="Left"
        {...bindKey('left')}
        className={`flex-1 h-full flex items-center justify-center touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.left ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 68 56" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M12 4 H48 L64 28 L48 52 H12 C6.5 52 4 49.5 4 44 V12 C4 6.5 6.5 4 12 4 Z"
            fill={pressed.left ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.left ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M18 28 L38 15 L33 28 L38 41 Z" fill={pressed.left ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Right"
        {...bindKey('right')}
        className={`flex-1 h-full flex items-center justify-center touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.right ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 68 56" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M4 28 L20 4 H56 C61.5 4 64 6.5 64 12 V44 C64 49.5 61.5 52 56 52 H20 Z"
            fill={pressed.right ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.right ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M50 28 L30 15 L35 28 L30 41 Z" fill={pressed.right ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>
    </div>
  );
};
