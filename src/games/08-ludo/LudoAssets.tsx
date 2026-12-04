import type { FC } from 'react';
import type { LudoColorId } from './ludoLogic';

export type LudoFactionTheme = {
  id: LudoColorId;
  primary: string;
  deep: string;
  soft: string;
  surface: string;
  border: string;
  glow: string;
  pip: string;
  crest: 'diamond' | 'triangle' | 'square' | 'star';
};

export const LUDO_FACTION_THEMES: Record<LudoColorId, LudoFactionTheme> = {
  cobalt: {
    id: 'cobalt',
    primary: '#2563EB',
    deep: '#1D4ED8',
    soft: '#DBEAFE',
    surface: '#EFF6FF',
    border: '#93C5FD',
    glow: 'rgba(37, 99, 235, 0.36)',
    pip: '#1E40AF',
    crest: 'diamond',
  },
  crimson: {
    id: 'crimson',
    primary: '#E11D48',
    deep: '#BE123C',
    soft: '#FFE4E6',
    surface: '#FFF1F2',
    border: '#FDA4AF',
    glow: 'rgba(225, 29, 72, 0.36)',
    pip: '#9F1239',
    crest: 'triangle',
  },
  emerald: {
    id: 'emerald',
    primary: '#059669',
    deep: '#047857',
    soft: '#D1FAE5',
    surface: '#ECFDF5',
    border: '#6EE7B7',
    glow: 'rgba(5, 150, 105, 0.36)',
    pip: '#065F46',
    crest: 'square',
  },
  amber: {
    id: 'amber',
    primary: '#D97706',
    deep: '#B45309',
    soft: '#FEF3C7',
    surface: '#FFFBEB',
    border: '#FCD34D',
    glow: 'rgba(217, 119, 6, 0.36)',
    pip: '#92400E',
    crest: 'star',
  },
};

export const FactionCrestSvg: FC<{
  color: LudoColorId;
  fill?: string;
  className?: string;
}> = ({ color, fill = '#FFFFFF', className = 'w-3 h-3' }) => {
  const crest = LUDO_FACTION_THEMES[color].crest;
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      {crest === 'diamond' && <path d="M8 2.2L13.6 8L8 13.8L2.4 8L8 2.2Z" fill={fill} />}
      {crest === 'triangle' && <path d="M8 2.6L13.8 12.6H2.2L8 2.6Z" fill={fill} />}
      {crest === 'square' && <rect x="3.2" y="3.2" width="9.6" height="9.6" rx="1.8" fill={fill} />}
      {crest === 'star' && (
        <path
          d="M8 2L9.75 5.65L13.75 6.18L10.82 8.95L11.55 12.92L8 10.98L4.45 12.92L5.18 8.95L2.25 6.18L6.25 5.65L8 2Z"
          fill={fill}
        />
      )}
    </svg>
  );
};

export const LudoPawnToken: FC<{
  color: LudoColorId;
  selectable?: boolean;
  hopping?: boolean;
  compact?: boolean;
  liftPx?: number;
  scaleX?: number;
  scaleY?: number;
}> = ({
  color,
  selectable = false,
  hopping = false,
  compact = false,
  liftPx = 0,
  scaleX = 1,
  scaleY = 1,
}) => {
  const theme = LUDO_FACTION_THEMES[color];
  const shadowRatio = Math.max(0.54, 1 - liftPx * 0.018);
  const shadowOpacity = Math.max(0.14, 0.32 - liftPx * 0.008);

  return (
    <div className="relative w-full h-full flex items-center justify-center">
      {selectable && !hopping && (
        <span
          className="absolute inset-[-3px] rounded-full amc-ludo-halo pointer-events-none"
          style={{ backgroundColor: theme.glow }}
        />
      )}

      <span
        className="absolute left-1/2 bottom-[2%] w-[76%] h-[28%] rounded-full pointer-events-none"
        style={{
          backgroundColor: `rgba(15, 23, 42, ${shadowOpacity.toFixed(3)})`,
          filter: `blur(${(1 + liftPx * 0.14).toFixed(1)}px)`,
          transform: `translateX(-50%) scale(${shadowRatio.toFixed(3)})`,
        }}
      />

      <div
        className={`relative w-full h-full flex items-center justify-center ${
          selectable && !hopping ? 'amc-ludo-selectable' : ''
        }`}
        style={
          hopping
            ? {
                transform: `translate3d(0, ${(-liftPx).toFixed(2)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`,
                willChange: 'transform',
              }
            : undefined
        }
      >
        <svg
          viewBox="0 0 28 28"
          fill="none"
          className="w-full h-full"
          aria-hidden="true"
        >
          <circle cx="14" cy="14" r="11.5" fill={theme.deep} stroke="#FFFFFF" strokeWidth="2.1" />
          <circle cx="14" cy="13.2" r="9.4" fill={theme.primary} />
          <path
            d="M6.8 10.6C8.1 7.2 11.4 5.4 15.1 5.6C17.8 5.8 20.1 7.1 21.4 9.1C18.8 7.8 15.9 7.4 12.8 7.9C10.3 8.3 8.3 9.3 6.8 10.6Z"
            fill="#FFFFFF"
            fillOpacity="0.36"
          />
          {!compact && (
            <g transform="translate(8, 7.6) scale(0.75)">
              {theme.crest === 'diamond' && <path d="M8 2.2L13.6 8L8 13.8L2.4 8L8 2.2Z" fill="#FFFFFF" />}
              {theme.crest === 'triangle' && <path d="M8 2.6L13.8 12.6H2.2L8 2.6Z" fill="#FFFFFF" />}
              {theme.crest === 'square' && (
                <rect x="3.2" y="3.2" width="9.6" height="9.6" rx="1.8" fill="#FFFFFF" />
              )}
              {theme.crest === 'star' && (
                <path
                  d="M8 2L9.75 5.65L13.75 6.18L10.82 8.95L11.55 12.92L8 10.98L4.45 12.92L5.18 8.95L2.25 6.18L6.25 5.65L8 2Z"
                  fill="#FFFFFF"
                />
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};

const DIE_PIPS: Record<number, readonly [number, number][]> = {
  1: [[18, 18]],
  2: [
    [11, 11],
    [25, 25],
  ],
  3: [
    [11, 11],
    [18, 18],
    [25, 25],
  ],
  4: [
    [11, 11],
    [25, 11],
    [11, 25],
    [25, 25],
  ],
  5: [
    [11, 11],
    [25, 11],
    [18, 18],
    [11, 25],
    [25, 25],
  ],
  6: [
    [11, 10],
    [25, 10],
    [11, 18],
    [25, 18],
    [11, 26],
    [25, 26],
  ],
};

export const LudoDieFace: FC<{
  value: number;
  accentColor: string;
  rolling?: boolean;
  landKey?: number;
  className?: string;
}> = ({ value, accentColor, rolling = false, landKey = 0, className = 'w-9 h-9' }) => {
  const safeVal = Math.min(6, Math.max(1, value));
  const pips = DIE_PIPS[safeVal];
  return (
    <div
      key={rolling ? 'rolling' : `land-${landKey}`}
      className={`${className} flex items-center justify-center ${
        rolling ? 'amc-ludo-dice-tumble' : landKey > 0 ? 'amc-ludo-dice-land' : ''
      }`}
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        className="w-full h-full drop-shadow-[0_1.5px_2px_rgba(15,23,42,0.14)]"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="32"
          height="32"
          rx="8.5"
          fill="#FFFFFF"
          stroke={accentColor}
          strokeWidth="2"
        />
        <rect x="4.5" y="4.5" width="27" height="27" rx="6.5" fill="#F8FAFC" />
        {pips.map(([cx, cy], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={safeVal === 1 ? 3.8 : 2.75}
            fill={safeVal === 6 || safeVal === 1 ? accentColor : '#0F172A'}
          />
        ))}
      </svg>
    </div>
  );
};

export const LudoCartridgeIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    className={`pointer-events-none ${className}`}
    aria-hidden="true"
  >
    <rect
      x="10"
      y="10"
      width="44"
      height="44"
      rx="11"
      stroke="currentColor"
      strokeWidth="3.6"
      fill="currentColor"
      fillOpacity="0.08"
    />
    <rect x="16" y="16" width="12" height="12" rx="3.5" fill="currentColor" fillOpacity="0.88" />
    <rect x="36" y="16" width="12" height="12" rx="3.5" fill="currentColor" fillOpacity="0.45" />
    <rect x="16" y="36" width="12" height="12" rx="3.5" fill="currentColor" fillOpacity="0.45" />
    <rect x="36" y="36" width="12" height="12" rx="3.5" fill="currentColor" fillOpacity="0.88" />
    <path d="M32 25L39 32L32 39L25 32L32 25Z" fill="currentColor" />
    <circle cx="32" cy="32" r="2.6" fill="#FFFFFF" />
  </svg>
);
