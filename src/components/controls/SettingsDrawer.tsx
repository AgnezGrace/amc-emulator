import type { FC } from 'react';
import { GearIcon } from '../icons/AmcIcons';

type SettingsDrawerProps = {
  surfaceTone?: 'dark-deck' | 'light-canvas';
  editMode: boolean;
  onToggleEditMode: () => void;
};

export const SettingsDrawer: FC<SettingsDrawerProps> = ({
  editMode,
  onToggleEditMode,
}) => {
  const idleTone =
    'amc-keycap border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] hover:border-[#93C5FD] focus-visible:outline-[#2563EB]';

  const activeTone =
    'amc-keycap-accent text-white focus-visible:outline-[#2563EB]';

  return (
    <button
      type="button"
      aria-label="Edit control layout"
      aria-pressed={editMode}
      onClick={onToggleEditMode}
      className={`amc-key-press w-10 h-10 flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer ${
        editMode ? activeTone : idleTone
      }`}
    >
      <span
        className={`flex items-center justify-center transition-transform duration-200 ${
          editMode ? 'rotate-90' : 'rotate-0'
        }`}
      >
        <GearIcon className="text-[24px]" />
      </span>
    </button>
  );
};
