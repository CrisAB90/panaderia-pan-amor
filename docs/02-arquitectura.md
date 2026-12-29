# 02 · Arquitectura

## 1. Vista general

```mermaid
flowchart LR
  subgraph Hogar
    TV["📺 Smart TV<br/>Android TV / Google TV<br/>(fase 3: Kotlin + Compose for TV)<br/>Hoy: /tv web"]
  end
  subgraph Personas
    PH["📱 Celular<br/>(fase 4: React Native)<br/>Hoy: /app web responsiva / PWA"]
    WEB["💻 Web de administración<br/>Next.js /app"]
  end
  subgraph Nube["Supabase (región a definir)"]
    AUTH["Auth<br/>correo + anónimo (TV)"]
    PG[("PostgreSQL<br/>RLS multifamilia")]
    RT["Realtime<br/>postgres_changes"]
    ST["Storage<br/>family-photos (privado)"]
  end
  subgraph Servidor["Next.js (servidor)"]
    API["/api/assistant<br/>valida, limita, sanea"]
  end
  OAI["OpenAI API<br/>(opcional, con clave)"]
  OM["Open-Meteo<br/>(clima)"]

  TV <-- "HTTPS/WSS" --> AUTH & PG & RT & ST
  PH <-- "HTTPS/WSS" --> AUTH & PG & RT & ST
  WEB <--> AUTH & PG & RT & ST
  PH & WEB -- "JWT" --> API -- "HTTPS" --> OAI
  TV & PH -- "HTTPS" --> OM
```

## 2. Monorepo

```
.
├── packages/core          Dominio compartido en TypeScript (sin dependencias)
│   └── src/               tipos, zonas horarias, RRULE, feriados CL, conflictos,
│                          intérprete en español, contrato y saneamiento del asistente
├── apps/web               Next.js 16 + React 19
│   ├── app/tv             Interfaz de televisor (simulador y referencia de la app nativa)
│   ├── app/app            App para celular y administración web
│   ├── app/api/assistant  Proxy seguro hacia OpenAI
│   ├── lib/data           Proveedores de datos (Supabase real / demo local), outbox, casos de uso
│   ├── e2e                Playwright (demo local y Supabase real)
│   └── test               Vitest
├── supabase
│   ├── migrations         Esquema, RLS, RPC, Storage, endurecimiento de privilegios
│   ├── seed               Feriados de Chile generados desde packages/core
│   └── tests              Pruebas de seguridad SQL (aislamiento, roles, vinculación, revocación)
├── apps/tv-android        (fase 3) Kotlin + Jetpack Compose for TV
├── apps/mobile            (fase 4) React Native
└── docs
```

**Principio:** las reglas de negocio con riesgo de divergencia (recurrencias, zonas horarias,
feriados, conflictos, validación de propuestas de IA) viven en `packages/core` con pruebas.
La app nativa de TV (Kotlin) reimplementará sólo la *lectura* (expansión de recurrencias y
formato), validada contra los mismos casos de prueba (fixtures compartidos).

## 3. Capa de datos en los clientes

```mermaid
flowchart TB
  UI["UI (TV / app)"] --> ACT["Actions<br/>(casos de uso)"]
  ACT --> P{{"DataProvider"}}
  P --> SB["SupabaseProvider<br/>Auth · PostgREST · Realtime · Storage"]
  P --> LD["LocalDemoProvider<br/>localStorage + BroadcastChannel<br/>(sólo demostración)"]
  SB & LD --> BASE["BaseProvider<br/>suscriptores · copia offline · outbox · red"]
```

- **Instantánea por familia** (`FamilySnapshot`): todo lo que la pantalla necesita, guardada
  localmente tras cada cambio para uso sin conexión.
- **Escritura optimista + outbox:** el cambio se ve de inmediato; si no hay red se encola
  (persistido) y se envía al reconectar, en orden.
- **Realtime:** un canal por familia con `postgres_changes` filtrado por `family_id`. Supabase
  evalúa RLS por suscriptor: el TV nunca recibe calendarios privados.
- **Eliminación lógica (soft delete):** `deleted_at` en vez de `DELETE`, para que la eliminación
  viaje como `UPDATE` (Realtime no puede aplicar RLS a `DELETE`) y para auditoría/recuperación.
- **Reconexión:** ante `CHANNEL_ERROR/TIMED_OUT/CLOSED` o evento `offline`, estado "sin
  conexión"; reintentos con espera exponencial (1 s → 30 s, con jitter); al volver, recarga
  completa (resync) para no perder cambios ocurridos durante el corte.
- **Conflictos de escritura:** última escritura gana a nivel de fila (`updated_at` del servidor).
  Suficiente para el uso familiar; si se requiriera fusión por campo, se agrega `version` por fila.
- **Modo demo local:** el mismo contrato, sin nube, para validar la experiencia. Se identifica con
  una franja visible en todas las pantallas; reproduce las reglas de permisos de RLS.

## 4. Vinculación de televisores (QR temporal)

```mermaid
sequenceDiagram
  participant TV as Televisor
  participant SA as Supabase Auth
  participant DB as PostgreSQL (RPC)
  participant PH as Celular (admin)
  TV->>SA: signInAnonymously()
  TV->>DB: start_device_pairing("TV cocina")
  DB-->>TV: código ABCD-EFGH (10 min, un uso)
  TV->>TV: muestra código + QR (https://…/app?pair=ABCDEFGH)
  PH->>DB: preview_device_pairing(código, familia)
  DB-->>PH: nombre, plataforma, vencimiento y confirmación temporal
  Note over PH: Administrador revisa identidad y confirma
  PH->>DB: claim_device_pairing(confirmación, familia)
  DB-->>PH: device_id
  DB--)TV: devices (Realtime / sondeo cada 3 s)
  TV->>DB: carga instantánea familiar (RLS: dispositivo activo)
  Note over TV,DB: Revocación: revoke_device() ⇒ RLS niega de inmediato,<br/>el TV detecta revoked_at y vuelve a pedir código
```

Medidas: alfabeto sin caracteres ambiguos (32⁸ ≈ 10¹² combinaciones), expiración de 10 min, un
solo uso, máximo 10 solicitudes/hora por TV, bloqueo de 15 min tras 10 intentos fallidos por usuario,
el TV no puede crear familias ni escribir tablas directamente.

## 5. Seguridad y privacidad

Ver detalle en [08-seguridad.md](08-seguridad.md). Resumen:

- **Aislamiento multifamilia:** RLS en todas las tablas; funciones de autorización `security
  definer` en el esquema `private` (no expuesto por la API); verificación de coherencia
  (`list_id`/`calendar_id` deben pertenecer a la misma familia).
- **Mínimo privilegio:** `anon` sólo lee feriados; `authenticated` sin `DELETE/TRUNCATE`; RPC
  revocadas para `public/anon`.
- **Cifrado:** TLS en tránsito; cifrado en reposo provisto por la infraestructura de Supabase (según su
  documentación; verificar en el plan contratado); tokens de invitación guardados como SHA-256.
- **Asistente:** clave sólo en el servidor; JWT verificado (los TV no pueden usarlo); límite de
  tasa; validación de tamaño; la salida del modelo se sanea y **nunca se aplica sin confirmación**.

## 6. Escalabilidad y comercialización internacional

| Aspecto | Diseño |
|---|---|
| Multi-tenant | Una base compartida con `family_id` + RLS (modelo pool). Índices por `(family_id, …)`. |
| Volumen de eventos | Hoy se carga toda la familia (cientos de filas). Para familias grandes: ventanas de tiempo (`starts_at` ± 6 meses + series recurrentes) y paginación. |
| Realtime | Un canal por familia; Supabase escala horizontalmente. Límite de eventos/s configurado. |
| Regiones | Proyecto por región (p. ej., São Paulo para LatAm, Frankfurt para UE) para latencia y residencia de datos. |
| i18n | `families.locale/timezone/currency/country`; feriados por país (`holidays.country`); textos de UI a externalizar (ICU) antes de agregar idiomas. |
| Facturación | Fuera del MVP; se agregaría `subscriptions` por familia (Stripe u otro) previa autorización. |
| Observabilidad | Logs de Supabase + errores del cliente (p. ej., Sentry) — requiere autorización/credenciales. |

## 7. App nativa Android TV

### 7.1 Stack propuesto

| Capa | Tecnología |
|---|---|
| UI | Kotlin, Jetpack Compose for TV (`androidx.tv:tv-material`), navegación con D-pad |
| Datos remotos | `supabase-kt` (Auth anónimo, Postgrest, Realtime) |
| Caché local | Room (instantánea familiar) + DataStore (sesión, preferencias) |
| Trabajo en segundo plano | WorkManager (refresco periódico, heartbeat) mientras la app está visible |
| Imágenes | Coil (fotos firmadas del bucket) |
| QR | ZXing core para generar el código en pantalla |
| Pruebas | JUnit + Turbine (flujos), Compose UI tests, fixtures compartidas con `packages/core` |

La web `/tv` es la **referencia funcional**: misma estructura de pantallas, misma vinculación,
mismas RPC. La app nativa sólo consume el backend ya probado.

### 7.2 Por qué nativa (y no sólo WebView)

Arranque instantáneo sin red (bundle local), integración con el launcher (banner Leanback),
`keepScreenOn`, reconocimiento de voz del sistema, mejor rendimiento en TV de gama baja y
cumplimiento de las guías de calidad de Google Play para TV.

### 7.3 Modo dashboard permanente: restricciones

| Mecanismo | Viabilidad |
|---|---|
| Mantener pantalla encendida mientras la app está al frente (`FLAG_KEEP_SCREEN_ON`) | ✅ Estándar |
| Evitar el protector de pantalla del sistema mientras está al frente | ✅ Con `keepScreenOn` |
| Abrir automáticamente al encender el TV | ⚠️ Android 10+ restringe lanzar actividades desde segundo plano; depende del fabricante. Alternativa: el usuario elige FamilyHub como "app al encender" donde el TV lo permita |
| Registrarse como protector de pantalla (`DreamService`) | ⚠️ Google TV limita los protectores de terceros; algunos fabricantes lo permiten. Validar por modelo |
| Impedir apagado por ahorro de energía del TV | ❌ Controlado por el firmware del fabricante; se documenta para el usuario |
| Modo kiosco (Device Owner) | ⚠️ Sólo en equipos administrados (B2B), no en hogares |

## 8. Decisiones técnicas registradas

| Decisión | Alternativas | Motivo |
|---|---|---|
| Supabase + PostgreSQL | Firebase, backend propio | SQL + RLS declarativo, Realtime incluido, código abierto, autoalojable (evita dependencia). |
| Sesiones anónimas para el TV | Token de dispositivo propio | Reutiliza JWT, RLS y Realtime de Supabase sin servidor adicional; revocable. |
| Soft delete | DELETE físico | Realtime + RLS, auditoría, deshacer. |
| RRULE subconjunto propio | librería `rrule` | Control exacto del horario de verano de Chile y paridad con Kotlin. |
| Intérprete local en español | Sólo IA | Funciona sin costo ni red, y sirve de respaldo transparente. |
| Next.js para web y simulador | SPA pura | Rutas de servidor para la IA (la clave nunca llega al cliente). |
