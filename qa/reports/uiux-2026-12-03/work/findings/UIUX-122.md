# UIUX-122 — Panel de seguimiento del PPA: las validaciones se avisan sólo con toast (sin `Field error`) y con umbrales de 3/5 caracteres distintos del umbral único del repositorio

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4790-4811._

---

#### UIUX-122 — Panel de seguimiento del PPA: las validaciones se avisan sólo con toast (sin `Field error`) y con umbrales de 3/5 caracteres distintos del umbral único del repositorio

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (`Field` con `error`), Checklist: mutation success/error feedback, `lib/validation/reason-thresholds.ts` (umbral único)

**Rutas afectadas:** /prevencion/ppa/[id]

**Archivo y líneas:**
app/(app)/prevencion/ppa/[id]/ppa-workflow-panel.tsx:96-100 (referencia ≥ 3), :115-117, :127-135 (≥ 5), :155-160 (≥ 5), :163-168 (≥ 5), sin ningún `error=` en el archivo (`grep error= → 0`); comparar con review-panel.tsx:82-84 (`isValidReason` + `Field error`)

**Evidencia:** [sólo estático] `if (!capa || evidenceReference.trim().length < 3) { toast.error("Indica una referencia verificable para la evidencia."); return }`; `cancelPpaAction` exige «al menos 5 caracteres» mientras el panel de revisión usa `isValidReason` (10).

**Impacto concreto:** el aviso desaparece a los pocos segundos y no marca el campo; en una cancelación o cierre de un trabajo detenido, quien escribe 4 caracteres no ve cuál campo falla; el criterio de motivo cambia entre pantallas del mismo flujo.

**Corrección:** `Field error` + `aria-invalid` por campo y `isValidReason`/`reasonRequiredMessage` en todos los motivos del flujo.

**Novedad:** Nuevo

**Origen:** PV1-32
