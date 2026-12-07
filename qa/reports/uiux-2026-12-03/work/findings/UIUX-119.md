# UIUX-119 — Formularios PDTP: `<input>` crudos dentro de `Field` (sin foco/error del primitivo, sin mensaje por campo) y un diálogo de motivo que reimplementa `ConfirmDialog`

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4721-4742._

---

#### UIUX-119 — Formularios PDTP: `<input>` crudos dentro de `Field` (sin foco/error del primitivo, sin mensaje por campo) y un diálogo de motivo que reimplementa `ConfirmDialog`

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (`Field` + `Input`), Método 6, components/AGENTS.md

**Rutas afectadas:** /prevencion/pdtp/actividades (Registrar ejecución), /prevencion/constancias, /prevencion/pdtp/[programId] (ciclo de vida), /prevencion/epp-preventivo (nuevo requisito), /prevencion/trabajador/[workerId] (diálogo «Iniciar evaluación»)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/pdtp-execution-form.tsx:224-237 (`<input name="executedQuantity" … className="h-9 rounded-md border …" aria-label="Cantidad">`) y :255-265 (`<input name="evidenceText" …>`; `state.fieldErrors` sólo alimenta `aria-invalid`, nunca `Field error`), :275-279; app/(app)/prevencion/pdtp/[programId]/program-lifecycle-controls.tsx:396-427 (`<label>` + `Textarea` + párrafo «Mínimo 10 caracteres», cuando `ConfirmDialog` ya trae `reasonLabel`/umbral único); app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:122 (`<input name="scopeValue" … className="h-10 … bg-transparent">`); app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-create-dialog.tsx:140,151,246,260 (cuatro `<input>` con las clases de `Input` copiadas a mano, dos de ellos `disabled` con `opacity-70`)

**Evidencia:** [sólo estático] (no se enviaron formularios). `pdtp-execution-form.tsx:226: <input id="exec-qty" name="executedQuantity" type="number" … className="h-9 rounded-md border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2 text-sm …" aria-invalid={!!state?.fieldErrors?.executedQuantity} />`. El `Field` envolvente no recibe `error`, de modo que una cantidad inválida marca `aria-invalid` sin texto ni borde rojo.

**Impacto concreto:** quien registra una ejecución con cantidad fuera de rango sólo ve el mensaje genérico de abajo (o un toast) y ningún campo marcado; el input crudo no muestra foco/error con los tokens del sistema; la altura fija (h-9/h-10) tampoco sube a 44 px en móvil.

**Corrección:** `Input` + `Field error={state.fieldErrors?.executedQuantity?.[0]}`; `ConfirmDialog` con `reasonLabel` en lugar de `ReasonDialog`; `Input`/`Combobox` de cargos en EPP.

**Novedad:** Nuevo

**Origen:** PV1-21
