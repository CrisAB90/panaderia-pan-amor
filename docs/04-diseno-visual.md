# 04 · Diseño visual y UX

## 1. Principios

1. **Legible a 3–4 metros.** Nada menor a ~20 px equivalentes en 1080p en el TV; horas y títulos 28–45 px; reloj ~90 px.
2. **De un vistazo.** El tablero responde "¿qué pasa hoy, qué falta comprar, quién tiene qué tarea?" sin navegar.
3. **Color = persona.** Cada integrante tiene un color y avatar consistentes en TV, app y web.
4. **Control remoto primero.** Todo lo interactivo del TV es alcanzable con flechas; el foco es grande, con anillo de alto contraste y leve escala.
5. **Calma.** Paleta cálida, tarjetas modulares, sin animaciones llamativas: es un objeto que vive en la cocina.
6. **Honestidad.** Estados de sincronización visibles ("Sincronizado 10:42", "Sin conexión · datos de las 10:42"); el modo demo se marca con una franja.

## 2. Tokens

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--bg` | `#F6F3EE` | `#0E131D` | Fondo (papel cálido / noche) |
| `--surface` | `#FFFFFF` | `#1A2232` | Tarjetas |
| `--surface-2` | `#F8F6F2` | `#212B3E` | Filas, celdas |
| `--text` | `#1D2433` | `#F2F4F8` | Texto principal (contraste > 12:1) |
| `--muted` | `#5B6475` | `#A3ACBD` | Texto secundario (> 4.5:1) |
| `--accent` | `#4F7DF3` | `#4F7DF3` | Acción principal, día actual |
| `--focus` | `#1F5CF0` | `#8FB0FF` | Anillo de foco del control remoto |
| `--danger` | `#D64545` | `#D64545` | Feriados, eliminar |
| Radio | 1.1 em tarjetas · 0.6 em filas | | |

**Colores por integrante** (contrastados para TV): `#E4572E` `#2E86AB` `#F2A541` `#4CB944` `#9B5DE5` `#F15BB5` `#00BBF9` `#8D6E63` `#26A69A` `#EF476F`.

**Tipografía:** pila del sistema (Inter / Segoe UI / Roboto). Sin fuentes remotas: privacidad y
funcionamiento offline. Cifras tabulares para horas.

## 3. Escala del televisor

El contenedor del TV define `font-size: min(100vw/120, 100vh/67.5)`; todo se mide en `em`:

| Resolución | 1 em | Reloj | Título de evento |
|---|---|---|---|
| 1280×720 (TV 24") | 10.7 px | 60 px | 15.5 px |
| 1920×1080 | 16 px | 90 px | 23 px |
| 3840×2160 (4K, 65") | 32 px | 180 px | 46 px |

Márgenes seguros de overscan: 3.6 em laterales, 2.2 em superior.

## 4. Pantallas del TV

| Pantalla | Contenido |
|---|---|
| Vinculación | Instrucciones en 3 pasos, código grande `ABCD-EFGH`, QR, cuenta regresiva. |
| Inicio (tablero) | Reloj, fecha larga, feriado, clima, estado de sincronización · **Hoy** (con "Mañana" si hay espacio y comidas del día) · **Supermercado** (marcable) · **Tareas de hoy** (marcables, avatar del responsable) · **Próximos 7 días**. |
| Calendario | Día / Semana / Mes, anterior/hoy/siguiente, feriados en rojo. |
| Listas | Todas las listas en columnas, marcables con OK. |
| Tareas | Una columna por integrante con puntaje semanal. |
| Comidas | Grilla semanal por momento del día (desayuno, almuerzo, once, cena). |
| Fotos | Marco fotográfico a pantalla completa con reloj y próximo evento; sale con cualquier tecla. |
| Ajustes | Datos del TV, tema local, desvincular, prueba de corte de red. |

**Teclas:** ↑↓←→ mover foco · OK/Enter activar · Atrás/Esc volver al inicio · cualquier tecla sale del marco fotográfico.

## 5. App (celular / web)

Barra inferior con 6 secciones (Agenda, Listas, Tareas, Comidas, Asistente, Familia); en pantallas
≥ 900 px se convierte en barra superior. Formularios en hojas inferiores (bottom sheets), botón
flotante "+", objetivos táctiles ≥ 44 px.

**Fecha y hora siempre DD/MM/AAAA y 24 h**, independientes del idioma del teléfono (los selectores
nativos podían mostrar MM/DD o AM/PM, por eso se usan campos propios).

## 6. Accesibilidad

Contraste AA o superior, foco visible, etiquetas `aria-label` en controles icónicos, estados no sólo
por color (✓, tachado, textos), `lang="es-CL"`, sin dependencia de gestos.

## 7. Capturas

Ejecuta `npm run dev` y abre `http://localhost:3000` → "Abrir en dos ventanas". Las pruebas E2E
recorren todas las pantallas del TV y del celular.
