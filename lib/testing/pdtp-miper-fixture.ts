import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { legalRepresentativeStatement, LEGAL_REPRESENTATIVE_ACTING_AS } from "@/lib/prevention/pdtp/legal-representative"

/** Firma del paso legal con la declaración del representante legal (PRG-02). */
export const LEGAL_DECLARATION = {
  actingAs: LEGAL_REPRESENTATIVE_ACTING_AS,
  actingAsStatement: legalRepresentativeStatement("la empresa"),
} as const

export type FixtureRisk = {
  key: string
  probability: number
  consequence: number
  controlledStatus?: "yes" | "no"
  /** Medidas del riesgo (0 = sin medidas). Por defecto 1. */
  controls?: number
}

/** Importante (P×C = 8) y no controlado: exige vínculo al programa. */
export const IMPORTANT_RISK = { probability: 2, consequence: 4 } as const
/** Intolerable (P×C = 16): exige vínculo al programa. */
export const INTOLERABLE_RISK = { probability: 4, consequence: 4 } as const

const AUTHOR = "miper-fixture-user"
const METHODOLOGY = "miper-fixture-methodology"

/**
 * Siembra la MIPER vigente (publicada) de una faena, con los riesgos pedidos y
 * sus medidas. Sin riesgos exigidos, deja la compuerta del programa (PRG-01)
 * satisfecha: es lo que necesitan las pruebas del ciclo de vida que no hablan
 * de la MIPER.
 */
export async function seedPublishedMiper(
  database: unknown,
  worksiteId: string,
  options: { risks?: FixtureRisk[]; period?: number | null } = {},
) {
  // Las pruebas pasan su cliente PGlite (compatible en tiempo de ejecución).
  const db = database as DB
  await db.insert(schema.users).values({ id: AUTHOR, name: "Autora MIPER", email: "miper-fixture@test.cl", hashedPassword: "x", isActive: true }).onConflictDoNothing()
  await db.insert(schema.preventionRiskMethodologies).values({
    id: METHODOLOGY, code: "ISP-FIX", name: "Matriz de prueba", versionLabel: "v1", kind: "primary",
    authoritySource: "ISP", createdByUserId: AUTHOR,
  }).onConflictDoNothing()
  const matrixId = `miper-fixture-matrix-${worksiteId}`
  await db.insert(schema.preventionRiskMatrices).values({
    id: matrixId, worksiteId, matrixVersion: 1, title: `MIPER ${worksiteId}`, status: "published",
    methodologyId: METHODOLOGY, methodologySnapshot: {}, period: options.period ?? null,
    revisionReason: "Versión inicial de la matriz para la prueba.",
    participationSummary: "Participación documentada del comité paritario.",
    consultationEvidenceReference: "acta-consulta-fixture",
    effectiveFrom: "2026-01-02", reviewDueAt: "2027-01-02",
    createdByUserId: AUTHOR, reviewedByUserId: AUTHOR, approvedByUserId: AUTHOR, publishedByUserId: AUTHOR,
    publishedAt: "2026-01-02T12:00:00.000Z", publishedHashSha256: "c".repeat(64),
  })
  const entries: Array<{ key: string; entryId: string; controlIds: string[] }> = []
  for (const risk of options.risks ?? []) {
    const entryId = `miper-fixture-entry-${worksiteId}-${risk.key}`
    await db.insert(schema.preventionRiskEntries).values({
      id: entryId, matrixId, hazardCode: `HZ-${risk.key}`, hazard: `Peligro ${risk.key}`,
      probability: risk.probability, consequence: risk.consequence, controlledStatus: risk.controlledStatus ?? null,
    })
    const controlIds: string[] = []
    for (let index = 0; index < (risk.controls ?? 1); index++) {
      const controlId = `miper-fixture-control-${worksiteId}-${risk.key}-${index}`
      await db.insert(schema.preventionRiskControls).values({
        id: controlId, riskEntryId: entryId, description: `Medida ${index + 1} de ${risk.key}`, hierarchy: "engineering",
      })
      controlIds.push(controlId)
    }
    entries.push({ key: risk.key, entryId, controlIds })
  }
  return { matrixId, entries }
}

/** Borra lo que siembra `seedPublishedMiper`, en el orden que piden las FK (antes de borrar faenas y usuarios). */
export async function clearPublishedMipers(database: unknown) {
  const db = database as DB
  await db.delete(schema.preventionPdtpSourceLinks)
  await db.delete(schema.preventionRiskControls)
  await db.delete(schema.preventionRiskEntries)
  await db.delete(schema.preventionRiskMatrices)
  await db.delete(schema.preventionRiskMethodologies)
}

/**
 * Siembra una MIPER vigente sin riesgos exigidos en cada faena que todavía no la
 * tiene. Para las pruebas del ciclo de vida que arman sus faenas por su cuenta.
 */
export async function seedMissingPublishedMipers(database: unknown) {
  const db = database as DB
  const [sites, matrices] = await Promise.all([
    db.select({ id: schema.worksites.id }).from(schema.worksites),
    db.select({ worksiteId: schema.preventionRiskMatrices.worksiteId }).from(schema.preventionRiskMatrices),
  ])
  const have = new Set(matrices.map((row) => row.worksiteId))
  for (const site of sites) if (!have.has(site.id)) await seedPublishedMiper(db, site.id)
}
