import type { FC } from 'react';
import type { SecurityRejectionReason } from '../types/amc';
import { CheckIcon, SecurityAlertIcon } from './icons/AmcIcons';

type SecurityAlertModalProps = {
  reason: SecurityRejectionReason;
  onDismiss: () => void;
};

const CODE_MAP: Record<SecurityRejectionReason, string> = {
  UNSUPPORTED_VERSION: 'ERR · VERSION',
  QUOTA_EXCEEDED: 'ERR · STORAGE FULL',
  STORAGE_FAILURE: 'ERR · STORAGE',
  SAVE_CONFLICT: 'ERR · SAVE CHANGED',
  RECOVERED: 'BACKUP RESTORED',
  INVALID_EXTENSION: 'ERR · .AMC',
  PAYLOAD_TOO_LARGE: 'ERR · SIZE',
  MALFORMED_STRUCTURE: 'ERR · FORMAT',
  UNSAFE_CONTENT: 'ERR · SECURITY',
  GAME_MISMATCH: 'ERR · MODULE',
  CHECKSUM_MISMATCH: 'ERR · INTEGRITY',
};

export const SecurityAlertModal: FC<SecurityAlertModalProps> = ({ reason, onDismiss }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 backdrop-blur-[2px] p-6"
    role="alertdialog"
    aria-modal="true"
    aria-label={CODE_MAP[reason]}
  >
    <div className="amc-drawer-reveal amc-ceramic-shell w-full max-w-[260px] rounded-[28px] p-6 flex flex-col items-center gap-5 shadow-2xl border border-[#CBD5E1]">
      <div className="w-24 h-24 rounded-[24px] bg-[#E8EEF5] border border-[#CBD5E1] text-[#1E293B] flex items-center justify-center">
        <SecurityAlertIcon className="text-[54px]" />
      </div>
      <div className="font-mono text-xs font-semibold tracking-widest text-[#334155]">
        {CODE_MAP[reason]}
      </div>
      <button
        type="button"
        aria-label="Dismiss security alert"
        onClick={onDismiss}
        className="amc-keycap-accent amc-key-press w-14 h-14 rounded-full text-white flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
      >
        <CheckIcon className="text-[26px]" />
      </button>
    </div>
  </div>
);
