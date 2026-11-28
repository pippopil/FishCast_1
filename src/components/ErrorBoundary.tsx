import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  componentDidCatch(error: Error) {
    // Log safely without rethrowing so mobile WebView stays alive
    console.error('[FishCast ErrorBoundary]', error);
  }

  private handleRecover = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  private handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.handleRecover();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="text-base font-bold text-slate-900 dark:text-white">
              Произошёл сбой отображения
            </h1>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Приложение перехватило ошибку (например, при нестабильной сети или нехватке памяти WebGL) и предотвратило вылет. Ваши локальные данные в целости.
          </p>
          {this.state.errorMessage && (
            <div className="mt-3 rounded-lg bg-slate-100 px-3 py-2 font-mono text-[11px] text-slate-700 break-words dark:bg-slate-800 dark:text-slate-300">
              {this.state.errorMessage}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.handleRecover}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Продолжить работу
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      </div>
    );
  }
}
