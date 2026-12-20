'use client';
/**
 * Navegación espacial para control remoto (flechas + OK + Atrás).
 * Elementos navegables: [data-nav]. Grupos con memoria de foco: [data-nav-group].
 * Teclas: flechas, Enter/OK, Escape/Backspace/GoBack (atrás). Compatible con
 * navegadores de TV y con el D-pad en WebView de Android TV.
 */
import { useEffect } from 'react';

type Dir = 'up' | 'down' | 'left' | 'right';
const KEY_DIR: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const BACK_KEYS = new Set(['Escape', 'Backspace', 'GoBack', 'BrowserBack']);

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
}

export function findNext(current: HTMLElement | null, dir: Dir, candidates: HTMLElement[]): HTMLElement | null {
  if (!current) return candidates[0] ?? null;
  const a = current.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of candidates) {
    if (el === current) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    let primary: number, secondary: number;
    if (dir === 'right') { if (dx <= 1) continue; primary = Math.max(0, b.left - a.right); secondary = Math.abs(dy); }
    else if (dir === 'left') { if (dx >= -1) continue; primary = Math.max(0, a.left - b.right); secondary = Math.abs(dy); }
    else if (dir === 'down') { if (dy <= 1) continue; primary = Math.max(0, b.top - a.bottom); secondary = Math.abs(dx); }
    else { if (dy >= -1) continue; primary = Math.max(0, a.top - b.bottom); secondary = Math.abs(dx); }
    // Penaliza la desviación lateral para preferir elementos alineados.
    const score = primary + secondary * 2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

export function useSpatialNavigation(opts: { onBack?: () => void; onAnyKey?: () => void; enabled?: boolean } = {}) {
  const { onBack, onAnyKey, enabled = true } = opts;
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      onAnyKey?.();
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (BACK_KEYS.has(e.key) && !typing) { e.preventDefault(); onBack?.(); return; }
      const dir = KEY_DIR[e.key];
      if (!dir || (typing && (dir === 'left' || dir === 'right'))) return;
      const all = Array.from(document.querySelectorAll<HTMLElement>('[data-nav]')).filter(visible);
      const current = document.activeElement instanceof HTMLElement && all.includes(document.activeElement) ? document.activeElement : null;
      const next = findNext(current, dir, all);
      if (next) {
        e.preventDefault();
        next.focus({ preventScroll: false });
        next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onBack, onAnyKey, enabled]);
}
