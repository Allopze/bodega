## 3. Plan de corrección

Orden de ataque: **(0)** autorización e integridad de datos, porque la prioridad de reglas de AGENTS.md las pone primero y no tienen que esperar al rediseño; **(1)** la capa compartida, porque cada arreglo ahí cierra decenas de rutas y evita que el mismo defecto reaparezca; **(2)** las interfaces de faena y los errores de lógica visibles, que son lo que más daña a quien opera; **(3)** el resto por área, al tocar cada pantalla. Cada paso indica su capa (`components/ui`, `components/layout`, `lib/`, `eslint.config.mjs`, o la pantalla). Los IDs entre paréntesis son hallazgos de la sección 2.

### 3.0 Antes de tocar la UI: autorización e integridad (servidor + pruebas PGlite)

1. **Techo de permisos en Usuarios** — {{AUT-01}} (quien tiene `admin:users` no puede darse roles ni permisos que no posee; rechazar la edición de la propia ficha) y {{AUT-03}} (mismo predicado de «usuario protegido» en la página y en las tres acciones). Capa: `app/(app)/admin/usuarios/actions.helpers.ts`, `lib/auth/admin-user-scope.ts`; la página sólo refleja.
2. **Rastro de auditoría** — {{ADM-01}} (suplencias: crear, extender y revocar con `recordAudit`) y {{AUT-08}} (punto de carga TAE, campañas de Prevención). Capa: `lib/services/*`, dentro de la transacción.
3. **Permisos de exportación** — {{AUT-04}} (el menú de Reportes se deriva del mismo mapa `TYPE_PERMISSIONS` que el servidor) y {{AUT-05}} (`warehouse:export` exigido también por la puerta genérica).
4. **Acciones exportadas** — {{AUT-06}} y {{AUT-07}} (sacar `persistDraft` de un archivo `"use server"`, borrar las acciones sin llamadores) y {{AUT-02}} (la meta de ralentí necesita alcance global o un permiso propio).
5. **Cabeceras de la vista previa de documentos** — {{PRC-05}}: `frame-ancestors 'self'` y `X-Frame-Options: SAMEORIGIN` sólo para `/api/prevencion/documentacion/:id`, con prueba de cabeceras; hoy ninguna previsualización se pinta. Es configuración de seguridad (`proxy.ts`, `next.config.ts`), por eso va antes de la UI.

### 3.1 Capa compartida, en este orden

**A. Guardas que impiden la reincidencia (horas, no días).**
- {{SCN-08}}: un test que falle si una `var(--color-*)` o `--shadow-*` usada no está definida, y corregir los 12 tokens. Es el defecto con más rutas por unidad de esfuerzo.
- {{SCN-03}}, {{SCN-01}} y {{SCN-05}}: ampliar `eslint.config.mjs` (fecha UTC en variable, `type="datetime-local|date|time"` fuera de `components/ui/date-*`, `text-[13px]`-style fuera de la escala, `function Field` fuera de `components/ui/field.tsx`, `bg-*-tint` + `text-*-ink` en `span`).
- {{SCN-09}}, {{SCN-11}}: extender `ui-primitives-no-literal-colors.test.ts` a `text-warning|signal|accent` sin `-ink` y a los literales de `lib/prevention/file-icon.ts`.
- {{PRI-06}}: que la advertencia de `DataTable` por columna ordenable sin campo sea un error de prueba.

**B. Formularios y diálogos (`components/ui/`, `lib/hooks/`).** Es la causa de la mayor pérdida de trabajo del usuario en faena.
- {{OPE-01}} y {{OPE-02}}: un único envoltorio de `<form action>` que (a) atrape el rechazo de red y lo muestre en el formulario, y (b) conserve los valores de los campos no controlados tras un rechazo del servidor (reponer `defaultValue` desde el estado devuelto). Migrar los ~45 formularios listados.
- {{PRI-13}}: guarda de «cambios sin guardar» en `Dialog`/`Sheet` (opt-out explícito para los que no tienen entradas). Cierra los casos de Mantención, CPHS, TI y Administración.
- {{PV2-08}}, {{ADQ-17}} y {{PRI-05}}: el error de operación en un componente de formulario con `role="alert"`; un solo `Field`; el textarea de `ConfirmDialog` con el borde de `Input`.
- {{PRI-15}}: errores persistentes (hasta cerrarse) en vez de toasts de 5 s para operaciones de faena y de pago.

**C. Shell y navegación (`components/layout/`).**
- {{PRI-03}}: un buscador de página en el teléfono (el filtro de la TopBar hoy es `hidden sm:flex`).
- {{PRI-02}}: cajón de navegación como diálogo modal (`role`, foco dentro, Esc, `inert` detrás). {{PRI-14}}: paleta de comandos con `combobox`/`listbox`.
- {{PRI-16}}: una sola fuente de verdad para «qué ruta tiene qué buscador» (`ROUTES_WITH_OWN_SEARCH` + patrones + `FORM_ROUTE` derivados de un mapa por ruta) y un test que lo cruce con las páginas. Cierra los buscadores inertes, los dobles y los ausentes de Administración, Prevención, PDTP, Permisos, Combustibles y Flota.
- {{PRI-25}}, {{PRI-26}}, {{PRI-17}}: alturas, doble «×» y atajos.
- {{PRC-02}}: extraer a un hook compartido el `scrollIntoView` de `components/ui/tabs.tsx:21-26` y usarlo en `AjustesNav` (y en `SectionNav` por prevención); ocultar la pista en móvil.

**D. Listas y tablas (`components/ui/data-table*`, `components/ui/row-actions.tsx` nuevo).**
- {{PRI-07}}: crear `RowActions` (menú «⋯», `aria-label="Acciones de <identidad>"`, «Eliminar» al final con `ConfirmDialog`) y migrar los ≥ 17 listados; con él se cierran {{SCN-24}} (acciones destructivas sin confirmación), {{ADM-10}} y buena parte de TB4. `CatalogRowActions` pasa a envolver el mismo menú. Corregir `DESIGN.md`/`AGENTS.md` donde citan `RowActions` y `ErrorState` que no existían ({{PRI-23}}).
- {{SCN-17}}: reemplazar las tablas montadas a mano por `TableRoot`/`DataTable` + `renderMobileCard` (TB6), empezando por Prevención y Combustibles, que se usan en faena. {{OPE-24}}: tarjeta móvil = identidad + señal + dos datos.
- {{SCN-36}}: sacar las columnas constantes de los contratos compartidos (`catalog-contract.ts`) y marcar sólo la fila anómala.
- {{CMB2-05}}: `VehicleIdentity` en todas las celdas de equipo.
- {{PRI-01}}, {{PRI-09}}, {{PRI-27}}: «Columnas» operable con teclado y sin efecto vacío en móvil.
- {{PRC-03}}: una prueba que falle cuando un `<Table>` no descienda de `TableRoot`/`DataTable` (el estado de cuenta de combustible desborda la página 29 px por eso). {{PRC-04}}: `SectionCard` con `break-words [overflow-wrap:anywhere]` en la descripción (hoy un nombre de archivo largo desborda 55 px).

**E. Controles y blancos táctiles (`components/ui/`, `app/globals.css`).**
- {{PRC-07}}: un primitivo `Disclosure` (`min-h-11`, marcador propio, foco) y una regla ESLint contra `<summary` suelto; hoy hay 103 hechos a mano y 25 rutas móviles con el cabezal bajo 44 px.
- {{CMB2-25}} (`Checkbox`), {{CMB1-22}} (`Switch`: 36×20 px y sin foco), {{PRI-10}} (opciones de `Select`, calendario, cajón), {{PRI-11}} (`@media (pointer: coarse)` en lugar de `sm:` para los tamaños), {{PRI-04}}, {{PRI-08}}, {{PRI-18}}, {{PRI-12}}.

**F. Estados (`components/ui/empty-state.tsx`, rutas).**
- {{SCN-21}} (estados vacíos a mano con CTA real), {{SCN-32}} (`loading.tsx` de Facturación y Bodega), {{PRI-24}}, {{PRI-19}}, {{PRI-22}}, {{PRI-20}}.

**G. Gráficos y tableros (`components/charts`, `components/dashboard`, `components/ui/summary-bar*`).**
- {{GRF-01}}: sacar el `role="application"` con `tabindex` de recharts (`accessibilityLayer={false}` en el envoltorio de gráficos, ya hecho en 6 archivos) y extender `chart-guard.test.ts` para que lo detecte.
- {{GRF-02}} y {{GRF-03}}: `ChartErrorBoundary` que reporte a Sentry (`reportBoundaryError`), ofrezca reintento y no prometa una tabla inexistente; `ChartFrame` con prop `data` para que todo gráfico del tablero tenga «Ver datos».
- {{GRF-04}} y {{GRF-05}}: que `layoutPresentSlots` use la misma condición que el `return null` de cada gráfico (una sola función por gráfico), y que los mensuales marquen el mes en curso y distingan «sin dato» de 0 (relacionado con {{ADQ-21}}).
- {{GRF-06}}: `SummaryBar` no debe deducir el tono del texto con `parseFloat` (un monto con `$` sale como cero): pasar el número y formatear dentro.
- {{GRF-07}}, {{GRF-08}}, {{GRF-10}}: contraste de relleno de series `signal`/`warning` y de `DebtAgingChart`, y medirlos en `design-tokens-contrast.test.ts`.
- {{GRF-13}}: `lazyChart` para toda pantalla con gráficos, no sólo los tableros.

### 3.2 Por área, lo que más daña primero

1. **Interfaces de faena y mala conectividad.** {{CMB1-01}} (TAE sin tiempo límite de red), {{PV2-01}} (`/reportar-incidente` bloqueado sin red), {{PV2-02}} (PPA con la respuesta elegida ilegible), {{PV2-03}}, {{PV2-04}}, {{CMB1-02}} (carga pendiente sin reintento), {{CMB1-17}} (conductor «Verificado» heredado de la carga anterior), {{MAN-02}} (la app del mecánico dice «necesitas señal» cuando sólo hay lentitud), {{PV2-18}} y {{PV2-29}}, {{SCN-25}} (descartar datos sin enviar), {{OPE-04}}, {{OPE-21}}, {{OPE-30}}.
2. **Cifras y estados que dicen algo falso.** {{ADQ-01}} (enlaces «OC emitidas» a una bandeja que no las lista), {{ADM-16}} (resueltos «vencidos»), {{ADQ-21}} (mes en curso como caída a 0), {{PV1-02}} (PDTP sin salida con programa en borrador), {{PV1-15}}, {{PV1-19}}, {{ADM-38}} (folio GDI «Año 0»), {{CMB2-13}} (registrar pago sin decir el efecto), {{CMB2-01}}, {{ADQ-15}} (contraseña con espacios).
3. **Administración y Adquisiciones/Facturación**, 4. **Bodega, TI, Flota**, 5. **Combustibles**, 6. **Mantención**, 7. **Prevención**: ver 3.3 para lo que queda por módulo; el orden dentro de cada uno es el de severidad.
