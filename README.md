# FamilyHub — Calendario familiar inteligente

Calendario familiar compartido pensado para el **televisor de la casa** (tablero legible a distancia,
manejado con el control remoto), con una app para el **celular** y administración **web**, todo
sincronizado en tiempo real. Configuración inicial para Chile: español, `America/Santiago`, CLP,
DD/MM/AAAA, 24 h y feriados nacionales.

> **Estado:** fase 2 (prototipo funcional web) terminada y **esperando validación** antes de construir
> la app nativa de Google TV / Android TV. Ver [roadmap](docs/05-roadmap.md).

## Inicio rápido (modo demo, sin cuentas)

```bash
npm install
npm run dev        # http://localhost:3000 → "Abrir en dos ventanas"
```

Una ventana simula el TV y otra el celular. Vincula el TV con el código o QR y edita desde el
celular: el TV cambia solo. Para usar Supabase real, ver [instalación](docs/07-instalacion.md).

## Qué incluye

| Área | Funciones |
|---|---|
| Cuentas y familias | Registro/login (email), familias, invitaciones de un uso, roles (propietario, admin, adulto, niño/a), perfiles con color y avatar |
| Televisor | Vinculación segura por QR/código temporal, tablero (hoy, mañana, supermercado, tareas, semana), calendario día/semana/mes, listas, tareas, comidas, marco de fotos, clima, feriados, claro/oscuro, navegación con control remoto, reconexión automática, funciona sin conexión con lo ya sincronizado, revocación |
| Celular / web | Agenda con eventos recurrentes y excepciones ("sólo este" / "toda la serie"), calendarios privados, detección de conflictos, listas con precios en CLP, tareas con puntos, menú semanal, configuración del tablero, fotos, dispositivos |
| Asistente IA | Lenguaje natural, voz, foto, listas, menús, resumen semanal, conflictos — **siempre propone y pide confirmación** |
| Backend | PostgreSQL + RLS multi-familia, RPC, Realtime, Storage (Supabase) |

## Qué es real y qué necesita credenciales

| Función | Sin configurar | Con credenciales |
|---|---|---|
| Sincronización | Modo demo local (mismo navegador), claramente marcado | Supabase: entre dispositivos y redes |
| Asistente | Intérprete local en español (reglas) | OpenAI (`OPENAI_API_KEY`, pago por uso) |
| Clima | Open-Meteo (gratuito sólo uso no comercial) o desactivado | Plan comercial antes de vender |
| Invitaciones por correo, push, Play Store | No implementado / no contratado | Ver [integraciones](docs/06-integraciones-y-credenciales.md) |

No se contrató ningún servicio de pago ni se publicó nada.

## Estructura

```
packages/core/     Lógica compartida TS: fechas y zonas horarias, RRULE, feriados de Chile, conflictos, parser del asistente
apps/web/          Next.js: /tv (tablero), /app (celular/web), /api/assistant, simulador
supabase/          Migraciones SQL (esquema, RLS, RPC, Storage), seed de feriados, pruebas SQL
docs/              Requisitos, arquitectura, modelo de datos, diseño, roadmap, integraciones, instalación, seguridad
```

## Pruebas

```bash
npm test             # unitarias (núcleo + web)
npm run typecheck
npm run test:e2e     # Playwright: TV ↔ celular, control remoto, offline, asistente
npm run test:sql     # RLS y permisos en PostgreSQL (requiere PGURL)
```

E2E contra Supabase real: ver [docs/07-instalacion.md](docs/07-instalacion.md#6-pruebas).

## Documentación

1. [Requisitos](docs/01-requisitos.md) · 2. [Arquitectura](docs/02-arquitectura.md) ·
3. [Modelo de datos](docs/03-modelo-datos.md) · 4. [Diseño visual](docs/04-diseno-visual.md) ·
5. [Roadmap](docs/05-roadmap.md) · 6. [Integraciones y credenciales](docs/06-integraciones-y-credenciales.md) ·
7. [Instalación](docs/07-instalacion.md) · 8. [Seguridad](docs/08-seguridad.md)
