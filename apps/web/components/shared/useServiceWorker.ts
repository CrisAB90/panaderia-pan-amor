'use client';
import { useEffect } from 'react';

/** Registra el service worker (sólo en producción) para poder abrir la app sin conexión. */
export function useServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('[FamilyHub] service worker', e));
  }, []);
}
