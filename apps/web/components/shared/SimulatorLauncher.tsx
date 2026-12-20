'use client';
import { useState } from 'react';

/** Abre el televisor y el celular en dos ventanas independientes, o los muestra lado a lado. */
export default function SimulatorLauncher() {
  const [inline, setInline] = useState(false);
  const open = () => {
    window.open('/tv', 'familyhub-tv', 'width=1280,height=720,left=40,top=40');
    window.open('/app', 'familyhub-phone', 'width=400,height=820,left=1340,top=40');
  };
  return (
    <section className="panel">
      <h2>Simulador TV + celular</h2>
      <p className="muted" style={{ margin: 0 }}>
        1) Abre ambas ventanas. 2) En el celular elige a <b>Ana</b> (administradora), ve a <b>Familia</b> e ingresa el código que muestra el TV.
        3) Crea o edita un evento en el celular y mira cómo cambia en el televisor.
      </p>
      <div className="row">
        <button className="btn primary" onClick={open} data-testid="open-windows">Abrir en dos ventanas</button>
        <button className="btn" onClick={() => setInline(!inline)}>{inline ? 'Ocultar vista lado a lado' : 'Ver lado a lado en esta página'}</button>
      </div>
      {inline && (
        <div className="sim">
          <iframe className="tv-frame" src="/tv" title="Televisor" />
          <iframe className="phone-frame" src="/app" title="Celular" />
        </div>
      )}
    </section>
  );
}
