# UIUX-165 — `<input type="time">` / `type="date"` nativos sin primitivo de hora; un formulario público con fecha nativa

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5921-5947._

---

#### UIUX-165 — `<input type="time">` / `type="date"` nativos sin primitivo de hora; un formulario público con fecha nativa

**Severidad:** Low

**Regla incumplida:** A6 (controles consistentes); DESIGN.md §A6 («`DatePicker` del sistema, no `<input type="date">`»)

**Rutas afectadas:** `/combustibles/vehiculos` (horario de operación), `/prevencion/incidentes/reportar`, `/prevencion/incidentes/[id]` (RE-20 etapa preliminar, hora de turno), `/prevencion/incidentes` (reporte público embebido), y la ruta pública `/reportar-incidente`

**Archivo y líneas:**
`app/(app)/combustibles/vehiculos/vehicle-form.tsx:498`, `:501`; `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:318`, `:325`; `app/(app)/prevencion/incidentes/[id]/re20/stages/preliminar.tsx:189`, `:190` (vía `Re20Text type="time"`, `re20/fields.tsx:46-60`); `app/(app)/prevencion/incidentes/public-report-actions.tsx:85`; `app/(public)/reportar-incidente/report-form.tsx:73` (`type="date"`)

**Evidencia:** [sólo estático]
```
report-form.tsx:73  <Field label="Cuándo ocurrió"><Input name="occurredAt" type="date" required /></Field>
vehicle-form.tsx:498 <Input id="v-operating-start" name="operatingStart" type="time" .../>
```
Total: 7 `type="time"` + 1 `type="date"` fuera del propio `DateTimePicker` (que usa `<input type="time">` en `components/ui/date-time-picker.tsx:99`, aceptado por diseño) y de la PWA del mecánico (exenta).

**Impacto concreto:** no existe un `TimeField`; cada formulario inventa el suyo y el de `/reportar-incidente` (un reporte de seguridad que llena cualquier trabajador desde el celular) usa fecha nativa mientras el equivalente interno usa `DatePicker`.

**Corrección:** crear `TimeField` en `components/ui/` (Input `type=time` con `step`, `Field`-compatible) y usarlo en estos 7 sitios; en `/reportar-incidente` usar `DatePicker` (el teléfono ya muestra el selector del sistema dentro de un `Popover`).

**Novedad:** Nuevo

**Origen:** SCN-02
