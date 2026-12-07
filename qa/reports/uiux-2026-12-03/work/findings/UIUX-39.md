# UIUX-39 — La UI de Usuarios oculta a quienes tienen permisos `admin:*` directos; el servidor sólo protege al rol «administrador»

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2723-2753._

---

#### UIUX-39 — La UI de Usuarios oculta a quienes tienen permisos `admin:*` directos; el servidor sólo protege al rol «administrador»

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; «Hiding an item from the sidebar is not authorization» (AGENTS.md).

**Rutas afectadas:** `/admin/usuarios`; acciones `updateUser`, `toggleUserActive`, `deleteUser`.

**Archivo y líneas:**
- `app/(app)/admin/usuarios/page.tsx:132-133` (oculta a quien tenga un permiso del módulo `admin` si el actor no es administrador)
- `app/(app)/admin/usuarios/actions/update.ts:57`, `delete.ts:47`, `toggle-active.ts:57` (sólo `userHasAdministratorRole`)
- `app/(app)/admin/usuarios/actions/update.ts:107-109` (`delete(userPermissions)` + `insert(permissionIds)`: reemplaza el conjunto completo)

**Evidencia:** [sólo estático]
```
// page.tsx:133  UI
if (!canManageAdmins && uPermissions.some((permission) => permission.permissionModule === "admin")) return []
// update.ts:57  servidor: no mira permisos admin:* del objetivo
if (!actorCanManageAdmins && await userHasAdministratorRole(d.id)) { return { ok:false, message:"Solo un administrador puede modificar usuarios administradores" } }
```

**Impacto concreto:** la pantalla promete que un no administrador no gestiona a quien tiene llaves de administración (p. ej. `admin:backups`, `admin:security` concedidas a un usuario sin rol administrador),
pero una petición armada a mano (`updateUser`, `toggleUserActive`, `deleteUser`) sí lo permite: puede desactivarlo, borrarlo o, con `updateUser`, quitarle esas llaves (el servidor reemplaza el conjunto entero).

**Corrección:** en `lib/auth/admin-user-scope.ts` agregar `isProtectedFromActor(db, session, userId)` (rol administrador **o** algún permiso con `isSensitiveGrant`) y usarlo en las tres acciones y en el filtro de `page.tsx` (mismo predicado en ambos lados).

**Novedad:** Nuevo.

**Origen:** AUT-03
