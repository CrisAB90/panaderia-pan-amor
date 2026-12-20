import { expect, test } from '@playwright/test';
import { createEvent, openPhone, openTv, pair } from './helpers';

test.describe('TV + celular en ventanas independientes', () => {
  test('vincular el TV con código y sincronizar crear / editar / eliminar un evento', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);

    // Crear desde el celular → aparece en el TV sin recargar
    await createEvent(phone, 'Partido de tenis E2E');
    const today = tv.getByTestId('tv-today');
    await expect(today).toContainText('Partido de tenis E2E');

    // Editar desde el celular → cambia en el TV
    await phone.getByTestId('app-event').filter({ hasText: 'Partido de tenis E2E' }).click();
    const editor = phone.getByTestId('event-editor');
    await editor.locator('input[name=title]').fill('Partido de pádel E2E');
    await editor.getByTestId('save-event').click();
    await expect(today).toContainText('Partido de pádel E2E');
    await expect(today).not.toContainText('Partido de tenis E2E');

    // Eliminar desde el celular → desaparece del TV
    await phone.getByTestId('app-event').filter({ hasText: 'Partido de pádel E2E' }).click();
    await phone.getByTestId('delete-event').click();
    await expect(today).not.toContainText('Partido de pádel E2E');
  });

  test('marcar un producto desde el TV con el control remoto se refleja en el celular', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);
    await phone.getByTestId('tab-lists').click();
    const leche = phone.getByRole('checkbox', { name: 'Marcar Leche' });
    await expect(leche).not.toBeChecked();
    await tv.getByTestId('tv-grocery-item').filter({ hasText: 'Leche' }).click();
    await expect(leche).toBeChecked();
  });

  test('sin conexión el TV muestra los datos guardados y se pone al día al reconectar', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);

    await tv.getByTestId('tv-nav-settings').click();
    await tv.getByTestId('tv-simulate-offline').click();
    await expect(tv.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
    await tv.getByTestId('tv-nav-home').click();
    await expect(tv.getByTestId('tv-today')).toBeVisible(); // información previamente sincronizada

    await createEvent(phone, 'Evento mientras el TV está sin red');
    await tv.waitForTimeout(1000);
    await expect(tv.getByTestId('tv-today')).not.toContainText('Evento mientras el TV está sin red');

    await tv.getByTestId('tv-nav-settings').click();
    await tv.getByTestId('tv-simulate-offline').click();
    await expect(tv.getByTestId('sync-status')).toHaveAttribute('data-state', 'online');
    await tv.getByTestId('tv-nav-home').click();
    await expect(tv.getByTestId('tv-today')).toContainText('Evento mientras el TV está sin red');
  });

  test('cambios hechos sin conexión desde el celular se envían al reconectar', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);
    await context.setOffline(false);
    await phone.evaluate(() => window.dispatchEvent(new Event('offline')));
    // Simula pérdida de red sólo en el celular
    await phone.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });
    await createEvent(phone, 'Creado sin señal');
    await expect(phone.getByTestId('sync-status')).toContainText('1 cambios por enviar');
    await expect(tv.getByTestId('tv-today')).not.toContainText('Creado sin señal');
    await phone.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });
    await expect(tv.getByTestId('tv-today')).toContainText('Creado sin señal');
    await expect(phone.getByTestId('sync-status')).toHaveAttribute('data-state', 'online');
  });

  test('revocar el televisor lo desconecta y vuelve a pedir vinculación', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);
    await phone.getByTestId('revoke-device').click();
    await expect(tv.getByTestId('pairing-screen')).toBeVisible();
    await expect(tv.getByTestId('tv-today')).toBeHidden();
  });

  test('un código inválido no vincula', async ({ context }) => {
    const phone = await openPhone(context);
    await phone.getByTestId('tab-family').click();
    await phone.getByTestId('pair-code-input').fill('ZZZZ2222');
    await phone.getByTestId('pair-submit').click();
    await expect(phone.getByTestId('pair-msg')).toContainText('inválido');
  });
});

test.describe('permisos', () => {
  test('un perfil infantil no puede crear eventos', async ({ context }) => {
    const phone = await openPhone(context, 'Sofía');
    await expect(phone.getByTestId('tab-agenda')).toBeVisible();
    await expect(phone.getByTestId('new-event')).toHaveCount(0);
    await phone.getByTestId('tab-family').click();
    await expect(phone.getByTestId('pair-submit')).toHaveCount(0);
  });
});
