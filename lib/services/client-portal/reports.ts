import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { clientReports, clients, contracts, users, worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { MimeType, validateFileBuffer } from "@/lib/file-validation"
import { nanoid } from "@/lib/id"
import { createClientReportPath, resolveClientReportFile, resolveClientReportsDir } from "@/lib/storage/config"
import { mkdirp, readBuffer, removeFile, writeBuffer } from "@/lib/storage/helpers"
import { CLIENT_REPORT_MAX_MB, publishClientReportSchema } from "@/lib/validation/client-portal"
import { getPortalBlocks } from "./settings"
import { ClientPortalError, invalidFields, issuesByField, type MandantesActor } from "./actor"
import { listClientContracts, openClientName, type ClientContract } from "./scope"
import { openingsByReport, type ReportOpening } from "./visits"

/**
 * Informes que Chome publica a un mandante. Este servicio no revisa permisos (`mandantes:publish`, en las acciones); sí
 * el alcance de faenas de quien publica o retira.
 */

/** PDF, Word y Excel: lo que un mandante pide. Ninguno puede traer macros (`validateFileBuffer`). */
const REPORT_MIMES: ReadonlySet<string> = new Set(["application/pdf", ...MimeType.OFFICE])

/* ── Para qué faena o contrato ───────────────────────────────────────────── */

export interface ReportTarget {
  /** `todas`, `faena:<id>` o `contrato:<id>`. */
  value: string
  label: string
  worksiteId: string | null
  contractId: string | null
}

/**
 * A qué puede corresponder un informe de este mandante, según las faenas de quien publica. El contrato se ofrece sólo
 * donde la faena tiene más de uno con él. Incluye los cerrados: el informe del último mes llega después del cierre.
 */
export async function listReportTargets(clientId: string, scope: string[] | "all"): Promise<ReportTarget[]> {
  return reportTargets(await listClientContracts({ clientIds: [clientId], worksites: scope }), scope)
}

/** Lo mismo, con los contratos de UN mandante ya leídos. */
export function reportTargets(rows: readonly ClientContract[], scope: string[] | "all"): ReportTarget[] {
  const byWorksite = new Map<string, ClientContract[]>()
  for (const row of rows) if (row.worksiteId) byWorksite.set(row.worksiteId, [...(byWorksite.get(row.worksiteId) ?? []), row])

  const targets: ReportTarget[] = []
  if (scope === "all" && rows.length > 0 && byWorksite.size !== 1) {
    targets.push({ value: "todas", label: "Todas sus faenas", worksiteId: null, contractId: null })
  }
  for (const [worksiteId, list] of byWorksite) {
    const name = list[0]!.worksiteName ?? "Faena"
    targets.push({ value: `faena:${worksiteId}`, label: list.length > 1 ? `${name}, toda la faena` : name, worksiteId, contractId: null })
    if (list.length < 2) continue
    for (const contract of list) {
      targets.push({
        value: `contrato:${contract.id}`, worksiteId, contractId: contract.id,
        label: `${name} · ${contract.name}${contract.status === "closed" ? " (cerrado)" : ""}`,
      })
    }
  }
  return targets
}

/* ── Lectura ─────────────────────────────────────────────────────────────── */

export interface PublishedReport {
  id: string
  title: string
  /** «Cholguán · Residuos», «Cholguán» o «Todas sus faenas». */
  scopeLabel: string
  fileName: string
  fileSize: number
  publishedAt: string
}

export interface StaffReport extends PublishedReport {
  publishedByName: string
  withdrawnAt: string | null
  openings: ReportOpening[]
}

const columns = {
  id: clientReports.id, title: clientReports.title, fileName: clientReports.fileName, fileSize: clientReports.fileSize,
  publishedAt: clientReports.publishedAt, withdrawnAt: clientReports.withdrawnAt, publishedByName: users.name,
  worksiteName: worksites.name, contractName: contracts.name,
}

async function selectReports(where: ReturnType<typeof and>) {
  const rows = await db.select(columns).from(clientReports)
    .innerJoin(users, eq(users.id, clientReports.publishedByUserId))
    .leftJoin(worksites, eq(worksites.id, clientReports.worksiteId))
    .leftJoin(contracts, eq(contracts.id, clientReports.contractId))
    .where(where)
    .orderBy(desc(clientReports.publishedAt), desc(clientReports.id))
  return rows.map(({ worksiteName, contractName, ...row }) => ({
    ...row,
    scopeLabel: worksiteName ? [worksiteName, contractName].filter(Boolean).join(" · ") : "Todas sus faenas",
  }))
}

/** Lo que ve el mandante: sus informes publicados y no retirados, sin decir quién los subió. */
export async function listPublishedReports(clientId: string): Promise<PublishedReport[]> {
  const rows = await selectReports(and(eq(clientReports.clientId, clientId), isNull(clientReports.withdrawnAt)))
  return rows.map(({ id, title, scopeLabel, fileName, fileSize, publishedAt }) => ({ id, title, scopeLabel, fileName, fileSize, publishedAt }))
}

/** Lo que ve Chome: también los retirados y quién abrió cada uno. */
export async function listStaffReports(clientId: string, scope: string[] | "all"): Promise<StaffReport[]> {
  const rows = await selectReports(and(eq(clientReports.clientId, clientId), worksiteScopeSqlFor(scope, clientReports.worksiteId)))
  const openings = await openingsByReport(rows.map((row) => row.id))
  return rows.map((row) => ({ ...row, openings: openings.get(row.id) ?? [] }))
}

export type LatestReport = Pick<StaffReport, "id" | "title" | "publishedAt" | "openings">

/** El último informe de cada mandante que sigue en su portal. */
export async function latestReportByClient(clientIds: string[], scope: string[] | "all"): Promise<Map<string, LatestReport>> {
  const rows = await db.selectDistinctOn([clientReports.clientId], {
    clientId: clientReports.clientId, id: clientReports.id, title: clientReports.title, publishedAt: clientReports.publishedAt,
  })
    .from(clientReports)
    .where(and(inArray(clientReports.clientId, clientIds), isNull(clientReports.withdrawnAt), worksiteScopeSqlFor(scope, clientReports.worksiteId)))
    .orderBy(clientReports.clientId, desc(clientReports.publishedAt), desc(clientReports.id))
  const openings = await openingsByReport(rows.map((row) => row.id))
  return new Map(rows.map(({ clientId, id, title, publishedAt }) => [clientId, { id, title, publishedAt, openings: openings.get(id) ?? [] }]))
}

/** Quién pide el archivo: una persona del mandante (el suyo, sin retirados y con el portal abierto) o alguien de Chome (sus faenas). */
export type ReportViewer = { portalClientId: string } | { worksites: string[] | "all" }

/** El archivo, o null si no existe para quien lo pide. */
export async function readReportFile(reportId: string, viewer: ReportViewer): Promise<{ fileName: string; mimeType: string; bytes: Buffer } | null> {
  const [report] = await db.select({ filePath: clientReports.filePath, fileName: clientReports.fileName, mimeType: clientReports.mimeType })
    .from(clientReports)
    .innerJoin(clients, eq(clients.id, clientReports.clientId))
    .where(and(
      eq(clientReports.id, reportId),
      "portalClientId" in viewer
        ? and(eq(clientReports.clientId, viewer.portalClientId), isNull(clientReports.withdrawnAt), eq(clients.isActive, true))
        : worksiteScopeSqlFor(viewer.worksites, clientReports.worksiteId),
    ))
    .limit(1)
  const absolutePath = report && resolveClientReportFile(report.filePath)
  if (!absolutePath) return null
  return { fileName: report.fileName, mimeType: report.mimeType, bytes: await readBuffer(absolutePath) }
}

/* ── Publicar y retirar ──────────────────────────────────────────────────── */

function checkFile(file: { name: string; bytes: Uint8Array } | null): { mimeType: string; extension: string } | { error: string } {
  if (!file || file.bytes.byteLength === 0) return { error: "Elige el archivo del informe" }
  if (file.bytes.byteLength > CLIENT_REPORT_MAX_MB * 1024 * 1024) return { error: `El archivo pesa más de ${CLIENT_REPORT_MAX_MB} MB` }
  // El tipo sale de los primeros bytes, no de lo que declara el navegador.
  const { mimeType, error } = validateFileBuffer(file.bytes, file.bytes.byteLength, REPORT_MIMES, file.name)
  if (error) return { error }
  // Word y Excel ya se cotejan con su extensión; el PDF, aquí: el mandante lo recibe con el nombre que trae.
  const extension = /\.[a-z0-9]+$/i.exec(file.name)?.[0].toLowerCase() ?? ""
  if (mimeType === "application/pdf" && extension !== ".pdf") return { error: "El archivo es un PDF, pero su nombre no termina en .pdf" }
  return { mimeType, extension }
}

export async function publishClientReport(
  actor: MandantesActor,
  input: unknown,
  file: { name: string; bytes: Uint8Array } | null,
): Promise<{ id: string; clientName: string }> {
  const parsed = publishClientReportSchema.safeParse(input)
  const checked = checkFile(file)
  if (!parsed.success || !file || "error" in checked) {
    throw invalidFields({ ...(parsed.success ? {} : issuesByField(parsed.error)), ...("error" in checked ? { file: checked.error } : {}) })
  }
  const { clientId, title } = parsed.data
  const { mimeType, extension } = checked
  const target = (await listReportTargets(clientId, actor.worksites)).find((option) => option.value === parsed.data.target)
  if (!target) throw invalidFields({ target: "Elige para qué faena o contrato es" })
  const clientName = await openClientName(clientId)
  if (!(await getPortalBlocks(clientId)).includes("informes")) {
    throw new ClientPortalError(`${clientName} no ve informes en su portal. Actívalos primero en Administración › Portal de mandantes.`)
  }

  const id = nanoid()
  // En disco va el id y no el nombre del archivo: puede traer nombres de personas o repetirse.
  const filePath = createClientReportPath(`${id}${extension}`)
  const absolutePath = resolveClientReportFile(filePath)!
  await mkdirp(resolveClientReportsDir())
  await writeBuffer(absolutePath, Buffer.from(file.bytes))
  try {
    await db.transaction(async (tx) => {
      const row = {
        id, clientId, worksiteId: target.worksiteId, contractId: target.contractId, title,
        fileName: file.name.slice(-200), fileSize: file.bytes.byteLength,
      }
      await tx.insert(clientReports).values({ ...row, filePath, mimeType, publishedByUserId: actor.userId })
      await recordAudit({
        userId: actor.userId, userEmail: actor.email ?? undefined, action: "create", entityType: "client_report", entityId: id,
        worksiteId: target.worksiteId, newState: row, reason: "Publicado al mandante",
      }, tx)
    })
  } catch (cause) {
    await removeFile(absolutePath).catch(() => undefined)
    throw cause
  }
  return { id, clientName }
}

/** Lo saca del portal. La fila y el archivo quedan: pudo haberse visto. */
export async function withdrawClientReport(actor: MandantesActor, reportId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [report] = await tx.update(clientReports)
      .set({ withdrawnAt: new Date().toISOString(), withdrawnByUserId: actor.userId })
      .where(and(eq(clientReports.id, reportId), isNull(clientReports.withdrawnAt), worksiteScopeSqlFor(actor.worksites, clientReports.worksiteId)))
      .returning({ title: clientReports.title, clientId: clientReports.clientId, worksiteId: clientReports.worksiteId })
    if (!report) throw new ClientPortalError("Ese informe ya no está publicado. Recarga la página.")
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "cancel", entityType: "client_report", entityId: reportId,
      worksiteId: report.worksiteId, oldState: { title: report.title, clientId: report.clientId }, reason: "Retirado del portal del mandante",
    }, tx)
  })
}
