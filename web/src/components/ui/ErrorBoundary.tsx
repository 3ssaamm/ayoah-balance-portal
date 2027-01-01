import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Home, RotateCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[Portal UI] Display error caught by ErrorBoundary:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  private handleBackToOverview = () => {
    this.setState({ hasError: false });
    if (this.props.onGoHome) {
      this.props.onGoHome();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.hash = "#/";
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-[60vh] w-full flex items-center justify-center px-6 py-12"
        style={{ backgroundColor: "var(--bg-canvas)" }}
      >
        <div
          className="w-full max-w-md rounded-lg p-6"
          style={{
            backgroundColor: "var(--surface-card)",
            border: "1px solid var(--border-strong)"
          }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="h-5 w-5 shrink-0 mt-0.5"
              style={{ color: "#D4AF37" }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2
                className="text-base font-semibold leading-snug"
                style={{ color: "var(--ink-primary)" }}
              >
                Unable to display this page
              </h2>
              <p
                className="mt-2 text-sm leading-relaxed"
                style={{ color: "var(--ink-secondary)" }}
              >
                This page ran into a display problem. Reload the page or return to Fleet Overview to continue.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "#D4AF37",
                color: "#090A0C"
              }}
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleBackToOverview}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: "transparent",
                color: "var(--ink-primary)",
                border: "1px solid var(--border-strong)"
              }}
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Overview
            </button>
          </div>
        </div>
      </div>
    );
  }
}
