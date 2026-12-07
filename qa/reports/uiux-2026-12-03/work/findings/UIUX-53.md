# UIUX-53 — Los errores salen en toasts de 5 s (349 llamadas a `toast.error`) y desaparecen sin que quien opera con guantes o en el teléfono los haya leído

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3126-3147._

---

#### UIUX-53 — Los errores salen en toasts de 5 s (349 llamadas a `toast.error`) y desaparecen sin que quien opera con guantes o en el teléfono los haya leído

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.2.1 Tiempo ajustable (A), 3.3.1 Identificación de errores; Checklist: mutation success/error feedback; interfaces de faena (mala conectividad)

**Rutas afectadas:** toda pantalla con acciones (349 `toast.error` en `app/`, `components/` y `lib/`; p. ej. `compras/[id]/invoices-section.tsx` ×8, `combustibles/import-fuel-modal.tsx` ×8, `prevencion/capa/[id]/capa-controls.tsx` ×7)

**Archivo y líneas:**
lib/toast.ts:9 y 19 (`DEFAULT_TOAST_DURATION = 5000`, «Los toasts de error se cierran automáticamente»); components/ui/app-toaster.tsx:39 (`duration: 4000`) y 52-56 (botón de cerrar)

**Evidencia:** [sólo estático] `const duration = options?.duration ?? DEFAULT_TOAST_DURATION` — no hay variante persistente para errores; el patrón alterno (`useOperation` con `feedback: "message"`, mensaje en línea) es el predeterminado del hook pero no se usa en los 349 sitios.

**Impacto concreto:** un fallo de guardado (red caída, validación del servidor) se informa 5 s en una esquina; si la persona miraba el teclado o la máquina, cree que se guardó. Es justo el caso que el contrato de «mala conectividad» pide evitar.

**Corrección:** en `lib/toast.ts` hacer que `toast.error` sea persistente (`duration: Infinity`, con el botón de cierre que ya existe) o de ≥ 15 s, y que pause con foco/puntero (Sonner lo hace con hover; agregar `pauseWhenPageIsHidden`); los errores que pertenecen a un formulario deben ir además en línea con `role="alert"` (el patrón de `ConfirmDialog.error`).

**Novedad:** Nuevo

**Origen:** PRI-15
