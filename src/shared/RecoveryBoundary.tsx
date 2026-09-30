import React from 'react';
import { MessageType } from './messages';

export interface RecoveryBoundaryProps {
  fallbackLabel: string;
  compact?: boolean;
  onReset?: () => void;
  children: React.ReactNode;
}

export interface RecoveryBoundaryState {
  hasError: boolean;
  errorMessage: string;
  stack?: string | undefined;
}

export class RecoveryBoundary extends React.Component<
  RecoveryBoundaryProps,
  RecoveryBoundaryState
> {
  constructor(props: RecoveryBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<RecoveryBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || String(error),
    };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const componentStack = errorInfo.componentStack || error.stack || '';
    this.setState({ stack: componentStack });

    if (process.env.NODE_ENV !== 'production') {
      console.error(
        `[RecoveryBoundary:${this.props.fallbackLabel}] Caught error:`,
        error,
        componentStack
      );
    }

    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime
          .sendMessage({
            type: MessageType.LOG_ERROR,
            payload: {
              surface: this.props.fallbackLabel,
              error: error?.message || String(error),
              stack: componentStack,
            },
          })
          .catch(() => {});
      }
    } catch {
      // Channel may be closed — swallow exception
    }
  }

  override componentDidUpdate(prevProps: RecoveryBoundaryProps): void {
    if (this.props.fallbackLabel !== prevProps.fallbackLabel && this.state.hasError) {
      this.setState({
        hasError: false,
        errorMessage: '',
        stack: undefined,
      });
    }
  }

  handleReset = (): void => {
    this.setState({
      hasError: false,
      errorMessage: '',
      stack: undefined,
    });
    this.props.onReset?.();
  };

  handleCopyError = (): void => {
    const textToCopy =
      `${this.state.errorMessage}${this.state.stack ? '\n' + this.state.stack : ''}`.trim();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(textToCopy).catch(() => {});
    }
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      if (this.props.compact) {
        return (
          <div className="recovery-row" role="alert">
            <span>⚠ {this.props.fallbackLabel} crashed</span>
            <button type="button" className="recovery-btn" onClick={this.handleReset}>
              Retry
            </button>
          </div>
        );
      }

      return (
        <div className="recovery-card" role="alert">
          <div className="recovery-card__title">
            <span>⚠</span> {this.props.fallbackLabel} crashed
          </div>
          <p style={{ margin: '0 0 4px 0' }}>An unexpected error occurred in this section.</p>
          <div className="recovery-card__actions">
            <button type="button" className="recovery-btn" onClick={this.handleReset}>
              Retry
            </button>
            <button
              type="button"
              className="recovery-btn recovery-btn--secondary"
              onClick={this.handleCopyError}
            >
              Copy error
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
