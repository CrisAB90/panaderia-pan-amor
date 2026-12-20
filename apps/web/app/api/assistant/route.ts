import { NextResponse } from 'next/server';
import { AssistantHttpError, callOpenAI, rateLimit, validateRequest, verifySupabaseUser } from '@/lib/server/assistant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const model = () => process.env.OPENAI_MODEL || 'gpt-4.1-mini';

export async function GET() {
  return NextResponse.json({ configured: Boolean(process.env.OPENAI_API_KEY), provider: process.env.OPENAI_API_KEY ? 'openai' : null, model: process.env.OPENAI_API_KEY ? model() : null });
}

export async function POST(req: Request) {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new AssistantHttpError(503, 'not_configured', 'El asistente con IA no está configurado (falta OPENAI_API_KEY en el servidor).');
    }
    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > 8 * 1024 * 1024) throw new AssistantHttpError(413, 'too_large', 'Solicitud demasiado grande');

    const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supaKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    let who = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    if (supaUrl && supaKey) {
      const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null;
      who = await verifySupabaseUser(token, supaUrl, supaKey);
    }
    if (!rateLimit(who)) throw new AssistantHttpError(429, 'rate_limited', 'Demasiadas solicitudes; espera un minuto.');

    const body = validateRequest(await req.json());
    const proposal = await callOpenAI(body, { apiKey, model: model() });
    return NextResponse.json(proposal);
  } catch (e) {
    if (e instanceof AssistantHttpError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
    console.error('[assistant]', e);
    return NextResponse.json({ error: 'internal', message: 'Error interno del asistente' }, { status: 500 });
  }
}
