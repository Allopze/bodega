# UIUX-06 — Crear, extender y revocar suplencias (cuentas con los roles del titular) no deja rastro en la auditoría

Severidad: High · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 877-900._

---

#### UIUX-06 — Crear, extender y revocar suplencias (cuentas con los roles del titular) no deja rastro en la auditoría

**Severidad:** High

**Regla incumplida:** Prioridad: integridad de datos y seguridad; `app/(app)/AGENTS.md` TB3 («Toda acción que escribe lleva `recordAudit`»)

**Rutas afectadas:** /admin/suplencias

**Archivo y líneas:**
lib/services/substitutions.ts:38-150 (crear 38-117, extender 119-137, revocar 139-150; sólo `logger.info` en 111, 135 y 148); app/(app)/admin/suplencias/actions.ts:1-77 (ninguna de las tres acciones llama a `recordAudit`)

**Evidencia:** [sólo estático] `createTemporarySubstituteUser` inserta un `users` activo, copia `userRoles` y `worksiteUsers` del titular y crea una invitación; `grep -n "audit\|Audit" lib/services/substitutions.ts` → sin resultados. La base de auditoría no tiene cuentas temporales (`select count(*) from users where is_temporary` → 0), así que el defecto se comprueba por código, no por filas; el resto de las acciones de `/admin/*` sí auditan (usuarios, roles, folios, seguridad…).

**Impacto concreto:** el administrador que crea una cuenta con acceso de, por ejemplo, Compras o Bodega para una persona externa, o que la reactiva con «+15 días», no queda en «Log de auditoría»; quien investigue un acceso indebido no tiene quién, cuándo ni sobre qué titular. A diferencia de las demás operaciones sobre usuarios (crear, invitar, editar, activar, eliminar: todas con `recordAudit`), ésta no deja huella.

**Corrección:** en el servicio (capa correcta), registrar `recordAudit` con `entityType: "user"` (o `"temporary_substitute"`), `entityId`, `oldState/newState` (`validUntil`, `isActive`, `substituteForUserId`, roles heredados) en las tres funciones y en `expireLapsedTemporaryUsers`; dentro de la misma transacción donde exista. Agregar un test de servicio que exija la fila de auditoría.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `grep recordAudit` sobre `lib/services/substitutions.ts` y `app/(app)/admin/suplencias/` → 0 coincidencias; sólo `logger.info`.

**Origen:** ADM-01
