# 08 · Seguridad y privacidad

## Modelo de amenazas (resumen)

| Amenaza | Control |
|---|---|
| Una familia ve datos de otra | RLS en todas las tablas por `family_id`; funciones `private.can_read/can_write` (security definer, `search_path` fijo). Probado en `supabase/tests/10_rls_test.sql`. |
| Escalada de rol (adulto se hace admin) | Política de UPDATE de integrantes impide cambiar `role` salvo admin; propietario no editable. |
| Borrado masivo | Sin políticas DELETE y privilegio `DELETE/TRUNCATE` revocado; borrado lógico con `deleted_at`. |
| Acceso anónimo | `anon` sin privilegios sobre tablas (excepto `holidays`) ni RPC. |
| TV robado / vendido | Revocación inmediata (`revoke_device`): RLS deja de devolver datos y Realtime deja de entregar cambios. El TV no guarda credenciales del usuario. |
| TV comprometido escribe datos | El TV es de **sólo lectura**: únicas escrituras vía RPC acotadas (marcar ítem, completar tarea, heartbeat). No ve calendarios privados. |
| Fuerza bruta del código de vinculación | 8 caracteres de 32 símbolos (≈ 10¹²), 10 min, un solo uso, máx. 10 códigos/h por TV, bloqueo tras 10 intentos fallidos en 15 min por usuario. |
| QR malicioso | El QR sólo contiene `/app?pair=CODE`; abrirlo no vincula. Un administrador identifica primero el nombre, plataforma, código y vencimiento del TV y confirma la familia de destino. El canje exige una autorización temporal ligada a usuario, familia y solicitud; se revalidan permisos, vigencia y uso único en PostgreSQL. Cancelar invalida esa autorización sin consumir el QR. El TV queda visible y revocable en Familia → Televisores. Ver `09-confirmacion-tv.md`. |
| Robo de invitación en base de datos | Se guarda sólo el SHA-256 del token; un uso; 7 días. |
| Clave de IA expuesta | `OPENAI_API_KEY` sólo en servidor; la ruta verifica JWT de Supabase, rechaza sesiones anónimas (TV) y limita la tasa. |
| IA modifica datos sin permiso | La IA sólo propone; `sanitizeProposal` valida la salida; el usuario confirma cada acción; se audita en `ai_requests`. |
| Inyección de instrucciones vía foto/texto | La salida del modelo se trata como datos no confiables: esquema estricto, campos acotados, sin ejecución. |
| Clickjacking / XSS | `X-Frame-Options: SAMEORIGIN`, CSP `frame-ancestors 'self'`, React escapa contenido, sin `dangerouslySetInnerHTML`. |
| Tráfico interceptado | HTTPS obligatorio en producción + HSTS. Cifrado en reposo provisto por la infraestructura de Supabase (verificar en el plan contratado). |
| Fotos privadas | Bucket privado, ruta con `family_id`, URL firmadas de 1 hora. |
| Datos en el dispositivo | Caché offline en `localStorage` / Room (fase 3) sólo de la familia vinculada; se borra al cerrar sesión o al revocar el TV. |

## Recomendaciones antes de producción

- Revisión de seguridad externa y prueba de penetración.
- Activar CAPTCHA y confirmación de email en Supabase Auth; política de contraseñas.
- Copias de seguridad (PITR) y monitoreo de errores sin datos personales.
- Proceso de exportación y eliminación de cuenta (derechos ARCO / Ley 21.719).
- Rotación de claves y secretos en un gestor (no en el repositorio).
- Revisar dependencias (`npm audit`) en CI.

## Reporte de vulnerabilidades

Reportar de forma privada al equipo mantenedor; no abrir issues públicos con detalles explotables.
