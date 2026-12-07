# UIUX-131 — Alcotest y CGRD: un fallo de red en el diálogo se traga el error; fecha-hora nativa en vez de `DateTimePicker`

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4997-5018._

---

#### UIUX-131 — Alcotest y CGRD: un fallo de red en el diálogo se traga el error; fecha-hora nativa en vez de `DateTimePicker`

**Severidad:** Medium

**Regla incumplida:** Checklist «mutation success/error feedback»; interfaces de faena (reintento sin perder lo tecleado); A6 (`DateTimePicker`/`DatePicker` del sistema)

**Rutas afectadas:** /prevencion/alcotest, /prevencion/cgrd (+ /prevencion/cphs/[committeeId], /prevencion/cphs para la fecha-hora)

**Archivo y líneas:**
app/(app)/prevencion/alcotest/alcotest-workbench.tsx:342-364 (`save()`: `try { … uploadAlcotestEvidence(fetch) … recordAlcoholTestAction } finally { setPending(false) }`, sin `catch`) y :397 (`<Input type="datetime-local">`); el mismo patrón en `DispatchDialog` (:444, `save()` en :488); app/(app)/prevencion/cgrd/cgrd-workbench.tsx:472-480, 501-508, 525-532 (+4 más: `try … finally { setPending(false) }` sin `catch`); fecha-hora nativa en cphs/cphs-dialogs.tsx:118, cphs/[committeeId]/committee-detail.tsx:436 y :529. `components/ui/date-time-picker.tsx` existe y lo usan Emergencias, CGRD y RE-20.

**Evidencia:** [código] `uploadAlcotestEvidence` usa `fetch` (lanza `TypeError` sin red) y no hay `catch`: la promesa rechazada queda sin manejar, `finally` re-habilita «Registrar» y el diálogo no muestra nada. Con red caída el supervisor que registró un control de alcotest (positivo/negativo, con evidencia) no recibe aviso de que no se guardó.

**Impacto concreto:** control de alcotest tomado en terreno que parece guardado y no lo está; una evidencia ya subida de una casilla previa queda sin registro asociado. En escritorio (CGRD), un error de red desaparece sin mensaje.

**Corrección:** `useOperation` (traduce la caída de red a «Sin conexión: no se pudo enviar…») o `catch` con `setError`; sustituir los `datetime-local` por `DateTimePicker` dentro de `Field`.

**Novedad:** Nuevo

**Origen:** PV2-18
