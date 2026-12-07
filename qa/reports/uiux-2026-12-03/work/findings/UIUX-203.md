# UIUX-203 — Filtros con `Select` crudo en `/flota`: antes de hidratar son cuadrados vacíos con una flecha, y después se apilan con anchos desiguales (el `w-full` del trigger no se aplica)

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6817-6838._

---

#### UIUX-203 — Filtros con `Select` crudo en `/flota`: antes de hidratar son cuadrados vacíos con una flecha, y después se apilan con anchos desiguales (el `w-full` del trigger no se aplica)

**Severidad:** Low

**Regla incumplida:** A2 / UI Audit Checklist «discoverability of active filters»; `components/AGENTS.md` (arreglar en el primitivo)

**Rutas afectadas:** `/flota` (verificado); mismo patrón sin verificar en `/flota/conductores`, `/ti/bajas`, `/ti/mantenciones`, `/ti/garantias`, `/ti/asignaciones`, `/ti/accesos`, `/ti/activos` y `/bodega?vista=kardex` (hijos directos de `FilterToolbar`)

**Archivo y líneas:**
`components/ui/filter-toolbar.tsx:79` (`[&>button]:w-auto [&>button]:max-w-full`); `components/ui/select.tsx:109-116` (trigger `w-full` con el texto en un `span` que sólo se llena al montar); `app/(app)/flota/fleet-filters.tsx:123,136,150,163,176` (`className="w-full text-xs sm:w-56"`)

**Evidencia:** [ejecución] (1) `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png` (jefe de mantención, 390 px, captura a los 2,5 s del `DOMContentLoaded`, con el servidor de desarrollo cargado) y `OPE-kardex-desktop.png` (1440 px, `/bodega?vista=kardex`): los selects son cuadrados de ~52×44 px con sólo el chevrón, sin «Todas las faenas»; (2) ya hidratada (`OPE-flota-filtros-mobile.png`, sonda propia): los cinco triggers miden 136, 144, 172, 178 y 163 px —no ancho completo— y quedan en tres filas desiguales (2+2+1) bajo el buscador; en escritorio también miden 137–184 px, no los 224/192 px de `sm:w-56`/`sm:w-48`.

**Impacto concreto:** con la señal débil de una faena (JS tardío) el supervisor ve cinco botones mudos y sin valor visible durante varios segundos; ya cargado, el `w-full` y el `sm:w-56` de cada trigger son inertes (los pisa la barra), lo que explica los anchos irregulares.

**Corrección:** en el primitivo, que `SelectValue` pinte el rótulo de la opción elegida en el servidor (pasar `label` o renderizar `<SelectItemText>` del valor actual) para que el HTML inicial ya diga «Todas las faenas»; y que `FilterToolbar` use una grilla `grid-cols-2 sm:flex` en móvil en vez de `[&>button]:w-auto`. Quitar de `FleetFilters` las clases de ancho que no se aplican.

**Novedad:** Nuevo

**Origen:** OPE-23
