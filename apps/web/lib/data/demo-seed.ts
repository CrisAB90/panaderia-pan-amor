/**
 * Datos de ejemplo para el MODO DEMO LOCAL. Son ficticios y se identifican como tales en la UI.
 * Se generan relativos a la fecha actual para que el dashboard siempre muestre contenido.
 */
import {
  addDays, parseDateKey, startOfWeek, toDateKey, uuid, zonedToUtc,
  type CalendarEvent, type Chore, type DashboardConfig, type Family, type List, type ListItem, type MealPlan, type Member, type Calendar,
} from '@familyhub/core';
import type { DemoDB } from './local-provider';

export function createDemoDB(now = new Date()): DemoDB {
  const tz = 'America/Santiago';
  const family: Family = {
    id: uuid(), name: 'Familia Demo', country: 'CL', locale: 'es-CL', timezone: tz, currency: 'CLP',
    dateFormat: 'DD/MM/YYYY', hourCycle: 24, weekStart: 1, city: 'Santiago', latitude: -33.4489, longitude: -70.6693,
  };
  const m = (displayName: string, color: string, avatar: string, role: Member['role'], position: number): Member =>
    ({ id: uuid(), familyId: family.id, userId: null, displayName, color, avatar, role, position });
  const ana = m('Ana', '#E4572E', '👩', 'owner', 0);
  const diego = m('Diego', '#2E86AB', '👨', 'adult', 1);
  const sofia = m('Sofía', '#9B5DE5', '👧', 'child', 2);
  const tomas = m('Tomás', '#4CB944', '👦', 'child', 3);
  const members = [ana, diego, sofia, tomas];

  const cal: Calendar = { id: uuid(), familyId: family.id, name: 'Familia', color: '#4F7DF3', visibility: 'family' };
  const school: Calendar = { id: uuid(), familyId: family.id, name: 'Colegio', color: '#F2A541', visibility: 'family' };
  const anaWork: Calendar = { id: uuid(), familyId: family.id, name: 'Trabajo Ana (privado)', color: '#E4572E', visibility: 'private', ownerMemberId: ana.id };

  const today = toDateKey(now, tz);
  const monday = startOfWeek(today, 1);
  const at = (key: string, h: number, mi = 0) => {
    const p = parseDateKey(key);
    return zonedToUtc(p.year, p.month, p.day, h, mi, tz).toISOString();
  };
  const stamp = now.toISOString();
  const ev = (calendarId: string, title: string, key: string, h: number, mi: number, durMin: number, memberIds: string[], extra: Partial<CalendarEvent> = {}): CalendarEvent => {
    const startsAt = at(key, h, mi);
    return {
      id: uuid(), familyId: family.id, calendarId, title, startsAt,
      endsAt: new Date(Date.parse(startsAt) + durMin * 60000).toISOString(), allDay: false, timezone: tz,
      rrule: null, exdates: [], memberIds, reminderMinutes: [30], source: 'manual', updatedAt: stamp,
      createdByMemberId: ana.id, ...extra,
    };
  };
  const events: CalendarEvent[] = [
    ev(cal.id, 'Desayuno en familia', today, 9, 30, 60, members.map((x) => x.id)),
    ev(cal.id, 'Dentista', addDays(today, 1), 16, 30, 45, [sofia.id], { location: 'Clínica dental' }),
    ev(school.id, 'Fútbol', monday, 18, 0, 90, [tomas.id], { rrule: 'FREQ=WEEKLY;BYDAY=TU,TH' }),
    ev(school.id, 'Clases de piano', monday, 17, 0, 60, [sofia.id], { rrule: 'FREQ=WEEKLY;BYDAY=WE' }),
    ev(cal.id, 'Reunión de apoderados', addDays(today, 2), 19, 0, 90, [ana.id, diego.id], { location: 'Colegio' }),
    ev(cal.id, 'Supermercado', addDays(today, 3), 11, 0, 60, [diego.id]),
    ev(anaWork.id, 'Reunión de directorio', addDays(today, 1), 10, 0, 60, [ana.id]),
    {
      ...ev(cal.id, 'Cumpleaños de la abuela', addDays(today, 4), 0, 0, 0, members.map((x) => x.id)),
      allDay: true, startsAt: at(addDays(today, 4), 0), endsAt: at(addDays(today, 5), 0), rrule: 'FREQ=YEARLY',
    },
  ];

  const grocery: List = { id: uuid(), familyId: family.id, name: 'Supermercado', kind: 'grocery', position: 0 };
  const errands: List = { id: uuid(), familyId: family.id, name: 'Pendientes', kind: 'todo', position: 1 };
  const li = (listId: string, name: string, position: number, extra: Partial<ListItem> = {}): ListItem => ({
    id: uuid(), familyId: family.id, listId, name, checked: false, position, updatedAt: stamp, ...extra,
  });
  const listItems: ListItem[] = [
    li(grocery.id, 'Leche', 0, { quantity: 2, unit: 'litros', category: 'Lácteos', estimatedPrice: 2380 }),
    li(grocery.id, 'Marraqueta', 1, { quantity: 1, unit: 'kg', category: 'Panadería', estimatedPrice: 2290 }),
    li(grocery.id, 'Paltas', 2, { quantity: 4, category: 'Frutas y verduras', estimatedPrice: 3990 }),
    li(grocery.id, 'Huevos', 3, { quantity: 1, unit: 'docena', category: 'Despensa', estimatedPrice: 3490 }),
    li(grocery.id, 'Tomates', 4, { quantity: 1, unit: 'kg', category: 'Frutas y verduras', estimatedPrice: 1590, checked: true }),
    li(errands.id, 'Pagar cuenta de la luz', 0),
    li(errands.id, 'Renovar permiso de circulación', 1),
  ];

  const ch = (title: string, icon: string, assigneeMemberId: string, rrule: string | null, extra: Partial<Chore> = {}): Chore => ({
    id: uuid(), familyId: family.id, title, icon, assigneeMemberId, rrule, startDate: monday, points: 1, ...extra,
  });
  const chores: Chore[] = [
    ch('Hacer la cama', '🛏️', sofia.id, 'FREQ=DAILY'),
    ch('Hacer la cama', '🛏️', tomas.id, 'FREQ=DAILY'),
    ch('Sacar la basura', '🗑️', diego.id, 'FREQ=WEEKLY;BYDAY=MO,WE,FR'),
    ch('Regar las plantas', '🪴', tomas.id, 'FREQ=WEEKLY;BYDAY=TU,SA'),
    ch('Poner la mesa', '🍽️', sofia.id, 'FREQ=DAILY', { points: 2 }),
    ch('Lavar el auto', '🚗', ana.id, null, { dueDate: addDays(today, 2), points: 3 }),
  ];

  const meals: MealPlan[] = [];
  const menu = [
    ['Cazuela de vacuno', 'Pan con palta'], ['Porotos con riendas', 'Sopaipillas'], ['Pastel de choclo', 'Té con queque'],
    ['Charquicán', 'Marraqueta con huevo'], ['Pescado con puré', 'Empanadas de queso'], ['Empanadas de pino', 'Completos'],
    ['Asado familiar', 'Once con kuchen'],
  ];
  menu.forEach(([almuerzo, once], i) => {
    const d = addDays(monday, i);
    meals.push({ id: uuid(), familyId: family.id, date: d, slot: 'almuerzo', title: almuerzo! });
    meals.push({ id: uuid(), familyId: family.id, date: d, slot: 'once', title: once! });
  });

  const dashboard: DashboardConfig = {
    id: uuid(), familyId: family.id, theme: 'auto',
    widgets: ['clock', 'weather', 'today', 'week', 'grocery', 'chores', 'meals'], photoFrameIdleMinutes: 10,
  };

  return {
    version: 1, rev: 1, family, members, calendars: [cal, school, anaWork], events, lists: [grocery, errands], listItems,
    chores, choreCompletions: [], meals, dashboard, devices: [], photos: [], pairings: [],
  };
}
