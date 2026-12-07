# UIUX-67 — Editar los permisos de un rol se aplica a todos sus usuarios sin decir a cuántos ni mostrar qué cambia

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3479-3500._

---

#### UIUX-67 — Editar los permisos de un rol se aplica a todos sus usuarios sin decir a cuántos ni mostrar qué cambia

**Severidad:** Medium

**Regla incumplida:** Checklist: destructive-action confirmation (consecuencias dichas en palabras); Prioridad: autorización

**Rutas afectadas:** /admin/roles

**Archivo y líneas:**
app/(app)/admin/roles/role-form.tsx:137-143 (el aviso «los cambios se aplican a todos los usuarios asignados» sólo existe para `isProtected`), 241-244 (guardar sin confirmación); app/(app)/admin/roles/actions.ts:30-100

**Evidencia:** [sólo estático + captura] La hoja «Editar rol» de `administrador` muestra el aviso (captura ADM-roles-modulos-crudos); para cualquier rol no protegido no hay aviso, ni conteo de usuarios con el rol, ni lista de permisos agregados/quitados; «Guardar cambios» envía directo. `RoleRow` no trae el número de usuarios.

**Impacto concreto:** quitar o dar un permiso a un rol cambia el acceso de todas las personas que lo tienen, en el acto; el administrador decide sin saber el alcance y sin poder revisar el delta antes de guardar.

**Corrección:** pasar `userCount` en `RoleRow` (consulta `count(user_roles)` en `roles/page.tsx`); en el pie de la hoja mostrar «N usuarios tienen este rol · +3 permisos, −1 permiso» y, si hay permisos `admin:*` agregados o el delta quita permisos, confirmar con `ConfirmDialog` que nombre el efecto. Mover el aviso de «afecta a todos» a todos los roles.

**Novedad:** Nuevo

**Origen:** ADM-04
