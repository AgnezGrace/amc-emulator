import type { FC } from 'react';
import {
  CheckIcon,
  MirrorIcon,
  ResetIcon,
  ScaleDownIcon,
  ScaleUpIcon,
} from '../icons/AmcIcons';

type LayoutOverlayBarProps = {
  mirrored: boolean;
  hasCollision: boolean;
  onToggleMirror: () => void;
  onScaleDown: () => void;
  onScaleUp: () => void;
  onReset: () => void;
  onDone: () => void;
};

export const LayoutOverlayBar: FC<LayoutOverlayBarProps> = ({
  mirrored,
  hasCollision,
  onToggleMirror,
  onScaleDown,
  onScaleUp,
  onReset,
  onDone,
}) => (
  <div
    className={`amc-drawer-reveal flex items-center gap-1 bg-white/95 text-[#1E293B] px-1.5 py-1 rounded-full shadow-lg border backdrop-blur-sm transition-colors ${
      hasCollision ? 'border-[#FDA4AF]' : 'border-[#CBD5E1]'
    }`}
    role="toolbar"
    aria-label="Universal control layout tools"
  >
    <button
      type="button"
      aria-label="Mirror controls"
      aria-pressed={mirrored}
      onClick={onToggleMirror}
      className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors active:scale-90 cursor-pointer ${
        mirrored ? 'bg-[#2563EB] text-white' : 'hover:bg-[#EFF6FF] hover:text-[#2563EB]'
      }`}
    >
      <MirrorIcon className="text-[22px]" />
    </button>
    <button
      type="button"
      aria-label="Decrease control size"
      onClick={onScaleDown}
      className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
    >
      <ScaleDownIcon className="text-[22px]" />
    </button>
    <button
      type="button"
      aria-label="Increase control size"
      onClick={onScaleUp}
      className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
    >
      <ScaleUpIcon className="text-[22px]" />
    </button>
    <button
      type="button"
      aria-label="Reset control layout"
      onClick={onReset}
      className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
    >
      <ResetIcon className="text-[22px]" />
    </button>
    <div className="h-5 w-px bg-[#CBD5E1] mx-0.5" />
    <button
      type="button"
      aria-label="Confirm control layout"
      disabled={hasCollision}
      aria-disabled={hasCollision}
      onClick={onDone}
      className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
        hasCollision
          ? 'bg-[#FFE4E6] text-[#E11D48] border border-[#FDA4AF] cursor-not-allowed'
          : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8] active:scale-90 cursor-pointer'
      }`}
    >
      <CheckIcon className="text-[22px]" />
    </button>
  </div>
);
