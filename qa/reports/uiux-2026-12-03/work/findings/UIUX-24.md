# UIUX-24 — Fechas ISO sin formato (`2026-11-04`) en portada, CAPA, CPHS, CGRD, buzón del trabajador y chips de período, en un producto que muestra `dd-mm-aaaa`

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1983-2016._

---

#### UIUX-24 — Fechas ISO sin formato (`2026-11-04`) en portada, CAPA, CPHS, CGRD, buzón del trabajador y chips de período, en un producto que muestra `dd-mm-aaaa`

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Date Formatting» (ALWAYS `formatDate`/`formatDateTime`); TB7 (un vencimiento o fecha con valor legal va absoluta y formateada)

· AGENTS.md «Date Formatting» (siempre `formatDate`) · TB7 · A6 (consistencia)

**Rutas afectadas:** /prevencion, /prevencion/capa, /prevencion/cphs, /prevencion/cgrd, /prevencion/incidentes (buzón), /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]

Además (ADQ-13): `/solicitudes`, `/aprobaciones`, `/compras`, `/recepcion` (todas las que usan `ServerListFilters`)

**Archivo y líneas:**
app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:137-138,170 (`joinedOn`, `leftOn`, `measuredOn`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:119-120,223 (`enrolledOn`, `dueOn`); app/(app)/prevencion/prevention-home.tsx:75 (`· ${item.dueDate}`); capa/capa-list.tsx:237 (`{item.targetDate}`); cphs/committee-list.tsx:160-161 (`{item.constitutedOn}` / `hasta {item.mandateEndsOn}`); cgrd/cgrd-workbench.tsx:275 (`designado el {…designatedOn}`); incidentes/public-reports-panel.tsx:36 (`{report.occurredAt}`)

Además (ADQ-13): `components/ui/server-list-filters.tsx:94` (`displayValue: \`${desde || "…"} → ${hasta || "…"}\``).

**Evidencia:** [ejecución] `/prevencion` (admin): «Extintor PQS 10 kg EXT-MAS-002 · Portería de acceso · 2026-09-21», «PPA detenido … 2026-09-28», «Mandato del comité vencido … 2026-11-20» (`PV2-portada-desktop.png`). [ejecución] `/prevencion/higiene/grupos/expgr-3-…`: columnas «Incorporado» 2025-11-03, «Fecha» de mediciones 2026-10-14 y el texto «La medición del 2026-10-14 superó el límite permisible»; `/prevencion/higiene/programas/survpr-z1D-…`: «Matriculado 2025-11-20 · Vence 2026-11-20» (`PV2-higiene-grupo-desktop.png`). El resto [código]: los campos llegan como `YYYY-MM-DD` del servicio.

Evidencia adicional (ADQ-13): [ejecución] Captura `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`: chip «Período: 2026-11-04 → 2026-12-03» sobre una tabla cuyas fechas son «09-11-2026». También `seguimiento` (`app/(app)/seguimiento/_components/consolidated-filters.tsx:145,148`, chips «Desde/Hasta» con el valor crudo).

**Impacto concreto:** el tono de cada fila de «Atención requerida» sólo se comunica por el color del caret (prevention-home.tsx:77), sin texto de vencido/próximo. La fecha de vencimiento de un mandato, de una CAPA o de un extintor sale en formato técnico distinto al del resto de la app (`21-09-2026`), y en la portada no hay manera de distinguir lo vencido de lo próximo.

También (ADQ-13): el mismo día aparece con dos formatos en una pantalla; al llegar desde un enlace de tablero (que siempre trae período) es lo primero que se lee.

**Corrección:** `formatDate(item.dueDate)` en todos; en «Atención requerida» añadir la distinción vencido/por vencer (`Badge` o texto «Venció el 21-09-2026») usando `todayInChile()`.

Variante (ADQ-13): `formatDate(desde)`/`formatDate(hasta)` en el primitivo (acepta fechas planas) y en el chip de Seguimiento.

**Novedad:** Nuevo

**Origen:** PV2-09, ADQ-13
