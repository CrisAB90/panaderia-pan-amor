/**
 * Lógica de servidor del asistente (testeable sin Next.js).
 * INTEGRACIÓN EXTERNA REAL: OpenAI API. Requiere OPENAI_API_KEY (de pago por uso, la contrata
 * el titular del producto). Sin clave, responde 503 y la app usa el intérprete local sin IA.
 */
import { sanitizeProposal, type AssistantProposal } from '@familyhub/core';

export type AssistantTask = 'parse' | 'image' | 'menu' | 'organize' | 'shopping';

export interface AssistantRequest {
  task: AssistantTask;
  text?: string;
  imageDataUrl?: string;
  context: {
    now: string;
    timezone: string;
    members: { id: string; name: string; role?: string }[];
    upcoming?: { title: string; start: string; end: string; members: string[] }[];
    meals?: { date: string; slot: string; title: string }[];
  };
}

export class AssistantHttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const MAX_TEXT = 2000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateRequest(body: unknown): AssistantRequest {
  const b = body as Partial<AssistantRequest> | null;
  if (!b || typeof b !== 'object') throw new AssistantHttpError(400, 'bad_request', 'Cuerpo inválido');
  if (!['parse', 'image', 'menu', 'organize', 'shopping'].includes(b.task as string)) throw new AssistantHttpError(400, 'bad_task', 'Tarea no soportada');
  if (b.text !== undefined && (typeof b.text !== 'string' || b.text.length > MAX_TEXT)) throw new AssistantHttpError(400, 'bad_text', 'Texto demasiado largo');
  if (b.task === 'parse' && !b.text?.trim()) throw new AssistantHttpError(400, 'bad_text', 'Falta el texto');
  if (b.task === 'image') {
    if (typeof b.imageDataUrl !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(b.imageDataUrl)) throw new AssistantHttpError(400, 'bad_image', 'Imagen inválida (JPG, PNG o WebP)');
    if (b.imageDataUrl.length * 0.75 > MAX_IMAGE_BYTES) throw new AssistantHttpError(413, 'image_too_large', 'La imagen supera 5 MB');
  }
  const c = b.context;
  if (!c || typeof c.now !== 'string' || typeof c.timezone !== 'string' || !Array.isArray(c.members) || c.members.length > 30) {
    throw new AssistantHttpError(400, 'bad_context', 'Contexto inválido');
  }
  return {
    task: b.task as AssistantTask, text: b.text, imageDataUrl: b.imageDataUrl,
    context: {
      now: c.now, timezone: c.timezone,
      members: c.members.map((m) => ({ id: String(m.id).slice(0, 64), name: String(m.name).slice(0, 40), role: m.role ? String(m.role).slice(0, 10) : undefined })),
      upcoming: (c.upcoming ?? []).slice(0, 80).map((e) => ({ title: String(e.title).slice(0, 120), start: String(e.start), end: String(e.end), members: (e.members ?? []).map(String).slice(0, 10) })),
      meals: (c.meals ?? []).slice(0, 40).map((m) => ({ date: String(m.date), slot: String(m.slot), title: String(m.title).slice(0, 120) })),
    },
  };
}

const TASK_INSTRUCTIONS: Record<AssistantTask, string> = {
  parse: 'Interpreta la instrucción del usuario y propone las acciones necesarias (eventos, ítems de lista, comidas o tareas).',
  image: 'La imagen es una invitación, circular escolar, receta o documento. Extrae eventos (fecha, hora, lugar) y/o ítems de compra. Si algo es ilegible, indícalo en warnings y no lo inventes.',
  menu: 'Sugiere un menú semanal (lunes a domingo, almuerzo y once/cena) con platos caseros chilenos variados y equilibrados, usando set_meal para la semana que comienza el próximo lunes (o el lunes actual si hoy es lunes). Considera los compromisos de la agenda: comidas rápidas los días más ocupados.',
  organize: 'Analiza la agenda de los próximos 7 días. En "summary" entrega en español un resumen breve y recomendaciones concretas de organización (quién lleva a quién, días cargados, conflictos). Sólo propone acciones si son claramente útiles (por ejemplo, tareas create_chore).',
  shopping: 'A partir del menú planificado, genera la lista de compras agregada (add_list_items) con cantidades aproximadas para la familia.',
};

export function buildMessages(req: AssistantRequest) {
  const system = [
    'Eres el asistente de FamilyHub, una app de organización familiar. Responde SIEMPRE en español de Chile y SOLO con un objeto JSON válido.',
    'Formato: {"summary": string, "warnings": string[], "actions": Action[]}.',
    'Action puede ser:',
    '{"type":"create_event","event":{"title":string,"startsAt":ISO8601 con zona,"endsAt":ISO8601 con zona,"allDay":boolean,"rrule":string|null (RFC5545: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY; INTERVAL; BYDAY; BYMONTHDAY; COUNT; UNTIL),"memberIds":string[],"location":string|null,"description":string|null}}',
    '{"type":"add_list_items","listName":string|null,"items":[{"name":string,"quantity":number|null,"unit":string|null}]}',
    '{"type":"set_meal","date":"YYYY-MM-DD","slot":"desayuno"|"almuerzo"|"once"|"cena","title":string}',
    '{"type":"create_chore","title":string,"assigneeMemberId":string|null,"rrule":string|null,"dueDate":"YYYY-MM-DD"|null}',
    `Zona horaria de la familia: ${req.context.timezone}. Ahora: ${req.context.now}. Formato de fecha para mostrar: DD/MM/AAAA, 24 horas. Moneda: CLP.`,
    `Integrantes (usa sólo estos id en memberIds/assigneeMemberId): ${JSON.stringify(req.context.members)}.`,
    'No inventes integrantes, fechas ni datos que no estén en la entrada. Si falta información, agrega una advertencia en warnings.',
    'Las acciones son PROPUESTAS: el usuario las revisará y confirmará antes de aplicarlas.',
    TASK_INSTRUCTIONS[req.task],
  ].join('\n');
  const contextBlock = JSON.stringify({ agenda_proxima: req.context.upcoming, menu_planificado: req.context.meals });
  const userContent: unknown = req.task === 'image'
    ? [{ type: 'text', text: `${req.text ?? 'Extrae la información de esta imagen.'}\nContexto: ${contextBlock}` }, { type: 'image_url', image_url: { url: req.imageDataUrl, detail: 'high' } }]
    : `${req.text ?? ''}\nContexto: ${contextBlock}`;
  return [{ role: 'system', content: system }, { role: 'user', content: userContent }];
}

export async function callOpenAI(req: AssistantRequest, opts: { apiKey: string; model: string; fetchImpl?: typeof fetch }): Promise<AssistantProposal> {
  const f = opts.fetchImpl ?? fetch;
  const res = await f('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` },
    body: JSON.stringify({ model: opts.model, messages: buildMessages(req), response_format: { type: 'json_object' }, temperature: 0.2 }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new AssistantHttpError(502, 'upstream_error', `El servicio de IA respondió ${res.status}. ${detail.slice(0, 200)}`);
  }
  const json = await res.json() as { choices?: { message?: { content?: string } }[] };
  const content = json.choices?.[0]?.message?.content;
  let parsed: unknown;
  try { parsed = JSON.parse(content ?? ''); } catch { throw new AssistantHttpError(502, 'bad_upstream_json', 'La IA no devolvió JSON válido'); }
  return sanitizeProposal(parsed, { memberIds: req.context.members.map((m) => m.id) }, 'openai');
}

// Límite simple en memoria por clave (IP o usuario). Para varias instancias usar Redis/Upstash.
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return true; }
  if (b.n >= limit) return false;
  b.n++;
  return true;
}

/** Verifica el JWT de Supabase del usuario (sólo personas, no televisores). */
export async function verifySupabaseUser(token: string | null, url: string, anonKey: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!token) throw new AssistantHttpError(401, 'unauthorized', 'Inicia sesión para usar el asistente');
  const res = await fetchImpl(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anonKey } });
  if (!res.ok) throw new AssistantHttpError(401, 'unauthorized', 'Sesión inválida');
  const user = await res.json() as { id: string; is_anonymous?: boolean };
  if (user.is_anonymous) throw new AssistantHttpError(403, 'forbidden', 'Los televisores no pueden usar el asistente');
  return user.id;
}
