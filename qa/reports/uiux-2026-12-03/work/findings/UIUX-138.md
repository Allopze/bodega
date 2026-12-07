# UIUX-138 — Vistas de impresión mandan a `/login` a quien ya tiene sesión pero no el permiso; `PrintTrigger` copiado cinco veces

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5176-5209._

---

#### UIUX-138 — Vistas de impresión mandan a `/login` a quien ya tiene sesión pero no el permiso; `PrintTrigger` copiado cinco veces

**Severidad:** Low

**Regla incumplida:** Checklist: «mutation success/error feedback» · components/AGENTS.md («Reuse Before Creating», no duplicar la lógica de descarga) · Prioridad: autorización visible (el destino del rechazo debe decirlo)

· Estados de UI («Sin permisos → `/forbidden`»), DESIGN.md Estados de UI

**Rutas afectadas:** `/compras/[id]/print`, `/sst/[id]/print`, `/entregas/[id]/print`

Además (PV1-35): /prevencion/inspecciones/[runId]/print

**Archivo y líneas:**
`app/(print)/compras/[id]/print/page.tsx:19-20` (`redirect("/login")` también cuando la sesión existe pero falta `purchasing:view`/`receiving:view`), `app/(print)/sst/[id]/print/page.tsx:14-16` (idem con `sst:view`), frente a `app/(print)/entregas/[id]/print/page.tsx:27-28` (`redirect("/forbidden")`); `print-trigger.tsx` duplicado en `app/(print)/{compras/[id],entregas/[id],sst/[id]}/print/`, `app/(print)/ti/actas/[assignmentId]/print/` y `app/(print)/bodega/guias/[id]/print/` (misma `handleDownload` con `fetch`+`Blob`+`<a download>`; línea de error `<span className="print-error" role="status">`, p. ej. `app/(print)/compras/[id]/print/print-trigger.tsx:66`).

Además (PV1-35): app/(print)/prevencion/inspecciones/[runId]/print/page.tsx:30-38 (`try { requirePermission(...) } catch { return "sin-acceso" }`), :50 (`if (data === "sin-acceso") redirect("/login")`)

**Evidencia:** [sólo estático] Tres vistas de impresión resuelven la falta de permiso de tres maneras (`/login`, `/forbidden`, `notFound()`); `/login` con sesión activa reencamina silenciosamente al inicio, sin decir que faltó permiso. Los cinco `PrintTrigger` difieren sólo en el rótulo del enlace de vuelta. El error de generación del PDF sale con `role="status"` (educado) en vez de `role="alert"`.

Evidencia adicional (PV1-35): [sólo estático] el mismo `catch` cubre «sin sesión» y «sin permiso»: ambos van a `/login`; la sesión existente hace que el login rebote al inicio sin explicar por qué no se abrió el acta.

**Impacto concreto:** bajo; la persona sin permiso no entiende por qué «Imprimir» la llevó al inicio; un arreglo del botón (p. ej. mensaje de error accesible, estado de carga) hay que repetirlo en cinco archivos.

También (PV1-35): un jefe de faena que abre el enlace del acta en una faena fuera de su alcance (o sin `prevention:inspections:view`) ve cómo la pantalla «parpadea» entre login e Inicio; no entiende que no tiene acceso (la autorización sí se aplica en servidor: no es un problema de seguridad).

**Corrección:** `redirect("/forbidden")` (o `notFound()`) en las dos vistas; un único `PrintTrigger` en `components/print/` con `backHref/backLabel` y `role="alert"` en el error.

Variante (PV1-35): distinguir `UnauthorizedError` (→ `/login?next=…`) de `ForbiddenError` (→ `/forbidden?desde=…`), como hacen las demás pantallas de Prevención.

**Novedad:** Nuevo

**Origen:** ADQ-29, PV1-35
