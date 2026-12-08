/**
 * Single-flight on-demand loader for TradingView's tv.js widget SDK.
 *
 * Avoids loading https://s3.tradingview.com/tv.js globally in index.html on
 * pages that use Lightweight Charts (e.g. Pro FX Forex terminal) or never
 * mount a TradingView iframe.
 */

const TV_SCRIPT_SRC = 'https://s3.tradingview.com/tv.js';
const TV_SCRIPT_ID = 'cosmo-tradingview-tv-js';
const DEFAULT_TIMEOUT_MS = 10000;

let inflightLoad: Promise<any> | null = null;

function getReadyTradingView(): any | null {
  if (typeof window === 'undefined') return null;
  const tv = (window as any).TradingView;
  return tv && typeof tv.widget === 'function' ? tv : null;
}

export function loadTradingViewScript(timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<any> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('TradingView widget requires a browser environment'));
  }

  const existingTv = getReadyTradingView();
  if (existingTv) {
    return Promise.resolve(existingTv);
  }

  if (inflightLoad) {
    return inflightLoad;
  }

  inflightLoad = new Promise<any>((resolve, reject) => {
    let settled = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;

    const cleanup = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const finishResolve = (tv: any) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tv);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      inflightLoad = null;
      reject(err);
    };

    let script =
      (document.getElementById(TV_SCRIPT_ID) as HTMLScriptElement | null) ||
      (document.querySelector(`script[src="${TV_SCRIPT_SRC}"]`) as HTMLScriptElement | null);

    if (!script) {
      script = document.createElement('script');
      script.id = TV_SCRIPT_ID;
      script.type = 'text/javascript';
      script.src = TV_SCRIPT_SRC;
      script.async = true;
      script.onload = () => {
        const tv = getReadyTradingView();
        if (tv) finishResolve(tv);
      };
      script.onerror = () => {
        script?.remove();
        finishReject(new Error('Failed to load TradingView tv.js'));
      };
      document.head.appendChild(script);
    } else {
      script.addEventListener(
        'load',
        () => {
          const tv = getReadyTradingView();
          if (tv) finishResolve(tv);
        },
        { once: true }
      );
      script.addEventListener(
        'error',
        () => {
          finishReject(new Error('Failed to load TradingView tv.js'));
        },
        { once: true }
      );
    }

    // Fallback poll in case the script was already loaded before listeners attached
    pollTimer = window.setInterval(() => {
      const tv = getReadyTradingView();
      if (tv) finishResolve(tv);
    }, 100);

    timeoutTimer = window.setTimeout(() => {
      const tv = getReadyTradingView();
      if (tv) {
        finishResolve(tv);
      } else {
        finishReject(new Error('Timed out waiting for TradingView tv.js'));
      }
    }, timeoutMs);
  });

  return inflightLoad;
}
