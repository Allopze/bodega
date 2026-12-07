# UIUX-201 — Guías por confirmar: la fila dice «Despachada hace N días» pero no ofrece la acción, y la fecha relativa no lleva la absoluta en `title`

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6771-6792._

---

#### UIUX-201 — Guías por confirmar: la fila dice «Despachada hace N días» pero no ofrece la acción, y la fecha relativa no lleva la absoluta en `title`

**Severidad:** Low

**Regla incumplida:** TB3 (la alerta es la acción que la resuelve: «Confirmar recepción»), TB7 (relativa con `title` absoluto), TB6 (blanco ≥ 44 px, la tarjeta es la unidad principal en faena)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/guides-table.tsx:35-43,63-94`

**Evidencia:** [ejecución] crawl propio `/bodega/guias` (admin): la celda «Estado» de 5 de 7 filas es «DespachadaDespachada hace 43 días» (insignia «Despachada» + el mismo texto debajo; captura `shots/admin-desktop/bodega__guias.jpg`). [estático] `WaitingSince` pinta `Despachada {formatDateRelative(since)}` en `text-[var(--color-signal-ink)]` sin `title`; la tarjeta móvil y la fila no tienen botón de acción: confirmar exige abrir la guía (tarjeta → detalle → «Confirmar recepción» → diálogo).

**Impacto concreto:** el supervisor en faena, cuya tarea principal es confirmar lo que llegó, necesita tres pasos desde la lista y no ve la fecha real de salida sin entrar.

**Corrección:** en las guías `dispatched`/`partially_received`, mostrar el verbo «Confirmar recepción» como acción de la fila (enlace al detalle con el diálogo abierto) y poner `title={formatDateTime(since)}` al texto relativo.

**Novedad:** Nuevo

**Origen:** OPE-19
