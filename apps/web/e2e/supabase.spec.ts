import { expect, test, type Browser, type Page } from '@playwright/test';

/** Dos dispositivos reales = dos contextos de navegador sin almacenamiento compartido. */
async function device(browser: Browser, w: number, h: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'es-CL', timezoneId: 'America/Santiago' });
  const p = await ctx.newPage();
  p.on('dialog', (d) => void d.accept());
  return p;
}

test('Supabase real: registro, familia, vinculación de TV, Realtime y revocación', async ({ browser }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const phone = await device(browser, 390, 844);
  await phone.goto('/app');
  await phone.getByRole('button', { name: '¿No tienes cuenta? Crear una' }).click();
  await phone.getByLabel('Correo').fill(email);
  await phone.getByLabel('Contraseña').fill('clave-segura-123');
  await phone.getByRole('button', { name: 'Crear cuenta' }).click();

  await phone.getByLabel('Tu nombre').fill('Carla');
  await phone.getByLabel('Nombre de la familia').fill('Familia E2E');
  await phone.getByRole('button', { name: 'Crear familia' }).click();
  await expect(phone.getByTestId('tab-agenda')).toBeVisible();

  const tv = await device(browser, 1920, 1080);
  await tv.goto('/tv');
  await expect(tv.getByTestId('pairing-code')).toBeVisible();
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');

  await phone.getByTestId('tab-family').click();
  await phone.getByTestId('pair-code-input').fill(code!);
  await phone.getByTestId('pair-submit').click();
  await expect(phone.getByTestId('pair-confirmation')).toContainText('Televisor de la cocina');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
  await phone.getByTestId('pair-confirm').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('vinculado');
  await expect(tv.getByTestId('tv-today')).toBeVisible();

  // Crear → Realtime → TV
  await phone.getByTestId('tab-agenda').click();
  await phone.getByTestId('new-event').click();
  await phone.getByTestId('event-editor').locator('input[name=title]').fill('Evento vía Supabase Realtime');
  await phone.getByTestId('save-event').click();
  await expect(tv.getByTestId('tv-today')).toContainText('Evento vía Supabase Realtime');

  // Editar
  await phone.getByTestId('app-event').filter({ hasText: 'Evento vía Supabase Realtime' }).click();
  await phone.getByTestId('event-editor').locator('input[name=title]').fill('Evento editado en la nube');
  await phone.getByTestId('save-event').click();
  await expect(tv.getByTestId('tv-today')).toContainText('Evento editado en la nube');

  // Lista: el TV marca vía RPC y el celular lo ve
  await phone.getByTestId('tab-lists').click();
  await phone.getByTestId('list-input').fill('Pan amasado');
  await phone.getByRole('button', { name: 'Agregar' }).click();
  await expect(tv.getByTestId('tv-grocery')).toContainText('Pan amasado');
  await tv.getByTestId('tv-grocery-item').filter({ hasText: 'Pan amasado' }).click();
  await expect(phone.getByRole('checkbox', { name: 'Marcar Pan amasado' })).toBeChecked();

  // Eliminar
  await phone.getByTestId('tab-agenda').click();
  await phone.getByTestId('app-event').filter({ hasText: 'Evento editado en la nube' }).click();
  await phone.getByTestId('delete-event').click();
  await expect(tv.getByTestId('tv-today')).not.toContainText('Evento editado en la nube');

  // Corte de red en el TV: conserva datos; al reconectar se resincroniza lo ocurrido mientras tanto
  await tv.getByTestId('tv-nav-settings').click();
  await tv.getByTestId('tv-simulate-offline').click();
  await expect(tv.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
  await phone.getByTestId('tab-agenda').click();
  await phone.getByTestId('new-event').click();
  await phone.getByTestId('event-editor').locator('input[name=title]').fill('Creado durante el corte');
  await phone.getByTestId('save-event').click();
  await tv.waitForTimeout(1500);
  await tv.getByTestId('tv-nav-home').click();
  await expect(tv.getByTestId('tv-today')).not.toContainText('Creado durante el corte');
  await tv.getByTestId('tv-nav-settings').click();
  await tv.getByTestId('tv-simulate-offline').click();
  await tv.getByTestId('tv-nav-home').click();
  await expect(tv.getByTestId('tv-today')).toContainText('Creado durante el corte');
  await expect(tv.getByTestId('sync-status')).toHaveAttribute('data-state', 'online');

  // Revocar → el TV pierde acceso y vuelve a mostrar un código
  await phone.getByTestId('tab-family').click();
  await phone.getByTestId('revoke-device').click();
  await expect(tv.getByTestId('pairing-screen')).toBeVisible({ timeout: 20_000 });
});
