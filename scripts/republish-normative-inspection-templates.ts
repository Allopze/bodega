/**
 * scripts/republish-normative-inspection-templates.ts
 *
 * Publica versiones nuevas de las plantillas de inspección vigentes cuyo texto
 * normativo cambió (CTL-13, auditoría de Prevención 2026-12-09): el marco legal
 * dejó de citar el DS 40/1969, derogado por el DS 44, y la auditoría interna
 * habla de «información de riesgos (art. 15 DS 44)».
 *
 *   APPROVE_ACTOR_USER_ID=<id> npx tsx --env-file=.env.local scripts/republish-normative-inspection-templates.ts
 *   APPROVE_DRY_RUN=true APPROVE_ACTOR_USER_ID=<id> npx tsx ...   (no escribe)
 *   (en producción: bundle esbuild por stdin, como los demás scripts pdtp:*)
 *
 * Detecta lo mismo que la pantalla («Catálogo actualizado», `definitionDrifted`):
 * una plantilla APROBADA cuyo `contentHash` ya no coincide con la definición en
 * código. Para cada una incorpora, por `importInspectionTemplate` (el camino de
 * «Incorporar» de la UI), un BORRADOR con la etiqueta `<anterior>-n1`; la
 * `version` de la definición NO se toca porque es la revisión del anexo oficial.
 * Después aprueba, con `approveInspectionTemplate`, los borradores que no
 * dependen de un anexo oficial; ese acto reemplaza a la vigente anterior del
 * mismo código y reasigna programas y ejecuciones planificadas. Los borradores
 * que sí dependen de un anexo oficial quedan esperando que se vincule la
 * planilla y se declare la paridad (no se firma por otra persona).
 *
 * Quien corre el script queda como aprobador (`approved_by_user_id` es
 * constancia SST): el actor debe tener `prevention:inspections:approve` y
 * `prevention:inspections:manage`. Es la misma operación que hacer a mano
 * Inspecciones > Plantillas > «Aprobar plantillas base».
 *
 * Idempotente: no crea un borrador si ya hay uno con el contenido actual y no
 * toca lo ya aprobado.
 */
import { eq } from "drizzle-orm"
import { db } from "@/db"
import {
  permissions as permissionsTable,
  preventionInspectionTemplates,
  rolePermissions,
  roles,
  userPermissions,
  userRoles,
  users,
} from "@/db/schema"
import { CHECKLIST_DEFINITIONS } from "@/lib/sst/definitions"
import { approveInspectionTemplate, importInspectionTemplate, type InspectionAccess } from "@/lib/services/prevention-inspections"
import { contentHashOf } from "@/lib/services/prevention-inspections/templates"

const DRY_RUN = process.env.APPROVE_DRY_RUN === "true"

async function resolvePermissions(userId: string): Promise<string[]> {
  const fromRoles = await db.select({ name: permissionsTable.name })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
    .where(eq(userRoles.userId, userId))
  const direct = await db.select({ name: permissionsTable.name })
    .from(userPermissions)
    .innerJoin(permissionsTable, eq(permissionsTable.id, userPermissions.permissionId))
    .where(eq(userPermissions.userId, userId))
  return [...new Set([...fromRoles, ...direct].map((row) => row.name))].sort()
}

async function main() {
  const userId = process.env.APPROVE_ACTOR_USER_ID?.trim()
  if (!userId) throw new Error("Falta APPROVE_ACTOR_USER_ID: aprobar una plantilla queda firmado con nombre y fecha.")
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1)
  if (!user) throw new Error(`El usuario ${userId} no existe.`)
  const permissions = await resolvePermissions(userId)
  for (const needed of ["prevention:inspections:approve", "prevention:inspections:manage"]) {
    if (!permissions.includes(needed)) throw new Error(`El usuario ${userId} no tiene '${needed}'.`)
  }
  const access: InspectionAccess = { userId, scope: { mode: "all", ids: [] }, permissions }

  console.log(`Plantillas con texto normativo actualizado: ${DRY_RUN ? "[DRY RUN]" : "aplicando"}`)
  const all = await db.select().from(preventionInspectionTemplates)
  const approved = all.filter((row) => row.status === "approved" && row.sourceDefinitionCode)
  let created = 0
  let approvedNow = 0
  let waiting = 0
  for (const old of approved) {
    const definition = CHECKLIST_DEFINITIONS[old.sourceDefinitionCode!]
    if (!definition || contentHashOf(definition) === old.contentHash) continue
    const label = `${old.code}@${old.versionLabel}`
    const newLabel = `${old.versionLabel}-n1`
    // ¿Ya existe el borrador (o la versión) con el contenido actual?
    let next = all.find((row) => row.code === old.code && row.contentHash === contentHashOf(definition) && row.status !== "superseded")
    if (!next) {
      if (DRY_RUN) { console.log(`  → ${label}: se incorporaría ${newLabel}.`); created++; continue }
      next = await importInspectionTemplate({
        definitionCode: old.sourceDefinitionCode,
        versionLabel: newLabel,
        kind: old.kind,
        pdtpActivityNumbers: Array.isArray(old.pdtpActivityNumbers) ? old.pdtpActivityNumbers : [],
        pdtpReviewActivityNumbers: Array.isArray(old.pdtpReviewActivityNumbers) ? old.pdtpReviewActivityNumbers : [],
      }, access)
      console.log(`  + ${label}: borrador ${newLabel} incorporado.`)
      created++
    }
    if (next.status !== "draft") continue
    if (next.provenanceKind === "official_document") {
      console.log(`  · ${next.code}@${next.versionLabel}: depende de un anexo oficial; falta vincular la planilla y declarar la paridad antes de aprobar.`)
      waiting++
      continue
    }
    if (DRY_RUN) { console.log(`  → ${next.code}@${next.versionLabel}: se aprobaría.`); approvedNow++; continue }
    await approveInspectionTemplate({
      templateId: next.id,
      expectedVersion: next.version,
      reason: "Actualización normativa: marco legal al DS 44 e información de riesgos del art. 15 DS 44.",
    }, access)
    console.log(`  ✓ ${next.code}@${next.versionLabel}: aprobada; la vigente anterior quedó reemplazada.`)
    approvedNow++
  }
  console.log(`Resumen: ${created} borradores ${DRY_RUN ? "por incorporar" : "incorporados"}, ${approvedNow} ${DRY_RUN ? "por aprobar" : "aprobados"}, ${waiting} esperan anexo oficial.`)
  process.exit(0)
}

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  main().catch((e) => { console.error(e); process.exit(1) })
}
