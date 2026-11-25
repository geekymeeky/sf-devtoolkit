// src/app/ErrorBoundary.jsx
// Keeps a crash in one panel from blanking the whole app, and makes the error easy
// to report: message, stack and version in one click.
import React from 'react';
import { Icon } from './icons.jsx';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null, copied: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    console.error(`[DevToolkit] ${this.props.name || 'panel'} crashed`, error, info);
  }

  componentDidUpdate(prev) {
    // Navigating to another panel (or org) clears the error.
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null, info: null, copied: false });
    }
  }

  details() {
    const { error, info } = this.state;
    let version = '';
    try {
      version = chrome.runtime.getManifest().version;
    } catch {
      /* not in an extension page */
    }
    return [
      `SF DevToolkit ${version}`,
      `Panel: ${this.props.name || 'unknown'}`,
      `Error: ${error?.message || error}`,
      '',
      error?.stack || '',
      info?.componentStack ? `\nComponent stack:${info.componentStack}` : '',
    ].join('\n');
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-boundary" role="alert">
        <div className="error-boundary-title">
          <Icon name="bug" /> {this.props.name || 'This panel'} hit an error
        </div>
        <div className="error-boundary-msg mono">
          {String(this.state.error?.message || this.state.error)}
        </div>
        <p className="error-boundary-hint">
          The rest of DevToolkit still works. Nothing was sent anywhere; copy the details if you
          want to report it.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => this.setState({ error: null, info: null, copied: false })}
          >
            Try again
          </button>
          <button
            className="btn btn-sm"
            onClick={async () => {
              await navigator.clipboard.writeText(this.details());
              this.setState({ copied: true });
            }}
          >
            <Icon name="copy" size={13} /> {this.state.copied ? 'Copied' : 'Copy error details'}
          </button>
        </div>
        <details className="error-boundary-stack">
          <summary>Technical details</summary>
          <pre className="mono">{this.details()}</pre>
        </details>
      </div>
    );
  }
}
