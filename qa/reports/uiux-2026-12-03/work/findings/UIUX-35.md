# UIUX-35 — A6: ocho `<input type="datetime-local">` nativos en Prevención en vez de `DateTimePicker`

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2565-2604._

---

#### UIUX-35 — A6: ocho `<input type="datetime-local">` nativos en Prevención en vez de `DateTimePicker`

**Severidad:** Medium

**Regla incumplida:** A6 (fechas: `DatePicker` del sistema, no nativo; el formato nativo depende del locale del navegador); AGENTS.md §Date formatting; Reuse Before Creating (`components/ui/date-time-picker.tsx` ya existe y lo usan 9 pantallas)

· A6 (fechas con el selector del sistema, no el nativo), AGENTS.md «Date Formatting»

**Rutas afectadas:** `/prevencion/alcotest`, `/prevencion/cphs/[committeeId]` (reunión programada y «Realizada el»), `/prevencion/cphs` (diálogo de reunión realizada), `/prevencion/permisos` (diálogo de alta), `/prevencion/permisos/[permitId]` (ampliar y toma de lectura)

Además (PV1-12): /prevencion/permisos (diálogo «Nuevo permiso»), /prevencion/permisos/[permitId] (Extender, Registrar medición)

**Archivo y líneas:**
`app/(app)/prevencion/alcotest/alcotest-workbench.tsx:397`; `app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:436`, `:529`; `app/(app)/prevencion/cphs/cphs-dialogs.tsx:118`; `app/(app)/prevencion/permisos/permit-dialogs.tsx:252`, `:255`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568`, `:861`

Además (PV1-12): app/(app)/prevencion/permisos/permit-dialogs.tsx:252-255; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:861

**Evidencia:** [ejecución] `/prevencion/permisos` como `admin` 1440×900 → «Nuevo» → «Permiso de trabajo»: el diálogo trae dos `input[type=datetime-local]` (`plannedStartAt` = `2026-12-03T23:50`, `plannedEndAt` = `2026-12-04T03:50`) que el navegador pinta como «03-12-2026, 11:50 p. m.» con el ícono de calendario nativo, distinto del `DatePicker` de las demás pantallas: `qa/reports/uiux-2026-12-03/SCN-01-permiso-datetime-local-desktop.png`. Los otros 6 sitios, sólo estático.
```
permit-dialogs.tsx:252  <Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />
permit-dialogs.tsx:255  <Input name="plannedEndAt" type="datetime-local" required defaultValue={defaultEnd} />
alcotest-workbench.tsx:397  <Field label="Fecha y hora" required><Input type="datetime-local" value={performedAt} .../></Field>
```
Total: 8 (`rg -n 'type="datetime-local"' app components`). Los 9 usos de `DateTimePicker` están en `combustibles/cuadratura/estanques`, `combustibles/cargas/registrar/otro-dia`, `ti/asignaciones/*` (3), `prevencion/emergencias/[planId]`, `prevencion/cgrd`, RE-20 `fields.tsx`, y 3 diálogos de OT de mantención.

Evidencia adicional (PV1-12): [sólo estático] `<Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />`; existe `components/ui/date-time-picker.tsx`.

**Impacto concreto:** el supervisor/prevencionista ve el calendario y el formato de hora del navegador (12 h con «a. m./p. m.» o 24 h según equipo; en Safari/Firefox escritorio ni siquiera hay selector). Son registros con valor legal (permisos de trabajo, reuniones de CPHS, alcotest) cuya fecha/hora se teclea en un control distinto al del resto de la plataforma.

También (PV1-12): el formato depende del locale del navegador del teléfono del supervisor; la ventana de un permiso (hora de inicio/término) es dato legal.

**Corrección:** reemplazar cada `<Input type="datetime-local">` por `<DateTimePicker name=… defaultValue=… dateLabel timeLabel>` (mismo valor `YYYY-MM-DDTHH:mm`, no cambia las acciones); un ESLint `no-restricted-syntax` sobre `JSXAttribute[name=type][value=datetime-local|date]` fuera de `components/ui/date-*` impide reincidir.

Variante (PV1-12): `DateTimePicker` del sistema en los cuatro campos.

**Novedad:** Nuevo

**Origen:** SCN-01, PV1-12
