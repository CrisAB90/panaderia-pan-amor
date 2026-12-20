import { describe, expect, it, vi } from 'vitest';
import { AssistantHttpError, buildMessages, callOpenAI, rateLimit, validateRequest, verifySupabaseUser } from '@/lib/server/assistant';
import { recordToRow, rowToRecord } from '@/lib/data/supabase-provider';

const ctx = { now: '2026-12-20T13:00:00Z', timezone: 'America/Santiago', members: [{ id: 'm1', name: 'Ana' }] };

describe('validación de solicitudes al asistente', () => {
  it('rechaza tareas, textos e imágenes inválidas', () => {
    expect(() => validateRequest({ task: 'hack', context: ctx })).toThrow(AssistantHttpError);
    expect(() => validateRequest({ task: 'parse', text: 'x'.repeat(3000), context: ctx })).toThrow(/largo/);
    expect(() => validateRequest({ task: 'image', imageDataUrl: 'data:text/html;base64,AAA', context: ctx })).toThrow(/Imagen/);
    expect(validateRequest({ task: 'parse', text: 'hola', context: ctx }).task).toBe('parse');
  });
  it('el prompt incluye zona horaria, integrantes y exige confirmación', () => {
    const [sys] = buildMessages(validateRequest({ task: 'parse', text: 'hola', context: ctx }));
    expect(sys!.content).toContain('America/Santiago');
    expect(sys!.content).toContain('"m1"');
    expect(sys!.content).toMatch(/confirmar/);
  });
});

describe('llamada a OpenAI (simulada en la prueba, nunca en la app)', () => {
  it('sanea la respuesta del modelo', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok', actions: [
        { type: 'create_event', event: { title: 'Dentista', startsAt: '2026-12-22T19:30:00-03:00', endsAt: '2026-12-22T20:15:00-03:00', memberIds: ['m1', 'otro'] } },
        { type: 'delete_everything' },
      ] }) } }] }), { status: 200 }));
    const p = await callOpenAI(validateRequest({ task: 'parse', text: 'dentista', context: ctx }), { apiKey: 'k', model: 'm', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(p.provider).toBe('openai');
    expect(p.actions).toHaveLength(1);
    const a = p.actions[0]!;
    expect(a.type === 'create_event' && a.event.memberIds).toEqual(['m1']);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
  });
  it('propaga errores del proveedor como 502', async () => {
    const fetchImpl = async () => new Response('quota', { status: 429 });
    await expect(callOpenAI(validateRequest({ task: 'menu', context: ctx }), { apiKey: 'k', model: 'm', fetchImpl: fetchImpl as unknown as typeof fetch }))
      .rejects.toMatchObject({ status: 502 });
  });
});

describe('autenticación y límites', () => {
  it('rechaza sesiones ausentes y anónimas (televisores)', async () => {
    await expect(verifySupabaseUser(null, 'https://x', 'k')).rejects.toMatchObject({ status: 401 });
    const anon = async () => new Response(JSON.stringify({ id: 'u', is_anonymous: true }), { status: 200 });
    await expect(verifySupabaseUser('t', 'https://x', 'k', anon as unknown as typeof fetch)).rejects.toMatchObject({ status: 403 });
    const user = async () => new Response(JSON.stringify({ id: 'u1' }), { status: 200 });
    await expect(verifySupabaseUser('t', 'https://x', 'k', user as unknown as typeof fetch)).resolves.toBe('u1');
  });
  it('limita la tasa por usuario', () => {
    for (let i = 0; i < 3; i++) expect(rateLimit('rl-test', 3)).toBe(true);
    expect(rateLimit('rl-test', 3)).toBe(false);
  });
});

describe('mapeo Supabase', () => {
  it('traduce camelCase ↔ snake_case y omite campos de sólo lectura', () => {
    expect(rowToRecord({ member_ids: ['a'], starts_at: 'x', family_id: 'f' })).toEqual({ memberIds: ['a'], startsAt: 'x', familyId: 'f' });
    expect(recordToRow({ memberIds: ['a'], updatedAt: 'x', url: 'u', photoFrameIdleMinutes: 5 })).toEqual({ member_ids: ['a'], photo_frame_idle_minutes: 5 });
  });
});
