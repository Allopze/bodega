# UIUX-82 — Seguimiento: el botón «Más filtros» no lleva contador, los controles miden 36 px en móvil y la hoja de filtros es una copia del patrón de `FilterToolbar`

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3828-3849._

---

#### UIUX-82 — Seguimiento: el botón «Más filtros» no lleva contador, los controles miden 36 px en móvil y la hoja de filtros es una copia del patrón de `FilterToolbar`

**Severidad:** Medium

**Regla incumplida:** A2 («Más filtros» **con contador de activos») · components/AGENTS.md («Reuse Before Creating») · DESIGN.md Accesibilidad (44 px en móvil)

**Rutas afectadas:** `/seguimiento` (pestaña Solicitudes)

**Archivo y líneas:**
`app/(app)/seguimiento/_components/consolidated-filters.tsx:244-254` (`<Button …>Más filtros</Button>` sin `activeCount`), `:208-217,228,249` (`h-9`, `w-56`, `w-48` fijos, sin `h-11 sm:h-8` como el resto), `app/(app)/seguimiento/_components/consolidated-filters-advanced.tsx:55-56` (Sheet propio); el primitivo ya trae el patrón: `components/ui/filter-toolbar.tsx:86-98` (`overflowFilters` + `activeCount` + `aria-label` «Más filtros (N activos)», lo usan `/facturacion/facturas` y otras).

**Evidencia:** [sólo estático] Con categoría, proveedor, solicitante, fechas y «sólo pendientes» dentro de la hoja, el botón sigue diciendo «Más filtros»; el único aviso son los chips bajo la barra (que también viven en una barra de 4 controles + exportar). Los `Select` de faena y estado tienen ancho fijo (`w-56`, `w-48` = 416 px sumados) y 36 px de alto: en 390 px envuelven y quedan bajo el objetivo táctil del sistema.

**Impacto concreto:** quien vuelve a la pantalla con 3 filtros ocultos tras «Más filtros» no sabe que está viendo un subconjunto salvo que lea los chips; los controles de la barra son más bajos que los del resto de las listas de Adquisiciones.

**Corrección:** reemplazar la barra por `FilterToolbar` con `overflowFilters={<ConsolidatedFiltersAdvanced …/>}` y `activeCount` (como `invoice-filters.tsx`), con `h-11 sm:h-8` en los controles.

**Novedad:** Nuevo

**Origen:** ADQ-23
