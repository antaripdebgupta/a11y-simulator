import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MessageType } from '../../shared/messages';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[SidePanel] Uncaught error:', error, info);
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime
          .sendMessage({
            type: MessageType.LOG_ERROR,
            payload: {
              surface: 'SidePanel',
              error: error?.message || String(error),
              stack: info.componentStack || error.stack || '',
            },
          })
          .catch(() => {});
      }
    } catch {
      // Ignore closed channel
    }
  }

  private handleTryAgain = (): void => {
    this.setState({ hasError: false, error: null });
  };

  private handleReScan = (): void => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (activeTab?.id) {
        chrome.tabs.sendMessage(activeTab.id, { type: MessageType.REQUEST_AXE_SCAN }, () => {
          // Ignore response or handle if needed
        });
      }
      this.setState({ hasError: false, error: null });
    });
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      const errorMessage = this.state.error?.message ?? 'Unknown error';
      const truncatedMessage =
        errorMessage.length > 120 ? `${errorMessage.slice(0, 117)}...` : errorMessage;

      return (
        <div className="error-boundary-container">
          <div className="error-boundary-content">
            <svg
              className="error-boundary-icon"
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#dc2626"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <h1 className="error-boundary-heading">Something went wrong</h1>
            <p className="error-boundary-subtext">{truncatedMessage}</p>
            <div className="error-boundary-buttons">
              <button
                className="error-boundary-btn error-boundary-btn--primary"
                onClick={this.handleTryAgain}
                type="button"
              >
                Try again
              </button>
              <button
                className="error-boundary-btn error-boundary-btn--secondary"
                onClick={this.handleReScan}
                type="button"
              >
                Re-scan page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
