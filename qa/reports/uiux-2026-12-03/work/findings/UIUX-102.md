# UIUX-102 — «En seguimiento»: el filtro por regla (`?regla=`) sólo se alcanza desde un `<details>` cerrado bajo la lista de hasta 50 grupos

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4294-4315._

---

#### UIUX-102 — «En seguimiento»: el filtro por regla (`?regla=`) sólo se alcanza desde un `<details>` cerrado bajo la lista de hasta 50 grupos

**Severidad:** Medium

**Regla incumplida:** A2 (filtros activos descubribles; los primarios a la vista), A5 (la dimensión «regla» tiene una sola representación interactiva, y ésa debe encontrarse), DESIGN.md § Drill-down («el segmento del gráfico es el selector de ese filtro»)

**Rutas afectadas:** `/combustibles/revisar?tipo=caso` (pestaña «En seguimiento»)

**Archivo y líneas:**
`app/(app)/combustibles/revisar/page.tsx:295` (la barra sólo ofrece faena, gravedad y estado), `:317` (paginación), `:321-359` (`<details>` «Casos por semana y por regla» con el `RankedList` cuyo `href` fija `regla`; línea 356)

**Evidencia:** [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-revisar-casos-desktop.png` (octubre): sobre la lista sólo hay tres selectores («Todas las faenas», «Toda gravedad», «Cualquier estado») y 77 grupos agrupados por equipo y causa, sin selector de regla. El único control que escribe `regla=` es el ranking «Pendientes por regla» dentro de un `<details className="mt-6">` colapsado que va DESPUÉS de la lista y su paginación; en este entorno hay 330 casos abiertos agrupados por equipo y causa, paginados de a 50. El chip de la regla aparece sólo una vez puesto el filtro (`inBar` falso) y no hay `Select` de regla en `InboxFilterBar`.

**Impacto concreto:** quien quiere trabajar «todos los casos de la regla X» (la cola por causa que el rediseño de 2026-11-15 buscaba) debe adivinar que hay un bloque plegado al final de la página; con 6+ grupos por página ese bloque queda a 2-3 pantallas.

**Corrección:** poner la distribución por regla (o un `Select`/segmentado «Regla») sobre la lista, junto a Gravedad y Estado en `InboxFilterBar`, y dejar sólo la serie semanal plegada; el chip de regla ya es `removible`.

**Novedad:** Nuevo

**Origen:** CMB2-21
