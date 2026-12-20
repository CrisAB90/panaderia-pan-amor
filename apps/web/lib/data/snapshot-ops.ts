import type { FamilySnapshot } from '@familyhub/core';
import { COLLECTION_KEYS, type Collection } from './provider';

type Rec = { id: string } & Record<string, unknown>;

/** Aplica un alta/modificación a la instantánea (inmutable). Registros con deletedAt se quitan. */
export function applyUpsert(s: FamilySnapshot, collection: Collection, record: Rec): FamilySnapshot {
  if (collection === 'family') return { ...s, family: { ...s.family, ...record } as FamilySnapshot['family'] };
  if (collection === 'dashboard') return { ...s, dashboard: { ...s.dashboard, ...record } as FamilySnapshot['dashboard'] };
  const key = COLLECTION_KEYS[collection];
  const arr = s[key] as unknown as Rec[];
  const idx = arr.findIndex((r) => r.id === record.id);
  let next: Rec[];
  if (record.deletedAt) next = arr.filter((r) => r.id !== record.id);
  else if (idx >= 0) next = arr.map((r, i) => (i === idx ? { ...r, ...record } : r));
  else next = [...arr, record];
  return { ...s, [key]: next };
}

export function applyRemove(s: FamilySnapshot, collection: Collection, id: string): FamilySnapshot {
  if (collection === 'family' || collection === 'dashboard') return s;
  const key = COLLECTION_KEYS[collection];
  return { ...s, [key]: (s[key] as unknown as Rec[]).filter((r) => r.id !== id) };
}
