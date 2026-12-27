/**
 * Siembra común de las pruebas PGlite de Recursos Humanos. Todo inventado.
 *
 * Faena A abierta en Chome y faena B todavía en Talana:
 *
 * | Clave | Quién es |
 * | --- | --- |
 * | `ana` | Trabajadora de A. Jefatura: Luis. Saldo 20 normales y 2 progresivos |
 * | `luis` | Jefatura directa de Ana, Pedro y Tomás. En A, sin jefatura propia: lo suyo va a la faena |
 * | `pedro` | Trabajador de A sin cuenta |
 * | `marta` | Administradora de contrato de A, con ficha en A y sin jefatura |
 * | `paula` | Recursos Humanos (global), con ficha en A |
 * | `tomas` | Trabajador de B: sus ausencias siguen en Talana. Jefatura: Luis |
 * | `bruno` | Administrador de contrato de B, cuenta sin ficha |
 * | `admin` | Administrador del sistema, cuenta sin ficha |
 */
import type { Session } from "next-auth"
import type { PgliteDatabase } from "drizzle-orm/pglite"
import * as schema from "@/db/schema"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import type { HrActor } from "@/lib/hr/types"
import { computeRutDv } from "@/lib/rut"

export const HR_OPEN_WORKSITE = "ws-hr-a"
export const HR_CLOSED_WORKSITE = "ws-hr-b"
/** Día del saldo inicial de todos los de la faena abierta. */
export const HR_OPENING_ON = "2026-12-01"
const CREATED_AT = "2026-12-01T12:00:00Z"

interface CastMember {
  firstName: string
  lastName: string
  worksiteId: string | null
  manager?: string
  role?: string
  /** Faenas asignadas a la cuenta. */
  assigned?: string[]
  hiredOn?: string
}

const CAST = {
  ana:   { firstName: "Ana", lastName: "Soto", worksiteId: HR_OPEN_WORKSITE, manager: "luis", role: "trabajador", assigned: [HR_OPEN_WORKSITE], hiredOn: "2020-03-01" },
  luis:  { firstName: "Luis", lastName: "Rojas", worksiteId: HR_OPEN_WORKSITE, role: "trabajador", assigned: [HR_OPEN_WORKSITE], hiredOn: "2010-05-15" },
  pedro: { firstName: "Pedro", lastName: "Lagos", worksiteId: HR_OPEN_WORKSITE, manager: "luis", hiredOn: "2025-08-01" },
  marta: { firstName: "Marta", lastName: "Díaz", worksiteId: HR_OPEN_WORKSITE, role: "admin_contrato", assigned: [HR_OPEN_WORKSITE], hiredOn: "2018-01-10" },
  paula: { firstName: "Paula", lastName: "Vera", worksiteId: HR_OPEN_WORKSITE, role: "gerente_legal_rrhh", hiredOn: "2019-07-01" },
  tomas: { firstName: "Tomás", lastName: "Gil", worksiteId: HR_CLOSED_WORKSITE, manager: "luis", role: "trabajador", assigned: [HR_CLOSED_WORKSITE], hiredOn: "2022-02-01" },
  bruno: { firstName: "Bruno", lastName: "Mora", worksiteId: null, role: "admin_contrato", assigned: [HR_CLOSED_WORKSITE] },
  admin: { firstName: "Administrador", lastName: "Sistema", worksiteId: null, role: "administrador" },
} satisfies Record<string, CastMember>

export type HrCastKey = keyof typeof CAST
const cast = CAST as Record<HrCastKey, CastMember>
const KEYS = Object.keys(CAST) as HrCastKey[]

export const hrWorkerId = (key: HrCastKey) => `w-hr-${key}`
export const hrUserId = (key: HrCastKey) => `u-hr-${key}`
export const hrName = (key: HrCastKey) => `${cast[key].firstName} ${cast[key].lastName}`

const permissionName = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission.name]))
const roleOf = (key: HrCastKey) => SYSTEM_ROLES.find((role) => role.name === cast[key].role)

/** Sesión con los permisos reales de su rol. */
export function hrSession(key: HrCastKey): Session {
  const role = roleOf(key)
  if (!role) throw new Error(`${key} no tiene cuenta en la siembra`)
  const permissions = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === role.id).map((grant) => permissionName.get(grant.permissionId)!)
  return {
    expires: "2099-01-01T00:00:00Z",
    user: {
      id: hrUserId(key), name: hrName(key), email: `${key}@hr.test`, roles: [role.name], permissions,
      worksiteIds: cast[key].assigned ?? [], primaryWorksiteId: cast[key].assigned?.[0] ?? null,
      avatarColor: null, isActive: true, isGlobal: role.isGlobal,
    },
  }
}

export function hrActor(key: HrCastKey): HrActor {
  const session = hrSession(key)
  return {
    userId: session.user.id, name: hrName(key), workerId: cast[key].worksiteId ? hrWorkerId(key) : null,
    permissions: session.user.permissions, scope: resolveWorksiteScope(session),
  }
}

/** Siembra roles, faenas, personas, cuentas y saldos iniciales. Se llama una vez, con las migraciones ya aplicadas. */
export async function seedHrFixture(db: PgliteDatabase<typeof schema>): Promise<void> {
  await db.insert(schema.roles).values(SYSTEM_ROLES).onConflictDoNothing()
  await db.insert(schema.permissions).values(SYSTEM_PERMISSIONS).onConflictDoNothing()
  await db.insert(schema.rolePermissions).values(SYSTEM_ROLE_PERMISSIONS).onConflictDoNothing()
  await db.insert(schema.worksites).values([
    { id: HR_OPEN_WORKSITE, name: "Faena A", code: "HR-A", isActive: true, createdAt: CREATED_AT, updatedAt: CREATED_AT },
    { id: HR_CLOSED_WORKSITE, name: "Faena B", code: "HR-B", isActive: true, createdAt: CREATED_AT, updatedAt: CREATED_AT },
  ])
  const withWorker = KEYS.filter((key) => cast[key].worksiteId)
  await db.insert(schema.workers).values(withWorker.map((key, index) => ({
    id: hrWorkerId(key), rut: `${91000001 + index}-${computeRutDv(String(91000001 + index))}`,
    firstName: cast[key].firstName, lastName: cast[key].lastName, position: "Cargo de prueba", worksiteId: cast[key].worksiteId!,
  })))
  const withAccount = KEYS.filter((key) => cast[key].role)
  await db.insert(schema.users).values(withAccount.map((key) => ({
    id: hrUserId(key), name: hrName(key), email: `${key}@hr.test`, hashedPassword: "hash", isActive: true,
    workerId: cast[key].worksiteId ? hrWorkerId(key) : null, createdAt: CREATED_AT, updatedAt: CREATED_AT,
  })))
  await db.insert(schema.userRoles).values(withAccount.map((key) => ({ userId: hrUserId(key), roleId: roleOf(key)!.id })))
  await db.insert(schema.worksiteUsers).values(withAccount.flatMap((key) =>
    (cast[key].assigned ?? []).map((worksiteId) => ({ userId: hrUserId(key), worksiteId, isPrimary: true }))))

  await db.insert(schema.hrWorksites).values({ worksiteId: HR_OPEN_WORKSITE, absencesSource: "chome", openedAt: CREATED_AT, openedByUserId: hrUserId("paula") })
  await db.insert(schema.hrPeople).values(withWorker.map((key, index) => {
    const open = cast[key].worksiteId === HR_OPEN_WORKSITE
    return {
      workerId: hrWorkerId(key), talanaPersonId: 9000 + index, personalEmail: `${key}@correo.test`, seniorityOn: cast[key].hiredOn ?? null,
      managerWorkerId: cast[key].manager ? hrWorkerId(cast[key].manager as HrCastKey) : null,
      absencesSource: open ? "chome" : "talana", absencesSwitchedAt: open ? CREATED_AT : null, absencesSwitchedByUserId: open ? hrUserId("paula") : null,
    }
  }))
  // Se leyeron de Talana la mañana de ese día.
  const opening = { kind: "apertura", effectiveOn: HR_OPENING_ON, createdAt: `${HR_OPENING_ON}T09:45:00Z`, updatedAt: `${HR_OPENING_ON}T09:45:00Z` }
  await db.insert(schema.hrVacationEntries).values(withWorker.flatMap((key) => [
    { id: `open-n-${key}`, workerId: hrWorkerId(key), bucket: "normal", days: 20, ...opening },
    { id: `open-p-${key}`, workerId: hrWorkerId(key), bucket: "progresivo", days: key === "ana" ? 2 : 0, ...opening },
  ]))
}
