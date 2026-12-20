'use client';
/**
 * Clima mediante Open-Meteo (https://open-meteo.com). INTEGRACIÓN EXTERNA REAL:
 * - No requiere clave, pero su API gratuita es sólo para uso NO comercial.
 *   Para comercializar FamilyHub se debe contratar su plan comercial u otro proveedor
 *   (decisión que requiere autorización expresa: no se contrata nada automáticamente).
 * - Se desactiva con NEXT_PUBLIC_WEATHER_PROVIDER=none.
 */
import { useEffect, useState } from 'react';
import { config } from './config';

export interface Weather {
  temperature: number;
  code: number;
  max: number;
  min: number;
  fetchedAt: string;
  stale: boolean;
}

const WMO: Record<number, [string, string]> = {
  0: ['Despejado', '☀️'], 1: ['Mayormente despejado', '🌤️'], 2: ['Parcialmente nublado', '⛅'], 3: ['Nublado', '☁️'],
  45: ['Niebla', '🌫️'], 48: ['Niebla', '🌫️'], 51: ['Llovizna', '🌦️'], 53: ['Llovizna', '🌦️'], 55: ['Llovizna intensa', '🌧️'],
  61: ['Lluvia débil', '🌦️'], 63: ['Lluvia', '🌧️'], 65: ['Lluvia intensa', '🌧️'], 71: ['Nieve', '🌨️'], 73: ['Nieve', '🌨️'],
  75: ['Nevazón', '❄️'], 80: ['Chubascos', '🌦️'], 81: ['Chubascos', '🌧️'], 82: ['Chubascos fuertes', '⛈️'],
  95: ['Tormenta', '⛈️'], 96: ['Tormenta con granizo', '⛈️'], 99: ['Tormenta con granizo', '⛈️'],
};
export const describeWeather = (code: number) => WMO[code] ?? ['—', '🌡️'];

export type WeatherState = { status: 'disabled' } | { status: 'no-location' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: Weather };

export function useWeather(lat?: number | null, lon?: number | null, tz = 'America/Santiago'): WeatherState {
  const [state, setState] = useState<WeatherState>({ status: 'loading' });
  useEffect(() => {
    if (config.weatherProvider === 'none') { setState({ status: 'disabled' }); return; }
    if (lat == null || lon == null) { setState({ status: 'no-location' }); return; }
    const key = `familyhub.weather.${lat.toFixed(2)},${lon.toFixed(2)}`;
    let cancelled = false;
    const load = async () => {
      const cached = (() => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as Weather | null; } catch { return null; } })();
      if (cached && Date.now() - Date.parse(cached.fetchedAt) < 30 * 60_000) { setState({ status: 'ok', data: cached }); return; }
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=${encodeURIComponent(tz)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        const data: Weather = {
          temperature: Math.round(j.current.temperature_2m), code: j.current.weather_code,
          max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]),
          fetchedAt: new Date().toISOString(), stale: false,
        };
        localStorage.setItem(key, JSON.stringify(data));
        if (!cancelled) setState({ status: 'ok', data });
      } catch (e) {
        if (cancelled) return;
        if (cached) setState({ status: 'ok', data: { ...cached, stale: true } });
        else setState({ status: 'error', message: (e as Error).message });
      }
    };
    void load();
    const t = setInterval(load, 15 * 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [lat, lon, tz]);
  return state;
}
