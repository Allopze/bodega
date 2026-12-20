# Movimiento y microinteracciones · tanda 2 (adopción)

Rama `feat/motion2`, sobre `main` c5c62fd41. Fecha: 2026-12-19.

La tanda 1 dejó las piezas (check en el botón, `?resaltar=`, `useListMotion`, tipos de transición, hojas y PIN del mecánico). Esta tanda las lleva a las pantallas que no las usaban todavía.

## Qué cambió

| Parte | Alcance |
| --- | --- |
| A · Resaltado de fila | `useHighlightSaved` (`lib/hooks/use-highlight-saved.ts`) y `CatalogFormSheet highlightSaved`. Unos 25 flujos de alta y edición en catálogos, roles, desviaciones, usuarios, Mantención (catálogos, talleres), izaje, licencias, entregas y TI. Varias acciones ahora devuelven `data.id`. |
| B1 · Check en vez de toast (escritorio) | 24 `toast.success` pasan al check del botón en admin, combustibles, bodega, compras, facturación, soporte y TI, donde la persona se queda en la vista. |
| B2 · Check en vez de toast (resto) | 12 botones en Prevención, pautas (`use-schedule-edit` expone `justSucceeded`) y turnos de flota. |
| C · «avanzar» / «volver» | Unas 21 listas (OT, registros, historial, notas de pedido, solicitudes, aprobaciones, compras y 11 de Prevención) entran al detalle con `navTransition("avanzar")`; «Volver a la lista» y «Volver a Compras» usan `volver`. |
| D · Listas cortas | `useListMotion` en la campana de notificaciones, las vistas guardadas, las fotos de evidencia de TI, las fotos del registro de Mantención y las cotizaciones del ítem. |
| «Sin cambios» | `unchanged?: boolean` en `ActionState` y `OperationResult`. Un `ok` sin cambios no muestra el check: informa con `toast.info`. Lo usan Correo (3 retornos) y los umbrales de combustible. |

Se descartó D2 (fundido de skeleton a contenido en Flota): hay 214 `loading.tsx`, la cabecera queda duplicada y la entrada no tiene tipo.

## Pruebas automáticas

- `npm run typecheck`: sin errores. Dos errores de la integración se corrigieron:
  - `escenarios-emergencia/actions.ts` usaba `created.id`, que no existe, así que la fila nunca se resaltaba; ahora usa `created.code`;
  - `request-list.test.tsx` necesitaba un `!`.
- `npm run lint`: sin errores.
- `npm run test:fast`: 2011 archivos y 29 704 pruebas en verde.
- Pruebas nuevas en `lib/__tests__/hooks-use-operation.test.tsx` y `lib/hooks/use-form-action.test.tsx` cubren el caso «sin cambios».

## Navegador

Build de producción standalone en 127.0.0.1:3124, base aislada `bodega_motion_e2e` con el RBAC del sistema. Se probó con Playwright, usando Chromium headless shell 1259 y WebKit 2359, en cinco combinaciones.

| Combinación | Resultado |
| --- | --- |
| Chromium · normal · 1440 | 17/17 (1 omitida) |
| Chromium · reducido · 1440 | 18/18 |
| Chromium · normal · 390 | 17/17 |
| WebKit · normal · 1440 | 17/18 (ver «Consola») |
| WebKit · reducido · 390 | 17/17 |

Qué se comprobó:

- **Resaltado (A).** Se dieron de alta dos centros de costo seguidos. La fila nueva queda con `data-highlight`, `?resaltar` se limpia de la URL y la página no se recarga: una marca puesta en `window` sobrevive a las dos altas. Este era el riesgo de combinar `router.replace` con el `revalidatePath` de la acción.
- **Check (B).** En Parámetros operativos aparece el check y el anuncio «Guardado», sin toast de éxito. En Correo, «Guardar ruta» sin cambios muestra «No hay cambios que guardar» y no muestra el check.
- **«avanzar» (C).** Se intercepta `document.startViewTransition`. Solicitudes, Compras e Inspecciones de Prevención llegan al detalle con el tipo `avanzar`.
- **Notificaciones (D).** La campana abre sin errores.
- **App del mecánico, en vivo a 390 px con toque.**
  - Login con contraseña y PIN definido.
  - Un PIN repetido equivocado pone los puntos en rojo. Con movimiento normal corre `mant-shake`; con movimiento reducido no hay animación y queda sólo el color.
  - La hoja «Historial de mantenciones» se cierra al arrastrar el asa hacia abajo, también con movimiento reducido.

## Segunda pasada: los huecos (2026-12-19)

Se probó lo que la primera pasada dejó sin probar. Hubo dos builds lado a lado: la rama (:3124) y `main` antes de la tanda 2 (`c5c62fd41`, :3125), con la misma siembra (una OT, una factura emitida y un lote EPP).

**Ya cubierto:**
- **Lista de OT.** Con una OT sembrada, entrar al detalle lleva el tipo `avanzar`.
- **Solicitudes a 390 px.** Tocar la tarjeta también lleva `avanzar`.
- **Ruido de WebKit.** Ya estaba antes de la tanda 2. En los mismos 6 saltos por URL, el build previo da 6 errores «access control checks» y la rama 7. El «ResizeObserver loop…» de WebKit sale con sólo abrir el `Select` de Radix de faena, antes de guardar nada.
- **Anchos.** Se midieron los botones con check en 18 pantallas, en las dos versiones. Ninguno se recorta, se sale de su contenedor ni desborda la página. Los «Guardar» sueltos crecen 32 px, porque reservan el ancho de «✓ Guardado», pero tienen lugar.

**Defectos encontrados y corregidos** (`eceb5820d` y `9600cd739`):

| Caso | Qué pasaba | Arreglo |
| --- | --- | --- |
| Primer vínculo de una factura (`internal-panel`) | El `<details>` se cierra al guardar el primero: el check nunca se veía y no había toast. | Vuelve a toast. «Guardar datos internos», que se queda a la vista, mantiene el check. |
| Fila EPP con filtro (`epp-import-review`) | Con «Bloqueantes», «Revisar» o «Listas», la fila sale de la lista al guardar. | Toast si la fila deja de verse; check si se queda. El botón dice «✓ Listo»: con «✓ Guardado» crecía de 58 a 90 px en la tabla densa, ahora mide 63. |
| Primera factura de una OC (`invoices-section`) | El formulario cambiaba de lugar en el árbol y se remontaba: se perdía «✓ Adjuntada». | Mismo árbol con y sin facturas: queda abierto y el check se ve. |
| Borrador de conteo físico | El toast traía el folio (CON-…) y la cantidad; el check no. | El mensaje queda en la cabecera del conteo, donde se nombra el borrador al retomarlo. |
| Agregar intervalo o sistema a una pauta | El toast decía qué revisar («copia la columna de…», «restituido con su columna», «Desmarca los que no correspondan»). | Queda escrito en un `Callout` informativo bajo el formulario. |

Los casos de la OC y de EPP los encontró una revisión de los 34 archivos con check; los otros 31 están bien. Cada arreglo tiene su prueba, que falla sin el arreglo.

**En vivo** (`verificar4.mjs`), en Chromium y WebKit a 1440 y 390 px:
- el toast del primer vínculo;
- el check de los datos internos;
- «✓ Listo» en EPP, y el toast cuando la fila sale con «Listas»;
- la OC sin facturas, sin rótulo «Detalles» propio;
- adjuntar de verdad la primera factura, con un PDF que lleva el RUT del proveedor: el botón queda a la vista con «✓ Adjuntada».

Chromium queda sin errores de consola. WebKit sólo muestra el ruido descrito arriba.

**E2E completa** (`eceb5820d`, 4 workers): 1336 pasaron y 11 fallaron. Al repetir con 1 worker sobre `9600cd739`:
- **Pasan:** conteo físico, Almacenamiento (×2) y notas de pedido (×2). Se alinearon con el check y con el texto «Llegó 1 de 1 · Queda 1 disponible», que viene de `b687a74ff`, anterior a esta tanda. También pasa module toggles.
- **Pautas:** pasa (26/26) corrida junto a la spec de equipos, de la que depende.
- **Ya fallaban antes de la tanda 2:** indicadores (tira de «Pautas y disponibilidad»), histórico (reimportación), PDF de OC (249 810 > 120 000 bytes) y repuestos-catálogo (precio en la ficha). Fallan igual sobre `c5c62fd41` con 1 worker.

**Sigue sin probar:** un teléfono real.

## Cómo repetirlo

- Ambiente: `ambiente2.sh` (worktree, `npm ci`, `e2e:setup` y build con variables ficticias).
- Script: `verificar2.mjs <chromium|webkit> <normal|reduce> <ancho>`.

Ambos quedaron en la carpeta temporal de la sesión y no se versionan.
