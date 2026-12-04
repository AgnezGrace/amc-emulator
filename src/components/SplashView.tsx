import { useCallback, useEffect, useRef, useState, type FC } from 'react';

type SplashViewProps = {
  onContinue: () => void;
};

const EXIT_DURATION_MS = 280;

export const SplashView: FC<SplashViewProps> = ({ onContinue }) => {
  const [exiting, setExiting] = useState(false);
  const triggeredRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);

  const triggerContinue = useCallback((): void => {
    if (triggeredRef.current) return;
    triggeredRef.current = true;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onContinue();
      return;
    }
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      onContinue();
    }, EXIT_DURATION_MS);
  }, [onContinue]);

  useEffect(() => {
    const timer = window.setTimeout(triggerContinue, 2200);
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerContinue();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(timer);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
      window.removeEventListener('keydown', handleKey);
    };
  }, [triggerContinue]);

  return (
    <button
      type="button"
      data-start="true"
      aria-label="Enter Adaptive Modular Console"
      onClick={triggerContinue}
      className="amc-view-enter amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] flex flex-col items-center justify-between py-20 px-8 text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] overflow-hidden"
    >
      <div className="h-8" aria-hidden="true" />
      <div
        className={`flex flex-col items-center gap-2.5 transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          exiting ? 'scale-[1.08] opacity-0' : 'scale-100 opacity-100'
        }`}
      >
        <h1 className="text-[64px] leading-none font-extrabold tracking-[-0.04em] text-[#0F172A]">
          AMC
        </h1>
        <div
          className={`h-1 w-10 rounded-full bg-[#2563EB] transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            exiting ? 'scale-x-[2.8] opacity-0' : 'scale-x-100 opacity-100'
          }`}
          aria-hidden="true"
        />
        <p className="text-[21px] leading-[1.22] font-bold italic text-[#334155] tracking-[-0.01em] pt-1">
          Adaptive Modular
          <br />
          Console
        </p>
      </div>
      <span
        className={`text-[15px] font-bold italic tracking-[0.14em] text-[#64748B] transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          exiting ? 'translate-y-4 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        PROJECT
      </span>
    </button>
  );
};
