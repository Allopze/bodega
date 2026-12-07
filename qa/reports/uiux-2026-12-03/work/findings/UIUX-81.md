# UIUX-81 — Facturación: acciones por fila como 3–4 enlaces de texto `text-xs`, la acción de cobro oculta en un menú y los grupos de Cobranza como chips caseros que empujan historial

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3803-3826._

---

#### UIUX-81 — Facturación: acciones por fila como 3–4 enlaces de texto `text-xs`, la acción de cobro oculta en un menú y los grupos de Cobranza como chips caseros que empujan historial

**Severidad:** Medium

**Regla incumplida:** TB4 («como máximo una acción contextual por fila; Anular/Rechazar al menú») · TB3 (la fila dice qué hacer) · WCAG 2.5.8 · app/AGENTS.md «Navigation and scroll» (`Link` de filtro con `replace`+`scroll={false}`) · components/AGENTS.md (no reimplementar tabs)

**Rutas afectadas:** `/facturacion/propuestas`, `/facturacion/cobranza`, `/facturacion/pendientes`

**Archivo y líneas:**
`app/(app)/facturacion/propuestas/proposal-actions.tsx:95-127` (hasta Observar · Aprobar · Rechazar · Anular · Relacionar, cada uno `<button className="… text-xs …">` sin padding); `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:93-100` (una sola acción de fila, pero tras un `⋯`: «Registrar gestión»/«Registrar pago»); `app/(app)/facturacion/cobranza/page.tsx:89-103,253-285` (`GroupChip` local: `<Link>` sin `replace` ni `scroll={false}`, descripción sólo en `title`); `app/(app)/facturacion/pendientes/page.tsx:183-209` (columna «Situación» = «Sin propuesta», sin verbo ni enlace «Crear propuesta» por fila).

**Evidencia:** [sólo estático] Una propuesta `in_review` con un usuario que puede revisar, aprobar y anular muestra cuatro verbos en una línea de 12 px (aprox. 16 px de alto) entre los que está «Anular», contiguo a «Aprobar». [ejecución] En `/facturacion/cobranza` a 390 px los chips de grupo miden 33 px de alto (`Todas131` 83×33, `Vencidas129…` 179×33) y la lista de 131 filas no tiene ningún verbo visible; la guía de qué hacer con cada grupo («Requiere resolución antes de insistir», «hay que hacer seguimiento») sólo está en `title`/bajo el chip activo.

**Impacto concreto:** el aprobador de propuestas puede pulsar «Anular» creyendo pulsar «Aprobar» (blancos de 16 px y 12 px de separación); el cobrador no ve «Registrar gestión» en ninguna fila sin abrir un menú y tampoco qué corresponde (llamar, insistir) en cada situación; en Pendientes de facturar, cada línea acaba en «Sin propuesta» sin llevar a crearla (el botón único está en la cabecera, sin pre-llenar contrato ni período).

**Corrección:** `RowActions` con el resto de transiciones y una sola acción primaria visible según estado («Enviar a revisión», «Aprobar», «Registrar gestión»); `Link` del chip con `replace scroll={false}` o, mejor, `StageTabs`/`SegmentedControl` del sistema con los contadores sobre la pestaña; en Pendientes un «Crear propuesta» por fila que abra `ProposalDialog` con cliente/contrato/período cargados.

**Novedad:** Nuevo

**Verificación del agente principal:** El rastreo (axe, WCAG 2.2 `target-size`, impacto «serious») marcó 2 nodos de `/facturacion/propuestas` en escritorio: los verbos de fila `text-xs` descritos aquí.

**Origen:** ADQ-18
