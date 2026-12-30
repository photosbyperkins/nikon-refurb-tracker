import { Component, type ReactNode } from "react";

/** Keeps a page that crashes from taking the menu and the other pages with it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h3>This page ran into a problem</h3>
        <p className="soft">The tracker keeps checking for deals in the background.</p>
        <button
          type="button"
          className="button button-main"
          onClick={() => window.location.reload()}
        >
          Reload the dashboard
        </button>
      </div>
    );
  }
}
