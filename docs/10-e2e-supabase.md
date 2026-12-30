# 10 · E2E de confirmación de TV con Supabase

Revisión del PR #1, `CrisAB90/panaderia-pan-amor`, sobre el head `4d8ec0dd62690fb12bf1953adc3d5214eb6d8131`. Fecha local: 29 de diciembre de 2026, America/Santiago.

Se añaden 12 pruebas a la prueba Supabase existente, para un total de 13. Las nuevas pruebas usan la interfaz, sesiones Auth reales y peticiones PostgREST reales; no simulan respuestas de RPC, Auth ni Realtime. El SQL privilegiado se usa únicamente para fixtures, adelantar vencimientos, mantener bloqueos y comprobar el estado persistido. Los navegadores no reciben credenciales de PostgreSQL ni claves de servicio.

## Cobertura implementada

| Caso | Comprobaciones |
|---|---|
| Cancelación | La UI cancela, desaparece el recibo persistido, reutilizarlo devuelve null, no se consume el QR y se puede identificar y confirmar de nuevo. |
| Vencimiento en UI | Adelantar sólo el reloj del teléfono deshabilita confirmar y conserva la cancelación. No demuestra por sí solo el vencimiento del servidor. |
| Vencimiento del recibo | Se vence el recibo directamente en PostgreSQL; el botón aún habilitado intenta una RPC real y el servidor rechaza el canje sin crear dispositivo. |
| Vencimiento del QR | Se vence sólo la solicitud en PostgreSQL; se rechazan tanto una identificación nueva como una confirmación ya abierta. |
| Renovación del QR | La RPC real del TV renueva el código, invalida la revisión anterior y permite confirmar el nuevo. |
| Adulto y menor | Dos pruebas: controles ausentes, preview y claim con 403/42501, cancelar un recibo ajeno no lo elimina y el administrador puede seguir confirmando. |
| Sin JWT y sesión anónima | Ambas RPC rechazan; se asigna excepcionalmente membresía admin al TV de prueba para comprobar también la condición is_anonymous. |
| Pérdida de permiso | Un admin identifica, el propietario lo degrada y su JWT real ya no permite canjear; al recargar tampoco aparece el control. |
| Usuario y familia del recibo | Otro usuario no lo canjea ni cancela; su dueño tampoco lo canjea para una segunda familia que administra. El esquema privado no se expone por PostgREST. |
| Confirmación simultánea | Dos administradores y navegadores separados, dos recibos: ambas RPC esperan realmente el mismo bloqueo en PostgreSQL. Tras liberarlo hay un éxito y un null, un único dispositivo, solicitud consumida, recibos eliminados y rechazo de replays. |
| Dos familias | Dos propietarios compiten por un QR bajo el mismo bloqueo real. El TV muestra el evento de la ganadora y no el de la perdedora; una consulta explícita del TV a datos de la perdedora devuelve []. Se verifican lecturas RLS por tenant en siete tablas, escritura ajena sin filas afectadas y rechazo de ambos replays. |
| Flujo existente | Se conserva familia, confirmación, creación/edición/borrado por Realtime, listas, reconexión y revocación. El registro inicial ahora usa Auth real desde el fixture y se añade limpieza. |

La prueba de concurrencia no se limita a dos clics consecutivos: una conexión SQL retiene `FOR UPDATE` hasta observar dos consultas `claim_device_pairing` esperando un bloqueo en `pg_stat_activity`. Hay un único worker, sin reintentos automáticos. Los contextos se cierran y se eliminan sólo los usuarios/familias creados por cada prueba, incluso cuando falla.

## Entorno local desechable

Requisitos: Node >=20, dependencias del proyecto, Docker con daemon disponible, Supabase CLI compatible con el `config.jsonc` del repositorio, cliente `psql` y Chromium de Playwright.

```bash
npm ci
npm exec -w @familyhub/web -- playwright install --with-deps chromium
npm run test:e2e:supabase

# Repetición opcional de las carreras, cada vez en datos nuevos:
npm run test:e2e:supabase -- --grep 'simultáneamente|dos familias compiten' --repeat-each=10
```

`scripts/e2e-supabase.mjs` crea un directorio temporal y un project_id único, copia configuración, migraciones y seed y mueve los servicios al rango 55320–55329. Mantiene email autoconfirmado y sesiones anónimas para el laboratorio y aumenta únicamente sus límites locales de Auth. El runner comprueba la plantilla de configuración antes de iniciar servicios. No copia archivos de enlace remoto ni ejecuta `supabase link`, `db push` o `db reset`.

Una migración adicional, escrita sólo en ese directorio temporal, crea `private.familyhub_e2e_environment` con un token aleatorio por ejecución. La configuración y los helpers rechazan URLs remotas, los puertos locales habituales, query strings de conexión y la falta de token/clave pública; antes de cada SQL se comprueba el marcador. También se exige el esquema Auth completo para rechazar el stub de las pruebas SQL. El setup comprueba los endpoints de Auth y PostgREST.

El proceso local aplica las migraciones del PR en su propia base nueva. `finally` detiene únicamente ese proyecto con `supabase stop --no-backup` y borra el directorio. Si detenerlo falla, conserva su configuración y falla la ejecución para permitir limpieza manual. Los puertos deben estar libres; no se reutiliza un servidor web existente. Interrumpir abruptamente el proceso puede requerir limpiar manualmente ese proyecto E2E.

El build usa `&&`: si falla, no se inicia una versión anterior de Next. Las trazas, capturas y videos están desactivados para evitar guardar sesiones JWT. El resumen JSON se escribe en `apps/web/test-results/supabase-results.json`, ignorado por Git.

## Resultados de esta revisión

| Validación | Resultado comprobado |
|---|---|
| TypeScript | Correcto. |
| Unitarias | 84 correctas: 34 core, 50 web; incluye 8 nuevas comprobaciones del destino aislado. |
| Compilación Next | Correcta durante la ejecución de las E2E demo. |
| E2E demo | 18 correctas con Chromium headless y servidor en 127.0.0.1; configuración temporal adaptada al entorno, sin cambios de producto. |
| Descubrimiento de la suite Supabase | 13 pruebas detectadas en dos archivos; esto no ejecuta Auth, RPC ni navegador contra Supabase. |
| Migraciones y SQL | Todas las migraciones, seed y suites 10_rls_test.sql y 20_pairing_test.sql correctas en PostgreSQL 19 aislado con el stub mínimo de Auth. |
| Concurrencia SQL suplementaria | Comprobados dos admins de la misma familia, dos familias y vencimiento durante la espera de un bloqueo; ambas transacciones estaban bloqueadas antes de liberarlo. Usa el stub de Auth. |
| E2E Supabase completo | PENDIENTE. `npm run test:e2e:supabase` se detuvo en el preflight porque Docker no está instalado. Tampoco hay Supabase CLI ni psql del sistema. No se iniciaron servicios ni se crearon datos Supabase. |
| Cambios remotos | Ninguno: sin push, comentarios/reviews en GitHub, merge, publicación ni migración de Supabase remoto. |

Los resultados PostgreSQL y demo no acreditan el funcionamiento de las 13 E2E Supabase ni sustituyen Auth, JWT, PostgREST, pools o Realtime reales. Sigue pendiente arrancar el runner en un host compatible, corregir cualquier diferencia de integración y ejecutar la suite completa; las carreras deberían repetirse antes de decidir la fusión. No se modifican migraciones ni lógica de producción en esta ampliación.

## Aprobación

Este cambio permanece local para revisión. Actualizar el PR requiere aprobación del usuario. Fusionar, publicar y aplicar la migración original del PR en un Supabase remoto requieren autorizaciones adicionales. El parche de esta ampliación se aplica sobre el head indicado; si el PR cambia, revisar la nueva versión antes de subirlo.
