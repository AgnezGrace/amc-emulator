import { useRef, type FC, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { AmcButtonId } from '../../types/amc';

type DpadDirection = 'up' | 'down' | 'left' | 'right';

type DpadControlProps = {
  size?: number;
  pressed: Readonly<Record<AmcButtonId, boolean>>;
  onButtonChange: (button: DpadDirection, isDown: boolean) => void;
  disabled?: boolean;
};

export const DpadControl: FC<DpadControlProps> = ({
  size = 138,
  pressed,
  onButtonChange,
  disabled = false,
}) => {
  const activeDirRef = useRef<DpadDirection | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const resolveDirection = (clientX: number, clientY: number): DpadDirection | null => {
    const el = containerRef.current;
    if (!el) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < rect.width * 0.08) {
      return null;
    }
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx < 0 ? 'left' : 'right';
    }
    return dy < 0 ? 'up' : 'down';
  };

  const applyDirection = (next: DpadDirection | null): void => {
    const prev = activeDirRef.current;
    if (prev === next) {
      return;
    }
    if (prev) {
      onButtonChange(prev, false);
    }
    activeDirRef.current = next;
    if (next) {
      onButtonChange(next, true);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) {
      return;
    }
    e.preventDefault();
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      return;
    }
    applyDirection(resolveDirection(e.clientX, e.clientY));
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || pointerIdRef.current !== e.pointerId) {
      return;
    }
    e.preventDefault();
    applyDirection(resolveDirection(e.clientX, e.clientY));
  };

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>): void => {
    if (pointerIdRef.current !== e.pointerId) {
      return;
    }
    pointerIdRef.current = null;
    applyDirection(null);
  };

  const bindSingleButton = (dir: DpadDirection) => ({
    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) {
        return;
      }
      e.preventDefault();
      if (pointerIdRef.current === null && containerRef.current) {
        pointerIdRef.current = e.pointerId;
        try {
          containerRef.current.setPointerCapture(e.pointerId);
        } catch {
          applyDirection(dir);
          return;
        }
        applyDirection(dir);
      }
      e.stopPropagation();
    },
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onButtonChange(dir, true);
      }
    },
    onKeyUp: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onButtonChange(dir, false);
      }
    },
  });

  return (
    <div
      ref={containerRef}
      style={{ width: size, height: size }}
      className="relative select-none touch-none shrink-0"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={() => {
        pointerIdRef.current = null;
        applyDirection(null);
      }}
      role="group"
      aria-label="Directional pad"
    >
      <button
        type="button"
        aria-label="Up"
        {...bindSingleButton('up')}
        className={`absolute left-1/2 top-0 -translate-x-1/2 w-[31%] h-[42%] flex items-start justify-center pt-[10%] touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.up ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 40 54" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M2 2 H38 V36 L20 52 L2 36 Z"
            fill={pressed.up ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.up ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M20 11 L30 27 L20 23 L10 27 Z" fill={pressed.up ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Down"
        {...bindSingleButton('down')}
        className={`absolute left-1/2 bottom-0 -translate-x-1/2 w-[31%] h-[42%] flex items-end justify-center pb-[10%] touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.down ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 40 54" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M20 2 L38 18 V52 H2 V18 Z"
            fill={pressed.down ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.down ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M20 43 L30 27 L20 31 L10 27 Z" fill={pressed.down ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Left"
        {...bindSingleButton('left')}
        className={`absolute left-0 top-1/2 -translate-y-1/2 w-[42%] h-[31%] flex items-center justify-start pl-[10%] touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.left ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 54 40" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M2 2 H36 L52 20 L36 38 H2 Z"
            fill={pressed.left ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.left ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M11 20 L27 10 L23 20 L27 30 Z" fill={pressed.left ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Right"
        {...bindSingleButton('right')}
        className={`absolute right-0 top-1/2 -translate-y-1/2 w-[42%] h-[31%] flex items-center justify-end pr-[10%] touch-none select-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press ${
          pressed.right ? 'amc-key-active' : ''
        }`}
      >
        <svg viewBox="0 0 54 40" className="w-full h-full drop-shadow-[0_3px_3px_rgba(15,23,42,0.14)] pointer-events-none" aria-hidden="true">
          <path
            d="M2 20 L18 2 H52 V38 H18 Z"
            fill={pressed.right ? '#DBEAFE' : '#FFFFFF'}
            stroke={pressed.right ? '#60A5FA' : '#CBD5E1'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M43 20 L27 10 L31 20 L27 30 Z" fill={pressed.right ? '#2563EB' : '#1E293B'} />
        </svg>
      </button>
    </div>
  );
};
