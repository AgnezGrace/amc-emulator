import type { FC } from 'react';
import { Settings } from 'lucide-react';

type IconProps = {
  className?: string;
};

type MaterialIconProps = {
  name: string;
  filled?: boolean;
  className?: string;
};

const MaterialSymbol: FC<MaterialIconProps> = ({ name, filled = false, className = 'text-[24px]' }) => (
  <span
    className={`material-symbols-rounded ${filled ? 'amc-icon-filled' : ''} ${className}`}
    aria-hidden="true"
  >
    {name}
  </span>
);

export const EmptyCartridgeIcon: FC<IconProps> = ({ className = 'w-full h-full' }) => (
  <svg viewBox="0 0 100 100" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path
      d="M44.5 24.5C44.5 20.6 47.4 18 51.3 18C55.1 18 57.8 20.5 57.8 23.9C57.8 26.7 56.1 28.4 53.5 30.1C51.6 31.3 50.8 32.4 50.8 34.4V35.5H46.5V34C46.5 30.9 47.9 29.1 50.3 27.6C52.1 26.5 53.1 25.5 53.1 24C53.1 22.5 51.9 21.6 50.2 21.6C48.4 21.6 47.3 22.7 47.3 24.5H44.5Z"
      fill="currentColor"
    />
    <circle cx="48.7" cy="40.5" r="2.7" fill="currentColor" />
    <path
      d="M32.5 51.5C27.4 51.5 23.2 55.2 22.1 60.4L19.1 74.2C18.2 78.3 21.3 82 25.5 82C28 82 30.3 80.7 31.6 78.6L35.4 72.3H64.6L68.4 78.6C69.7 80.7 72 82 74.5 82C78.7 82 81.8 78.3 80.9 74.2L77.9 60.4C76.8 55.2 72.6 51.5 67.5 51.5H32.5Z"
      fill="currentColor"
    />
    <path
      d="M33.5 58.2V62.3H29.4V65.7H33.5V69.8H36.9V65.7H41V62.3H36.9V58.2H33.5Z"
      fill="#E8EEF5"
    />
    <circle cx="65" cy="59.4" r="2.3" fill="#E8EEF5" />
    <circle cx="65" cy="68.6" r="2.3" fill="#E8EEF5" />
    <circle cx="60.4" cy="64" r="2.3" fill="#E8EEF5" />
    <circle cx="69.6" cy="64" r="2.3" fill="#E8EEF5" />
  </svg>
);

export const PlayerCountIcon: FC<{ count: number; className?: string }> = ({
  count,
  className = 'w-14 h-14',
}) => {
  if (count === 1) {
    return (
      <svg viewBox="0 0 100 100" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
        <circle cx="50" cy="33" r="13.5" fill="currentColor" />
        <path
          d="M27.5 72C27.5 59.5 37.5 50.5 50 50.5C62.5 50.5 72.5 59.5 72.5 72C66.5 75.8 58.5 78 50 78C41.5 78 33.5 75.8 27.5 72Z"
          fill="currentColor"
        />
        <path
          d="M22 68.5C18.8 70.6 17 73 17 75.5C17 81.8 31.8 86.5 50 86.5C68.2 86.5 83 81.8 83 75.5C83 73 81.2 70.6 78 68.5"
          stroke="currentColor"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (count === 2) {
    return (
      <svg viewBox="0 0 100 100" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
        <circle cx="62" cy="33" r="10.5" fill="currentColor" opacity="0.92" />
        <path
          d="M52 47.5C63.5 46.5 74.5 53.5 77 65.5C73.5 68 68 70 61.5 71"
          fill="currentColor"
          opacity="0.92"
        />
        <circle cx="40.5" cy="39" r="12.5" fill="currentColor" stroke="#FFFFFF" strokeWidth="2.5" />
        <path
          d="M20.5 72.5C21 61.2 29.8 54 40.5 54C51.2 54 60 61.2 60.5 72.5C54.8 75.6 47.8 77.5 40.5 77.5C33.2 77.5 26.2 75.6 20.5 72.5Z"
          fill="currentColor"
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
        <path
          d="M19 69C16 71.2 14.5 73.5 14.5 76C14.5 82 30.2 86.5 50 86.5C69.8 86.5 85.5 82 85.5 76C85.5 73.5 83.8 71.2 80.5 69"
          stroke="currentColor"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (count === 3) {
    return (
      <svg viewBox="0 0 100 100" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
        <circle cx="27" cy="40" r="9.5" fill="currentColor" opacity="0.92" />
        <path d="M13 68C14 58.2 20.5 52 28.5 52C33.5 52 37.5 54 40 57.5L35 72C26 72 18 70.5 13 68Z" fill="currentColor" opacity="0.92" />
        <circle cx="73" cy="40" r="9.5" fill="currentColor" opacity="0.92" />
        <path d="M87 68C86 58.2 79.5 52 71.5 52C66.5 52 62.5 54 60 57.5L65 72C74 72 82 70.5 87 68Z" fill="currentColor" opacity="0.92" />
        <circle cx="50" cy="36" r="12.5" fill="currentColor" stroke="#FFFFFF" strokeWidth="2.5" />
        <path
          d="M29 73.5C29.8 61.5 38.5 53.5 50 53.5C61.5 53.5 70.2 61.5 71 73.5C64.8 76.6 57.5 78.2 50 78.2C42.5 78.2 35.2 76.6 29 73.5Z"
          fill="currentColor"
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
        <path
          d="M17 70C14.5 72 13.5 74.2 13.5 76.4C13.5 82.4 29.8 87 50 87C70.2 87 86.5 82.4 86.5 76.4C86.5 74.2 85.5 72 83 70"
          stroke="currentColor"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
      <circle cx="50" cy="27" r="8.8" fill="currentColor" opacity="0.88" />
      <circle cx="26.5" cy="40" r="9" fill="currentColor" opacity="0.94" />
      <path d="M13 68C14 58.5 20.5 52.5 28 52.5C33 52.5 37 54.5 39.5 58L34.5 72C26 72 18 70.5 13 68Z" fill="currentColor" opacity="0.94" />
      <circle cx="73.5" cy="40" r="9" fill="currentColor" opacity="0.94" />
      <path d="M87 68C86 58.5 79.5 52.5 72 52.5C67 52.5 63 54.5 60.5 58L65.5 72C74 72 82 70.5 87 68Z" fill="currentColor" opacity="0.94" />
      <circle cx="50" cy="43" r="11.5" fill="currentColor" stroke="#FFFFFF" strokeWidth="2.4" />
      <path
        d="M31 74.2C31.8 63 39.8 56 50 56C60.2 56 68.2 63 69 74.2C63.5 77 56.8 78.5 50 78.5C43.2 78.5 36.5 77 31 74.2Z"
        fill="currentColor"
        stroke="#FFFFFF"
        strokeWidth="2.4"
      />
      <path
        d="M17 70C14.5 72 13.5 74.2 13.5 76.4C13.5 82.4 29.8 87 50 87C70.2 87 86.5 82.4 86.5 76.4C86.5 74.2 85.5 72 83 70"
        stroke="currentColor"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const GearIcon: FC<IconProps> = ({ className = 'text-[26px]' }) => (
  <Settings aria-hidden="true" size="1em" className={className} strokeWidth={2.2} />
);

export const HomeIcon: FC<IconProps> = ({ className = 'text-[26px]' }) => (
  <svg width="1em" height="1em" viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="m3 10 8-7a1.5 1.5 0 0 1 2 0l8 7v1.5h-2V20a1 1 0 0 1-1 1h-4v-7h-4v7H6a1 1 0 0 1-1-1v-8.5H3z" />
  </svg>
);

export const ExportSaveIcon: FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7" />
    <path d="M14 3l5 5v4" />
    <path d="M14 3v5h5" />
    <path d="M13 17h7" />
    <path d="M17.5 14.5L20 17l-2.5 2.5" />
  </svg>
);

export const ImportSaveIcon: FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7" />
    <path d="M14 3l5 5v4" />
    <path d="M14 3v5h5" />
    <path d="M20 17h-7" />
    <path d="M15.5 14.5L13 17l2.5 2.5" />
  </svg>
);

export const MusicNoteIcon: FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
);

export type LayoutIconVariant = 'dpad-ab' | 'dpad-dot' | 'wrench-tool' | 'dual-dots';

export const LayoutControlIcon: FC<{ variant: LayoutIconVariant; className?: string }> = ({
  variant,
  className = 'w-6 h-6',
}) => {
  if (variant === 'dpad-dot') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
        <path d="M6.8 3.2v2.4H4.4v2.4h2.4v2.4h2.4V8h2.4V5.6H9.2V3.2H6.8Z" fill="currentColor" />
        <path d="M18.5 4.8L5.5 19.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <circle cx="17.5" cy="17.2" r="3.4" fill="currentColor" />
      </svg>
    );
  }
  if (variant === 'wrench-tool') {
    return <MaterialSymbol name="tune" className="text-[22px]" />;
  }
  if (variant === 'dual-dots') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
        <circle cx="8.2" cy="8.5" r="3.8" fill="currentColor" />
        <circle cx="15.8" cy="15.5" r="3.8" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 24" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
      <path
        d="M8 6.5v3.2H4.8v3.6H8v3.2h3.6v-3.2h3.2V9.7h-3.2V6.5H8Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="19.5" cy="15.2" r="2.7" fill="currentColor" />
      <circle cx="24" cy="9.4" r="2.7" fill="currentColor" />
    </svg>
  );
};

export const RotateCwIcon: FC<IconProps> = ({ className = 'text-[34px]' }) => (
  <MaterialSymbol name="rotate_right" className={className} />
);

export const RotateCcwIcon: FC<IconProps> = ({ className = 'text-[34px]' }) => (
  <MaterialSymbol name="rotate_left" className={className} />
);

export const SecurityAlertIcon: FC<IconProps> = ({ className = 'text-[56px]' }) => (
  <MaterialSymbol name="warning" className={className} />
);

export const MirrorIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="swap_horiz" className={className} />
);

export const ScaleUpIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="add" className={className} />
);

export const ScaleDownIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="remove" className={className} />
);

export const ResetIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="restart_alt" className={className} />
);

export const CheckIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="check" className={className} />
);

export const BackChevronIcon: FC<IconProps> = ({ className = 'text-[28px]' }) => (
  <MaterialSymbol name="chevron_left" className={className} />
);

export const JumpIcon: FC<IconProps> = ({ className = 'text-[30px]' }) => (
  <MaterialSymbol name="arrow_upward" className={className} />
);

export const SprintFireIcon: FC<IconProps> = ({ className = 'text-[28px]' }) => (
  <MaterialSymbol name="bolt" filled className={className} />
);

export const PauseIcon: FC<IconProps> = ({ className = 'text-[22px]' }) => (
  <MaterialSymbol name="pause" filled className={className} />
);
