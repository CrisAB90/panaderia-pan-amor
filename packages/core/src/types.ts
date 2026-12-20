/**
 * Modelo de dominio compartido por la web, la app móvil y (por contrato) la app de TV.
 * Los nombres siguen camelCase; el adaptador de Supabase traduce a snake_case.
 * Todas las fechas-hora se representan como ISO-8601 en UTC; las fechas sin hora
 * como 'YYYY-MM-DD' (DateKey) interpretadas en la zona horaria de la familia.
 */

export type ISODateTime = string;
export type DateKey = string; // YYYY-MM-DD

export type MemberRole = 'owner' | 'admin' | 'adult' | 'child';
export type CalendarVisibility = 'family' | 'private';
export type ListKind = 'grocery' | 'todo';
export type MealSlot = 'desayuno' | 'almuerzo' | 'once' | 'cena';
export type Theme = 'light' | 'dark' | 'auto';
export type DevicePlatform = 'android_tv' | 'google_tv' | 'web_tv' | 'other';

export interface Family {
  id: string;
  name: string;
  country: string;
  locale: string;
  timezone: string;
  currency: string;
  dateFormat: string;
  hourCycle: 12 | 24;
  weekStart: number;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface Member {
  id: string;
  familyId: string;
  userId?: string | null;
  displayName: string;
  color: string;
  avatar: string;
  role: MemberRole;
  position: number;
  deletedAt?: ISODateTime | null;
}

export interface Calendar {
  id: string;
  familyId: string;
  name: string;
  color: string;
  visibility: CalendarVisibility;
  ownerMemberId?: string | null;
  deletedAt?: ISODateTime | null;
}

export interface CalendarEvent {
  id: string;
  familyId: string;
  calendarId: string;
  title: string;
  description?: string | null;
  location?: string | null;
  startsAt: ISODateTime;
  endsAt: ISODateTime;
  allDay: boolean;
  timezone: string;
  rrule?: string | null;
  exdates: ISODateTime[];
  recurrenceParentId?: string | null;
  recurrenceOriginalStart?: ISODateTime | null;
  memberIds: string[];
  reminderMinutes: number[];
  createdByMemberId?: string | null;
  source: 'manual' | 'ai' | 'import';
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime | null;
}

/** Una ocurrencia concreta (expandida) de un evento, posiblemente recurrente. */
export interface Occurrence {
  key: string; // `${eventId}::${originalStart}`
  eventId: string;
  event: CalendarEvent;
  start: ISODateTime;
  end: ISODateTime;
  originalStart: ISODateTime;
  allDay: boolean;
  isRecurring: boolean;
}

export interface List {
  id: string;
  familyId: string;
  name: string;
  kind: ListKind;
  position: number;
  deletedAt?: ISODateTime | null;
}

export interface ListItem {
  id: string;
  familyId: string;
  listId: string;
  name: string;
  quantity?: number | null;
  unit?: string | null;
  category?: string | null;
  estimatedPrice?: number | null;
  checked: boolean;
  checkedByMemberId?: string | null;
  position: number;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime | null;
}

export interface Chore {
  id: string;
  familyId: string;
  title: string;
  icon: string;
  assigneeMemberId?: string | null;
  dueDate?: DateKey | null;
  rrule?: string | null;
  startDate: DateKey;
  points: number;
  deletedAt?: ISODateTime | null;
}

export interface ChoreCompletion {
  id: string;
  familyId: string;
  choreId: string;
  occurrenceDate: DateKey;
  completedByMemberId?: string | null;
  completedAt: ISODateTime;
  deletedAt?: ISODateTime | null;
}

export interface MealPlan {
  id: string;
  familyId: string;
  date: DateKey;
  slot: MealSlot;
  title: string;
  notes?: string | null;
  deletedAt?: ISODateTime | null;
}

export type WidgetId = 'clock' | 'weather' | 'today' | 'week' | 'grocery' | 'chores' | 'meals';

export interface DashboardConfig {
  id: string;
  familyId: string;
  deviceId?: string | null;
  theme: Theme;
  widgets: WidgetId[];
  photoFrameIdleMinutes: number;
}

export interface Device {
  id: string;
  familyId: string;
  name: string;
  platform: DevicePlatform;
  pairedAt: ISODateTime;
  lastSeenAt?: ISODateTime | null;
  revokedAt?: ISODateTime | null;
}

export interface Photo {
  id: string;
  familyId: string;
  url: string; // URL firmada o data URL en modo demo
  caption?: string | null;
  deletedAt?: ISODateTime | null;
}

export interface Holiday {
  date: DateKey;
  name: string;
  irrenunciable: boolean;
  kind: 'national' | 'regional' | 'ad_hoc';
}

/** Instantánea completa de los datos de una familia (lo que se sincroniza y se guarda offline). */
export interface FamilySnapshot {
  family: Family;
  members: Member[];
  calendars: Calendar[];
  events: CalendarEvent[];
  lists: List[];
  listItems: ListItem[];
  chores: Chore[];
  choreCompletions: ChoreCompletion[];
  meals: MealPlan[];
  dashboard: DashboardConfig;
  devices: Device[];
  photos: Photo[];
  syncedAt: ISODateTime;
}

export const MEAL_SLOTS: { id: MealSlot; label: string }[] = [
  { id: 'desayuno', label: 'Desayuno' },
  { id: 'almuerzo', label: 'Almuerzo' },
  { id: 'once', label: 'Once' },
  { id: 'cena', label: 'Cena' },
];

export const ALL_WIDGETS: { id: WidgetId; label: string }[] = [
  { id: 'clock', label: 'Fecha y hora' },
  { id: 'weather', label: 'Clima' },
  { id: 'today', label: 'Agenda de hoy' },
  { id: 'week', label: 'Semana' },
  { id: 'grocery', label: 'Supermercado' },
  { id: 'chores', label: 'Tareas' },
  { id: 'meals', label: 'Comidas' },
];

/** Paleta de colores por integrante, contrastada para lectura a distancia en TV. */
export const MEMBER_COLORS = [
  '#E4572E', '#2E86AB', '#F2A541', '#4CB944', '#9B5DE5',
  '#F15BB5', '#00BBF9', '#8D6E63', '#26A69A', '#EF476F',
];
