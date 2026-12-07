# UIUX-188 — Seguimiento: tabla con blanco de 23 px, `title` que dice otra cosa que el texto, iconos de «enlace externo» en navegación interna y `<a><button>` anidado

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6472-6493._

---

#### UIUX-188 — Seguimiento: tabla con blanco de 23 px, `title` que dice otra cosa que el texto, iconos de «enlace externo» en navegación interna y `<a><button>` anidado

**Severidad:** Low

**Regla incumplida:** WCAG 2.5.8 / 4.1.2 (no anidar interactivos) · A6 (abreviaturas con `title`) · TB1/TB3 · HTML (`<a>` no puede contener `<button>`)

**Rutas afectadas:** `/seguimiento`, `/seguimiento/[itemId]`

**Archivo y líneas:**
`app/(app)/seguimiento/_components/consolidated-table.tsx:176-180` (`<Link className="inline-flex p-1 …"><ArrowSquareOut size={15}/></Link>`: 15 + 8 = 23 px, sin texto visible, `title` como único nombre), `:135` (`<div … title={request.requesterName}>{request.worksiteName}</div>`: el tooltip del texto «faena» muestra el solicitante), `:131-133` y `:179` (`ArrowSquareOut` para enlaces internos; «Buscar el expediente documental» y «Ver solicitud original» llevan el mismo icono); `app/(app)/seguimiento/_components/consolidated-requests-summary.tsx:76` («Rec. faena» sin `title`); `app/(app)/seguimiento/[itemId]/page.tsx:74-80` (`<Link href=…><Button variant="secondary" size="sm">…</Button></Link>`: `<a>` con `<button>` dentro, en vez de `Button asChild`).

**Evidencia:** [sólo estático] El enlace de expediente mide 23×23 px (por debajo del mínimo 24 de WCAG 2.5.8, el mismo defecto que `oc-list-rows.tsx:126-131` corrigió con `size-6` tras `zoom-200.spec.ts`); su nombre accesible depende de `title`. El `title` equivocado de la columna «Solicitud» sale al pasar el puntero sobre el nombre de la faena.

**Impacto concreto:** bajo; un enlace principal de la fila no se acierta con el dedo y hay un tooltip que induce a error sobre quién solicitó.

**Corrección:** `Button asChild` con `aria-label` «Ver expediente de REP-…» y 24–44 px; `title={request.worksiteName}`; icono `ArrowRight`/sin icono para enlaces internos; `title` o texto completo en «Rec. faena».

**Novedad:** Nuevo

**Origen:** ADQ-24
