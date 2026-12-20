import { expect, test } from '@playwright/test';
import { openPhone, openTv, pair } from './helpers';

test('sin OPENAI_API_KEY la API responde 503 y no simula IA', async ({ request }) => {
  const status = await (await request.get('/api/assistant')).json();
  expect(status.configured).toBe(false);
  const res = await request.post('/api/assistant', { data: { task: 'parse', text: 'hola', context: { now: new Date().toISOString(), timezone: 'America/Santiago', members: [] } } });
  expect(res.status()).toBe(503);
  expect((await res.json()).error).toBe('not_configured');
});

test('comando en lenguaje natural: propone, exige confirmación y sincroniza al TV', async ({ context }) => {
  const tv = await openTv(context);
  const phone = await openPhone(context);
  await pair(tv, phone);
  await phone.getByTestId('tab-assistant').click();
  await expect(phone.getByTestId('ai-provider')).toContainText('Intérprete local');
  await phone.getByTestId('assistant-input').fill('Agrega 3 paltas, queso y jamón a la lista');
  await phone.getByTestId('assistant-run').click();
  const proposal = phone.getByTestId('proposal');
  await expect(proposal).toContainText('Queso');
  // Nada cambia antes de confirmar
  await expect(tv.getByTestId('tv-grocery')).not.toContainText('Jamón');
  await phone.getByTestId('proposal-confirm').click();
  await expect(tv.getByTestId('tv-grocery')).toContainText('Jamón');
});

test('detección de conflictos sin IA', async ({ context }) => {
  const phone = await openPhone(context);
  await phone.getByTestId('tab-assistant').click();
  await phone.getByTestId('check-conflicts').click();
  await expect(phone.getByTestId('assistant-info')).toBeVisible();
});
