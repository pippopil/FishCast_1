import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { shouldRegisterServiceWorker } from './lib/apiClient';
import './index.css';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

// Tier 1 Demo-Key Quota Defense for Google Maps Platform
function notifyGmpQuotaExceeded() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

window.gm_authFailure = () => {
  notifyGmpQuotaExceeded();
};

// Prevent transient offline network / tile / plugin promise rejections from crashing mobile WebView
window.addEventListener('unhandledrejection', (event) => {
  try {
    const reason = event.reason as { message?: string; name?: string } | string | undefined;
    const msg = typeof reason === 'string' ? reason : String(reason?.message ?? reason?.name ?? '');
    if (
      /Failed to fetch|NetworkError|Load failed|AbortError|Tile|MapLibre|WebGL|serviceWorker|QuotaExceeded/i.test(
        msg
      ) ||
      !navigator.onLine
    ) {
      event.preventDefault();
    }
  } catch {
    event.preventDefault();
  }
});

window.addEventListener('error', (event) => {
  try {
    const msg = String(event.message ?? '');
    if (/ResizeObserver|Script error|Failed to fetch|NetworkError|tile|maplibre/i.test(msg)) {
      event.preventDefault();
    }
  } catch {
    // Ignore global error handler failures
  }
});

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  originalConsoleError(...args);
  try {
    const joined = args
      .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : ''))
      .join(' ');
    if (/OverQuotaMapError|QuotaExceededError|RESOURCE_EXHAUSTED/i.test(joined)) {
      notifyGmpQuotaExceeded();
    }
  } catch {
    // Ignore logging inspection errors
  }
};

// Purge legacy 14-day CacheFirst reference cache so updated 30-species catalog loads immediately
if ('caches' in window) {
  void window.caches.delete('fishcast-reference-cache').catch(() => undefined);
}

// Register PWA Service Worker ONLY in web/PWA context — never inside Capacitor Android/iOS native WebView
// where SW conflicts with WebViewAssetLoader and causes offline startup crashes.
if ('serviceWorker' in navigator) {
  if (shouldRegisterServiceWorker()) {
    try {
      registerSW({
        immediate: true,
        onRegisterError() {
          // Swallow offline SW registration failures gracefully
        },
      });
    } catch {
      // Never crash on SW registration
    }
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
