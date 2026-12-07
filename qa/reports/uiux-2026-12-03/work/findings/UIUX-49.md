# UIUX-49 — Blancos táctiles por debajo de 44 px en el cajón de navegación, las opciones de `Select`, el calendario y la casilla

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3013-3039._

---

#### UIUX-49 — Blancos táctiles por debajo de 44 px en el cajón de navegación, las opciones de `Select`, el calendario y la casilla

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile»), § Button (`h-11` móvil); WCAG 2.2 2.5.8 (24 px, cumple) y 2.5.5 (44 px, criterio del proyecto)

**Rutas afectadas:** cajón móvil en todas las del shell `(app)` (verificado `/admin/usuarios` 390 px); `Select` en `/solicitudes`, `/compras`, filtros de Bodega/Flota, `ExportDialog`; `DatePicker` en formularios (`/entregas`, `/combustibles/*`, `/prevencion/*`); `Checkbox` en `/aprobaciones` y selección en lote de `/admin/trabajadores`

**Archivo y líneas:**
components/layout/nav-rows.tsx:30 (`min-h-10`) y 173 (`min-h-9`); components/layout/mobile-nav.tsx:149 (`min-h-10`); components/ui/select.tsx:264 (`SelectItem py-1.5 text-sm`); components/ui/date-picker.tsx:165 y 171 (`h-7 w-7`) y 183 (`h-10 w-10`); components/ui/checkbox.tsx:26-35 y 42 (`min-h-6`, casilla `h-4 w-4`)

**Evidencia:** [ejecución] cajón a 390 px: filas «Inicio», «Catálogos», «Usuarios»… = 239×40 y 235×40 px (sin fila ≥ 44); `SelectItem` = 31 px de alto (4 opciones medidas a 390 px y a 1440 px; el primitivo no tiene variante móvil). [sólo estático] el calendario (flechas de mes 28×28, días 40×40) y la casilla (16×16 con etiqueta de 24 px; con `labelHidden`, 16×24).
```
const rowBase = "group relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium ..."   // nav-rows.tsx:30
"flex min-h-9 items-center rounded-xl px-2.5 text-sm ..."                                                 // nav-rows.tsx:173 (subítems)
```
Contra-ejemplo medido: `GroupDisclosure` ya usa `min-h-11 lg:min-h-9` (nav-rows.tsx:239) y `Button`/`Input`/`Tabs`/`Pagination` cumplen 44 px bajo `sm`; en `/solicitudes` a 390 px sólo fallan 3 controles (summary de ayuda 32 px y «Cerrar ayuda» 44×32).

**Impacto concreto:** con guantes o al sol (usuarios de faena) el menú principal —que se usa en cada pantalla— tiene filas de 36–40 px, las opciones de un `Select` miden 31 px y las flechas del calendario 28 px; los toques erran al elemento vecino.

**Corrección:** `nav-rows.tsx`/`mobile-nav.tsx`: `min-h-11 lg:min-h-10` en `rowBase`, `AreaAccordion` y subítems (`min-h-11 lg:min-h-9`); `select.tsx`: `SelectItem` con `py-2.5 sm:py-1.5` y `DropdownMenuItem` igual (`py-2.5 sm:py-2`); `date-picker.tsx`: flechas `h-11 w-11 sm:h-7 sm:w-7` y días `h-11 w-11 sm:h-10 sm:w-10` (cuidando el ancho de 7 columnas en 390 px); `checkbox.tsx`: `min-h-11 sm:min-h-6` en la etiqueta.

**Novedad:** Nuevo

**Origen:** PRI-10
