export const dynamic = 'force-dynamic';

import Link from 'next/link';
import SimulatorLauncher from '@/components/shared/SimulatorLauncher';

export default function Home() {
  const supabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const ai = Boolean(process.env.OPENAI_API_KEY);
  const weather = (process.env.NEXT_PUBLIC_WEATHER_PROVIDER ?? 'open-meteo') !== 'none';
  return (
    <div className="app-root">
      <main className="landing">
        <div>
          <h1>FamilyHub</h1>
          <p className="muted" style={{ fontSize: '1.15rem' }}>Calendario familiar inteligente para tu Smart TV, sincronizado con el celular de cada integrante.</p>
        </div>
        <section className="panel">
          <h2>Estado de integraciones</h2>
          <ul className="list">
            <li><b className="grow">Sincronización</b>{supabase ? <span className="badge ok">Supabase configurado</span> : <span className="badge warn">Modo demo local (sin nube)</span>}</li>
            <li><b className="grow">Asistente IA</b>{ai ? <span className="badge ok">OpenAI configurado</span> : <span className="badge warn">Sin IA: intérprete local</span>}</li>
            <li><b className="grow">Clima</b>{weather ? <span className="badge">Open-Meteo (uso no comercial)</span> : <span className="badge">Desactivado</span>}</li>
            <li><b className="grow">Feriados de Chile</b><span className="badge ok">Calculados localmente por ley</span></li>
          </ul>
          {!supabase && <p className="muted" style={{ margin: 0 }}>En modo demo las dos ventanas deben abrirse en el mismo navegador. Para sincronizar un televisor y un celular reales configura Supabase (ver docs/07-instalacion.md).</p>}
        </section>
        <SimulatorLauncher />
        <div className="cards">
          <Link className="panel" href="/tv" style={{ textDecoration: 'none', color: 'inherit' }}><h2>📺 Abrir televisor</h2><p className="muted" style={{ margin: 0 }}>Interfaz de 10 pies para Smart TV. Usa las flechas, Enter y Esc.</p></Link>
          <Link className="panel" href="/app" style={{ textDecoration: 'none', color: 'inherit' }}><h2>📱 Abrir app</h2><p className="muted" style={{ margin: 0 }}>App para celular y administración web.</p></Link>
        </div>
      </main>
    </div>
  );
}
