# UIUX-200 — Resumen de TI: el tile «Tickets abiertos» lleva a la lista sin filtrar y Mesa de ayuda no ofrece «Requiere tu atención»

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6748-6769._

---

#### UIUX-200 — Resumen de TI: el tile «Tickets abiertos» lleva a la lista sin filtrar y Mesa de ayuda no ofrece «Requiere tu atención»

**Severidad:** Low

**Regla incumplida:** A1 (cada tile enlaza a su subconjunto, no al total); TB5

**Rutas afectadas:** `/ti`, `/ti/tickets`

**Archivo y líneas:**
`app/(app)/ti/page.tsx:119-127` (`href="/ti/tickets"` con la cifra `counts.openTickets`); `app/(app)/ti/tickets/page.tsx:69,76-79` (`status = single(sp.estado) || undefined`: sin `estado` lista todos, incluidos cerrados)

**Evidencia:** [BD] `it_tickets`: abiertos (nuevo 3, asignado 2, en_diagnóstico 2, en_progreso 2, esperando_usuario 1, esperando_proveedor 2) = 12; cerrados 106; resueltos 2. El tile dice 12 y el enlace abre la lista con «Todos (120)» activo (106 «Cerrado»); el orden «Más urgentes primero» sube los abiertos, pero la cifra y la lista no cuentan lo mismo (captura `qa/reports/uiux-2026-12-03/OPE-tickets-desktop.png`).

**Impacto concreto:** quien hace clic en «12 tickets abiertos» llega a «Todos (120)», una lista donde 106 filas están cerradas, y no hay un filtro de un clic para «lo que me toca»; al paginar (25 por página) los cerrados aparecen mezclados.

**Corrección:** enlazar el tile a `/ti/tickets?estado=abiertos` (grupo de estados abiertos) y añadir `Todos · Requiere tu atención (N)` (`SegmentedControl`, TB5) como primer filtro, con la cuenta calculada en servidor.

**Novedad:** Nuevo

**Origen:** OPE-18
