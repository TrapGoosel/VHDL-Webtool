import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  private handleResetAndReload = () => {
    try {
      localStorage.removeItem('hka_vhdl_studio_v2');
      localStorage.removeItem('rapidvhdl_studio_state_v1');
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[#080c13] p-6 text-slate-100">
          <div className="w-full max-w-xl rounded-xl border border-rose-500/40 bg-[#0f1623] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h1 className="text-base font-bold">
                Laufzeitfehler in Labor Digitaltechnik HKA
              </h1>
            </div>
            <p className="text-xs text-slate-300">
              Die Anwendung hat einen unerwarteten Fehler abgefangen:
            </p>
            <pre className="max-h-48 overflow-auto rounded-lg border border-slate-800 bg-[#080c13] p-3 font-mono text-[11px] text-rose-200">
              {this.state.error.message}
              {this.state.error.stack ? `\n\n${this.state.error.stack}` : ''}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                onClick={this.handleResetAndReload}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Speicher zurücksetzen &amp; neu laden</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
