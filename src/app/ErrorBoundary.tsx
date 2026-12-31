import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "../design-system/Button.tsx";
import { logError } from "../lib/ipc.ts";

/** A broken view says so and can be tried again; the rest keeps working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logError(`view: ${error.stack ?? error.message} ${info.componentStack ?? ""}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="space-y-3 p-6">
        <p>This view stopped working. The details are in the error log.</p>
        <Button onClick={() => this.setState({ failed: false })}>Try again</Button>
      </div>
    );
  }
}
