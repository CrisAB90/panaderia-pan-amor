import { expect, test } from '@playwright/test';
import { openPhone, openTv, pair } from './helpers';

test('el TV se navega sólo con el control remoto (flechas, OK, Atrás)', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context);
  await pair(tv, phone);
  await tv.bringToFront();
  // El foco inicial está en "Inicio"
  await expect(tv.getByTestId('tv-nav-home')).toBeFocused();
  await tv.keyboard.press('ArrowRight');
  await expect(tv.getByTestId('tv-nav-calendar')).toBeFocused();
  await tv.keyboard.press('Enter');
  await expect(tv.getByTestId('tv-calendar')).toBeVisible();
  // Atrás vuelve al inicio
  await tv.keyboard.press('Escape');
  await expect(tv.getByTestId('tv-today')).toBeVisible();
  // Subir desde la barra llega a un elemento del tablero
  await tv.getByTestId('tv-nav-lists').focus();
  await tv.keyboard.press('ArrowUp');
  const focusedNav = await tv.evaluate(() => document.activeElement?.hasAttribute('data-nav'));
  expect(focusedNav).toBe(true);
  await expect(tv.getByTestId('tv-nav-lists')).not.toBeFocused();
});

test('modo marco fotográfico y salida con cualquier tecla', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context);
  await pair(tv, phone);
  await tv.getByTestId('tv-nav-photos').click();
  await expect(tv.getByTestId('photo-frame')).toBeVisible();
  await tv.keyboard.press('ArrowDown');
  await expect(tv.getByTestId('photo-frame')).toBeHidden();
});

test.describe('arranque sin conexión', () => {
  test.use({ serviceWorkers: 'allow' });
  test('el TV abre sin internet y muestra la última información sincronizada', async ({ context }) => {
    const tv = await openTv(context);
    const phone = await openPhone(context);
    await pair(tv, phone);
    await tv.evaluate(() => navigator.serviceWorker.ready);
    await tv.reload(); // la página queda controlada por el service worker
    await expect(tv.getByTestId('tv-today')).toBeVisible();
    await context.setOffline(true);
    await tv.reload();
    await expect(tv.getByTestId('tv-today')).toBeVisible();
    await expect(tv.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
    await context.setOffline(false);
  });
});
