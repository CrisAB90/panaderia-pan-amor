import { afterEach, describe, expect, it } from 'vitest';
import { LocalDemoProvider, type DemoDB } from '@/lib/data/local-provider';
import { memoryKV } from '@/lib/data/storage';

const running: LocalDemoProvider[] = [];
afterEach(() => { for (const p of running.splice(0)) p.stop(); });
async function setup() {
  let now = new Date('2026-12-29T15:00:00Z');
  const kv = memoryKV();
  const app = new LocalDemoProvider({ kv, sessionKV: memoryKV(), channel: null, now: () => now });
  const tv = new LocalDemoProvider({ kv, sessionKV: memoryKV(), channel: null, now: () => now });
  running.push(app, tv);
  await app.start('app'); await tv.start('tv');
  const owner = app.listDemoMembers().find((m) => m.role === 'owner')!;
  await app.signInDemo(owner.id);
  await tv.startPairing('TV sala');
  const session = tv.getState().session;
  if (session.kind !== 'pairing') throw Error('Expected pairing');
  const edit = (fn: (db: DemoDB) => void) => {
    const db = JSON.parse(kv.get('familyhub.demo.db.v1')!) as DemoDB;
    fn(db); kv.set('familyhub.demo.db.v1', JSON.stringify(db));
  };
  return { app, tv, kv, owner, code: session.code, edit, advance: (ms: number) => { now = new Date(+now + ms); } };
}

describe('confirmación explícita de TV (demo)', () => {
  it('identifica sin dar acceso y confirma una sola vez', async () => {
    const { app, tv, code, kv } = await setup();
    const p = await app.previewPairing(code.toLowerCase());
    expect(p).toMatchObject({ deviceName: 'TV sala', platform: 'web_tv', code });
    expect(app.getState().snapshot!.devices).toHaveLength(0);
    expect(tv.getState().snapshot).toBeNull();
    expect(await app.claimPairing(code)).toBe('invalid'); // QR no es autorización
    expect(await app.claimPairing(p!.confirmationId)).toBe('ok');
    expect(app.getState().snapshot!.devices[0]!.name).toBe('TV sala');
    expect(await app.claimPairing(p!.confirmationId)).toBe('invalid');
    expect((JSON.parse(kv.get('familyhub.demo.db.v1')!) as DemoDB).devices).toHaveLength(1);
  });
  it('cancelar invalida la confirmación, permite revisar de nuevo el QR', async () => {
    const { app, code } = await setup();
    const p = (await app.previewPairing(code))!;
    await app.cancelPairing(p.confirmationId);
    expect(await app.claimPairing(p.confirmationId)).toBe('invalid');
    expect(app.getState().snapshot!.devices).toHaveLength(0);
    const next = (await app.previewPairing(code))!;
    expect(await app.claimPairing(next.confirmationId)).toBe('ok');
  });
  it('rechaza el código y la confirmación al llegar al vencimiento', async () => {
    const { app, code, advance } = await setup();
    const p = (await app.previewPairing(code))!;
    advance(10 * 60_000);
    expect(await app.previewPairing(code)).toBeNull();
    expect(await app.claimPairing(p.confirmationId)).toBe('invalid');
    expect(app.getState().snapshot!.devices).toHaveLength(0);
  });
  it('una solicitud de una demo antigua se renueva sin conservar un QR inutilizable', async () => {
    const { app, tv, code, edit } = await setup();
    edit((db) => { delete (db.pairings[0] as Partial<DemoDB['pairings'][number]>).id; });
    await tv.start('tv');
    expect(tv.getState().session.kind).toBe('signed-out');
    expect(await app.previewPairing(code)).toBeNull();
  });
  it('regenerar el código invalida una confirmación previa', async () => {
    const { app, tv, code } = await setup();
    const p = (await app.previewPairing(code))!;
    await tv.startPairing('Otra identidad');
    expect(await app.claimPairing(p.confirmationId)).toBe('invalid');
    expect(await app.previewPairing(code)).toBeNull();
  });
  it('cambiar el nombre luego de identificar exige una nueva revisión', async () => {
    const { app, code, edit } = await setup();
    const p = (await app.previewPairing(code))!;
    edit((db) => { db.pairings[0]!.deviceName = 'TV diferente'; });
    expect(await app.claimPairing(p.confirmationId)).toBe('invalid');
  });
  it.each(['adult', 'child'] as const)('%s no puede identificar ni confirmar', async (role) => {
    const { app, code } = await setup();
    const p = (await app.previewPairing(code))!;
    const member = app.listDemoMembers().find((m) => m.role === role)!;
    await app.signInDemo(member.id);
    await expect(app.previewPairing(code)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(app.claimPairing(p.confirmationId)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('revalida permisos aunque la sesión en memoria todavía diga owner', async () => {
    const { app, code, owner, edit } = await setup();
    const p = (await app.previewPairing(code))!;
    edit((db) => { db.members.find((m) => m.id === owner.id)!.role = 'adult'; });
    await expect(app.claimPairing(p.confirmationId)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('una confirmación no sobrevive a un cambio de cuenta', async () => {
    const { app, owner, code } = await setup();
    const p = (await app.previewPairing(code))!;
    await app.signOut();
    await expect(app.previewPairing(code)).rejects.toMatchObject({ code: 'forbidden' });
    await app.signInDemo(owner.id);
    expect(await app.claimPairing(p.confirmationId)).toBe('invalid');
  });
  it('otro administrador no puede usar la confirmación de esta sesión', async () => {
    const { app, kv, code } = await setup();
    const p = (await app.previewPairing(code))!;
    const other = new LocalDemoProvider({ kv, sessionKV: memoryKV(), channel: null }); running.push(other);
    await other.start('app');
    await other.signInDemo(other.listDemoMembers().find((m) => m.role === 'owner')!.id);
    expect(await other.claimPairing(p.confirmationId)).toBe('invalid');
  });
  it('el TV sin vincular y las operaciones sin conexión no autorizan', async () => {
    const { app, tv, code } = await setup();
    await expect(tv.previewPairing(code)).rejects.toMatchObject({ code: 'forbidden' });
    const p = (await app.previewPairing(code))!;
    app.setSimulatedOffline(true);
    await expect(app.claimPairing(p.confirmationId)).rejects.toMatchObject({ code: 'offline' });
    await expect(app.previewPairing(code)).rejects.toMatchObject({ code: 'offline' });
    expect(app.getState().status.pendingWrites).toBe(0);
  });
  it('revisiones sustituidas no pueden confirmar la solicitud', async () => {
    const { app, code } = await setup();
    const old = (await app.previewPairing(code))!;
    const next = (await app.previewPairing(code))!;
    expect(await app.claimPairing(old.confirmationId)).toBe('invalid');
    expect(await app.claimPairing(next.confirmationId)).toBe('ok');
  });
  it('admin puede confirmar con el mismo flujo que owner', async () => {
    const { app, code, edit } = await setup();
    const adult = app.listDemoMembers().find((m) => m.role === 'adult')!;
    edit((db) => { db.members.find((m) => m.id === adult.id)!.role = 'admin'; });
    await app.signInDemo(adult.id);
    const p = (await app.previewPairing(code))!;
    expect(await app.claimPairing(p.confirmationId)).toBe('ok');
  });
});
