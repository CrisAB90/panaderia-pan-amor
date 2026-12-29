import { expect, test } from '@playwright/test';
import { openPhone, openTv } from './helpers';

test('QR sólo prellena: identificar y confirmar son pasos explícitos', async ({ context }) => {
  const tv = await openTv(context);
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  const phone = await openPhone(context);
  await phone.goto(`/app?pair=${code}`);
  await expect(phone.getByTestId('pair-code-input')).toHaveValue(code!);
  await expect(phone.getByTestId('pair-confirmation')).toHaveCount(0);
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
  await phone.getByTestId('pair-submit').click();
  await expect(phone.getByRole('dialog')).toContainText('Televisor de la cocina');
  await expect(phone.getByRole('dialog')).toContainText('Navegador web');
  await expect(phone.getByRole('dialog')).toBeFocused();
  await expect(tv.getByTestId('tv-today')).toHaveCount(0);
  await phone.getByTestId('pair-confirm').dblclick();
  await expect(phone.getByTestId('pair-msg')).toContainText('vinculado');
  await expect(phone.getByTestId('device-row')).toHaveCount(1);
  await expect(tv.getByTestId('tv-today')).toBeVisible();
});

test('cancelar no vincula y el mismo QR puede revisarse de nuevo', async ({ context }) => {
  const tv = await openTv(context);
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  const phone = await openPhone(context);
  await phone.goto(`/app?pair=${code}`);
  await phone.getByTestId('pair-submit').click();
  await phone.getByTestId('pair-cancel').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('cancelada');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
  await expect(phone.getByTestId('device-row')).toHaveCount(0);
  await phone.reload();
  await phone.getByTestId('tab-family').click();
  await expect(phone.getByTestId('pair-code-input')).toHaveValue('');
  await phone.getByTestId('pair-code-input').fill(code!);
  await phone.getByTestId('pair-submit').click();
  await phone.getByTestId('pair-confirm').click();
  await expect(tv.getByTestId('tv-today')).toBeVisible();
});

test('confirmación expirada se deshabilita y permite cancelar', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context);
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  await phone.goto(`/app?pair=${code}`);
  await phone.getByTestId('pair-submit').click();
  await expect(phone.getByTestId('pair-confirmation')).toBeVisible();
  await phone.clock.install();
  await phone.clock.fastForward(10 * 60_000 + 2000);
  await expect(phone.getByTestId('pair-confirm')).toBeDisabled();
  await expect(phone.getByTestId('pair-confirmation').getByRole('alert')).toContainText('expiró');
  await phone.getByTestId('pair-cancel').click();
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});

test('un QR abierto por un adulto no habilita vinculación', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context, 'Diego');
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  await phone.goto(`/app?pair=${code}`);
  await expect(phone.getByTestId('pair-submit')).toHaveCount(0);
  await expect(phone.getByTestId('pair-confirm')).toHaveCount(0);
  await expect(phone.getByTestId('tv-section')).toContainText('Sólo un administrador');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});


test('Escape cancela y devuelve el foco al código', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context);
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  await phone.goto(`/app?pair=${code}`);
  await phone.getByTestId('pair-submit').click();
  await expect(phone.getByRole('dialog')).toBeFocused();
  await phone.keyboard.press('Escape');
  await expect(phone.getByTestId('pair-confirmation')).toHaveCount(0);
  await expect(phone.getByTestId('pair-code-input')).toBeFocused();
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
});
