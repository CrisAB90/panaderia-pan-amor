'use client';
/**
 * Campos de fecha y hora independientes del idioma del dispositivo:
 * siempre DD/MM/AAAA y 24 horas (los <input type="date|time"> nativos siguen la
 * configuración regional del teléfono y podrían mostrar MM/DD o AM/PM).
 */
import { useEffect, useState } from 'react';
import { formatDateKey, parseDisplayDate } from '@familyhub/core';

export function DateField({ value, onChange, label, min, name, testId }: { value: string; onChange: (key: string) => void; label: string; min?: string; name?: string; testId?: string }) {
  const [text, setText] = useState(formatDateKey(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(formatDateKey(value)); setInvalid(false); }, [value]);
  const commit = (t: string) => {
    const k = parseDisplayDate(t);
    if (!k || (min && k < min)) { setInvalid(true); return; }
    setInvalid(false);
    if (k !== value) onChange(k);
  };
  return (
    <label className="field">{label}
      <input className="input" name={name} data-testid={testId} inputMode="numeric" placeholder="DD/MM/AAAA" maxLength={10} value={text} aria-invalid={invalid}
        style={invalid ? { outline: '2px solid var(--danger)' } : undefined}
        onChange={(e) => {
          let t = e.target.value.replace(/[^\d/]/g, '');
          if (/^\d{2}$/.test(t) || /^\d{2}\/\d{2}$/.test(t)) t += e.target.value.length > text.length ? '/' : '';
          setText(t);
          if (t.length === 10) commit(t);
        }}
        onBlur={() => commit(text)} />
    </label>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

export function TimeField({ value, onChange, label, testId }: { value: string; onChange: (v: string) => void; label: string; testId?: string }) {
  const [h, m] = value.split(':') as [string, string];
  const minutes = MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort();
  return (
    <div className="field">{label}
      <div className="timefield" data-testid={testId}>
        <select className="input" aria-label={`${label}: hora`} value={h} onChange={(e) => onChange(`${e.target.value}:${m}`)}>
          {HOURS.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <b>:</b>
        <select className="input" aria-label={`${label}: minutos`} value={m} onChange={(e) => onChange(`${h}:${e.target.value}`)}>
          {minutes.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
    </div>
  );
}
