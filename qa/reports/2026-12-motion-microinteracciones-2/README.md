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

## Huecos y ruido

- **OT de Mantención (C).** La base de prueba no tiene OT, así que la lista quedó sin probar en el navegador. El código usa el mismo `navTransition("avanzar")` que las listas probadas.
- **Solicitudes a 390 px.** Las tarjetas navegan con `router.push(href, { transitionTypes })` y no con un enlace, así que el script no las encuentra. Está cubierto por el código y por la prueba de escritorio.
- **Consola en WebKit.** Hay errores «… due to access control checks» de prefetch `?_rsc=`. Aparecen sólo cuando el script salta de página con `page.goto` mientras quedan prefetch de enlaces en vuelo: WebKit los cancela y los reporta así. Nunca aparecen al navegar haciendo clic, y no salen en Chromium. No se atribuyen a esta tanda, aunque no se comparó contra un build de `main`.
- **Sin E2E nueva.** No se corrió la E2E completa.
- **Anchos y tamaños sin revisar uno a uno.** No se revisó cada botón con un `doneLabel` largo, el `size="sm"` de `epp-import-review` ni el spinner de `internal-panel`.
- **Sin teléfono real.** No se probó en un teléfono.

## Cómo repetirlo

- Ambiente: `ambiente2.sh` (worktree, `npm ci`, `e2e:setup` y build con variables ficticias).
- Script: `verificar2.mjs <chromium|webkit> <normal|reduce> <ancho>`.

Ambos quedaron en la carpeta temporal de la sesión y no se versionan.
