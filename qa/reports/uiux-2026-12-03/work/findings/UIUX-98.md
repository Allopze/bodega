# UIUX-98 — Ficha de factura: «Registrar» y «Eliminar» son handlers imperativos sin estado pendiente; el diálogo de eliminar muestra el `isPending` de otra acción

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4202-4223._

---

#### UIUX-98 — Ficha de factura: «Registrar» y «Eliminar» son handlers imperativos sin estado pendiente; el diálogo de eliminar muestra el `isPending` de otra acción

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form Operation Pattern» (handler imperativo → `useOperation`), Checklist «loading feedback» y «destructive-action confirmation»

**Rutas afectadas:** `/combustibles/cargas/factura/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:106-123` (`handleDelete`, `handleRegister`), `:132` (botón «Registrar» sin `loading`/`disabled`), `:341-349` (`<ConfirmDialog … loading={isPending} onConfirm={handleDelete}/>`)

**Evidencia:** [sólo estático] `handleDelete` ejecuta `setConfirmDeleteOpen(false)` antes del `await deleteFuelLoadAction`, de modo que el diálogo se cierra al instante y no hay indicación de que se está eliminando; el `loading` del `ConfirmDialog` está atado a `isPending` de `updateFuelLoadAction`, que no interviene. `handleRegister` no tiene estado: «Registrar» (borrador → registrada, deja de ser editable) puede pulsarse dos veces y el segundo clic responde con el toast de error «La carga ya no está en borrador» (`actions-module/loads.ts:577`, `:605`).

**Impacto concreto:** en conexión lenta de oficina regional el usuario no sabe si la eliminación o el registro corrió; el doble clic produce un error que parece fallo de una operación que sí se hizo. «Registrar» además cambia el estado y cierra la edición sin avisarlo en el momento (sólo lo dice el texto de la sección: «Registrarla la cierra para edición»).

**Corrección:** `useOperation` en ambos handlers (`pending` en el botón y en `ConfirmDialog loading`, éxito/error vía su `message`); el `ConfirmDialog` se cierra al terminar; «Registrar» pasa a `ConfirmDialog` o dice en el botón/descripción el efecto («Registrar y cerrar edición»).

**Novedad:** Nuevo

**Origen:** CMB2-10
