# UIUX-100 — Cuadratura › Sellos: vistas vacías sin acción, «Exportar Excel» activo sin filas y cifras de alerta sin destino

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4248-4269._

---

#### UIUX-100 — Cuadratura › Sellos: vistas vacías sin acción, «Exportar Excel» activo sin filas y cifras de alerta sin destino

**Severidad:** Medium

**Regla incumplida:** A4 (estado vacío = significado + qué hacer + CTA real), A1/TB3 (una cifra de alerta es accionable: lleva a su subconjunto), consistencia de `ExportButton` (litros y rendimiento sólo exportan con datos)

**Rutas afectadas:** `/combustibles/cuadratura/sellos` (Por supervisor, Historial de sellos, Detalle por equipo)

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:33-41` (acción sólo si hay `clearHref`); `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:56-63` (ídem); `app/(app)/combustibles/cuadratura/sellos/page.tsx:175` (`SealsExportButton` siempre que `canExport`); `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:15-18`, `:90-96` (`Alert` = número rojo sin enlace)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-desktop.png` (diciembre): «No hay cargas en terreno con estos filtros / Prueba con otro período, quita el equipo elegido o revisa la faena.» sin botón, y «Exportar Excel» habilitado en la cabecera. `getSealHistory` vacío ídem (`clearHref ? … : undefined`). En «Por supervisor», las columnas «Sin sello retirado», «Sin sello nuevo» y «Cadena rota» son cifras en rojo (`Alert`) que no enlazan a las cargas afectadas aunque `cargasHref` ya se calcula en la página (sólo se usa en el vacío).

**Impacto concreto:** el supervisor que ve «12 cargas sin sello» no tiene un clic para verlas; con el periodo recién iniciado la vista queda sin salida; se baja un Excel vacío.

**Corrección:** en el vacío por periodo, CTA «Ver el período anterior» (`period.prev`, como hace `StorageLevelTrend`); `Alert` enlaza a `Cargas?sello=faltante&supervisor=…` (o `evidencia=faltante`) con `scroll={false}`; `SealsExportButton` sólo con filas (como `litros/page.tsx:192`).

**Novedad:** Nuevo

**Origen:** CMB2-16
