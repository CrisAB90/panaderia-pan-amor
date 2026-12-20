# 05 · Hoja de ruta

Cada fase termina en una **puerta de validación**: no se inicia la siguiente sin aprobación expresa.

| Fase | Alcance | Estado |
|---|---|---|
| 0 · Definición | Requisitos, arquitectura, modelo de datos, diseño visual, roadmap. | ✅ Hecho (docs 01–08) |
| 1 · Backend | Esquema PostgreSQL + RLS + RPC + Storage + Realtime; feriados de Chile; pruebas SQL. | ✅ Hecho, probado en Supabase local |
| 2 · Prototipo web | Simulador TV + celular en dos ventanas, sincronización automática, modo demo local y modo Supabase real, offline, asistente IA (local y OpenAI opcional), pruebas unitarias y E2E. | ✅ Hecho · **⏸ esperando validación** |
| 3 · App nativa Google TV / Android TV | Kotlin + Jetpack Compose for TV, supabase-kt (Auth anónima, Postgrest, Realtime), Room para offline, WorkManager, vinculación por QR, modo tablero (pantalla siempre encendida, inicio al arrancar donde el sistema lo permita, salvapantallas *Dream*), pruebas instrumentadas y de capturas. Distribución por APK firmado / Play Console (requiere cuenta de desarrollador y autorización). | Pendiente de validar fase 2 |
| 4 · App móvil React Native | Expo + TypeScript reutilizando `@familyhub/core`; Android primero, luego iOS. Notificaciones push (FCM/APNs), escaneo de QR con cámara, recordatorios locales, widget opcional. | Pendiente |
| 5 · Comercialización | Planes (gratuito/premium), facturación, términos y política de privacidad (Ley 19.628 y Ley 21.719), soporte, analítica respetuosa, i18n adicional (es-419, en, pt-BR), importación ICS / Google Calendar (OAuth). | Requiere decisiones de negocio |

## Fase 3 — detalle

1. Proyecto `apps/tv-android` (Gradle KTS, minSdk 26, leanback launcher + `android.software.leanback`).
2. Capa de datos: repositorio Room como fuente de verdad local, sincronizado con Supabase (mismo esquema y RPC); Realtime con reconexión exponencial.
3. Pantallas equivalentes al prototipo (inicio, calendario día/semana/mes, listas, tareas, comidas, fotos, ajustes) con `androidx.tv.material3` y foco D-pad.
4. Modo tablero: `FLAG_KEEP_SCREEN_ON`, opción de lanzar al encender (`BOOT_COMPLETED` cuando el fabricante lo permite), `DreamService` para salvapantallas. Documentar límites por fabricante (ver doc 02).
5. Pruebas: JVM (lógica), Compose UI tests en emulador Android TV, matriz 720p/1080p/4K.
6. CI con GitHub Actions para compilar el APK.

> En el entorno donde se construyó el prototipo no se puede descargar el Android SDK, por eso la
> fase 3 se desarrollará en un entorno con acceso a `dl.google.com` / Android Studio.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Restricciones del sistema en TV (salvapantallas, ahorro de energía, apps de inicio) | Documentar por fabricante, usar *Dream*, no prometer "siempre encendido" donde no es posible. |
| Costos de IA | Parser local como respaldo, límite por familia, modelo económico configurable. |
| Clima: Open-Meteo gratuito sólo para uso no comercial | Contratar plan comercial o cambiar de proveedor antes de vender. |
| Feriados extraordinarios | Carga manual (`kind = 'ad_hoc'`) desde fuente oficial. |
