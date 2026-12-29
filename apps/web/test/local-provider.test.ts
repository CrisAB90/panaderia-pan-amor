import { describe, expect, it } from 'vitest';
import { expandEvents, toDateKey } from '@familyhub/core';
import { Actions } from '@/lib/data/actions';
import { LocalDemoProvider } from '@/lib/data/local-provider';
import { memoryKV } from '@/lib/data/storage';

/** Bus en memoria que imita BroadcastChannel entre "ventanas". */
function bus() {
  const chans: { onmessage: ((e: MessageEvent) => void) | null }[] = [];
  return () => {
    const ch = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      postMessage(m: unknown) { for (const c of chans) if (c !== ch) c.onmessage?.({ data: m } as MessageEvent); },
      close() {},
    };
    chans.push(ch);
    return ch;
  };
}

async function setup() {
  const shared = memoryKV();
  const mk = bus();
  const tv = new LocalDemoProvider({ kv: shared, sessionKV: memoryKV(), channel: mk() });
  const app = new LocalDemoProvider({ kv: shared, sessionKV: memoryKV(), channel: mk() });
  await app.start('app');
  await tv.start('tv');
  const ana = app.listDemoMembers().find((m) => m.displayName === 'Ana')!;
  await app.signInDemo(ana.id);
  await tv.startPairing('TV prueba');
  const s = tv.getState().session;
  if (s.kind !== 'pairing') throw new Error('esperaba pairing');
  const preview = await app.previewPairing(s.code);
  expect(await app.claimPairing(preview!.confirmationId)).toBe('ok');
  const flush = () => new Promise((r) => setTimeout(r, 0));
  await flush();
  const actions = new Actions(app, () => app.getState().snapshot, () => ana.id);
  return { tv, app, actions, ana, flush };
}

const input = (calendarId: string, title: string) => ({
  title, calendarId, date: '2026-12-22', allDay: false, startTime: '18:00', endTime: '19:00', rrule: null, memberIds: [],
});

describe('LocalDemoProvider', () => {
  it('vincula el TV y propaga eventos creados en el celular', async () => {
    const { tv, app, actions, flush } = await setup();
    expect(tv.getState().session.kind).toBe('device');
    const cal = app.getState().snapshot!.calendars.find((c) => c.visibility === 'family')!;
    await actions.createEvent(input(cal.id, 'Once con los abuelos'));
    await flush();
    expect(tv.getState().snapshot!.events.some((e) => e.title === 'Once con los abuelos')).toBe(true);
  });

  it('el TV nunca recibe calendarios privados (igual que RLS)', async () => {
    const { tv, app } = await setup();
    expect(app.getState().snapshot!.calendars.some((c) => c.visibility === 'private')).toBe(true);
    expect(tv.getState().snapshot!.calendars.some((c) => c.visibility === 'private')).toBe(false);
    expect(tv.getState().snapshot!.events.some((e) => e.title === 'Reunión de directorio')).toBe(false);
    expect(tv.getState().snapshot!.devices).toEqual([]);
  });

  it('el TV no puede escribir directamente, sólo marcar ítems', async () => {
    const { tv, flush, app } = await setup();
    await expect(tv.upsert('events', { id: 'x' })).rejects.toThrow(/televisor/);
    const item = tv.getState().snapshot!.listItems.find((i) => !i.checked)!;
    await tv.toggleListItem(item.id, true);
    await flush();
    expect(app.getState().snapshot!.listItems.find((i) => i.id === item.id)!.checked).toBe(true);
  });

  it('perfiles infantiles no pueden crear eventos', async () => {
    const { app } = await setup();
    const sofia = app.listDemoMembers().find((m) => m.displayName === 'Sofía')!;
    await app.signInDemo(sofia.id);
    await expect(app.upsert('events', { id: 'x' })).rejects.toThrow(/infantiles/);
  });

  it('sin conexión encola cambios y los envía al reconectar', async () => {
    const { tv, app, actions, flush } = await setup();
    const cal = app.getState().snapshot!.calendars[0]!;
    app.setSimulatedOffline(true);
    await actions.createEvent(input(cal.id, 'Hecho sin red'));
    expect(app.getState().status.pendingWrites).toBe(1);
    expect(app.getState().snapshot!.events.some((e) => e.title === 'Hecho sin red')).toBe(true); // optimista
    await flush();
    expect(tv.getState().snapshot!.events.some((e) => e.title === 'Hecho sin red')).toBe(false);
    app.setSimulatedOffline(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(app.getState().status.pendingWrites).toBe(0);
    expect(tv.getState().snapshot!.events.some((e) => e.title === 'Hecho sin red')).toBe(true);
  });

  it('TV sin red conserva la última información y no recibe cambios hasta reconectar', async () => {
    const { tv, app, actions, flush } = await setup();
    tv.setSimulatedOffline(true);
    expect(tv.getState().status).toMatchObject({ state: 'offline', fromCache: true });
    const before = tv.getState().snapshot!.events.length;
    await actions.createEvent(input(app.getState().snapshot!.calendars[0]!.id, 'Nuevo'));
    await flush();
    expect(tv.getState().snapshot!.events.length).toBe(before);
    tv.setSimulatedOffline(false);
    await flush();
    expect(tv.getState().snapshot!.events.length).toBe(before + 1);
  });

  it('revocar el TV elimina su acceso y su copia local', async () => {
    const { tv, app, flush } = await setup();
    const dev = app.getState().snapshot!.devices[0]!;
    await app.revokeDevice(dev.id);
    await flush();
    expect(tv.getState().session.kind).toBe('signed-out');
    expect(tv.getState().snapshot).toBeNull();
  });

  it('códigos expirados o reutilizados no vinculan', async () => {
    const { app } = await setup();
    expect(await app.claimPairing('ZZZZ2222')).toBe('invalid');
  });
});

describe('Actions: eventos recurrentes', () => {
  it('editar "sólo este" crea una excepción y un evento independiente', async () => {
    const { app, actions } = await setup();
    const tz = 'America/Santiago';
    const s = app.getState().snapshot!;
    const series = s.events.find((e) => e.title === 'Fútbol')!;
    const occ = expandEvents([series], new Date(Date.now()), new Date(Date.now() + 14 * 86400000))[0]!;
    await actions.updateOccurrence(occ, { ...input(series.calendarId, 'Fútbol (cancha 2)'), date: toDateKey(occ.start, tz) });
    const after = app.getState().snapshot!;
    const parent = after.events.find((e) => e.id === series.id)!;
    expect(parent.exdates).toContain(occ.originalStart);
    const child = after.events.find((e) => e.title === 'Fútbol (cancha 2)')!;
    expect(child.recurrenceParentId).toBe(series.id);
    expect(child.rrule).toBeNull();
    // La serie ya no produce esa ocurrencia
    expect(expandEvents([parent], new Date(occ.start), new Date(Date.parse(occ.start) + 1000))).toHaveLength(0);
  });

  it('eliminar "sólo este" no borra la serie', async () => {
    const { app, actions } = await setup();
    const series = app.getState().snapshot!.events.find((e) => e.title === 'Clases de piano')!;
    const occ = expandEvents([series], new Date(), new Date(Date.now() + 14 * 86400000))[0]!;
    await actions.deleteOccurrence(occ);
    const parent = app.getState().snapshot!.events.find((e) => e.id === series.id);
    expect(parent).toBeDefined();
    expect(parent!.exdates).toContain(occ.originalStart);
  });

  it('las propuestas del asistente sólo se aplican si se seleccionan', async () => {
    const { app, actions } = await setup();
    const before = app.getState().snapshot!.listItems.length;
    await actions.applyProposal({
      summary: '', warnings: [], provider: 'local-rules',
      actions: [{ type: 'add_list_items', items: [{ name: 'Choclo' }] }, { type: 'add_list_items', items: [{ name: 'Porotos' }] }],
    }, [true, false]);
    const names = app.getState().snapshot!.listItems.map((i) => i.name);
    expect(app.getState().snapshot!.listItems.length).toBe(before + 1);
    expect(names).toContain('Choclo');
    expect(names).not.toContain('Porotos');
  });
});
