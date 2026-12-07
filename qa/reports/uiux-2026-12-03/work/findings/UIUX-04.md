# UIUX-04 — `admin:users` no tiene techo: quien lo posee puede darse (o dar a otro) cualquier rol o permiso que no sea de administración

Severidad: High · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 804-846._

---

#### UIUX-04 — `admin:users` no tiene techo: quien lo posee puede darse (o dar a otro) cualquier rol o permiso que no sea de administración

**Severidad:** High

**Regla incumplida:** Prioridad: autorización (AGENTS.md «Rule Priority» 2); «Authorization and Navigation Parity»; segregación de funciones P9 (`lib/auth/segregation.ts`).

**Rutas afectadas:** `/admin/usuarios` (crear, editar, invitar); acciones `createUser`, `updateUser`, `inviteUser`.

**Archivo y líneas:**
- `app/(app)/admin/usuarios/actions.helpers.ts:54-61` (única restricción de rol: `administrador`) y `:99-110` (única restricción de permiso: `isSensitiveGrant`)
- `lib/auth/sensitive-permissions.ts:19-39` (módulo `admin` + 5 permisos nombrados)
- `app/(app)/admin/usuarios/page.tsx:86-89` (la UI ofrece todo lo demás)
- `app/(app)/admin/usuarios/actions/update.ts:24-60` (no hay guarda de «uno mismo»; `delete.ts:36` y `toggle-active.ts:49` sí la tienen)
- `modules/admin/manifest.ts:150,187` (`admin:users` lo tienen también `secretaria` y `prevencionista`)
- `modules/billing/manifest.ts:136,139,146` («Secretaría … NO aprueba propuestas ni confirma pagos»; `billing:approve_proposal` y `billing:confirm_payments` sólo para `jefa_chome`)

**Evidencia:** [sólo estático]
```
// actions.helpers.ts:54-55   rol: sólo se bloquea «administrador»
const includesAdmin = selected.some((role) => role.name === "administrador")
if (includesAdmin && !canManageAdmins) { return { ok:false, fieldErrors:{ roleIds:["Solo un administrador puede asignar el rol Administrador"] } } }
// actions.helpers.ts:99     permisos: sólo módulo `admin` + lista de 5
const sensitive = selected.filter(isSensitiveGrant)
// page.tsx:86-89            la UI lista todos los roles y permisos salvo esos
const availableRoles = allRolesData.flatMap((role) => canManageAdmins || role.name !== "administrador" ? [...] : [])
```

**Impacto concreto:** una secretaria o un prevencionista (roles globales con `admin:users`) abre `/admin/usuarios`, edita su propia ficha y se agrega el rol `jefa_chome`
(aprobar propuestas, confirmar y revertir pagos, aceptar excepciones de factura) o permisos sueltos como `billing:confirm_payments`. El manifiesto de Facturación
declara que ese rol no debe poder hacerlo; el techo de `SENSITIVE_GRANT_PERMISSIONS` es una lista de 5 y cualquier permiso con consecuencias de gobierno que no esté
ahí (la lista es «explícita a propósito») se concede sin contraparte. Queda en bitácora, pero nada lo impide ni lo somete a otra persona.

**Corrección:** en el servidor (`validateRoleWorksiteRules`/`validatePermissionRules`, capa compartida de las tres acciones) exigir que quien no tiene `admin:manage_admins`
sólo pueda conceder roles y permisos que él mismo posee (techo = conjunto efectivo del actor) y rechazar la edición de la propia ficha (`d.id === session.user.id`),
con el mismo mensaje que `toggle-active.ts:49`. Después, filtrar `availableRoles`/`availablePermissions` en `page.tsx` con el mismo predicado (la UI sólo refleja).

**Novedad:** Ya reportado (auditoria/03-admin-usuarios/hallazgos.md USR-001; auditoria/07-reauditoria/informe.md:63 lo da por cerrado) — sigue vigente: el cierre cubrió sólo las 5 llaves nombradas, no el techo general.

**Verificación del agente principal:** Verificado por el agente principal el 2026-12-03 leyendo `actions.helpers.ts:54-61` y `:99-110`, `update.ts:24-60` y `modules/admin/manifest.ts:150,187`: ningún techo salvo el rol «administrador» y 5 permisos nombrados; `canManageUserInAdminScope` no excluye la ficha propia.

**Origen:** AUT-01
