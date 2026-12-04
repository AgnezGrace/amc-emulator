import { useEffect, type FC } from 'react';

type SplashViewProps = {
  onContinue: () => void;
};

export const SplashView: FC<SplashViewProps> = ({ onContinue }) => {
  useEffect(() => {
    const timer = window.setTimeout(onContinue, 2200);
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onContinue();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [onContinue]);

  return (
    <button
      type="button"
      data-start="true"
      aria-label="Enter Adaptive Modular Console"
      onClick={onContinue}
      className="amc-view-enter amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] flex flex-col items-center justify-between py-20 px-8 text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
    >
      <div className="h-8" aria-hidden="true" />
      <div className="flex flex-col items-center gap-2.5">
        <h1 className="text-[64px] leading-none font-extrabold tracking-[-0.04em] text-[#0F172A]">
          AMC
        </h1>
        <div className="w-10 h-1 rounded-full bg-[#2563EB]" aria-hidden="true" />
        <p className="text-[21px] leading-[1.22] font-bold italic text-[#334155] tracking-[-0.01em] pt-1">
          Adaptive Modular
          <br />
          Console
        </p>
      </div>
      <span className="text-[15px] font-bold italic tracking-[0.14em] text-[#64748B]">
        PROJECT
      </span>
    </button>
  );
};
