# 09 · Identificación y confirmación del televisor

## Comportamiento

Abrir `/app?pair=CODE` o escanear el QR sólo introduce el código. Un propietario o administrador pulsa **Identificar televisor**, revisa nombre, plataforma, código, vencimiento y familia de destino y elige **Confirmar vinculación** o **Cancelar**. El TV muestra el mismo nombre y código para compararlos. El nombre es informativo y proviene del TV; no acredita marca, modelo ni identidad del hardware.

La revisión recibe el foco; Escape cancela y devuelve el foco al campo de código. Se bloquean acciones duplicadas mientras hay una operación pendiente. La confirmación vencida se deshabilita y el servidor vuelve a comprobar la vigencia al canjear. No se encolan vinculaciones para enviarlas al recuperar conexión.

Cancelar descarta la autorización temporal, limpia el formulario y conserva el QR hasta su vencimiento. Salir de la sección intenta descartar la autorización; si la red falla, permanece ligada al mismo usuario y familia y vence con la solicitud original. Si el TV renueva el código o alguien confirma antes, la revisión anterior deja de poder vincularlo.

## Proveedores y permisos

| Capa | Implementación |
|---|---|
| Contrato | `previewPairing(code)` devuelve `PairingPreview` o `null`; `claimPairing(confirmationId)` canjea; `cancelPairing(confirmationId)` descarta. |
| Demo | Solicitudes con ID; autorizaciones sólo en memoria de la instancia, ligadas a integrante y familia. Relee los permisos al confirmar. Conserva la limitación del modo demo: almacenamiento del mismo navegador, sin garantía transaccional entre pestañas ni seguridad frente a quien pueda modificar localStorage. |
| Supabase | `preview_device_pairing` devuelve sólo nombre, plataforma, código, vencimiento e identificadores de solicitud y confirmación. Sólo personas autenticadas no anónimas con rol owner/admin de la familia. |
| Confirmación | `claim_device_pairing(uuid, uuid)` exige autorización de ese usuario y familia, solicitud vigente, nombre/plataforma sin cambios y código sin consumir. Bloquea la solicitud y revalida después de esperar. Vincula y consume las confirmaciones en la misma transacción. |
| Cancelación | `cancel_device_pairing(uuid)` sólo borra una confirmación del propio usuario; no modifica dispositivos. |
| Almacenamiento | `private.pairing_confirmations` sin acceso directo desde clientes. El límite existente de intentos fallidos se aplica también a la identificación. |

Los televisores ya vinculados siguen funcionando. Las solicitudes pendientes de una demo anterior, sin ID, se renuevan. Los cambios no requieren claves de servicio ni secretos en el navegador.

## Migración y despliegue pendiente de aprobación

Base revisada: `CrisAB90/panaderia-pan-amor`, rama `claude/funny-turing-m7sbop`, commit `df24fb4afe0fac59d70c17f38a1c99d919464562`.

Nueva migración: `supabase/migrations/20261229000001_confirm_device_pairing.sql`. Elimina la firma antigua `claim_device_pairing(text, uuid)`: mantenerla permitiría omitir la revisión. Los clientes antiguos no podrán iniciar nuevas vinculaciones después de aplicar la migración y deberán recargar la app. Coordinar migración y actualización web en una misma ventana de despliegue; no ejecutar versiones antiguas de la app con el contrato nuevo ni publicar el cliente nuevo sin migrar.

La revisión del código se realiza mediante la rama `codex/familyhub-tv-confirmation` y un PR hacia la rama base. La autorización para subir la rama y abrir el PR no incluye fusionarlo, publicar la app ni aplicar migraciones a Supabase remoto; esas acciones requieren aprobación adicional.

## Verificación

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run test:e2e
# En PostgreSQL desechable, con psql y permiso de crear bases de prueba:
PGURL=postgresql://usuario:clave@localhost:5432/postgres npm run test:sql
```

- Unitarias: confirmación y uso único; cancelación; límite de vencimiento; renovación del QR; cambio de identidad; pérdida de rol; cambio de sesión; rechazo a adultos, menores y TV; modo sin conexión; compatibilidad con solicitudes demo antiguas.
- Adaptador Supabase: parámetros de las RPC, preview sin canje, cancelación sin escrituras de dispositivos, errores de permisos y límite de intentos, y resultado correcto aunque falle la recarga posterior.
- Navegador demo: QR por URL sin vinculación automática; confirmación explícita y doble clic; cancelación y reutilización del QR; expiración; permisos; Escape y foco. Se actualizan también los helpers existentes y la prueba contra Supabase real.
- SQL: migraciones completas y suites `10_rls_test.sql` y `20_pairing_test.sql`, con RLS, confirmación, cancelación, expiración, revocación, aislamiento de usuario/familia, sesión anónima y límite de intentos.

La validación SQL local usa PostgreSQL 19 con el sustituto mínimo de Auth que ya incluye el repositorio. El proveedor se prueba con respuestas RPC simuladas. La prueba E2E contra el servicio Supabase real se deja actualizada, pero requiere un entorno Supabase de pruebas con sus credenciales; no se ejecutó contra un proyecto remoto.

En este entorno las E2E se ejecutaron con Chromium headless y una configuración temporal que liga el servidor a `127.0.0.1`, debido a restricciones del entorno. Esa configuración y las herramientas auxiliares de PostgreSQL no forman parte del código entregado.

Resultados del 29 de diciembre de 2026: comprobación de tipos y compilación correctas; 76 pruebas unitarias, 18 pruebas de navegador demo y las dos suites SQL correctas.

Ampliación de cobertura Supabase del mismo día: ver [10-e2e-supabase.md](10-e2e-supabase.md) para los casos nuevos, el ejecutor desechable y la separación entre resultados comprobados y pendientes.
