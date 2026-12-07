# UIUX-195 — Posibles duplicados: la acción de página «Buscar posibles duplicados» vive dentro del cuerpo como `<button>` casero

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6633-6654._

---

#### UIUX-195 — Posibles duplicados: la acción de página «Buscar posibles duplicados» vive dentro del cuerpo como `<button>` casero

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 («Page-level action buttons… go in `PageHeader`'s `actions` — never as a separate inline toolbar») · components/AGENTS.md (`Button`)

**Rutas afectadas:** `/facturacion/duplicados`

**Archivo y líneas:**
`app/(app)/facturacion/duplicados/duplicate-review.tsx:84-100` (`<div className="flex justify-end"><button … className="rounded-[var(--radius-md)] border …">Buscar posibles duplicados</button></div>` encima de la lista) y `app/(app)/facturacion/duplicados/page.tsx:31-44` (`PageHeader` sin `actions`).

**Evidencia:** [sólo estático] La acción opera sobre toda la lista (`detectDuplicatesAction`), no sobre una fila; se pinta con clases manuales (sin `loading`/`aria-busy` de `Button`; sólo cambia el texto a «Revisando…»), mientras las demás pantallas de Facturación (Propuestas, Pendientes, Clientes) dejan su acción de página en `PageHeader.actions`.

**Impacto concreto:** bajo; en escritorio la acción no está donde el resto de la plataforma la pone (TopBar) y en teléfono compite con la primera tarjeta.

**Corrección:** elevar el disparador a `PageHeader.actions` (componente cliente `DetectDuplicatesButton` con `Button loading variant="secondary"`) y dejar `DuplicateReview` sólo con la lista.

**Novedad:** Nuevo

**Origen:** ADQ-33
