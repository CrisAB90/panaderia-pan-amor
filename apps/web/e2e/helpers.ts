import { expect, type BrowserContext, type Page } from '@playwright/test';

export async function openTv(ctx: BrowserContext): Promise<Page> {
  const tv = await ctx.newPage();
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await tv.goto('/tv');
  await expect(tv.getByTestId('pairing-code')).toBeVisible();
  return tv;
}

export async function openPhone(ctx: BrowserContext, as = 'Ana'): Promise<Page> {
  const phone = await ctx.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  phone.on('dialog', (d) => void d.accept());
  await phone.goto('/app');
  await phone.getByTestId(`demo-login-${as}`).click();
  await expect(phone.getByTestId('tab-agenda')).toBeVisible();
  return phone;
}

/** Vincula el TV desde el celular con el código que muestra la pantalla. */
export async function pair(tv: Page, phone: Page) {
  const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
  await phone.getByTestId('tab-family').click();
  await phone.getByTestId('pair-code-input').fill(code!);
  await phone.getByTestId('pair-submit').click();
  await expect(phone.getByTestId('pair-confirmation')).toContainText('Televisor de la cocina');
  await expect(tv.getByTestId('pairing-screen')).toBeVisible();
  await phone.getByTestId('pair-confirm').click();
  await expect(phone.getByTestId('pair-msg')).toContainText('vinculado');
  await expect(tv.getByTestId('tv-today')).toBeVisible();
}

export async function createEvent(phone: Page, title: string) {
  await phone.getByTestId('tab-agenda').click();
  await phone.getByTestId('new-event').click();
  const editor = phone.getByTestId('event-editor');
  await editor.locator('input[name=title]').fill(title);
  await editor.getByTestId('save-event').click();
  await expect(editor).toBeHidden();
}
