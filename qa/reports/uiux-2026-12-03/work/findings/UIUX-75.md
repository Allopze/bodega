# UIUX-75 — `DocumentChainStrip` (expediente) tiene objetivos táctiles de 17–21 px en las fichas de solicitud, OC y recepción

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3663-3684._

---

#### UIUX-75 — `DocumentChainStrip` (expediente) tiene objetivos táctiles de 17–21 px en las fichas de solicitud, OC y recepción

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 Target Size (Mínimo, 24 px) · app/(app)/AGENTS.md TB6 / DESIGN.md Accesibilidad («targets táctiles de 44×44 en mobile»)

**Rutas afectadas:** `/solicitudes/[id]`, `/compras/[id]`, `/recepcion/[id]`, `/seguimiento?tab=documento`

**Archivo y líneas:**
`components/documents/document-chain-strip.tsx:77-79` (chip `px-1.5 py-0.5 font-mono text-2xs`), `:177-179` («Ver expediente» `text-2xs`, sin `min-h`).

**Evidencia:** [ejecución] Sonda Playwright a 390 px sobre `/compras/EzdPF1-79WLizRlb2SeED`: `REP-2026-0004` 103×21, `OC-2026-0060` 96×21, `REC-2026-0105` 103×21 y «Ver expediente» 72×17. Captura: `qa/reports/uiux-2026-12-03/ADQ-26-compras-detalle-mobile.png`.

**Impacto concreto:** la tira es la forma de saltar entre solicitud → OC → recepción (la respuesta a «dónde está esto en el proceso»); en teléfono, con guantes, hay que acertar a un chip de 21 px o a un enlace de 17 px, y dos chips contiguos están a 4 px de separación.

**Corrección:** en el primitivo, `min-h-11 sm:min-h-6` + `px-2` en los chips y `inline-flex min-h-11 items-center sm:min-h-6` en «Ver expediente»; un cambio en una sola capa arregla las cuatro rutas.

**Novedad:** Nuevo

**Origen:** ADQ-08
