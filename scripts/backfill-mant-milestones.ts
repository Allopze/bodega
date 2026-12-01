/**
 * scripts/backfill-mant-milestones.ts
 *
 * Fija el hito de cada preventiva vigente y de cada preventiva declarada de Mantención (UI-PAN-6: la
 * pendiente se hace siempre). La regla y el algoritmo viven en `lib/mantencion/milestones-resolve.ts`
 * y `lib/services/mantencion/milestones-backfill.ts`; esto es sólo el punto de entrada.
 *
 *   npm run db:backfill-mant-milestones                # aplica (también al final de db:migrate)
 *   npm run db:backfill-mant-milestones:dry-run        # ensayo: no escribe
 *   npm run db:backfill-mant-milestones:dry-run -- --report ./hitos.xlsx
 *
 * MODO. Sin banderas es un ENSAYO y no escribe (el modo por defecto es el seguro). `--apply` (o
 * `MILESTONES_BACKFILL_APPLY=true`) escribe. `MILESTONES_BACKFILL_DRY_RUN=true` fuerza el ensayo aunque
 * se pida aplicar. En producción corre en el servicio `migrate` de docker-compose con `--apply`, después
 * de la migración 0407 (producción no corre `npm run db:migrate`).
 *
 * Idempotente y barato cuando no hay nada que hacer: lo que ya tiene hito no se reescribe, y las
 * preventivas por confirmar se reevalúan sin cambiar si siguen sin quedar determinadas. Una transacción
 * por equipo, con el candado del perfil. El log trae conteos y códigos, nunca datos de equipos: el
 * detalle (equipo por equipo, antes y después) sale sólo en el libro `.xlsx` de `--report`, que se
 * revisa con jefatura antes de desplegar.
 */
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import ExcelJS from "exceljs"
import { backfillMilestones, type MilestonesBackfillReport } from "@/lib/services/mantencion/milestones-backfill"
import { MILESTONE_REVIEW_LABELS, type MilestoneReviewCode } from "@/lib/mantencion/milestones"

const STATE_LABEL: Record<string, string> = {
  vencida: "Vencida", proxima: "Próxima", al_dia: "Al día", sin_preventiva: "Sin preventiva", sin_lecturas: "Sin lecturas", sin_pauta: "Sin pauta", baja: "Baja",
}

function argValue(name: string): string | null {
  const at = process.argv.indexOf(name)
  return at >= 0 ? process.argv[at + 1] ?? null : null
}

export function resolveMode(argv: readonly string[], env: Record<string, string | undefined>): { dryRun: boolean } {
  if (env.MILESTONES_BACKFILL_DRY_RUN === "true") return { dryRun: true }
  return { dryRun: !(argv.includes("--apply") || env.MILESTONES_BACKFILL_APPLY === "true") }
}

/** El libro del ensayo (regla de exportaciones del repo: Excel): resumen, por confirmar, antes y después, y distribución del atraso. */
export async function buildReportWorkbook(report: MilestonesBackfillReport): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook()
  const summary = workbook.addWorksheet("Resumen")
  summary.columns = [{ header: "Dato", key: "k", width: 52 }, { header: "Valor", key: "v", width: 18 }]
  const rows: Array<[string, string | number]> = [
    ["Modo", report.modo],
    ["Equipos con preventivas o declarada", report.equipos],
    ["Preventivas vigentes", report.preventivas.total],
    ...Object.entries(report.preventivas.porBase).map(([basis, n]): [string, number] => [`  · ${basis}`, n]),
    ...Object.entries(report.preventivas.porRevision).map(([code, n]): [string, number] => [`  · por confirmar: ${MILESTONE_REVIEW_LABELS[code as MilestoneReviewCode] ?? code}`, n]),
    ["Filas que escribe esta corrida", report.preventivas.escritas],
    ["Declaradas", report.declaradas.total],
    ["  · con hito", report.declaradas.conHito],
    ["  · hito fijado ahora", report.declaradas.fijadasAhora],
    ["  · por confirmar", report.declaradas.porConfirmar],
    ["Equipos que cambian de estado (vencida / próxima / al día)", report.estados.cambianEstado],
    ["Equipos que cambian de próxima mantención", report.estados.cambianProxima],
    ["Preventivas vigentes sin fila de hito", report.sinFila],
  ]
  for (const [k, v] of rows) summary.addRow({ k, v })
  summary.getRow(1).font = { bold: true }

  const review = workbook.addWorksheet("Por confirmar")
  review.columns = [
    { header: "Equipo", key: "code", width: 12 }, { header: "Folio", key: "folio", width: 16 }, { header: "Fecha", key: "date", width: 12 },
    { header: "Lectura", key: "reading", width: 12 }, { header: "Servicio registrado", key: "service", width: 18 }, { header: "Hito propuesto", key: "due", width: 15 },
    { header: "Motivo", key: "reason", width: 80 },
  ]
  for (const record of report.registrosDetalle ?? []) {
    if (record.basis !== "por_confirmar") continue
    review.addRow({
      code: record.code, folio: record.folio ?? "", date: record.workDate, reading: record.reading, service: record.service, due: record.due,
      reason: MILESTONE_REVIEW_LABELS[record.reviewCode as MilestoneReviewCode] ?? record.reviewCode ?? "",
    })
  }
  review.getRow(1).font = { bold: true }

  const states = workbook.addWorksheet("Antes y después")
  states.columns = [
    { header: "Equipo", key: "code", width: 12 }, { header: "Patente", key: "plate", width: 12 }, { header: "Faena", key: "worksite", width: 22 }, { header: "Unidad", key: "unit", width: 8 },
    { header: "Próxima antes", key: "nb", width: 14 }, { header: "Faltan antes", key: "rb", width: 14 }, { header: "Estado antes", key: "sb", width: 14 },
    { header: "Próxima después", key: "na", width: 16 }, { header: "Faltan después", key: "ra", width: 15 }, { header: "Estado después", key: "sa", width: 15 },
    { header: "Hito por confirmar", key: "u", width: 18 }, { header: "Cambia", key: "ch", width: 10 },
  ]
  for (const equipo of report.equiposDetalle ?? []) {
    states.addRow({
      code: equipo.code, plate: equipo.plate, worksite: equipo.worksite, unit: equipo.unit,
      nb: equipo.before.next, rb: equipo.before.remaining, sb: STATE_LABEL[equipo.before.state] ?? equipo.before.state,
      na: equipo.after.next, ra: equipo.after.remaining, sa: STATE_LABEL[equipo.after.state] ?? equipo.after.state,
      u: equipo.after.unresolved ? "Sí" : "No", ch: equipo.before.state !== equipo.after.state || equipo.before.next !== equipo.after.next ? "Sí" : "No",
    })
  }
  states.getRow(1).font = { bold: true }

  const spread = workbook.addWorksheet("Distribución del atraso")
  spread.columns = [
    { header: "Equipo", key: "code", width: 12 }, { header: "Folio", key: "folio", width: 16 }, { header: "Lectura", key: "reading", width: 12 }, { header: "Hito", key: "milestone", width: 12 },
    { header: "Atraso (lectura − hito)", key: "late", width: 22 }, { header: "Atraso en bases", key: "bases", width: 16 }, { header: "Base", key: "status", width: 16 },
  ]
  for (const record of report.registrosDetalle ?? []) {
    if (record.basis !== "migrada" && record.reviewCode !== "lectura_lejos_del_hito") continue
    const milestone = record.covered ?? record.due
    if (milestone === null) continue
    const late = record.reading - milestone
    spread.addRow({ code: record.code, folio: record.folio ?? "", reading: record.reading, milestone, late, bases: record.base ? Math.round((late / record.base) * 100) / 100 : null, status: record.basis })
  }
  spread.getRow(1).font = { bold: true }
  return workbook
}

async function main() {
  const { dryRun } = resolveMode(process.argv.slice(2), process.env)
  const reportPath = argValue("--report")
  const report = await backfillMilestones({ dryRun, detail: reportPath !== null })
  if (reportPath) {
    const workbook = await buildReportWorkbook(report)
    await workbook.xlsx.writeFile(resolve(reportPath))
  }
  // El log sólo trae conteos y códigos: nunca los equipos ni los registros.
  const { equiposDetalle: _equipos, registrosDetalle: _registros, ...counts } = report
  console.log(JSON.stringify(counts, null, 2))
}

const invokedPath = process.argv[1]
const isDirectInvocation = invokedPath !== undefined && resolve(invokedPath) === fileURLToPath(import.meta.url)

if (isDirectInvocation) {
  main().then(
    () => process.exit(0),
    (error) => {
      // Sin los parámetros de la consulta: traerían datos de los registros (lecturas, folios).
      console.error(error instanceof Error ? error.message.split("\nparams:")[0] : "Error desconocido")
      process.exit(1)
    },
  )
}
