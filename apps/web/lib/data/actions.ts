/**
 * Casos de uso de dominio sobre un DataProvider. Concentran las reglas (eventos recurrentes,
 * "sólo esta ocurrencia" vs "toda la serie", listas, tareas) para que la UI y las pruebas
 * usen exactamente la misma lógica en cualquier modo.
 */
import {
  addDays, parseDateKey, toDateKey, uuid, zonedToUtc,
  type AssistantProposal, type CalendarEvent, type Chore, type FamilySnapshot, type ListItem, type MealSlot, type Member, type Occurrence,
} from '@familyhub/core';
import type { DataProvider } from './provider';

export interface EventInput {
  title: string;
  calendarId: string;
  date: string;          // YYYY-MM-DD
  endDate?: string;      // para eventos de varios días
  allDay: boolean;
  startTime: string;     // HH:mm
  endTime: string;       // HH:mm
  rrule: string | null;
  memberIds: string[];
  location?: string;
  description?: string;
}

export function eventTimes(input: EventInput, tz: string): { startsAt: string; endsAt: string } {
  const d = parseDateKey(input.date);
  const endKey = input.endDate && input.endDate >= input.date ? input.endDate : input.date;
  if (input.allDay) {
    const e = parseDateKey(addDays(endKey, 1));
    return {
      startsAt: zonedToUtc(d.year, d.month, d.day, 0, 0, tz).toISOString(),
      endsAt: zonedToUtc(e.year, e.month, e.day, 0, 0, tz).toISOString(),
    };
  }
  const [sh, sm] = input.startTime.split(':').map(Number);
  const [eh, em] = input.endTime.split(':').map(Number);
  const e = parseDateKey(endKey);
  const startsAt = zonedToUtc(d.year, d.month, d.day, sh!, sm!, tz);
  let endsAt = zonedToUtc(e.year, e.month, e.day, eh!, em!, tz);
  if (endsAt <= startsAt) endsAt = new Date(startsAt.getTime() + 60 * 60000);
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

export function validateEventInput(input: EventInput): string | null {
  if (!input.title.trim()) return 'El título es obligatorio.';
  if (input.title.length > 200) return 'El título es demasiado largo.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return 'Fecha inválida.';
  if (!input.allDay && (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime))) return 'Hora inválida.';
  if (!input.calendarId) return 'Elige un calendario.';
  return null;
}

export class Actions {
  constructor(private p: DataProvider, private snap: () => FamilySnapshot | null, private me: () => string | null) {}

  private get s(): FamilySnapshot {
    const s = this.snap();
    if (!s) throw new Error('Sin datos de familia');
    return s;
  }
  private get tz() { return this.s.family.timezone; }

  // ---------------------------------------------------------------- eventos
  async createEvent(input: EventInput, source: CalendarEvent['source'] = 'manual'): Promise<string> {
    const id = uuid();
    const ev: CalendarEvent = {
      id, familyId: this.s.family.id, calendarId: input.calendarId, title: input.title.trim(),
      description: input.description?.trim() || null, location: input.location?.trim() || null,
      ...eventTimes(input, this.tz), allDay: input.allDay, timezone: this.tz, rrule: input.rrule,
      exdates: [], memberIds: input.memberIds, reminderMinutes: [], createdByMemberId: this.me(),
      source, updatedAt: new Date().toISOString(), recurrenceParentId: null, recurrenceOriginalStart: null,
    };
    await this.p.upsert('events', ev as unknown as { id: string });
    return id;
  }

  /** Edita toda la serie (o un evento simple). */
  async updateEvent(eventId: string, input: EventInput) {
    const ev = this.s.events.find((e) => e.id === eventId);
    if (!ev) throw new Error('Evento no encontrado');
    await this.p.upsert('events', {
      ...ev, calendarId: input.calendarId, title: input.title.trim(),
      description: input.description?.trim() || null, location: input.location?.trim() || null,
      ...eventTimes(input, this.tz), allDay: input.allDay, rrule: input.rrule, memberIds: input.memberIds,
      // Si cambia la regla, las excepciones previas dejan de tener sentido.
      exdates: input.rrule === ev.rrule ? ev.exdates : [],
    } as unknown as { id: string });
  }

  /** Edita sólo una ocurrencia de una serie: excepción en la serie + evento independiente. */
  async updateOccurrence(occ: Occurrence, input: EventInput) {
    const parent = this.s.events.find((e) => e.id === occ.eventId);
    if (!parent) throw new Error('Evento no encontrado');
    await this.p.upsert('events', { ...parent, exdates: [...parent.exdates, occ.originalStart] } as unknown as { id: string });
    const id = await this.createEvent({ ...input, rrule: null });
    const child = this.s.events.find((e) => e.id === id);
    if (child) await this.p.upsert('events', { ...child, recurrenceParentId: parent.id, recurrenceOriginalStart: occ.originalStart } as unknown as { id: string });
  }

  async deleteEvent(eventId: string) {
    await this.p.remove('events', eventId);
  }

  async deleteOccurrence(occ: Occurrence) {
    const parent = this.s.events.find((e) => e.id === occ.eventId);
    if (!parent) return;
    if (!parent.rrule) return this.deleteEvent(parent.id);
    await this.p.upsert('events', { ...parent, exdates: [...parent.exdates, occ.originalStart] } as unknown as { id: string });
  }

  // ---------------------------------------------------------------- listas
  async addListItems(listId: string, items: { name: string; quantity?: number | null; unit?: string | null; estimatedPrice?: number | null }[]) {
    const existing = this.s.listItems.filter((i) => i.listId === listId);
    let pos = existing.reduce((m, i) => Math.max(m, i.position), -1) + 1;
    for (const it of items) {
      const dup = existing.find((e) => !e.checked && e.name.toLowerCase() === it.name.trim().toLowerCase());
      if (dup) continue; // evita duplicados no comprados
      const rec: ListItem = {
        id: uuid(), familyId: this.s.family.id, listId, name: it.name.trim().slice(0, 120),
        quantity: it.quantity ?? null, unit: it.unit ?? null, estimatedPrice: it.estimatedPrice ?? null,
        category: null, checked: false, checkedByMemberId: null, position: pos++, updatedAt: new Date().toISOString(),
      };
      await this.p.upsert('listItems', rec as unknown as { id: string });
    }
  }
  async updateListItem(id: string, patch: Partial<ListItem>) {
    const it = this.s.listItems.find((i) => i.id === id);
    if (it) await this.p.upsert('listItems', { ...it, ...patch } as unknown as { id: string });
  }
  async clearChecked(listId: string) {
    for (const it of this.s.listItems.filter((i) => i.listId === listId && i.checked)) await this.p.remove('listItems', it.id);
  }
  async createList(name: string, kind: 'grocery' | 'todo') {
    const id = uuid();
    await this.p.upsert('lists', { id, familyId: this.s.family.id, name: name.trim(), kind, position: this.s.lists.length });
    return id;
  }

  // ---------------------------------------------------------------- tareas
  async saveChore(chore: Omit<Chore, 'id' | 'familyId'> & { id?: string }) {
    const prev = chore.id ? this.s.chores.find((c) => c.id === chore.id) : undefined;
    await this.p.upsert('chores', { ...(prev ?? {}), ...chore, id: chore.id ?? uuid(), familyId: this.s.family.id } as unknown as { id: string });
  }

  // ---------------------------------------------------------------- comidas
  async setMeal(date: string, slot: MealSlot, title: string) {
    const prev = this.s.meals.find((m) => m.date === date && m.slot === slot);
    if (!title.trim()) { if (prev) await this.p.remove('meals', prev.id); return; }
    await this.p.upsert('meals', { ...(prev ?? {}), id: prev?.id ?? uuid(), familyId: this.s.family.id, date, slot, title: title.trim().slice(0, 120) });
  }

  // ---------------------------------------------------------------- integrantes
  async saveMember(m: Partial<Member> & { displayName: string }) {
    const prev = m.id ? this.s.members.find((x) => x.id === m.id) : undefined;
    await this.p.upsert('members', {
      ...(prev ?? { role: 'child', position: this.s.members.length, userId: null }),
      ...m, id: m.id ?? uuid(), familyId: this.s.family.id,
    } as unknown as { id: string });
  }

  // ---------------------------------------------------------------- asistente
  /** Aplica una propuesta CONFIRMADA por el usuario. */
  async applyProposal(p: AssistantProposal, selected: boolean[]) {
    const tz = this.tz;
    for (const [i, a] of p.actions.entries()) {
      if (!selected[i]) continue;
      if (a.type === 'create_event') {
        const e = a.event;
        const calendarId = this.s.calendars.find((c) => c.visibility === 'family')?.id ?? this.s.calendars[0]!.id;
        const id = uuid();
        await this.p.upsert('events', {
          id, familyId: this.s.family.id, calendarId, title: e.title, description: e.description ?? null,
          location: e.location ?? null, startsAt: e.startsAt, endsAt: e.endsAt, allDay: e.allDay, timezone: tz,
          rrule: e.rrule ?? null, exdates: [], memberIds: e.memberIds, reminderMinutes: [], createdByMemberId: this.me(),
          source: p.provider === 'openai' ? 'ai' : 'manual', recurrenceParentId: null, recurrenceOriginalStart: null,
          updatedAt: new Date().toISOString(),
        });
      } else if (a.type === 'add_list_items') {
        const list = (a.listName && this.s.lists.find((l) => l.name.toLowerCase() === a.listName!.toLowerCase()))
          || this.s.lists.find((l) => l.kind === 'grocery') || this.s.lists[0];
        const listId = list?.id ?? (await this.createList('Supermercado', 'grocery'));
        await this.addListItems(listId, a.items);
      } else if (a.type === 'set_meal') {
        await this.setMeal(a.date, a.slot, a.title);
      } else if (a.type === 'create_chore') {
        await this.saveChore({
          title: a.title, icon: '✅', assigneeMemberId: a.assigneeMemberId ?? null, rrule: a.rrule ?? null,
          dueDate: a.rrule ? null : a.dueDate ?? toDateKey(new Date(), tz), startDate: toDateKey(new Date(), tz), points: 1,
        });
      }
    }
  }
}

/** Siguiente media hora redonda en la zona dada (para formularios nuevos). */
export function defaultTimes(now: Date, tz: string) {
  const key = toDateKey(now, tz);
  const t = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  let [h, m] = t.split(':').map(Number) as [number, number];
  m = m < 30 ? 30 : 0;
  if (m === 0) h = (h + 1) % 24;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: key, start: `${pad(h)}:${pad(m)}`, end: `${pad((h + 1) % 24)}:${pad(m)}` };
}
