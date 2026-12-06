# Implementación de AUDITORIA_UI_UX_2026-12-03 — cierre

Actualizado: 2026-12-06. Rama `main`, árbol de trabajo **sin commitear**.

## Resultado

**260 de 260 hallazgos con código o verificación**: 14/14 High, 122/122 Medium,
120/120 Low, 4/4 Informational.

| Severidad | Cobertura |
|---|---|
| High | 14 / 14 |
| Medium | 122 / 122 |
| Low | 120 / 120 |
| Informational | 4 / 4 |
| **Total** | **260 / 260** |

«Cubierto» significa que el archivo del hallazgo fue modificado o que el defecto se verificó a mano
sobre código vivo. **No significa que todos estén cerrados sin reservas**: al final está la lista de
los que quedaron PARCIAL o REQUIERE DECISIÓN con su razón concreta.

## Verificación ejecutada

| Puerta | Resultado |
|---|---|
| `npm run typecheck` | **0 errores** |
| `npm run lint` | **0 errores** (solo warnings preexistentes y de barrido) |
| Suite no-PGlite | **25.6xx tests en verde**; 2 fallos ambientales |
| Tests PGlite puntuales | `fleet-shifts`, `substitutions`, borrador de solicitudes: verde |

Los **2 fallos** son `lib/reports/pdtp-re36-workbook.test.ts` y no dependen de estos cambios:
requieren `openpyxl`, ausente en este entorno (`ModuleNotFoundError: No module named 'openpyxl'`).
Fallan igual sobre un árbol prístino.

## Cómo se trabajó

Subagentes en paralelo con **propiedad de archivos disjunta** por tanda
(`qa/reports/uiux-2026-12-03/work/CONTRATO.md`), agrupados por área de la auditoría. Trece tandas.
Las que se cortaron por límite de turno o por permiso denegado dejaron trabajo parcial y otro
agente (o yo) lo completó; el estado por hallazgo está en los reportes de cada agente y en
`remaining.json` / `final-coverage.json`.

Seguimiento en `qa/reports/uiux-2026-12-03/work/`: `manifest.json` (hallazgo → archivos),
`paths.json`, `batches.json`, `coverage.json`, `final-coverage.json`.

## Correcciones de raíz (capa compartida)

No son «el hallazgo X» sino el primitivo que lo causaba en N pantallas:

- **`lib/hooks/use-form-action.ts`** — `useFormAction` / `runFormAction`: atrapa el rechazo de la
  acción y conserva lo tecleado. Migrados **más de 90 formularios** (`useActionState` crudo bajó de
  105 archivos a los que arrancan en `null`). Resuelve UIUX-01 y UIUX-02.
- **`lib/validation/action-values.ts`** — `withKeptValues` / `keptValues` para campos de texto.
- **`app/globals.css`** — alias de los 12 tokens inexistentes (UIUX-03). La guarda
  `design-tokens-defined.test.ts` que citaba esta línea **no existe**: nada impide hoy
  reintroducir un token sin declarar (ver «Revisión del 2026-12-06»).
- **`components/ui/row-actions.tsx`** — el primitivo `RowActions` que no existía; adoptado en
  Prevención, Combustibles, Facturación y Administración (UIUX-15).
- **`components/layout/mobile-drawer.tsx`** — cajón móvil como diálogo Radix real: `role`,
  `aria-modal`, trampa de foco, Esc y retorno de foco (UIUX-05).
- **`components/ui/switch.tsx`** — `role="switch"`, `aria-checked`, anillo de foco y área táctil de
  44 px (UIUX-96).
- **`components/ui/checkbox.tsx`** — alto **y ancho** de 44 px cuando el rótulo es `sr-only`
  (UIUX-22).
- **`components/ui/select.tsx`** — buscador interno solo con ≥8 opciones (UIUX-46); opciones de
  44 px (UIUX-49).
- **`components/ui/confirm-dialog.tsx`** — motivo con `Field`+`Textarea` y bloqueo de cierre con la
  acción en curso (UIUX-47).
- **`components/ui/data-table.tsx`** — orden por `accessor`/`sortValue` con `aria-sort` veraz
  (UIUX-18); región enfocable solo si desborda (UIUX-144).
- **`components/ui/table.tsx`** — `TableRegion` mide el desborde antes de ser parada de Tab.
- **`components/ui/chart.tsx`** — `role="img"` apaga la capa de accesibilidad del SVG interno
  (UIUX-55).
- **`components/ui/summary-bar-tone.ts`** — lectura es-CL de cifras formateadas (UIUX-154).
- **`lib/chart-palette.ts`** — separación bajo daltonismo medida y par de estados (UIUX-155).
- **`lib/security/csp.ts` + `proxy.ts` + `next.config.ts`** — `frame-ancestors`/`X-Frame-Options`
  por ruta: **solo** el endpoint de archivos documentales se puede incrustar (UIUX-64).
- **`eslint.config.mjs`** — `local/no-utc-today-variable` (cierra el hueco de «hoy» en UTC sobre
  variable, UIUX-30/259) y `local/ui-type-scale-measure` (medidas arbitrarias, en `warn` porque
  detecta 25 usos preexistentes ajenos).

## Autorización (lo de mayor riesgo)

| ID | Corrección | Verificación |
|---|---|---|
| UIUX-04 | Techo de `admin:users`: quien no tiene `admin:manage_admins` solo concede lo que posee; no puede editar su propia ficha. | tests de `grant-ceiling` |
| UIUX-38 | `setIdleTarget` exige alcance global (la meta rige para todas las faenas; `admin_contrato` es rol de faena). | test PGlite |
| UIUX-41 | `bodega_valorizacion`/`bodega_rotacion` exigen `warehouse:view_stock` **y** `warehouse:export`. | `export-permissions.test.ts` |
| UIUX-42 | `persistDraft` deja de ser Server Action exportada: el núcleo vive en `draft-core.ts` sin `"use server"`. | test de borrador |
| UIUX-43 | Eliminadas las acciones exportadas sin comprobación; helpers puros movidos fuera de los módulos `"use server"`. | typecheck + tests |
| UIUX-06 | `recordAudit` en crear, extender, revocar y vencer suplencias, dentro de la transacción. | 4 tests PGlite + control negativo |

## Lo que quedó parcial o requiere decisión

Esto es lo que un commit no debe dar por cerrado:

- **UIUX-230** (fallas Cat en inglés): la tarjeta muestra el código y deja la descripción inglesa en
  `title`. **Falta el diccionario español**: no existe en el repo y traducir J1939 a mano tiene
  consecuencia operativa (se elige repuesto por la descripción). Requiere dueño y fuente oficial.
- **UIUX-121** (aplicabilidad PDTP): corregido en la tabla; el resto del hallazgo incluía una
  tarjeta clicable en `components/mantencion/` que otro agente no pudo tocar.
- **UIUX-170** (137 superficies tipo tarjeta): migradas ~22; quedan ~115 instancias. Es un barrido
  mecánico, no un defecto funcional; el `.md` citaba unas por `archivo:línea`.
- **UIUX-259**: la regla de medidas arbitrarias entró en `warn` para no poner el lint en rojo por
  25 usos ajenos; subirla a `error` cuando se limpien.
- **UIUX-161** (información solo en `title`): el caso de la tira de resumen quedó visible; los
  tooltips de Radix que no abren con toque dependen del primitivo.
- **UIUX-126** (CAPA): el estado vacío ya avisa que el buscador recorre solo la página; el filtrado
  en servidor exige tocar `lib/services/prevention-capa.ts`, con cambio exacto reportado.
- **UIUX-240 / 244**: corregido el defecto; falta avisar en pantalla que una ronda MIPER enviada es
  ilegible (`snapshotReadable` ya viaja en el dato; el aviso debe insertarlo el dueño de MIPER).
- **UIUX-239**: quitadas las repeticiones; agrupar por actividad/semana exige cambiar la consulta
  del servidor y es decisión de producto.
- **UIUX-164 / 178 / 135 / 131** y otros: varios agentes reportaron `PARCIAL` por tocar archivos
  fuera de su árbol; el cambio exacto quedó anotado en cada reporte.

## Lo que NO está hecho (y no es un hallazgo)

1. **Nada está commiteado.** ~600 archivos modificados. Orden natural de revisión: capa compartida
   (`lib/hooks`, `lib/validation`, `components/ui`, `components/layout`, `globals.css`,
   `eslint.config.mjs`, seguridad), después módulos.
2. **Sin verificación en navegador.** Todo lo verificado es estático: typecheck, lint y tests. El
   contrato del repo pide Playwright para cambios visibles. Para hacerlo:
   `npm run screenshots -- <módulo>` con `CAPTURE_DATABASE_URL` desechable y
   `CAPTURE_ALLOW_DESTRUCTIVE_RESET=true`.
3. **La suite PGlite completa** no se corrió de una vez (336 archivos); sí los archivos puntuales
   afectados.

## Riesgos declarados

- En **Recepción/Entrega** el reintento no es idempotente en servidor: la corrección conserva el
  borrador y avisa, pero no evita un duplicado si el primer envío llegó.
- **UIUX-243** rotula la ventana de cada cifra en vez de unificar el período: unificar cambiaría el
  «Total PPA» que usan las pestañas del flujo.
- **UIUX-241**: «Responsable» sigue siendo texto libre; convertirlo en selector exige un catálogo
  por cargo/faena que el panel no recibe.
- Varios «archivo tocado» provienen de agentes que reportaron `PARCIAL`; el detalle por hallazgo
  está en sus reportes y en `final-coverage.json`.

## Revisión del 2026-12-06

Revisión en cuatro ejes antes de integrar: autorización, capa compartida, negocio y pantallas
migradas. Encontró cuatro defectos que este cambio introducía. Quedaron corregidos, cada uno con
una prueba que falla sin la corrección.

| Defecto | Corrección | Prueba |
|---|---|---|
| `useFormAction` atrapaba el `redirect()` de la acción: un guardado exitoso (recepción, guías, emitir OC, nueva carga, duplicar solicitud, nueva pauta) mostraba «No se pudo completar la acción» y mandaba un evento falso a Sentry; en recepción el reintento duplica stock | `unstable_rethrow` al inicio del `catch` | `lib/hooks/use-form-action.test.tsx` |
| Pagos de combustible redondeados a pesos: un estado de cuenta con centavos quedaba impagable | monto al centavo en `addPaymentSchema` y en el saldo del servidor; el campo pide pesos enteros salvo que el saldo traiga centavos | `lib/combustibles/add-payment-schema.test.ts`, `statement-detail.test.tsx` |
| MIPER abría una ronda con foto ilegible mostrando la matriz viva, y aprobarla sellaba la foto ilegible como versión | las dos aprobaciones rechazan una ronda sin foto legible; el panel de revisión lo avisa | `lib/__tests__/miper-workflow.test.ts` (PGlite) |
| «Más filtros» de Seguimiento: el «Listo» de `FilterToolbar` cerraba la hoja descartando el borrador | `FilterToolbar` acepta `overflowFilters` como función con `close` y `overflowFooter={false}`; «Ver resultados» aplica y cierra | `seguimiento/_components/consolidated-filters.test.tsx` |

**Sigue abierto (no bloquea, pero no está cerrado):**

- **UIUX-04 por suplencias:** `createTemporarySubstituteUser` copia los roles del usuario original
  sin el techo de concesión ni el alcance de faena. Quien tiene `admin:users` sin
  `admin:manage_admins` puede crear un suplente de un usuario con roles que no posee. El hueco ya
  existía; el techo de roles de faena solo controla los permisos de gobierno (decisión pendiente).
- **Mejora progresiva:** `useFormAction` entrega a `useActionState` una función de cliente, así que
  esos `<form>` no se envían sin JS ni antes de hidratar. Contradice la regla de `AGENTS.md`;
  hay que corregirlo o aceptarlo.
- **Patentes fuera de alcance:** `invoice-import-catalogs.ts` manda al cliente las patentes de todas
  las faenas (`anyVehiclePlates`).
- **Hojas con `keep`** (`asset-form-sheet` y probablemente otras): al reabrirlas muestran los valores
  rechazados en lugar de los del registro.
- **`voidPaymentAction`** (anular pago) no tiene prueba de servidor.
- **Escrituras sin protección suficiente:** la resolución de rechazos Copec en lote no es atómica, y
  en respaldos y en renombrar un punto TAE la auditoría va fuera de la transacción.
- **Cambios globales sin mirar en pantalla:** los botones `icon-mobile` miden 44 px también en
  escritorio, y `DataTable` decide si una columna se ordena mirando solo la primera fila.
- **Restos de los codemods** sin efecto en ejecución: claves partidas en dos líneas, imports sin
  espacios y comentarios con sangría rota.
- **Sin verificación en navegador**, igual que antes de esta revisión.
