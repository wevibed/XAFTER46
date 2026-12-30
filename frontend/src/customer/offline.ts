import { useSyncExternalStore } from 'react';

// Tracks whether what the customer sees may be out of date because the phone is offline
// or the service worker had to use answers saved earlier.
export interface OfflineState {
  offline: boolean;
  savedAt: string | null;
}

let state: OfflineState = { offline: false, savedAt: null };
let usingSaved = false;
let started = false;
const listeners = new Set<() => void>();

function set(next: OfflineState) {
  if (next.offline === state.offline && next.savedAt === state.savedAt) return;
  state = next;
  listeners.forEach((l) => l());
}
const refresh = (savedAt: string | null = state.savedAt) => set({ offline: usingSaved || !navigator.onLine, savedAt: usingSaved || !navigator.onLine ? savedAt : null });

export function startOfflineWatch() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('offline', () => refresh());
  window.addEventListener('online', () => refresh());
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type === 'cached') {
      usingSaved = true;
      refresh(e.data.savedAt ?? null);
    } else if (e.data?.type === 'live') {
      usingSaved = false;
      refresh();
    }
  });
  refresh();
}

export function useOffline(): OfflineState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
