import { createHash, randomBytes } from "crypto"
import { count, eq, inArray } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { permissions, rolePermissions, roles, systemSettings, userPermissions, users } from "@/db/schema"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from "@/lib/auth/system-rbac"

export { SYSTEM_PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from "@/lib/auth/system-rbac"

/** Permissions removed from the registry that must not survive in direct grants. */
const RETIRED_PERMISSION_NAMES = [
  // «Catálogos de productos» se retiró el 2026-11-12: las unidades de medida
  // quedaron fijas en código (`lib/products/units.ts`) y las plantillas de
  // atributos, que nadie había llenado, se eliminaron.
  "admin:product_catalogs",
  "prevention:pdtp:manage",
  // El motor de checklist propio del PDTP se retiró: los instrumentos viven en
  // Inspecciones. Sacarlos del manifiesto no basta —las concesiones ya
  // otorgadas sobreviven en `user_permissions` y `role_permissions`—.
  "prevention:pdtp:checklist:manage",
  "prevention:pdtp:checklist:fill",
  "requests:submit",
  "operations:assign_work",
  "traceability:view",
  "traceability:reconcile_integrity",
  // Gestión del cambio se retiró por decisión de Prevención (2026-09-28). Sus
  // tablas se conservan con lo ya registrado; nada las lee ni las escribe.
  "prevention:change:view",
  "prevention:change:manage",
  "prevention:change:evaluate",
  "prevention:change:approve",
  /* El rediseño de la MIPER (F1, 2026-09-30) partió la firma en dos: la revisión
   * técnica (`risk:review`) y una sola aprobación conjunta de Legal y RRHH
   * (`risk:approve_legal`). `approve` y `publish` salieron del manifiesto, pero
   * sus concesiones ya otorgadas sobrevivirían en la base y seguirían
   * apareciendo en /admin/roles, así que se retiran por acá — que es la vía
   * explícita que el repo tiene para esto. */
  "prevention:risk:approve",
  "prevention:risk:publish",
  "mantenciones:view",
  "mantenciones:create",
  "mantenciones:edit",
  "mantenciones:approve_costs",
] as const

/**
 * Altas puntuales de un default sobre un permiso y un rol que YA existen en la
 * BD: el caso que `ensureSystemRbac` no propaga solo (ver su JSDoc). Cada una se
 * aplica una única vez por BD y deja su marca en `system_settings`: si después
 * un administrador la quita en `/admin/roles`, el siguiente deploy no la
 * reinstala. Sólo para cambios de default decididos; la clave no se reutiliza.
 */
export const GRANT_ADDITIONS = [
  // La jefatura de mantención pasa a cada administrador de contrato, en sus faenas (decisión del usuario del 2026-12-22:
  // el puesto de jefe de mantención ya no existe). Réplica de `modules/mantencion-equipos/manifest.ts`, que explica por
  // qué quedan fuera los `view_all`.
  ...([
    "p-mant-app-use", "p-mant-records-own", "p-mant-records-observe", "p-mant-records-review", "p-mant-records-void",
    "p-mant-equipment-manage", "p-mant-devices-manage", "p-mant-ot-manage", "p-mant-ot-execute", "p-mant-np-create", "p-mant-np-reopen",
    "p-mant-np-approve",
  ] as const).map((permissionId) => ({ key: `2026-12-22-rol-admin-contrato-${permissionId}`, roleId: "rol-admin-contrato" as const, permissionId })),
  // El resto de lo que tenía el jefe de mantención, fuera del módulo Mantención, más las pautas (decisión del usuario del
  // 2026-12-23: «todo lo que hacía»). Sólo queda fuera `flota:manage_gps`, que guarda credenciales de toda la empresa.
  ...([
    "p-flot-view", "p-flot-manage-documents", "p-flot-view-gps-history", "p-flot-view-gps-driver", "p-flot-export",
    "p-flot-transfer", "p-flot-decommission", "p-flot-personal-use", "p-fuel-create", "p-fuel-export", "p-wh-stock",
    "p-wh-trace-view", "p-rep-view", "p-ana-view", "p-pur-view", "p-rep-all", "p-rep-catalog", "p-adm-fleet",
    "p-adm-equip", "p-adm-wsinvsrv", "p-mant-schedules-manage",
  ] as const).map((permissionId) => ({ key: `2026-12-23-rol-admin-contrato-${permissionId}`, roleId: "rol-admin-contrato" as const, permissionId })),
  // «Mis pendientes» para los seis roles que ejecutan trabajo del PDTP y no podían abrir la bandeja (decisión del
  // 2026-12-22). El manifiesto de Operaciones se lo da desde el 2026-09-14 (PEND-002), pero sin alta puntual nunca
  // llegó a producción, donde el permiso y los roles ya existían.
  ...(["rol-admin-contrato", "rol-jt", "rol-sup-terreno", "rol-cphs", "rol-gerente-legal", "rol-subgerente-ops"] as const).map((roleId) => ({
    key: `2026-12-22-${roleId}-p-ops-view-work`,
    roleId,
    permissionId: "p-ops-view-work" as const,
  })),
  // Decisión del 2026-12-14. La subgerencia de operaciones descarga el Excel de Flota. Una BD nueva ya se lo daba por el
  // espejo `flota:view` → `flota:export` de `PERMISSION_MIRRORS`; producción no, porque la marca del espejo corre desde
  // 2026-11-15 y el rol recibió `flota:view` después. Réplica de `modules/flota/manifest.ts`.
  { key: "2026-12-14-rol-subgerente-ops-p-flot-export", roleId: "rol-subgerente-ops", permissionId: "p-flot-export" },
  // Oleada 3 de fricciones (2026-12-14, D48). Réplica de los manifiestos de Flota, Combustibles y Mantención: la
  // subgerencia de operaciones ve la flota, el combustible y las OT de todas las faenas. Sólo lectura, sin Panel ni
  // compras.
  { key: "2026-12-14-rol-subgerente-ops-p-flot-view", roleId: "rol-subgerente-ops", permissionId: "p-flot-view" },
  { key: "2026-12-14-rol-subgerente-ops-p-fuel-view", roleId: "rol-subgerente-ops", permissionId: "p-fuel-view" },
  { key: "2026-12-14-rol-subgerente-ops-p-mant-ot-view-all", roleId: "rol-subgerente-ops", permissionId: "p-mant-ot-view-all" },
  // Oleada 2 de fricciones (2026-12-14). Réplica del manifiesto de Prevención: la jefa de Prevención (rol
  // prevencionista) cierra CAPA (AR-7; verificar ≠ cerrar rige para todos) y Legal y RRHH ve e investiga casos
  // reservados de la Ley Karin (AR-9; el acceso al contenido sigue exigiendo membresía y propósito).
  { key: "2026-12-14-rol-prev-p-prev-capa-close", roleId: "rol-prev", permissionId: "p-prev-capa-close" },
  { key: "2026-12-14-rol-gerente-legal-p-prev-reserved-view", roleId: "rol-gerente-legal", permissionId: "p-prev-reserved-view" },
  { key: "2026-12-14-rol-gerente-legal-p-prev-reserved-invest", roleId: "rol-gerente-legal", permissionId: "p-prev-reserved-invest" },
  // Oleada 1 de fricciones (decisión del 2026-12-13). Réplica de los manifiestos de Prevención y Operaciones:
  // el jefe de terreno abre y completa SUS CAPA (D11; el filtro por responsable lo pone el servicio), el supervisor de
  // terreno ve y solicita permisos de trabajo y difunde el evento (D13), y el aprobador de notas de pedido abre «Mis pendientes».
  { key: "2026-12-13-rol-jt-p-prev-capa-view", roleId: "rol-jt", permissionId: "p-prev-capa-view" },
  { key: "2026-12-13-rol-jt-p-prev-capa-complete", roleId: "rol-jt", permissionId: "p-prev-capa-complete" },
  { key: "2026-12-13-rol-sup-terreno-p-prev-permit-view", roleId: "rol-sup-terreno", permissionId: "p-prev-permit-view" },
  { key: "2026-12-13-rol-sup-terreno-p-prev-permit-request", roleId: "rol-sup-terreno", permissionId: "p-prev-permit-request" },
  { key: "2026-12-13-rol-sup-terreno-p-prev-inc-diffuse", roleId: "rol-sup-terreno", permissionId: "p-prev-inc-diffuse" },
  { key: "2026-12-13-rol-aprobador-np-p-ops-view-work", roleId: "rol-aprobador-np", permissionId: "p-ops-view-work" },
  // Mantención en «Mis pendientes» (decisión del usuario del 2026-11-26). La supervisión de faena cierra como
  // «revisado» los registros de su faena (observar ya podía; la regla «no revisas lo que firmaste o ejecutaste»
  // vale para todos, ver `markRecordReviewed`), y el mecánico y la supervisión abren «Mis pendientes»: ahí
  // reciben sus OT y sus registros por revisar. Réplica de `modules/mantencion-equipos/manifest.ts` y
  // `modules/operations/manifest.ts`.
  { key: "2026-11-26-rol-sup-mantencion-p-mant-records-review", roleId: "rol-sup-mantencion", permissionId: "p-mant-records-review" },
  { key: "2026-11-26-rol-sup-mantencion-p-ops-view-work", roleId: "rol-sup-mantencion", permissionId: "p-ops-view-work" },
  { key: "2026-11-26-rol-mecanico-p-ops-view-work", roleId: "rol-mecanico", permissionId: "p-ops-view-work" },
  // El administrador de contrato ve y exporta el Panel de mantención, los
  // registros, el historial y los equipos de sus faenas (alcance por faena).
  // Decisión del usuario del 2026-11-21 (Trinorma).
  { key: "2026-11-21-rol-admin-contrato-p-mant-records-worksite", roleId: "rol-admin-contrato", permissionId: "p-mant-records-worksite" },
  { key: "2026-11-21-rol-admin-contrato-p-mant-export", roleId: "rol-admin-contrato", permissionId: "p-mant-export" },
  // El rol completa la ficha reservada del incidente (identidad y lesión); sin
  // ningún rol con el permiso, el formulario de la vista reservada no lo veía
  // nadie. Decisión del 2026-09-28.
  { key: "2026-09-28-prevencionista-incidents-view-sensitive", roleId: "rol-prev", permissionId: "p-prev-inc-sensitive" },
  // Adquisiciones para la jefatura de faena, al nivel del solicitante de faena:
  // crear y ver sus solicitudes, y recibir en faena. Decisión del 2026-09-28.
  ...(["rol-admin-contrato", "rol-jt", "rol-sup-terreno"] as const).flatMap((roleId) =>
    (["p-req-create", "p-req-own", "p-rec-reg-faena", "p-rec-view"] as const).map((permissionId) => ({
      key: `2026-09-28-${roleId}-${permissionId}`,
      roleId,
      permissionId,
    })),
  ),
  // El administrador de contrato ve y opera Prevención igual que el
  // prevencionista de faena, dentro de sus faenas asignadas, salvo lo que se
  // segrega de la línea de mando en terreno: habilitar el inicio de un permiso
  // de trabajo, revisar inspecciones y cerrar el mes del PDTP (que además
  // habilita registrar actividades ajenas); y el envío mensual de alcotest
  // (N°32), que el catálogo asigna sólo al PRF. Decisión del 2026-09-28.
  ...([
    "p-ppa-view",
    "p-ppa-review",
    "p-ppa-correct",
    "p-prev-alcotest-view",
    "p-prev-alcotest-register",
    "p-prev-cgrd-committee-manage",
    "p-prev-cgrd-meeting-manage",
    "p-prev-camp-v",
    "p-prev-camp-m",
    "p-prev-engage-v",
    "p-prev-engage-m",
    "p-prev-docs-distribute",
    "p-prev-docs-ack",
    "p-prev-ind-close",
    "p-prev-risk-view",
    "p-prev-risk-edit",
    "p-prev-legal-view",
    "p-prev-legal-assess",
    "p-prev-capa-view",
    "p-prev-capa-manage",
    "p-prev-capa-complete",
    "p-prev-inc-triage",
    "p-prev-inc-invest",
    "p-prev-inc-export",
    "p-prev-inc-diffuse",
    "p-prev-train-record",
    "p-prev-permit-verify",
    "p-prev-permit-approve",
    "p-prev-permit-close",
    "p-prev-insp-manage",
    "p-prev-cphs-manage",
    "p-prev-hyg-view",
    "p-prev-hyg-measure",
    "p-prev-hyg-assess",
    "p-prev-emg-manage",
    "p-prev-epp-manage",
    "p-sst-close",
  ] as const).map((permissionId) => ({
    key: `2026-09-28-rol-admin-contrato-prevencion-${permissionId}`,
    roleId: "rol-admin-contrato" as const,
    permissionId,
  })),
  // Mantención solicita repuestos desde la OT (decisión del 2026-11-07): la
  // jefatura crea, envía y ve todas las solicitudes; supervisión de faena y
  // administración de contrato crean, envían y ven las propias. Es la réplica
  // de `modules/repuestos/manifest.ts`; la aprobación no cambia (sigue sólo en
  // jefa_chome y administrador).
  ...(["p-rep-create", "p-rep-own", "p-rep-all", "p-rep-submit"] as const).map((permissionId) => ({
    key: `2026-11-07-rol-jefe-mant-${permissionId}`,
    roleId: "rol-jefe-mant" as const,
    permissionId,
  })),
  ...(["rol-sup-mantencion", "rol-admin-contrato"] as const).flatMap((roleId) =>
    (["p-rep-create", "p-rep-own", "p-rep-submit"] as const).map((permissionId) => ({
      key: `2026-11-07-${roleId}-${permissionId}`,
      roleId,
      permissionId,
    })),
  ),
  // Y la lista de sus solicitudes: jefatura y administración de contrato ya
  // tenían `requests:view_own`; supervisión no, y la lista le daba /forbidden.
  { key: "2026-11-07-rol-sup-mantencion-p-req-own", roleId: "rol-sup-mantencion", permissionId: "p-req-own" },
  // Catálogo de repuestos (fase 2, decisión del 2026-11-09): réplica de
  // `modules/repuestos/manifest.ts`. Lo gestionan administración, secretaría,
  // jefatura y jefe de mantención; el resto sólo lo consulta al pedir/comprar.
  ...(["rol-admin", "rol-sec", "rol-jefa", "rol-jefe-mant"] as const).map((roleId) => ({
    key: `2026-11-09-${roleId}-p-rep-catalog`,
    roleId,
    permissionId: "p-rep-catalog" as const,
  })),
] as const

/**
 * Un permiso que nace de otro más amplio: la primera vez que corre, todo rol y todo usuario que
 * tiene `from` recibe también `to`. Es para cuando una capacidad que colgaba de un permiso general
 * pasa a tener el suyo: los `defaultGrants` sólo conocen los roles del manifiesto, y en producción
 * un administrador pudo haber dado `from` a otros roles o personas desde `/admin/roles`; sin esto,
 * esos perderían la capacidad en silencio. Corre una sola vez (marca en `system_settings`):
 * después manda lo que se ajuste en la UI.
 */
export const PERMISSION_MIRRORS = [
  // Exportar Vehículos e Indicadores GPS (decisión 2026-11-15): el Excel de /flota colgaba de `flota:view`.
  { key: "2026-11-15-flota-export-desde-flota-view", from: "p-flot-view", to: "p-flot-export" },
  // El Excel del stock y del kárdex de Bodega colgaba de `warehouse:view_stock` (decisión 2026-11-16).
  { key: "2026-11-16-warehouse-export-desde-view-stock", from: "p-wh-stock", to: "p-wh-export" },
  // El Excel de cada cierre mensual del PDTP colgaba de `prevention:pdtp:view` (decisión 2026-11-16).
  { key: "2026-11-16-pdtp-export-desde-pdtp-view", from: "p-prev-pdtp-view", to: "p-prev-pdtp-export" },
] as const

/**
 * Permisos que valen para toda persona con cuenta. Los manifiestos sólo conocen los roles del sistema: al estrenarse,
 * estos llegan también a los roles creados en `/admin/roles`. Después manda lo que se ajuste ahí.
 */
const EVERYONE_PERMISSION_IDS = ["p-rrhh-self"] as const

async function applyPermissionMirrors(executor: typeof db | Tx) {
  for (const mirror of PERMISSION_MIRRORS) {
    const marker = `rbac:permission-mirror:${mirror.key}`
    const [done] = await executor.select({ key: systemSettings.key }).from(systemSettings)
      .where(eq(systemSettings.key, marker)).limit(1)
    if (done) continue
    const roleHolders = await executor.select({ roleId: rolePermissions.roleId }).from(rolePermissions)
      .where(eq(rolePermissions.permissionId, mirror.from))
    if (roleHolders.length > 0) {
      await executor.insert(rolePermissions)
        .values(roleHolders.map((holder) => ({ roleId: holder.roleId, permissionId: mirror.to })))
        .onConflictDoNothing()
    }
    const userHolders = await executor.select({ userId: userPermissions.userId }).from(userPermissions)
      .where(eq(userPermissions.permissionId, mirror.from))
    if (userHolders.length > 0) {
      await executor.insert(userPermissions)
        .values(userHolders.map((holder) => ({ userId: holder.userId, permissionId: mirror.to })))
        .onConflictDoNothing()
    }
    await executor.insert(systemSettings)
      .values({ key: marker, value: new Date().toISOString() })
      .onConflictDoNothing()
  }
}

async function applyGrantAdditions(executor: typeof db | Tx) {
  for (const addition of GRANT_ADDITIONS) {
    const marker = `rbac:grant-addition:${addition.key}`
    const [done] = await executor.select({ key: systemSettings.key }).from(systemSettings)
      .where(eq(systemSettings.key, marker)).limit(1)
    if (done) continue
    await executor.insert(rolePermissions)
      .values({ roleId: addition.roleId, permissionId: addition.permissionId })
      .onConflictDoNothing()
    await executor.insert(systemSettings)
      .values({ key: marker, value: new Date().toISOString() })
      .onConflictDoNothing()
  }
}

/**
 * Idempotently seeds system roles/permissions. Accepts an optional transaction
 * executor so callers (e.g. the bootstrap registration) can run it atomically
 * within their own transaction — passing `tx` también evita reentrar en la
 * conexión en montajes de una sola conexión (tests con pglite).
 *
 * **`defaultGrants` son defaults, no estado impuesto.** Los grants de un
 * manifiesto se aplican únicamente la primera vez que aparecen: cuando el
 * permiso es nuevo en esta BD, o cuando el rol es nuevo. De ahí en adelante,
 * quien manda es lo que haya en la BD, así que lo que un administrador ajuste
 * en `/admin/roles` sobrevive a los deploys.
 *
 * Antes esta función borraba **todos** los grants de los 15 roles del sistema y
 * los reinsertaba desde los manifiestos, así que cada `deploy:prod` revertía en
 * silencio cualquier ajuste hecho por la UI —que no advertía nada—.
 *
 * Consecuencias que hay que tener presentes:
 * - Cambiar el `defaultGrants` de un permiso que **ya existe** en producción no
 *   se propaga solo: hay que replicarlo en `/admin/roles`, o declararlo en
 *   `GRANT_ADDITIONS` para que el próximo deploy lo aplique una vez.
 * - Quitar un permiso del manifiesto sin listarlo en `RETIRED_PERMISSION_NAMES`
 *   deja sus grants vivos en la BD. Esa lista es la vía explícita para retirar.
 * - Un permiso nuevo que parte una capacidad de otro existente se declara en
 *   `PERMISSION_MIRRORS`, para que lo reciba quien ya tenía el general.
 */
export async function ensureSystemRbac(executor: typeof db | Tx = db) {
  // Qué existía ANTES de este upsert: es lo que distingue "primera vez que
  // este permiso/rol aparece" (aplicar sus defaults) de "ya estaba, la BD
  // manda" (no tocar sus grants).
  const existingRoleIds = new Set(
    (await executor.select({ id: roles.id }).from(roles)).map((row) => row.id),
  )
  const existingPermissionIds = new Set(
    (await executor.select({ id: permissions.id }).from(permissions)).map((row) => row.id),
  )

  for (const role of SYSTEM_ROLES) {
    await executor.insert(roles).values(role).onConflictDoUpdate({
      target: roles.id,
      set: {
        name: role.name,
        label: role.label,
        description: role.description ?? null,
      },
    })
  }

  for (const permission of SYSTEM_PERMISSIONS) {
    await executor.insert(permissions).values(permission).onConflictDoUpdate({
      target: permissions.id,
      set: {
        name: permission.name,
        module: permission.module,
        description: permission.description ?? null,
      },
    })
  }

  // System role grants are rebuilt below, but direct user grants can otherwise
  // keep a retired permission alive indefinitely. Remove every reference before
  // deleting its permission record so the normal RBAC sync is a full retirement.
  const retiredPermissions = await executor
    .select({ id: permissions.id })
    .from(permissions)
    .where(inArray(permissions.name, [...RETIRED_PERMISSION_NAMES]))
  const retiredPermissionIds = retiredPermissions.map((permission) => permission.id)
  if (retiredPermissionIds.length > 0) {
    await executor.delete(userPermissions).where(inArray(userPermissions.permissionId, retiredPermissionIds))
    await executor.delete(rolePermissions).where(inArray(rolePermissions.permissionId, retiredPermissionIds))
    await executor.delete(permissions).where(inArray(permissions.id, retiredPermissionIds))
  }

  // Solo los grants estrenados en esta corrida. Un permiso nuevo lleva sus
  // defaults a todos los roles que lo declaran, y un rol nuevo estrena todos
  // los suyos (si no, un rol recién agregado al manifiesto nacería sin
  // permisos, porque los que le tocan ya existían en la BD).
  const grantsToSeed = SYSTEM_ROLE_PERMISSIONS.filter((grant) =>
    !existingPermissionIds.has(grant.permissionId) || !existingRoleIds.has(grant.roleId),
  )
  if (grantsToSeed.length > 0) {
    // `onConflictDoNothing` porque el par pudo quedar a medio sembrar por una
    // corrida anterior interrumpida: sembrar de nuevo no debe fallar.
    await executor.insert(rolePermissions).values(grantsToSeed).onConflictDoNothing()
  }
  const forEveryone = [...existingRoleIds].flatMap((roleId) =>
    EVERYONE_PERMISSION_IDS.filter((id) => !existingPermissionIds.has(id)).map((permissionId) => ({ roleId, permissionId })))
  if (forEveryone.length > 0) await executor.insert(rolePermissions).values(forEveryone).onConflictDoNothing()

  await applyGrantAdditions(executor)
  await applyPermissionMirrors(executor)
}

export async function getUserCount() {
  const [row] = await db.select({ value: count() }).from(users)
  return row?.value ?? 0
}

export function generateInvitationToken() {
  return randomBytes(32).toString("base64url")
}

export function hashInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex")
}
