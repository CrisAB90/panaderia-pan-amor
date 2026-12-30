import type { Page } from '@playwright/test';
import { test, expect, browserRPC, type Account, type Receipt, type SupabaseLab } from './supabase-fixtures';
import { holdPairingLock, sql, uuidSQL } from './supabase-db';
import { supabaseEnvironment } from './supabase-env';

async function setup(lab: SupabaseLab) {
  const owner = await lab.account();
  const family = await lab.family(owner);
  const phone = await lab.phone(owner, family);
  const tv = await lab.tv();
  const code = await lab.code(tv);
  const receipt = await lab.identify(phone, code);
  return { owner, family, phone, tv, code, receipt };
}
const args = (receipt: Receipt, family: string) => ({ p_confirmation: receipt.confirmation_id, p_family: family });
const deviceCount = (family: string) => sql(`select count(*) from public.devices where family_id=${uuidSQL(family)}`);
const receiptCount = (receipt: Receipt) => sql(`select count(*) from private.pairing_confirmations where id=${uuidSQL(receipt.confirmation_id)}`);

test('cancelar elimina el recibo, rechaza su reutilización y conserva el QR', async ({ lab }) => {
  const { owner, family, phone, tv, code, receipt } = await setup(lab);
  await phone.getByTestId('pair-cancel').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('cancelada');
  expect(receiptCount(receipt)).toBe('0');
  const replay = await owner.client.rpc('claim_device_pairing', args(receipt, family));
  expect(replay.error).toBeNull();
  expect(replay.data).toBeNull();
  expect(deviceCount(family)).toBe('0');
  expect(sql(`select claimed_at is null from public.device_pairings where id=${uuidSQL(receipt.pairing_id)}`)).toBe('t');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
  await phone.reload();
  const next = await lab.identify(phone, code);
  expect(next.confirmation_id).not.toBe(receipt.confirmation_id);
  await phone.getByTestId('pair-confirm').click();
  await expect(tv.getByTestId('tv-today')).toBeVisible();
  expect(deviceCount(family)).toBe('1');
});

test('el reloj del teléfono deshabilita una revisión vencida, sin adelantar el servidor', async ({ lab }) => {
  const { family, phone, tv } = await setup(lab);
  await phone.clock.install();
  await phone.clock.fastForward(10 * 60_000 + 2000);
  await expect(phone.getByTestId('pair-confirm')).toBeDisabled();
  await expect(phone.getByTestId('pair-confirmation').getByRole('alert')).toContainText('expiró');
  await phone.getByTestId('pair-cancel').click();
  expect(deviceCount(family)).toBe('0');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});

test('un recibo vencido en PostgreSQL se rechaza aunque el botón siga habilitado', async ({ lab }) => {
  const { family, phone, tv, receipt } = await setup(lab);
  sql(`update private.pairing_confirmations set expires_at=clock_timestamp()-interval '1 second' where id=${uuidSQL(receipt.confirmation_id)}`);
  await expect(phone.getByTestId('pair-confirm')).toBeEnabled();
  await phone.getByTestId('pair-confirm').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('inválido o expirado');
  expect(deviceCount(family)).toBe('0');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});

test('un QR vencido en PostgreSQL rechaza identificación y confirmación pendientes', async ({ lab }) => {
  const { owner, family, phone, receipt, code } = await setup(lab);
  sql(`update public.device_pairings set expires_at=clock_timestamp()-interval '1 second' where id=${uuidSQL(receipt.pairing_id)}`);
  const preview = await owner.client.rpc('preview_device_pairing', { p_code: code, p_family: family });
  expect(preview.error).toBeNull();
  expect(preview.data).toEqual([]);
  await phone.getByTestId('pair-confirm').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('inválido o expirado');
  expect(deviceCount(family)).toBe('0');
});

test('renovar el QR invalida la revisión anterior y permite confirmar el código nuevo', async ({ lab }) => {
  const { family, phone, tv, receipt } = await setup(lab);
  const renewed = await browserRPC(tv, 'start_device_pairing', { p_device_name: 'TV renovado', p_platform: 'web_tv' }, 'tv');
  expect(renewed.status).toBe(200);
  const nextCode = renewed.body[0].code as string;
  await phone.getByTestId('pair-confirm').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('inválido o expirado');
  expect(deviceCount(family)).toBe('0');
  expect(sql(`select claimed_at is null from public.device_pairings where id=${uuidSQL(receipt.pairing_id)}`)).toBe('t');
  await lab.identify(phone, nextCode);
  await expect(phone.getByTestId('pair-device-name')).toHaveText('TV renovado');
  await phone.getByTestId('pair-confirm').click();
  await expect(tv.getByTestId('tv-today')).toBeVisible();
});

for (const role of ['adult', 'child'] as const) {
  test(`${role}: la UI y las RPC rechazan vincular; no puede cancelar un recibo ajeno`, async ({ lab }) => {
    const { owner, family, tv, code, receipt } = await setup(lab);
    const member = await lab.account();
    await lab.join(owner, member, family, role);
    const page = await lab.phone(member, family);
    await page.goto(`/app?pair=${code}`);
    await expect(page.getByTestId('tv-section')).toContainText('Sólo un administrador');
    await expect(page.getByTestId('pair-submit')).toHaveCount(0);
    for (const [name, parameters] of [
      ['preview_device_pairing', { p_code: code, p_family: family }],
      ['claim_device_pairing', args(receipt, family)],
    ] as const) {
      const result = await browserRPC(page, name, parameters);
      expect(result.status).toBe(403);
      expect(result.body.code).toBe('42501');
    }
    expect((await browserRPC(page, 'cancel_device_pairing', { p_confirmation: receipt.confirmation_id })).status).toBe(204);
    expect(receiptCount(receipt)).toBe('1');
    expect(deviceCount(family)).toBe('0');
    await expect(tv.getByTestId('pairing-screen')).toBeVisible();
    const claim = await owner.client.rpc('claim_device_pairing', args(receipt, family));
    expect(claim.error).toBeNull();
    expect(claim.data).toEqual(expect.any(String));
    await expect(tv.getByTestId('tv-today')).toBeVisible();
  });
}

test('sin JWT y TV anónimo, incluso con membresía admin, no pueden identificar ni confirmar', async ({ lab }) => {
  const { family, tv, code, receipt } = await setup(lab);
  const unsigned = lab.client();
  const denied = await unsigned.rpc('preview_device_pairing', { p_code: code, p_family: family });
  expect(denied.error?.code).toBe('42501');
  expect((await unsigned.rpc('claim_device_pairing', args(receipt, family))).error?.code).toBe('42501');
  const tvId = await tv.evaluate(() => JSON.parse(localStorage.getItem('familyhub.auth.tv')!).user.id as string);
  // Fixture excepcional: demuestra el guard is_anonymous, además del guard de rol.
  sql(`insert into public.family_members(family_id,user_id,display_name,role) values (${uuidSQL(family)},${uuidSQL(tvId)},'TV E2E','admin')`);
  for (const [name, parameters] of [
    ['preview_device_pairing', { p_code: code, p_family: family }],
    ['claim_device_pairing', args(receipt, family)],
  ] as const) {
    const result = await browserRPC(tv, name, parameters, 'tv');
    expect(result.status).toBe(403);
    expect(result.body.code).toBe('42501');
  }
  expect(deviceCount(family)).toBe('0');
  expect(receiptCount(receipt)).toBe('1');
});

test('perder el rol admin después de identificar impide el canje en el servidor', async ({ lab }) => {
  const owner = await lab.account();
  const family = await lab.family(owner);
  const admin = await lab.account();
  await lab.join(owner, admin, family, 'admin');
  const page = await lab.phone(admin, family);
  const tv = await lab.tv();
  const receipt = await lab.identify(page, await lab.code(tv));
  const changed = await owner.client.from('family_members').update({ role: 'adult' }).eq('family_id', family).eq('user_id', admin.id).select('role');
  expect(changed.error).toBeNull();
  expect(changed.data).toEqual([{ role: 'adult' }]);
  const denied = await browserRPC(page, 'claim_device_pairing', args(receipt, family));
  expect(denied.status).toBe(403);
  expect(denied.body.code).toBe('42501');
  await page.reload();
  await page.getByTestId('tab-family').click();
  await expect(page.getByTestId('pair-submit')).toHaveCount(0);
  expect(deviceCount(family)).toBe('0');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});

test('los recibos están ligados al usuario y a la familia, incluso si administra ambas', async ({ lab }) => {
  const { owner, family, phone, tv, receipt } = await setup(lab);
  const other = await lab.account();
  const otherFamily = await lab.family(other, 'Otra familia');
  await lab.join(other, owner, otherFamily, 'admin');
  for (const [actor, destination] of [[other, otherFamily], [owner, otherFamily]] as const) {
    const wrong = await actor.client.rpc('claim_device_pairing', args(receipt, destination));
    expect(wrong.error).toBeNull();
    expect(wrong.data).toBeNull();
  }
  expect((await other.client.rpc('cancel_device_pairing', { p_confirmation: receipt.confirmation_id })).error).toBeNull();
  expect(receiptCount(receipt)).toBe('1');
  // El esquema privado tampoco está disponible a través de PostgREST.
  const privateRead = await owner.client.schema('private').from('pairing_confirmations').select('*');
  expect(privateRead.error).not.toBeNull();
  expect(privateRead.data).toBeNull();
  expect(deviceCount(family)).toBe('0');
  expect(deviceCount(otherFamily)).toBe('0');
  await phone.getByTestId('pair-confirm').click();
  await expect(tv.getByTestId('tv-today')).toBeVisible();
  expect(deviceCount(family)).toBe('1');
  expect(deviceCount(otherFamily)).toBe('0');
});

async function race(left: Page, right: Page, receipt: Receipt) {
  const release = await holdPairingLock(receipt.pairing_id);
  try {
    const responses = [left, right].map((page) => page.waitForResponse((r) =>
      r.url().endsWith('/rest/v1/rpc/claim_device_pairing') && r.request().method() === 'POST'));
    await Promise.all([left, right].map((page) => page.getByTestId('pair-confirm').click()));
    await expect.poll(() => sql("select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%claim_device_pairing%' and application_name <> 'familyhub-e2e'"),
      { timeout: 10_000, message: 'Ambas RPC deben estar esperando el bloqueo real, sin mocks' }).toBe('2');
    await release();
    const results = await Promise.all(responses);
    for (const response of results) expect(response.status()).toBe(200);
    const values = await Promise.all(results.map((response) => response.json() as Promise<string | null>));
    expect(values.filter(Boolean)).toHaveLength(1);
    expect(values.filter((value) => value === null)).toHaveLength(1);
    const winner = values[0] ? 0 : 1;
    await expect([left, right][winner]!.getByTestId('pair-msg')).toContainText('vinculado');
    await expect([left, right][1 - winner]!.getByTestId('pair-msg')).toContainText('inválido o expirado');
    return winner;
  } finally { await release(); }
}

test('dos administradores confirman simultáneamente: un TV y un solo canje persistido', async ({ lab }) => {
  const { owner, family, phone, tv, code, receipt } = await setup(lab);
  const admin = await lab.account();
  await lab.join(owner, admin, family, 'admin');
  const otherPhone = await lab.phone(admin, family);
  const otherReceipt = await lab.identify(otherPhone, code);
  expect(otherReceipt.confirmation_id).not.toBe(receipt.confirmation_id);
  await race(phone, otherPhone, receipt);
  expect(deviceCount(family)).toBe('1');
  expect(sql(`select count(*) from public.device_pairings where id=${uuidSQL(receipt.pairing_id)} and claimed_at is not null and device_id is not null`)).toBe('1');
  expect(sql(`select count(*) from private.pairing_confirmations where pairing_id=${uuidSQL(receipt.pairing_id)}`)).toBe('0');
  for (const [actor, saved] of [[owner, receipt], [admin, otherReceipt]] as const) {
    const replay = await actor.client.rpc('claim_device_pairing', args(saved, family));
    expect(replay.error).toBeNull();
    expect(replay.data).toBeNull();
  }
  await expect(tv.getByTestId('tv-today')).toBeVisible();
});

async function secretEvent(actor: Account, family: string, title: string) {
  const calendars = await actor.client.from('calendars').select('id').eq('family_id', family).eq('visibility', 'family').single();
  expect(calendars.error).toBeNull();
  const result = await actor.client.from('events').insert({ family_id: family, calendar_id: calendars.data!.id, title,
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 3600_000).toISOString() }).select('id,title').single();
  expect(result.error).toBeNull();
  return result.data!;
}

test('dos familias compiten por el QR: el TV sólo recibe la ganadora y RLS aísla sus datos', async ({ lab }) => {
  const a = await setup(lab);
  const bOwner = await lab.account();
  const bFamily = await lab.family(bOwner, 'Familia B');
  const bPhone = await lab.phone(bOwner, bFamily);
  const bReceipt = await lab.identify(bPhone, a.code);
  const events = await Promise.all([secretEvent(a.owner, a.family, 'SECRETO FAMILIA A'), secretEvent(bOwner, bFamily, 'SECRETO FAMILIA B')]);
  const winner = await race(a.phone, bPhone, a.receipt);
  const families = [a.family, bFamily];
  const owners = [a.owner, bOwner];
  const receipts = [a.receipt, bReceipt];
  const winningFamily = families[winner]!;
  const losingFamily = families[1 - winner]!;
  expect(deviceCount(winningFamily)).toBe('1');
  expect(deviceCount(losingFamily)).toBe('0');
  await expect(a.tv.getByTestId('tv-today')).toContainText(events[winner]!.title);
  await expect(a.tv.getByTestId('tv-today')).not.toContainText(events[1 - winner]!.title);
  // La identidad anónima del propio TV tampoco puede consultar la familia perdedora.
  const { url, key } = supabaseEnvironment();
  const tvRead = await a.tv.evaluate(async ({ url, key, family }) => {
    const session = JSON.parse(localStorage.getItem('familyhub.auth.tv')!);
    const response = await fetch(`${url}/rest/v1/events?family_id=eq.${family}&select=id,title`, {
      headers: { apikey: key, Authorization: `Bearer ${session.access_token}` },
    });
    return { status: response.status, data: await response.json() };
  }, { url, key, family: losingFamily });
  expect(tvRead).toEqual({ status: 200, data: [] });
  for (let index = 0; index < 2; index++) {
    const client = owners[index]!.client;
    const foreign = families[1 - index]!;
    for (const table of ['families', 'family_members', 'calendars', 'events', 'lists', 'devices', 'dashboard_configs']) {
      const read = await client.from(table).select('*').eq(table === 'families' ? 'id' : 'family_id', foreign);
      expect(read.error).toBeNull();
      expect(read.data, `${table}: no debe devolver filas ajenas`).toEqual([]);
    }
    const write = await client.from('events').update({ title: 'INTENTO AJENO' }).eq('id', events[1 - index]!.id).select('id');
    expect(write.error).toBeNull();
    expect(write.data).toEqual([]);
    const own = await client.from('events').select('title').eq('id', events[index]!.id).single();
    expect(own.error).toBeNull();
    expect(own.data!.title).toBe(events[index]!.title);
    const replay = await client.rpc('claim_device_pairing', args(receipts[index]!, families[index]!));
    expect(replay.error).toBeNull();
    expect(replay.data).toBeNull();
  }
  expect(deviceCount(winningFamily)).toBe('1');
  expect(deviceCount(losingFamily)).toBe('0');
});
