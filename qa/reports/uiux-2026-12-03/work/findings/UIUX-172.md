# UIUX-172 — Formularios `<form action>` con botón de envío sin `loading`/`disabled` (26 formularios, casi todos en Admin)

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6097-6118._

---

#### UIUX-172 — Formularios `<form action>` con botón de envío sin `loading`/`disabled` (26 formularios, casi todos en Admin)

**Severidad:** Low

**Regla incumplida:** Checklist «loading feedback»; DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»); AGENTS.md §Forms (`useActionState`/`SubmitButton`)

**Rutas afectadas:** `/admin/usuarios`, `/admin/seguridad`, `/admin/taxonomia-sst`, `/admin/pdtp-catalogos`, `/admin/cargos`, `/admin/notificaciones`, `/admin/productos/importar/[batchId]`, `/pendientes`, `/seguimiento`

**Archivo y líneas:**
`app/(app)/admin/usuarios/user-list.tsx:160`, `:237`; `app/(app)/admin/usuarios/user-invitations-panel.tsx:177`, `:190`; `app/(app)/admin/seguridad/rate-limit-list.tsx:76`, `:98`, `:138`; `app/(app)/admin/taxonomia-sst/taxonomy-list.tsx:207`, `:259`, `:343`, `:425`; `app/(app)/admin/pdtp-catalogos/catalog-tabs.tsx:186`, `:236`, `:279`, `:332`, `:388`, `:483`; `app/(app)/admin/cargos/alias-manager.tsx:52`; `app/(app)/admin/notificaciones/notification-admin-list.tsx:64`; `app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294`, `:414`; `app/(app)/prevencion/pdtp/pdtp-override-form.tsx:77`

**Evidencia:** [sólo estático] 344 `<form>`; el AST (`node submit.mjs`) cuenta los que tienen un submit sin `loading`, `disabled`, `pending` ni `SubmitButton`: 26.

**Impacto concreto:** doble clic reenvía la acción (en toggles idempotentes sólo duplica el toast; en «Purgar», «Cancelar importación» o «Revocar invitación» puede dar un segundo resultado confuso); no hay señal de que algo ocurre durante la espera del servidor.

**Corrección:** `<SubmitButton label=…>` (ya lee `useFormStatus`) en todos.

**Novedad:** Nuevo

**Origen:** SCN-27
