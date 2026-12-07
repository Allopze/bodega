# UIUX-42 — `persistDraft(session, formData)` es un Server Action exportado que recibe la sesión como argumento

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2810-2839._

---

#### UIUX-42 — `persistDraft(session, formData)` es un Server Action exportado que recibe la sesión como argumento

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; node_modules/next/dist/docs/01-app/02-guides/data-security.md:281-291 («treat Server Actions as reachable via direct POST … verify authentication and authorization inside each one»); convención del repo: las piezas comunes no viven en archivos `"use server"` (`lib/services/mantencion/work-orders/action-support.ts:10-12`) y `lib/__tests__/lib-no-use-server.test.ts:19-26` ya declara que un `"use server"` convierte cada export en un endpoint POST aunque «sólo lo importe otra server action».

**Rutas afectadas:** `/solicitudes/nueva`, `/solicitudes/[id]` (borradores de repuestos y servicios).

**Archivo y líneas:**
`app/(app)/solicitudes/actions-module/draft.ts:48-52` (`export async function persistDraft(session: Session, formData: FormData)`); llamadores: `draft.ts:32`, `submit.ts:98`.

**Evidencia:** [sólo estático]
```
// draft.ts:48
export async function persistDraft(
  session: Session,
  formData: FormData,
): Promise<ActionState & { requestId?: string }> {
  const parsed = parseRequestForm(session, formData)   // can(session, …) y canAccessWorksite(session, …) sobre lo que llegue
```

**Impacto concreto:** al estar exportada desde un archivo `"use server"` queda registrada como acción con su propio id; si ese id se conoce, el primer argumento lo controla quien llama: un `session` armado con `permissions`, `worksiteIds` o `isGlobal` a gusto pasa `parseRequestForm` y `persistDraft` del servicio (`requesterId !== session.user.id`). Hoy sólo la protege que ninguna importación cliente la referencia (Next quita el id del bundle), no el código. Las demás acciones derivan la sesión de `auth()` en su propio cuerpo.

**Corrección:** mover `persistDraft` a `lib/requests/…` (sin `"use server"`), dejando en `draft.ts` sólo `saveDraft`; `submit.ts` importa desde `lib/`. Extender `lib-no-use-server.test.ts` a `app/**`: que falle si un archivo `"use server"` exporta una función con un parámetro `session`/`actor`/`access`/`viewer` (hoy `persistDraft` es la única; revisado con grep sobre los 201 archivos).

**Novedad:** Nuevo.

**Origen:** AUT-06
