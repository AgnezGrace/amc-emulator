import type { FC } from 'react';
import {
  CheckIcon,
  GearIcon,
  MirrorIcon,
  ResetIcon,
  ScaleDownIcon,
  ScaleUpIcon,
} from '../icons/AmcIcons';

export type LayoutToolsHandlers = {
  mirrored: boolean;
  onToggleMirror: () => void;
  onScaleDown: () => void;
  onScaleUp: () => void;
  onReset: () => void;
  audioLevel?: 'high' | 'low' | 'muted';
  onCycleAudio?: () => void;
};

type SettingsDrawerProps = {
  surfaceTone?: 'dark-deck' | 'light-canvas';
  editMode: boolean;
  confirmMode?: boolean;
  hasCollision?: boolean;
  expandDirection?: 'right' | 'left';
  tools?: LayoutToolsHandlers;
  onToggleEditMode: () => void;
};

export const SettingsDrawer: FC<SettingsDrawerProps> = ({
  editMode,
  confirmMode = false,
  hasCollision = false,
  expandDirection = 'right',
  tools,
  onToggleEditMode,
}) => {
  const showConfirm = editMode && confirmMode;
  const blocked = showConfirm && hasCollision;
  const hasTools = Boolean(tools) && confirmMode;
  const expanded = editMode && hasTools;

  const capsuleBorderClass = blocked
    ? 'border-[#FDA4AF] shadow-[0_3px_0_#FDA4AF,0_6px_18px_-4px_rgba(225,29,72,0.28)]'
    : expanded
      ? 'border-[#93C5FD] shadow-[0_3px_0_#BFDBFE,0_8px_20px_-6px_rgba(37,99,235,0.26)]'
      : 'border-[#CBD5E1]';

  const triggerToneClass = blocked
    ? 'bg-[#FFE4E6] text-[#E11D48] cursor-not-allowed'
    : showConfirm
      ? 'bg-gradient-to-b from-[#3B82F6] to-[#2563EB] text-white shadow-[0_2px_6px_-2px_rgba(37,99,235,0.5)] cursor-pointer'
      : editMode
        ? 'bg-gradient-to-b from-[#3B82F6] to-[#2563EB] text-white cursor-pointer'
        : 'bg-transparent text-[#334155] hover:text-[#2563EB] cursor-pointer';

  const toolTabIndex = expanded ? 0 : -1;

  return (
    <div
      data-testid="amc-settings-capsule"
      data-expanded={expanded ? 'true' : 'false'}
      className={`amc-settings-capsule h-10 p-[3px] rounded-full border inline-flex items-center overflow-hidden ${capsuleBorderClass} ${
        expandDirection === 'left' ? 'flex-row-reverse' : 'flex-row'
      }`}
    >
      <button
        type="button"
        aria-label={showConfirm ? 'Confirm control layout' : 'Edit control layout'}
        aria-pressed={editMode}
        aria-expanded={editMode}
        disabled={blocked}
        aria-disabled={blocked}
        onClick={onToggleEditMode}
        className={`relative w-8 h-8 shrink-0 flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-[rotate,scale,opacity,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-92 ${triggerToneClass}`}
      >
        <span
          aria-hidden="true"
          className={`absolute inset-0 flex items-center justify-center transition-[rotate,scale,opacity,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showConfirm
              ? 'opacity-0 scale-50 rotate-90'
              : editMode
                ? 'opacity-100 scale-100 rotate-90'
                : 'opacity-100 scale-100 rotate-0'
          }`}
        >
          <GearIcon className="text-[22px]" />
        </span>
        <span
          aria-hidden="true"
          className={`absolute inset-0 flex items-center justify-center transition-[rotate,scale,opacity,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showConfirm ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-50 -rotate-90'
          }`}
        >
          <CheckIcon className="text-[21px]" />
        </span>
      </button>

      {hasTools && tools ? (
        <div
          className="amc-settings-track"
          data-open={expanded ? 'true' : 'false'}
          aria-hidden={!expanded}
        >
          <div className={`min-w-0 overflow-hidden flex ${expandDirection === 'left' ? 'justify-end' : 'justify-start'}`}>
            <div
              role="toolbar"
              aria-label="Universal control layout tools"
              className={`w-max shrink-0 flex items-center gap-0.5 text-[#1E293B] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                expandDirection === 'left' ? 'pr-1 pl-0.5 flex-row-reverse' : 'pl-1 pr-0.5 flex-row'
              } ${
                expanded
                  ? 'translate-x-0 pointer-events-auto'
                  : expandDirection === 'left'
                    ? 'translate-x-3 pointer-events-none'
                    : '-translate-x-3 pointer-events-none'
              }`}
            >
              <span className="h-4 w-px bg-[#CBD5E1] shrink-0 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                tabIndex={toolTabIndex}
                aria-label="Mirror controls"
                aria-pressed={tools.mirrored}
                onClick={tools.onToggleMirror}
                className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-colors duration-200 active:scale-90 cursor-pointer ${
                  tools.mirrored
                    ? 'bg-[#2563EB] text-white'
                    : 'hover:bg-[#EFF6FF] hover:text-[#2563EB]'
                }`}
              >
                <MirrorIcon className="text-[19px]" />
              </button>
              <button
                type="button"
                tabIndex={toolTabIndex}
                aria-label="Decrease control size"
                onClick={tools.onScaleDown}
                className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
              >
                <ScaleDownIcon className="text-[19px]" />
              </button>
              <button
                type="button"
                tabIndex={toolTabIndex}
                aria-label="Increase control size"
                onClick={tools.onScaleUp}
                className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
              >
                <ScaleUpIcon className="text-[19px]" />
              </button>
              <button
                type="button"
                tabIndex={toolTabIndex}
                aria-label="Reset control layout"
                onClick={tools.onReset}
                className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-[#EFF6FF] hover:text-[#2563EB] active:scale-90 transition-transform cursor-pointer"
              >
                <ResetIcon className="text-[19px]" />
              </button>
              {tools.onCycleAudio ? (
                <button
                  type="button"
                  tabIndex={toolTabIndex}
                  aria-label={
                    tools.audioLevel === 'muted'
                      ? 'Audio muted, activate to unmute'
                      : tools.audioLevel === 'low'
                        ? 'Audio volume low, activate to mute'
                        : 'Audio volume high, activate to lower'
                  }
                  aria-pressed={tools.audioLevel === 'muted'}
                  onClick={tools.onCycleAudio}
                  className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-colors duration-200 active:scale-90 cursor-pointer ${
                    tools.audioLevel === 'muted'
                      ? 'bg-[#FFE4E6] text-[#E11D48]'
                      : tools.audioLevel === 'low'
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'hover:bg-[#EFF6FF] hover:text-[#2563EB]'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 pointer-events-none" aria-hidden="true">
                    <path d="M11 5L6 9H3v6h3l5 4V5z" />
                    {tools.audioLevel === 'muted' ? (
                      <>
                        <path d="M16 9l5 6" />
                        <path d="M21 9l-5 6" />
                      </>
                    ) : tools.audioLevel === 'low' ? (
                      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                    ) : (
                      <>
                        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                        <path d="M18.5 5.5a9 9 0 0 1 0 13" />
                      </>
                    )}
                  </svg>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
