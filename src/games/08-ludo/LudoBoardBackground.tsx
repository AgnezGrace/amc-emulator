import { memo, useMemo } from 'react';
import {
  HOME_COLUMN_COORDS,
  MAIN_TRACK_COORDS,
  PLAYER_ORDER,
  STAR_TRACK_INDICES,
  START_TRACK_INDEX,
  YARD_SLOT_COORDS,
  type LudoColorId,
} from './ludoLogic';
import { FactionCrestSvg, LUDO_FACTION_THEMES } from './LudoAssets';

function getStartArrowDirection(color: LudoColorId): string {
  switch (color) {
    case 'cobalt':
      return 'north';
    case 'crimson':
      return 'east';
    case 'emerald':
      return 'south';
    case 'amber':
      return 'west';
  }
}

export const LudoBoardBackground = memo(function LudoBoardBackground({
  activeYard,
  activeSeats = PLAYER_ORDER,
  onYardAction,
}: {
  activeYard: LudoColorId | null;
  activeSeats?: readonly LudoColorId[];
  onYardAction?: (color: LudoColorId) => void;
}) {
  const trackCellMap = useMemo(() => {
    const map = new Map<string, number>();
    MAIN_TRACK_COORDS.forEach((coord, idx) => {
      map.set(`${coord.row}-${coord.col}`, idx);
    });
    return map;
  }, []);

  const homeColumnMap = useMemo(() => {
    const map = new Map<string, LudoColorId>();
    for (const color of PLAYER_ORDER) {
      HOME_COLUMN_COORDS[color].forEach((coord) => {
        map.set(`${coord.row}-${coord.col}`, color);
      });
    }
    return map;
  }, []);

  const startSquareByTrack = useMemo(() => {
    const map = new Map<number, LudoColorId>();
    for (const color of PLAYER_ORDER) {
      map.set(START_TRACK_INDEX[color], color);
    }
    return map;
  }, []);

  const renderYard = (color: LudoColorId, gridPosClass: string) => {
    const theme = LUDO_FACTION_THEMES[color];
    const isSeatEnabled = activeSeats.includes(color);
    const isActive = isSeatEnabled && activeYard === color;

    return (
      <div
        onClick={isActive && onYardAction ? () => onYardAction(color) : undefined}
        className={`${gridPosClass} relative p-[7%] flex items-center justify-center transition-all duration-200 ${
          !isSeatEnabled ? 'opacity-45 grayscale-[0.5]' : isActive && onYardAction ? 'cursor-pointer' : ''
        }`}
        style={{
          backgroundColor: theme.surface,
          boxShadow: isActive
            ? `inset 0 0 0 2.5px ${theme.primary}`
            : `inset 0 0 0 1px ${theme.border}`,
        }}
      >
        <div
          className="w-full h-full rounded-[12px] bg-white border flex items-center justify-center relative shadow-[inset_0_2px_6px_rgba(15,23,42,0.06)]"
          style={{ borderColor: theme.border }}
        >
          <div
            className={`pointer-events-none transition-opacity duration-200 ${
              isActive ? 'opacity-[0.22]' : 'opacity-[0.11]'
            }`}
          >
            <FactionCrestSvg color={color} fill={theme.primary} className="w-8 h-8" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="w-full h-full grid grid-cols-[repeat(15,minmax(0,1fr))] grid-rows-[repeat(15,minmax(0,1fr))] bg-[#CBD5E1] gap-[1px]">
        {renderYard('crimson', 'col-start-1 col-end-7 row-start-1 row-end-7')}
        {renderYard('emerald', 'col-start-10 col-end-[16] row-start-1 row-end-7')}
        {renderYard('cobalt', 'col-start-1 col-end-7 row-start-10 row-end-[16]')}
        {renderYard('amber', 'col-start-10 col-end-[16] row-start-10 row-end-[16]')}

        <div className="col-start-7 col-end-10 row-start-7 row-end-10 relative overflow-hidden bg-white">
          <svg viewBox="0 0 90 90" className="w-full h-full block" aria-hidden="true">
            <polygon points="0,0 45,45 0,90" fill={LUDO_FACTION_THEMES.crimson.primary} />
            <polygon points="0,0 90,0 45,45" fill={LUDO_FACTION_THEMES.emerald.primary} />
            <polygon points="90,0 90,90 45,45" fill={LUDO_FACTION_THEMES.amber.primary} />
            <polygon points="0,90 90,90 45,45" fill={LUDO_FACTION_THEMES.cobalt.primary} />
            <line x1="0" y1="0" x2="90" y2="90" stroke="#FFFFFF" strokeWidth="1.8" />
            <line x1="90" y1="0" x2="0" y2="90" stroke="#FFFFFF" strokeWidth="1.8" />
            <circle cx="45" cy="45" r="15" fill="#F8FAFC" stroke="#334155" strokeWidth="2.2" />
            <path d="M45 36L52 45L45 54L38 45L45 36Z" fill="#334155" />
            <circle cx="45" cy="45" r="2.8" fill="#F8FAFC" />
          </svg>
        </div>

        {Array.from({ length: 15 }, (_, row) =>
          Array.from({ length: 15 }, (_, col) => {
            const inYard = (row < 6 || row > 8) && (col < 6 || col > 8);
            const inCenter = row >= 6 && row <= 8 && col >= 6 && col <= 8;
            if (inYard || inCenter) return null;

            const cellKey = `${row}-${col}`;
            const trackIdx = trackCellMap.get(cellKey);
            const homeColColor = homeColumnMap.get(cellKey);
            const startColor = trackIdx !== undefined ? startSquareByTrack.get(trackIdx) : undefined;
            const isStar = trackIdx !== undefined && STAR_TRACK_INDICES.has(trackIdx);

            let bgStyle = '#F8FAFC';
            if (homeColColor) {
              bgStyle = LUDO_FACTION_THEMES[homeColColor].soft;
            } else if (startColor) {
              bgStyle = LUDO_FACTION_THEMES[startColor].primary;
            } else if (isStar) {
              bgStyle = '#E8EEF5';
            }

            return (
              <div
                key={cellKey}
                style={{
                  gridColumnStart: col + 1,
                  gridRowStart: row + 1,
                  backgroundColor: bgStyle,
                }}
                className="relative flex items-center justify-center"
              >
                {startColor && (
                  <span
                    className="material-symbols-rounded text-[11px] text-white/95 pointer-events-none"
                    aria-hidden="true"
                  >
                    {getStartArrowDirection(startColor)}
                  </span>
                )}
                {isStar && (
                  <span
                    className="material-symbols-rounded text-[11px] text-[#475569] amc-icon-filled pointer-events-none"
                    aria-hidden="true"
                  >
                    star
                  </span>
                )}
                {homeColColor && (
                  <span
                    className="w-1.5 h-1.5 rounded-full opacity-45 pointer-events-none"
                    style={{ backgroundColor: LUDO_FACTION_THEMES[homeColColor].primary }}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="absolute inset-0 pointer-events-none">
        {PLAYER_ORDER.filter((color) => activeSeats.includes(color)).map((color) =>
          YARD_SLOT_COORDS[color].map((slot, idx) => (
            <div
              key={`dock-${color}-${idx}`}
              style={{
                left: `${((slot.col + 0.5) / 15) * 100}%`,
                top: `${((slot.row + 0.5) / 15) * 100}%`,
                width: `${(1.12 / 15) * 100}%`,
                height: `${(1.12 / 15) * 100}%`,
                borderColor: LUDO_FACTION_THEMES[color].border,
                backgroundColor: LUDO_FACTION_THEMES[color].surface,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px]"
            />
          ))
        )}
      </div>
    </>
  );
});
