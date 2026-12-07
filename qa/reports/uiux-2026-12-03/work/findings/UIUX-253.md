# UIUX-253 — Acuse de AST sin token (público): una caída de red reemplaza la página por el error global y el error del servidor no se anuncia

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8030-8051._

---

#### UIUX-253 — Acuse de AST sin token (público): una caída de red reemplaza la página por el error global y el error del servidor no se anuncia

**Severidad:** Low

**Regla incumplida:** interfaces de faena (mala conectividad y reintento); WCAG 2.2 4.1.3 (mensajes de estado)

**Rutas afectadas:** /acuse/[kind]/[targetId]/[token] (estática: requiere token firmado; no se pudo abrir)

**Archivo y líneas:**
app/(public)/acuse/[kind]/[targetId]/[token]/ack-form.tsx:29 (`useActionState(submitPublicAcknowledgement, …)`) y :53-55 (`<p className="text-sm text-[var(--color-danger)]">` sin `role="alert"`); app/(public)/ no tiene `error.tsx` (sólo `app/global-error.tsx`: «Ocurrió un error crítico. Por favor recarga la página.»)

**Evidencia:** [sólo estático] la acción `submitPublicAcknowledgement` (acuse/actions.ts:23-55) captura los errores de negocio pero no una caída de transporte; una excepción lanzada desde una acción de `useActionState` se vuelve a lanzar en el render y llega al límite de error más cercano, que hoy es el global (reemplaza el `<html>`). Los mensajes de «Demasiados intentos» y de token inválido aparecen sin `role="alert"`.

**Impacto concreto:** el trabajador que acusa recibo del AST sin señal ve «Error inesperado» a pantalla completa y debe recargar sin saber si el acuse quedó registrado; el lector de pantalla no anuncia los rechazos.

**Corrección:** `app/(public)/error.tsx` con «Sin conexión: tu acuse no se registró. Vuelve a intentarlo» y botón «Reintentar»; envolver el `action` en `try/catch` devolviendo `{ ok:false, message }`; `role="alert"` en el mensaje.

**Novedad:** Nuevo

**Origen:** PV2-29
