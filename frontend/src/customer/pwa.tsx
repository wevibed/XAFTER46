import { useEffect, useState } from 'react';
import { ageLabel } from '../ui';
import { useOffline } from './offline';

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const dev = Boolean((import.meta as any).env?.DEV);
  const secure = location.protocol === 'https:' || location.hostname === 'localhost';
  if (dev || !secure) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // Hand the worker the list of files this page loaded, so they are saved on the first visit.
        const urls = [location.pathname, ...performance.getEntriesByType('resource').map((r) => r.name)];
        reg.active?.postMessage({ type: 'cache-urls', urls });
      })
      .catch(() => {});
  });
}

export function OfflineBanner() {
  const { offline, savedAt } = useOffline();
  if (!offline) return null;
  return (
    <div className="offline" role="status">
      <strong>You are offline.</strong> You are seeing information saved on this phone{savedAt ? ` ${ageLabel(savedAt)}` : ''}. Stock and prices may have changed, so
      call the shop to confirm.
    </div>
  );
}

const DISMISSED = 'hd-install-dismissed';
const read = () => {
  try {
    return localStorage.getItem(DISMISSED) === '1';
  } catch {
    return false;
  }
};

// Android and desktop Chrome offer an install button. iPhones have no such button, so we explain the menu.
export function InstallHint() {
  const [event, setEvent] = useState<any>(null);
  const [hidden, setHidden] = useState(read);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent);
  if (hidden || installed || standalone || (!event && !ios)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, '1');
    } catch {
      /* private browsing: it will simply show again */
    }
    setHidden(true);
  };
  return (
    <div className="install">
      {event ? (
        <>
          <span>Add Harare Discovery to your home screen. It opens fast and works with a weak signal.</span>
          <button
            className="btn btn-small btn-primary"
            onClick={async () => {
              event.prompt();
              await event.userChoice?.catch(() => {});
              setEvent(null);
            }}
          >
            Install
          </button>
        </>
      ) : (
        <span>
          To add this to your home screen: tap the <strong>Share</strong> button in Safari, then <strong>Add to Home Screen</strong>.
        </span>
      )}
      <button className="btn btn-small btn-quiet" onClick={dismiss}>
        Not now
      </button>
    </div>
  );
}
