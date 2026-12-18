# Animaciones y microinteracciones: verificación

Rama `feat/motion-microinteracciones`, 2026-12-18. Las reglas están en DESIGN.md § Motion: el movimiento comunica un estado o da continuidad, nunca decora.

## Qué cambió (un commit por fase)

| Fase | Commit | Qué |
|---|---|---|
| 0 | `caf1c6b5c` | La barra de navegación arranca con el clic y no al llegar la página. Marca de pendiente en el menú (`useLinkStatus`). Skeleton con un solo efecto. |
| 1 | `2e320bb18` | Reglas de DESIGN.md § Motion. `lib/motion.ts` con su test de paridad con los tokens CSS. ESLint `local/motion-imports`, y el design system con una regla propia (antes la anulaba la regla de `node:path`). |
| 2 | `8f3df3504` | App del mecánico: presión al tocar, hojas que suben y se cierran arrastrando (a mano, sin librería), PIN con color y sacudida, check dibujado en «Registro guardado», pasos con dirección, fotos con fundido. |
| 3 y 4 | `38a4e2492` | `Button done` (tras guardar, el botón muestra «✓ Guardado») y `CopyButton`; indicador deslizante en pestañas; `<details>` animado; aparición de errores y avisos; resaltado de fila con `?resaltar=`; `useListMotion` (AutoAnimate). |
| 5 | `6eba5b9c2` | `<ViewTransition>` según el tipo de navegación: `navegar`, `avanzar` o `volver`. |
| Docs | `7a2b73d56` | Tabla de piezas en DESIGN.md; Motion retirado de las reglas. |

## Puertas

- `npm run typecheck`: OK, sobre HEAD.
- `npm run lint`: OK.
- `npm run test:fast`:
  - 29.556 tests OK.
  - 1 rojo: `components/mantencion/app/__tests__/mant-app-actualizacion.test.tsx:54`. **Es previo a esta rama**: en `main` falló 1 de 15 corridas. En la rama falló 2 de 11, una diferencia que no es concluyente con tan pocas corridas.
- Tests nuevos o ampliados:
  - navigation-progress, motion, page-transition, button, copy-button, use-operation, use-form-action;
  - use-active-indicator, tabs, segmented-control, field, callout, badge;
  - highlight-param, data-table, use-list-motion;
  - hojas del mecánico (`sheet-motion`, 30 tests), pin-pad, flujo, envío, fotos.

## Navegador

**Ambiente aislado:**
- build de producción de la rama, servida con `next start` standalone en 127.0.0.1:3124;
- base `bodega_motion_e2e` (fixture E2E) en `.pg-e2e` :55432;
- usuario admin del fixture;
- seis combinaciones: Chromium headless shell 1259 y WebKit 2359, con movimiento normal y reducido, a 1440 y 390 px.

| Combinación | Resultado |
|---|---|
| Chromium · normal · 1440 | 16/16 |
| Chromium · reducido · 1440 | 16/16 |
| Chromium · normal · 390 | 14/14 |
| Chromium · reducido · 390 | 14/14 |
| WebKit · normal · 1440 | 16/16 |
| WebKit · reducido · 390 | 14/14 |

**Qué se comprobó:**
- **Menú y tipo de transición.** El enlace del menú marca el pendiente y la transición lleva el tipo `navegar`.
- **Lista, ficha y vuelta.** De la fila a la ficha, `avanzar`; por las migas de pan, `volver`.
- **Resaltado de fila.** `/flota?resaltar=<id>` marca la fila con `data-highlight` y limpia la URL sin recargar la página.
- **Botón «Guardado».** En Parámetros › TI el botón muestra «Guardado» sin cambiar su ancho, el aviso llega a la región global, no hay transición de página y a los 1,2 s vuelve a su texto.
- **Pestañas.** El indicador termina sobre la pestaña activa (diferencia < 0,002 px).
- **`<details>` en Chromium.** Con movimiento normal anima el alto (41 → 575 → 797 → … → 924 px); con movimiento reducido abre de una vez.
- **`<details>` en WebKit.** Abre sin animar, porque no soporta `::details-content`. Es lo esperado.
- **Errores.** Ninguno en la consola, en ninguna combinación.

**Capturas** en `capturas/`:
- `resaltado-fila-1440.png`: tinte en la primera fila.
- `boton-guardado.png` y `boton-vuelve.png`.
- `pestanas-1440.png`.
- `ficha-390.png`.

**App del mecánico.** El subagente la verificó con un arnés aparte, que usa los `Sheet` y `PinPad` reales con sus CSS, en Chromium 1259 y WebKit 26.5. Pasaron:
- arrastre corto, largo y rápido;
- hoja con cambios sin guardar;
- scroll del contenido;
- movimiento reducido;
- presión al tocar;
- PIN con un segundo error.

En Chromium también se probó el toque con dedo vía CDP.

## Huecos de verificación

- **App del mecánico en vivo.** No se recorrió con login, PIN, sin conexión ni service worker; sólo el arnés aislado. Tampoco hubo táctil en un iPhone o Android físico.
- **Barra de navegación.** En el ambiente local la navegación de prueba estaba precargada y la barra no alcanzó a mostrarse (`progress=0`), que es el comportamiento buscado. La aparición durante una espera real sólo está cubierta por los tests unitarios.
- **Copiar.** `CopyButton` no se probó en navegador en los 8 sitios; sólo hay tests de componente.
- **Resaltado tras una acción real.** No se probó en navegador el redirect desde cancelar una solicitud. Lo que sí se probó en navegador es el mecanismo, con `/flota?resaltar=`.
- **AutoAnimate.** No corre en jsdom. Las cuatro listas donde se aplicó no se recorrieron en navegador.
- **Firefox.** No se probó.
- **Peso del bundle.** No se midió; Motion ya no está en las dependencias.
- **Tras el build.** Los enlaces fijos del menú de escritorio (Inicio, Soporte) recibieron su `transitionTypes` después del build verificado; están cubiertos por lint y tests.
