# 06 · Integraciones externas y credenciales

**Ningún servicio de pago fue contratado ni configurado.** Nada se publica comercialmente. Sin
credenciales la aplicación funciona en **modo demo local** (marcado en pantalla), que no se
presenta como integración real.

| Integración | ¿Qué habilita? | Necesita | Costo | Estado en el repositorio |
|---|---|---|---|---|
| **Supabase** (Auth, PostgreSQL, Realtime, Storage) | Cuentas reales, sincronización entre dispositivos y redes, fotos. | Proyecto Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; aplicar migraciones; habilitar *Anonymous sign-ins* (para TV). | Plan gratuito con límites; planes pagos por uso. | Implementado y probado con Supabase **local** (CLI + Docker). No conectado a ningún proyecto en la nube. |
| **OpenAI API** | Asistente con lenguaje natural libre e interpretación de fotos. | `OPENAI_API_KEY` (sólo servidor), opcional `OPENAI_MODEL`. | **Pago por uso**. | Implementado en `/api/assistant`. Sin clave responde `503 not_configured` y la app usa el intérprete local. No probado contra la API real (sin clave). |
| **Open-Meteo** | Clima actual y pronóstico. | Nada (sin clave). | Gratis **sólo uso no comercial**; uso comercial requiere plan pago. | Implementado. Desactivar con `NEXT_PUBLIC_WEATHER_PROVIDER=none`. |
| **Web Speech API** (navegador) | Dictado por voz en el asistente. | Permiso de micrófono. | Gratis. | Implementado si el navegador lo soporta. En Chrome el audio se procesa en servidores de Google: informar al usuario. |
| **BarcodeDetector** (navegador) | Escanear el QR del TV desde la web del celular. | Permiso de cámara. | Gratis. | Implementado si el navegador lo soporta; alternativa: escribir el código. |
| **Correo de invitaciones** | Enviar el enlace de invitación por email. | SMTP propio o proveedor en Supabase Auth. | Según proveedor. | **No implementado**: el enlace se comparte manualmente. |
| **Notificaciones push** (FCM / APNs) | Recordatorios en el celular. | Cuentas Firebase / Apple Developer. | Apple Developer es pago. | Fase 4. |
| **Google Calendar / ICS** | Importar calendarios externos. | OAuth de Google (verificación de app). | — | Fase 5. |
| **Google Play / App Store** | Distribución. | Cuentas de desarrollador. | Pago único / anual. | No realizado: requiere autorización expresa. |
| **Feriados** | Calendario de feriados de Chile. | — | — | Calculados por ley (2025–2030). Feriados extraordinarios: cargar manualmente. |

## Protección de datos (Chile)

La app trata datos personales y de menores (nombres, agenda, fotos). Antes de comercializar:

- Política de privacidad y términos conforme a la **Ley 19.628** y a la **Ley 21.719** (nueva ley
  de protección de datos personales, con entrada en vigencia diferida); revisar con asesoría legal.
- Contrato de tratamiento de datos con Supabase/OpenAI; elegir región del proyecto Supabase.
- Consentimiento del adulto responsable para perfiles de niños/as.
- Configurar en OpenAI la retención de datos según corresponda; la app envía sólo el texto o la
  imagen que el usuario decide y lo registra en `ai_requests`.

## Cómo activar cada integración

Ver [07 · Instalación](07-instalacion.md).
