import { randomUUID } from 'node:crypto';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { sql, uuidSQL } from './supabase-db';
import { supabaseEnvironment } from './supabase-env';

export interface Account { id: string; email: string; session: Session; client: SupabaseClient }
export interface Receipt { confirmation_id: string; pairing_id: string; code: string; expires_at: string }

export class SupabaseLab {
  private contexts: BrowserContext[] = [];
  private users: string[] = [];
  private clients: SupabaseClient[] = [];
  private settings = supabaseEnvironment();
  constructor(private browser: Browser, private baseURL: string) {}

  client() {
    const client = createClient(this.settings.url, this.settings.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    this.clients.push(client);
    return client;
  }
  async account(): Promise<Account> {
    const client = this.client();
    const email = `e2e-${randomUUID()}@example.com`;
    const { data, error } = await client.auth.signUp({ email, password: `E2e!${randomUUID()}` });
    if (data.user) this.users.push(data.user.id);
    expect(error).toBeNull();
    expect(data.session, 'Auth local debe permitir registro sin enviar correo').not.toBeNull();
    return { id: data.user!.id, email, session: data.session!, client };
  }
  async family(owner: Account, name = 'Familia E2E') {
    const { data, error } = await owner.client.rpc('create_family', { p_name: name, p_display_name: 'Carla' });
    expect(error).toBeNull();
    expect(data).toEqual(expect.any(String));
    return data as string;
  }
  async join(owner: Account, member: Account, family: string, role: 'admin' | 'adult' | 'child') {
    const invitation = await owner.client.rpc('create_invitation', { p_family: family, p_email: member.email, p_role: role });
    expect(invitation.error).toBeNull();
    const accepted = await member.client.rpc('accept_invitation', { p_token: invitation.data, p_display_name: 'Integrante E2E' });
    expect(accepted.error).toBeNull();
    expect(accepted.data).toBe(family);
  }
  private async device(w: number, h: number): Promise<Page> {
    const ctx = await this.browser.newContext({ baseURL: this.baseURL, viewport: { width: w, height: h }, locale: 'es-CL',
      timezoneId: 'America/Santiago', serviceWorkers: 'block' });
    this.contexts.push(ctx);
    const page = await ctx.newPage();
    page.on('dialog', (dialog) => void dialog.accept());
    return page;
  }
  async phone(actor: Account, family?: string): Promise<Page> {
    const page = await this.device(390, 844);
    await page.addInitScript(({ session, familyId }) => {
      // Sólo la credencial Auth real; caché y proveedor se inicializan de forma normal.
      if (!localStorage.getItem('familyhub.auth.app')) localStorage.setItem('familyhub.auth.app', JSON.stringify(session));
      if (familyId && !localStorage.getItem('familyhub.familyId')) localStorage.setItem('familyhub.familyId', familyId);
    }, { session: actor.session, familyId: family });
    await page.goto('/app');
    return page;
  }
  async tv(): Promise<Page> {
    const page = await this.device(1920, 1080);
    await page.goto('/tv');
    await expect(page.getByTestId('pairing-code')).toBeVisible();
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem('familyhub.auth.tv')!).user.id as string);
    this.users.push(id);
    return page;
  }
  async identify(phone: Page, code: string): Promise<Receipt> {
    await phone.getByTestId('tab-family').click();
    await phone.getByTestId('pair-code-input').fill(code);
    const response = phone.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/preview_device_pairing') && r.request().method() === 'POST');
    await phone.getByTestId('pair-submit').click();
    const result = await response;
    expect(result.ok()).toBe(true);
    const rows = await result.json() as Receipt[];
    expect(rows).toHaveLength(1);
    await expect(phone.getByTestId('pair-confirmation')).toBeVisible();
    return rows[0]!;
  }
  async code(tv: Page) {
    const code = await tv.getByTestId('pairing-code').getAttribute('data-code');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    return code!;
  }
  async cleanup() {
    try { await Promise.all(this.contexts.map((context) => context.close())); }
    finally {
      for (const client of this.clients) { client.auth.stopAutoRefresh(); await client.removeAllChannels(); }
      if (this.users.length) {
        const ids = this.users.map(uuidSQL).join(',');
        // Sólo UUID creados por esta prueba, en una base marcada y desechable.
        sql(`delete from public.families where created_by in (${ids}); delete from private.pairing_failures where user_id in (${ids}); delete from auth.users where id in (${ids});`);
      }
    }
  }
}

/** Petición real desde el navegador, usando su sesión; no sustituye red ni RPC. */
export async function browserRPC(page: Page, name: string, args: Record<string, unknown>, role: 'app' | 'tv' = 'app') {
  const { url, key } = supabaseEnvironment();
  return page.evaluate(async ({ url, key, name, args, role }) => {
    const session = JSON.parse(localStorage.getItem(`familyhub.auth.${role}`)!);
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args) });
    const body = await response.text();
    return { status: response.status, body: body ? JSON.parse(body) : null };
  }, { url, key, name, args, role });
}

export const test = base.extend<{ lab: SupabaseLab }>({
  lab: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error('Falta baseURL del servidor E2E.');
    const lab = new SupabaseLab(browser, baseURL);
    try { await use(lab); } finally { await lab.cleanup(); }
  },
});
export { expect };
