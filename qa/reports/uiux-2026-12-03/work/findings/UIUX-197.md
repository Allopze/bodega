# UIUX-197 — `/flota`: tres avisos apilados antes del filtro, filtro «Vencimiento» duplicado por los avisos, «Responsable» vacío y «Buscar» con rótulo encima

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6679-6700._

---

#### UIUX-197 — `/flota`: tres avisos apilados antes del filtro, filtro «Vencimiento» duplicado por los avisos, «Responsable» vacío y «Buscar» con rótulo encima

**Severidad:** Low

**Regla incumplida:** A5 (una dimensión = una representación), A2 / DESIGN.md «Reglas de densidad» (controles de la barra sin eyebrow encima; no ofrecer filtros vacíos), test de los 5 segundos

**Rutas afectadas:** `/flota`

**Archivo y líneas:**
`app/(app)/flota/page.tsx:138-164` (SummaryBar + `CoverageNotice` + dos `Callout`); `app/(app)/flota/fleet-filters.tsx:58-66` (`<Field label="Buscar">` con el rótulo visible sobre el input; los otros cinco controles no lo llevan), `:146-157` («Responsable»), `:172-181` («Ubicación» como select de una sola opción útil)

**Evidencia:** [ejecución] captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la primera fila de la tabla empieza a y≈485 de 900 px (KPI 3 celdas + aviso de cobertura + callout rojo «22 vehículos con documentos vencidos» + callout ámbar «12 por vencer» + filtros); «Buscar» aparece como etiqueta suelta y desalinea el input respecto de los cinco selects. [BD] `fuel_vehicles.responsible_user_id` es nulo en 161/161 equipos: el select «Responsable» sólo ofrece «Todos los responsables». Las tres cifras de `SummaryBar` no son enlaces (A1: cada cifra accionable).

**Impacto concreto:** lo primero que se ve es una pared de avisos; los callouts son un segundo control del mismo filtro «Vencimiento» (A5), y un select vacío invita a probar algo que no existe.

**Corrección:** fundir los dos callouts en una sola línea de `SummaryBar` con enlaces («22 vencidos · 12 por vencer»), mover «Ubicación» a «Más filtros (N)», ocultar «Responsable» cuando no hay opciones (como ya se hace con la columna) y quitar el rótulo visible de «Buscar» (usar `aria-label`, como el resto de la barra).

**Novedad:** Nuevo

**Origen:** OPE-12
