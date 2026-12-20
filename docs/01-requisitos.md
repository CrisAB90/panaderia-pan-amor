# 01 · Documento de requisitos — FamilyHub

> Nombre provisional: **FamilyHub**. Calendario familiar inteligente que convierte un Smart TV
> convencional en el centro de organización del hogar, sincronizado con el celular de cada integrante.

## 1. Visión y propuesta de valor

Productos como Skylight Calendar, Mango Display, DAKboard o Cozyla requieren comprar una pantalla
dedicada. FamilyHub entrega la misma experiencia **en el televisor que la familia ya tiene**
(Google TV / Android TV en la primera versión), con administración desde el celular y la web.

| Atributo | Decisión |
|---|---|
| Pantalla principal | Smart TV de 24" a 65", Full HD y 4K, operado sólo con control remoto |
| Independencia | El TV funciona solo, conectado a internet; no depende de un celular encendido |
| Edición | Desde el celular o la web, en casa o fuera de ella |
| Mercado inicial | Chile (español, America/Santiago, CLP, DD/MM/AAAA, 24 h, feriados nacionales) |
| Escalabilidad | Multifamilia, multidispositivo, preparada para internacionalización |

## 2. Actores y roles

| Rol | Descripción | Permisos clave |
|---|---|---|
| **Propietario** (`owner`) | Crea la familia | Todo, incluida la administración de integrantes, invitaciones y televisores |
| **Administrador** (`admin`) | Adulto con gestión | Igual que el propietario salvo transferir la propiedad |
| **Adulto** (`adult`) | Integrante con cuenta | Crea/edita/elimina eventos, listas, tareas, comidas, fotos |
| **Niño/a** (`child`) | Integrante con o sin cuenta | Ve todo lo familiar; sólo marca ítems de listas y completa tareas |
| **Televisor** (dispositivo) | Sesión anónima vinculada por código | Sólo lectura de lo familiar (nunca calendarios privados) + marcar ítems/tareas vía RPC |

Integrantes **sin cuenta** (p. ej., niños pequeños) existen como perfiles con color y avatar para
asignarles eventos y tareas, sin poder iniciar sesión.

## 3. Requisitos funcionales del MVP

Estado: ✅ implementado y probado en el prototipo web · 🟡 parcial · ⏳ fase posterior

| ID | Requisito | Estado | Notas / criterio de aceptación |
|---|---|---|---|
| RF-01 | Registro e inicio de sesión | ✅ | Correo + contraseña (Supabase Auth). Probado E2E contra Supabase real. |
| RF-02 | Creación de grupos familiares | ✅ | RPC `create_family` crea familia, propietario, calendario y lista por defecto. |
| RF-03 | Invitación de integrantes | ✅ | Enlace de un solo uso, 7 días, token guardado como hash. No se envían correos automáticamente. |
| RF-04 | Perfiles con colores y avatares | ✅ | Paleta contrastada de 10 colores y avatares emoji. |
| RF-05 | Vinculación segura del TV con QR temporal | ✅ | Código de 8 caracteres, 10 min, un solo uso, límite de intentos. QR apunta a `/app?pair=…`. |
| RF-06 | Calendario diario, semanal y mensual | ✅ | En TV y en app. |
| RF-07 | Crear y editar eventos | ✅ | Título, fecha, hora 24 h, todo el día / varios días, calendario, integrantes, lugar, notas. |
| RF-08 | Eventos recurrentes | ✅ | Diario, semanal (días), mensual (día o "último viernes"), anual; intervalo, N veces o hasta fecha; editar/eliminar "sólo este" o "toda la serie"; correcto con horario de verano de Chile. |
| RF-09 | Calendarios compartidos | ✅ | Calendarios familiares y privados (privados nunca llegan al TV ni a otros integrantes). |
| RF-10 | Listas de supermercado | ✅ | Varias listas, cantidades, precio estimado en CLP, total, quitar comprados, evita duplicados. |
| RF-11 | Tareas domésticas | ✅ | Responsable, ícono, puntos, recurrencia, completar desde TV o celular, puntaje semanal. |
| RF-12 | Planificación de comidas | ✅ | Desayuno, almuerzo, once y cena por día. |
| RF-13 | Fecha, hora y clima | ✅ | Clima vía Open-Meteo (ver restricciones de licencia en [06](06-integraciones-y-credenciales.md)). |
| RF-14 | Sincronización automática entre dispositivos | ✅ | Supabase Realtime; probado E2E con dos navegadores independientes. |
| RF-15 | Personalización del dashboard | ✅ | Tema, módulos visibles, minutos para el marco fotográfico. |
| RF-16 | Modo claro y oscuro | ✅ | Automático (oscuro 20:00–07:00) o fijo; también por televisor. |
| RF-17 | Modo marco fotográfico | ✅ | Por inactividad o a pedido; fotos en Storage privado con URL firmadas. |
| RF-18 | Recuperación automática de conexión | ✅ | Reintentos exponenciales, resincronización completa y envío de cambios pendientes (outbox). |
| RF-19 | Consulta offline de lo sincronizado | ✅ | Copia local de la familia + service worker; el TV arranca sin internet. |
| RF-20 | Feriados nacionales de Chile | ✅ | Calculados según leyes permanentes; extraordinarios se cargan como `ad_hoc`. |
| RF-21 | App nativa Google TV / Android TV | ⏳ | Fase 3, tras validar el prototipo. Ver [02](02-arquitectura.md#7-app-nativa-android-tv). |
| RF-22 | App móvil Android (luego iOS) | ⏳ | Fase 4. Mientras tanto la app web responsiva funciona en el celular (instalable como PWA). |

### Asistente familiar (IA)

| ID | Capacidad | Estado | Sin clave de OpenAI | Con `OPENAI_API_KEY` |
|---|---|---|---|---|
| IA-01 | Crear eventos con lenguaje natural | ✅ | Intérprete local por reglas (fechas relativas, horas, recurrencia, integrantes, lugar) | Modelo de OpenAI |
| IA-02 | Interpretar fotos de invitaciones y documentos | ✅ | No disponible (botón deshabilitado) | Visión del modelo |
| IA-03 | Generar listas de compras | ✅ | Desde texto ("agrega leche y pan") | Desde el menú planificado |
| IA-04 | Sugerir menús semanales | ✅ | No disponible | Cocina chilena, considerando la agenda |
| IA-05 | Detectar conflictos de horario | ✅ | Determinista, sin IA | Igual |
| IA-06 | Resumir actividades | ✅ | Resumen determinista semanal | Recomendación narrativa |
| IA-07 | Recordatorios por voz | 🟡 | Dictado con la API de voz del navegador (Chrome/Edge) | Igual; en TV nativo, `SpeechRecognizer` (fase 3) |
| IA-08 | Recomendar organización semanal | ✅ | No disponible | Modelo de OpenAI |
| IA-09 | **Confirmación obligatoria** | ✅ | Toda propuesta se muestra con casillas y se aplica sólo al confirmar; se audita en `ai_requests` | Igual |

## 4. Requisitos no funcionales

| ID | Requisito | Cómo se cumple |
|---|---|---|
| RNF-01 | Legibilidad a 3–4 m | Escala basada en viewport (1 em = 16 px a 1080p, 32 px a 4K); textos de 20–90 px equivalentes; contraste AA. |
| RNF-02 | Navegación sólo con control remoto | Navegación espacial (flechas, OK, Atrás), foco grande y visible, sin dependencias táctiles. Probado E2E. |
| RNF-03 | Aislamiento entre familias | RLS en todas las tablas; pruebas SQL de aislamiento en PostgreSQL 16 y Supabase (PG 17). |
| RNF-04 | Permisos por usuario | Roles + políticas RLS + RPC `security definer` acotadas. |
| RNF-05 | Revocación de dispositivos | `revoke_device` corta el acceso de inmediato (RLS); el TV vuelve a la pantalla de vinculación. |
| RNF-06 | Cifrado de comunicaciones | TLS obligatorio (Supabase, OpenAI, Open-Meteo vía HTTPS; HSTS en la web). |
| RNF-07 | Privacidad | Calendarios privados, datos mínimos al asistente, fotos en bucket privado, sin rastreadores. |
| RNF-08 | Disponibilidad offline | Copia local + outbox + service worker. |
| RNF-09 | Internacionalización | Zona horaria, moneda, formato y país por familia; feriados por país; textos centralizables. |
| RNF-10 | Mantenibilidad | Monorepo, núcleo de dominio compartido y probado, tipado estricto. |
| RNF-11 | Pruebas automatizadas | 34 unitarias de dominio, 18 de la web, 13 E2E (demo), 1 E2E contra Supabase real, suite RLS. |

## 5. Fuera de alcance del MVP

Sincronización con Google Calendar / Outlook / iCloud (requiere OAuth y verificación de apps),
notificaciones push, pagos/suscripciones, tiendas de aplicaciones, Samsung Tizen y LG webOS nativos
(la interfaz web de `/tv` puede abrirse en sus navegadores, sin garantías de modo permanente).

## 6. Supuestos y restricciones

- El modo "dashboard permanente" depende del sistema operativo del TV (ver [02 §7.3](02-arquitectura.md#73-modo-dashboard-permanente-restricciones)).
- No se contratan servicios de pago ni se publica en tiendas sin autorización expresa del titular.
- Las integraciones externas no se simulan: si falta una credencial, la función se muestra como no disponible.
