# UIUX-207 — Tablas y pastillas armadas a mano en lugar de `TableRoot`/`Badge`: hoja de vida EPP del trabajador, corridas de integraciones, «Más filtros» del kárdex

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6914-6935._

---

#### UIUX-207 — Tablas y pastillas armadas a mano en lugar de `TableRoot`/`Badge`: hoja de vida EPP del trabajador, corridas de integraciones, «Más filtros» del kárdex

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Reuse Before Creating»; DESIGN.md «Table / DataTable» (`TableRoot` trae marco `rounded-2xl`); «Field» para rótulos de campo

**Rutas afectadas:** `/bodega/trazabilidad/trabajador/[workerId]`, `/ti/integraciones`, `/bodega?vista=kardex` (hoja «Más filtros»)

**Archivo y líneas:**
`app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:198` (`<div className="… rounded-lg border …"><Table>` en vez de `TableRoot`: marco de 8 px entre tarjetas de 20 px) y `:228-230,278-281` (`<span className="rounded-[var(--radius-full)] bg-[var(--color-surface-2)] px-2 py-0.5 text-2xs …">Anulada</span>` en vez de `Badge`/`MetaBadge`); `app/(app)/ti/integraciones/page.tsx:127-147` (`<table className="w-full text-sm">` con `<thead>/<tbody>` y clases propias, dentro de un `<details>`); `app/(app)/bodega/bodega-filters.tsx:127-139` (`<span className="text-xs font-medium …">Movimientos desde</span>` sobre un `DatePicker`, sin `Field`)

**Evidencia:** [estático] los tres sitios tienen el primitivo equivalente ya importado en archivos hermanos (`documents-table.tsx` usa `TableRoot framed={false}`; `MetaBadge` se usa 10 líneas más arriba en la misma página del trabajador).

**Impacto concreto:** radios, bordes y estados que no cambian cuando cambia el primitivo (el «Anulada» no usa el tono `neutral`/`danger` del resto de la plataforma); rótulo de fechas no asociado al control para lectores de pantalla.

**Corrección:** `TableRoot` (con `framed={false}` dentro de la `<details>`), `MetaBadge meta={{label:"Anulada", variant:"neutral"}}` y `Field label="Movimientos desde"` con el `DatePicker`.

**Novedad:** Nuevo

**Origen:** OPE-29
