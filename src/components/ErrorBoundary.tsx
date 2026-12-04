import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ResetIcon, SecurityAlertIcon } from './icons/AmcIcons';

type ErrorBoundaryProps = {
  children: ReactNode;
  onReset?: () => void;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    return;
  }

  private handleRecover = (): void => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="w-full h-[100dvh] bg-[#E6ECF3] flex items-center justify-center p-6">
          <div className="w-full max-w-[260px] rounded-[28px] amc-ceramic-shell border border-[#CBD5E1] p-6 flex flex-col items-center gap-5 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.18)]">
            <div className="w-20 h-20 rounded-[22px] bg-[#E8EEF5] border border-[#CBD5E1] text-[#0F172A] flex items-center justify-center">
              <SecurityAlertIcon className="text-[44px]" />
            </div>
            <button
              type="button"
              aria-label="Reset console"
              onClick={this.handleRecover}
              className="w-12 h-12 rounded-full amc-keycap-accent flex items-center justify-center cursor-pointer"
            >
              <ResetIcon className="text-[24px]" />
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
