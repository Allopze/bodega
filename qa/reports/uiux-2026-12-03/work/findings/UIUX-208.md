# UIUX-208 — «Turnos y ralentí» en el teléfono: el selector de día se apila en tres filas porque el `DatePicker` ocupa todo el ancho

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6937-6958._

---

#### UIUX-208 — «Turnos y ralentí» en el teléfono: el selector de día se apila en tres filas porque el `DatePicker` ocupa todo el ancho

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2/5 (acciones de página compactas en `PageHeader.actions`); test de los 5 segundos en móvil

**Rutas afectadas:** `/flota/turnos` (vista Día)

**Archivo y líneas:**
`app/(app)/flota/turnos/day-control.tsx:33-40` (`<DatePicker … className="min-w-40" />` entre dos `Button size="icon"` de `h-11 w-11`); `components/ui/page-header.tsx:96-103` (`[&>div]:flex-wrap` en el contenedor móvil de `actions`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png`: «‹», «03-12-2026» (256 px) y «›» ocupan tres líneas (~140 px de alto) antes de las pestañas; en escritorio (`OPE-turnos-desktop.png`) van en una fila.

**Impacto concreto:** en el teléfono, antes de ver el primer equipo hay que pasar el título, la descripción y 140 px de selector de fecha; navegar día a día exige tres toques en tres filas distintas.

**Corrección:** `className="w-40 flex-none"` (o `w-auto`) en el `DatePicker` de `DayControl`, de modo que ‹ fecha › quepan en una fila bajo `[&>div]:flex-wrap`; o un `PeriodControl` en modo día.

**Novedad:** Nuevo

**Origen:** OPE-31
