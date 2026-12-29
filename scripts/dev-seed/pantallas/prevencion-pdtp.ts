/**
 * Pantallas de Prevención: programa anual (PDTP), inspecciones, CAPA e
 * indicadores. Completa lo que dejan `pdtp.ts`, `gaps.ts` y `resto-pdtp.ts`:
 * alcance por faena, calendario del año, ejecuciones, cierres con la foto que
 * arma el código, difusión, programación de inspecciones y cierre de indicadores.
 */
import { and, eq, inArray, notInArray, sql as dsql } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import * as schema from "../../../db/schema"
import {
  addDays,
  dateOnly,
  daysAgo,
  insertInBatches,
  iso,
  shortHash,
  type SeedContext,
  type SeedResult,
} from "../shared"

const PROGRAM_ID = "pdtp-2026-v1"
const YEAR = 2026

type Activity = typeof schema.pdtpActivities.$inferSelect
type Template = typeof schema.preventionInspectionTemplates.$inferSelect
type Worksite = SeedContext["base"]["worksites"][number]

type Run = {
  context: SeedContext
  activities: Activity[]
  worksites: Worksite[]
  notes: string[]
  inserted: number
}

/** Valor estable entre 0 y 1 para una clave: no depende del orden ni del día de la corrida. */
const roll = (key: string) => parseInt(shortHash(key).slice(0, 8), 16) / 0x1_0000_0000
const suffix = (value: string) => shortHash(value).slice(0, 10)
const notAfterToday = (context: SeedContext, date: Date) => iso(date > context.today ? context.today : date)

async function add<T extends PgTable>(run: Run, table: T, rows: T["$inferInsert"][]): Promise<void> {
  run.inserted += await insertInBatches(rows, async (chunk) => {
    const inserted = await run.context.db.insert(table as PgTable).values(chunk as never).onConflictDoNothing().returning()
    return inserted.length
  }, 300)
}

/* ── Alcance y calendario ─────────────────────────────────────────────────── */

/**
 * El programa llega activado a fin de año: todo lo anterior queda fuera del cumplimiento y de los
 * cierres. Se adelanta la vigencia a febrero, que es cuando el documento dice que se aprobó.
 */
async function alignActivation(run: Run): Promise<void> {
  const at = `${YEAR}-01-02T12:00:00.000Z`
  await run.context.db.update(schema.pdtpPrograms)
    .set({ activatedAt: at, approvedByJdprAt: at, approvedByLegalAt: at })
    .where(and(eq(schema.pdtpPrograms.id, PROGRAM_ID), dsql`${schema.pdtpPrograms.activatedAt} > ${`${YEAR}-01-31`}`))
  // A cada faena se le exige desde que entra al programa, y `prevencion-documentos.ts` la ingresa con la activación original.
  await run.context.db.update(schema.pdtpProgramWorksites)
    .set({ addedAt: `${YEAR}-01-05T12:00:00.000Z` })
    .where(and(eq(schema.pdtpProgramWorksites.programId, PROGRAM_ID), dsql`${schema.pdtpProgramWorksites.id} like 'dev-%' and ${schema.pdtpProgramWorksites.addedAt} > ${`${YEAR}-01-31`}`))
}

/**
 * Las constancias que `prevencion-documentos.ts` deja pendientes parten en la activación. Se
 * completan acá con sus mismos ids para que su siguiente corrida no agregue nada.
 */
async function seedConstancyCells(run: Run): Promise<void> {
  if (run.context.today.getUTCFullYear() !== YEAR) return
  const activities = run.activities
    .filter((activity) => activity.mechanism === "constancia" && activity.scheduleMode === "scheduled")
    .slice(0, 5)
  const months = Array.from({ length: run.context.today.getUTCMonth() + 1 }, (_, index) => index + 1)
  await add(run, schema.pdtpActivitySchedule, activities.flatMap((activity) => months.map((month) => ({
    id: `dev-const-${activity.id}-${YEAR}-${month}`,
    activityId: activity.id,
    year: YEAR,
    month,
    week: 4,
    plannedQuantity: 1,
    sourceColumn: "dev-seed",
  }))))
}

async function seedScope(run: Run): Promise<void> {
  const { context, worksites } = run
  await add(run, schema.pdtpProgramWorksites, worksites.map((worksite) => ({
    id: `dev-pdtp-member-${worksite.id}`,
    programId: PROGRAM_ID,
    worksiteId: worksite.id,
    isActive: true,
    addedByUserId: context.actor("dev-prev"),
    addedAt: `${YEAR}-01-05T12:00:00.000Z`,
  })))
}

/** Semanas en que se programa cada actividad: mensual, trimestral o semestral. */
function cellsOf(activity: Activity): { month: number; week: number }[] {
  const week = (activity.n % 4) + 1
  if (activity.n === 1) return [{ month: 1, week: 2 }]
  if (activity.n <= 3) return [{ month: 2, week }]
  const months = activity.n % 4 <= 1
    ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    : activity.n % 4 === 2 ? [3, 6, 9, 12] : [5, 11]
  return months.map((month) => ({ month, week }))
}

async function seedSchedule(run: Run): Promise<void> {
  const scheduled = run.activities.filter((activity) => activity.scheduleMode === "scheduled")
  await add(run, schema.pdtpActivitySchedule, scheduled.flatMap((activity) => cellsOf(activity).map((cell) => ({
    id: `dev-pdtp-sched-${activity.n}-${cell.month}-${cell.week}`,
    activityId: activity.id,
    year: YEAR,
    month: cell.month,
    week: cell.week,
    // En cobertura lo planificado son personas o equipos, igual que lo ejecutado.
    plannedQuantity: activity.indicatorMode === "coverage" ? 12 : 1,
    sourceColumn: `M${cell.month}S${cell.week}`,
  }))))
}

/** Padrón esperado, exclusiones, cambios de padrón, metas por faena y responsables. */
async function seedWorksiteRules(run: Run): Promise<void> {
  const { context, activities, worksites } = run
  const by = context.actor("dev-prev")
  const at = `${YEAR}-01-12T13:00:00.000Z`
  const coverage = activities.filter((activity) => activity.indicatorMode === "coverage")
  await add(run, schema.pdtpActivityWorksiteParams, coverage.flatMap((activity) => worksites.map((worksite) => ({
    id: `dev-pdtp-params-${activity.n}-${worksite.id}`,
    activityId: activity.id,
    worksiteId: worksite.id,
    expectedSubjectCount: 8 + Math.floor(roll(`${activity.n}${worksite.id}`) * 8),
    targetCoveragePercent: 90,
    updatedByUserId: by,
    createdAt: at,
    updatedAt: at,
  }))) as (typeof schema.pdtpActivityWorksiteParams.$inferInsert)[])

  const office = worksites.find((worksite) => worksite.name.startsWith("Oficina"))
  if (office) {
    const excluded: [number, string][] = [
      [24, "Los extintores de la oficina los revisa la administración del edificio."],
      [25, "La oficina no opera equipos, no hay report diario que emitir."],
      [27, "La oficina no tiene taller de mantención ni bodega de residuos peligrosos."],
    ]
    await add(run, schema.pdtpActivityWorksiteExclusions, excluded.flatMap(([n, reason]) => {
      const activity = activities.find((entry) => entry.n === n)
      return activity
        ? [{ id: `dev-pdtp-exclusion-${n}`, activityId: activity.id, worksiteId: office.id, reason, createdByUserId: by, createdAt: at }]
        : []
    }))
  }

  const month = Math.max(3, context.today.getUTCMonth())
  await add(run, schema.pdtpActivityPadronChanges, coverage.slice(0, 3).map((activity, index) => ({
    id: `dev-pdtp-padron-${activity.n}`,
    activityId: activity.id,
    worksiteId: worksites[index % worksites.length]!.id,
    year: YEAR,
    effectiveMonth: month - index,
    previousCount: 12,
    newCount: 14 + index,
    changedByUserId: by,
    changedAt: iso(daysAgo(context.today, 40 - index * 9)),
  })))

  const monthly = activities.filter((activity) => activity.scheduleMode === "scheduled" && activity.n > 3 && activity.n % 4 <= 1)
  await add(run, schema.pdtpActivityScheduleOverrides, monthly.slice(0, 3).map((activity, index) => ({
    id: `dev-pdtp-override-${activity.n}`,
    activityId: activity.id,
    worksiteId: worksites[(index + 1) % worksites.length]!.id,
    year: YEAR,
    month: 11,
    week: (activity.n % 4) + 1,
    plannedQuantity: 2,
    updatedByUserId: by,
    createdAt: at,
    updatedAt: at,
  })))
  await seedAssignees(run, monthly.slice(0, 9), at)
}

async function seedAssignees(run: Run, activities: Activity[], at: string): Promise<void> {
  const { context, worksites } = run
  const people = ["dev-prev-faena", "dev-jt", "dev-sup-faena"].map((id) => context.actor(id))
  const roles = await context.db.select().from(schema.userRoles).where(inArray(schema.userRoles.userId, people))
  await add(run, schema.pdtpActivityWorksiteAssignees, activities.flatMap((activity, index) => worksites.map((worksite, w) => {
    const userId = people[(index + w) % people.length]!
    return {
      id: `dev-pdtp-assignee-${activity.n}-${worksite.id}`,
      activityId: activity.id,
      worksiteId: worksite.id,
      userId,
      roleId: roles.find((row) => row.userId === userId)?.roleId ?? null,
      validFrom: `${YEAR}-01-01`,
      createdByUserId: context.actor("dev-prev"),
      createdAt: at,
      updatedAt: at,
    }
  })))
}

/* ── Ejecuciones ──────────────────────────────────────────────────────────── */

const EVIDENCE_TEXTS = [
  "Registro de asistencia firmado por la cuadrilla.",
  "Acta de reunión con acuerdos y responsables.",
  "Lista de chequeo completada en terreno.",
  "Informe enviado a la jefatura de prevención.",
  "Planilla de control actualizada en la faena.",
  "Charla de 5 minutos al inicio del turno.",
]
const REJECTIONS = [
  "La lista no trae las firmas de los participantes.",
  "La evidencia corresponde al mes anterior.",
  "Falta indicar la fecha y el lugar de la actividad.",
]

type CellStatus = "approved" | "submitted" | "rejected" | "draft" | null

/** `null` = sin ejecución: atrasada o todavía por hacer. */
function cellStatus(key: string, age: number, gap: number): CellStatus {
  const value = roll(key)
  if (age < 0) return null
  if (age < 5) return value < 0.3 ? "submitted" : null
  if (value < gap) return null
  if (value < gap + 0.03) return "rejected"
  if (age < 40 && value < gap + 0.2) return "submitted"
  if (age < 25 && value < gap + 0.24) return "draft"
  return "approved"
}

async function seedExecutions(run: Run): Promise<void> {
  const { context, activities, worksites } = run
  const approver = context.actor("dev-prev")
  const executors = ["dev-prev-faena", "dev-jt", "dev-sup-faena", "dev-sup-terreno"].map((id) => context.actor(id))
  const excluded = new Set((await context.db.select().from(schema.pdtpActivityWorksiteExclusions))
    .map((row) => `${row.activityId}|${row.worksiteId}`))
  const rows: (typeof schema.pdtpExecutions.$inferInsert)[] = []
  // En las de cobertura la semana cuenta sólo si se alcanza el padrón: la cantidad son las personas o equipos.
  const padron = new Map((await context.db.select().from(schema.pdtpActivityWorksiteParams))
    .map((row) => [`${row.activityId}|${row.worksiteId}`, row.expectedSubjectCount ?? 1]))

  for (const activity of activities.filter((entry) => entry.scheduleMode === "scheduled")) {
    for (const [index, worksite] of worksites.entries()) {
      if (excluded.has(`${activity.id}|${worksite.id}`)) continue
      for (const cell of cellsOf(activity)) {
        const key = `${activity.n}-${worksite.id}-${cell.month}-${cell.week}`
        const date = new Date(Date.UTC(YEAR, cell.month - 1, cell.week * 7 - 3, 15))
        const age = Math.floor((context.today.getTime() - date.getTime()) / 86_400_000)
        // Cada faena cumple distinto, y el invierno pesa en todas.
        const gap = 0.03 + (index % 4) * 0.04 + (cell.month === 6 || cell.month === 7 ? 0.05 : 0)
        const status = cellStatus(key, age, gap)
        if (!status) continue
        const hash = suffix(key)
        const executedAt = notAfterToday(context, date)
        const decidedAt = notAfterToday(context, addDays(date, 3))
        const decided = status === "approved" || status === "rejected"
        rows.push({
          id: `dev-pdtp-exec-${hash}`,
          activityId: activity.id,
          worksiteId: worksite.id,
          year: YEAR,
          month: cell.month,
          week: cell.week,
          executedQuantity: padron.get(`${activity.id}|${worksite.id}`) ?? 1,
          status,
          evidenceText: EVIDENCE_TEXTS[Math.floor(roll(`${key}-t`) * EVIDENCE_TEXTS.length)]!,
          evidenceUrl: roll(`${key}-f`) < 0.5 ? `storage/pdtp-evidence/dev-ejecucion-${hash}.pdf` : null,
          evidenceStatus: "provided",
          executedByUserId: executors[Math.floor(roll(`${key}-u`) * executors.length)]!,
          executedAt,
          approvedByUserId: status === "approved" ? approver : null,
          approvedAt: status === "approved" ? decidedAt : null,
          rejectedByUserId: status === "rejected" ? approver : null,
          rejectedAt: status === "rejected" ? decidedAt : null,
          rejectionReason: status === "rejected" ? REJECTIONS[Math.floor(roll(`${key}-r`) * REJECTIONS.length)]! : null,
          createdAt: executedAt,
          updatedAt: decided ? decidedAt : executedAt,
        })
      }
    }
  }
  await add(run, schema.pdtpExecutions, rows)

  // Las ejecuciones de `gaps.ts` nacen sin autor ni respaldo: se completan una sola vez.
  await context.db.update(schema.pdtpExecutions)
    .set({ executedByUserId: executors[0]!, evidenceText: EVIDENCE_TEXTS[2]! })
    .where(and(dsql`${schema.pdtpExecutions.id} like 'dev-pdtp-execution-%'`, dsql`${schema.pdtpExecutions.executedByUserId} is null`))
}

/** El cierre de indicadores deja la N°7 «por aprobar»; las de meses viejos ya estarían firmadas. */
async function approveIndicatorReports(run: Run): Promise<void> {
  const { context } = run
  const before = context.today.getUTCFullYear() > YEAR ? 11 : context.today.getUTCMonth() - 1
  await context.db.update(schema.pdtpExecutions)
    .set({ status: "approved", approvedByUserId: context.actor("dev-prev"), approvedAt: iso(context.today) })
    .where(and(
      eq(schema.pdtpExecutions.sourceType, "indicadores"),
      eq(schema.pdtpExecutions.status, "submitted"),
      eq(schema.pdtpExecutions.year, YEAR),
      dsql`${schema.pdtpExecutions.month} < ${before}`,
    ))
}

/* ── Ficha del programa: documento, difusión, conocimiento y cambios ──────── */

async function seedDocumentHistory(run: Run): Promise<void> {
  const history: [string, string, string, string, string][] = [
    ["elaboration", "Lorena Alvarado Cornejo", "Jefa Dpto. Prevención de Riesgos", "27-01-2026", "Elaboración del programa anual a partir de la matriz de riesgos vigente."],
    ["review", "Rodrigo Sepúlveda", "Subgerente de Operaciones", "30-01-2026", "Revisión de plazos y responsables por faena."],
    ["approval", "Paulette Recart Andrades", "Gerente Legal y RRHH", "04-02-2026", "Aprobación del programa para el período 2026."],
    ["change_control", "Lorena Alvarado Cornejo", "Jefa Dpto. Prevención de Riesgos", "12-02-2026", "Se agrega la difusión del programa al comité paritario."],
    ["change_control", "Lorena Alvarado Cornejo", "Jefa Dpto. Prevención de Riesgos", "18-08-2026", "Las inspecciones de equipos pasan al prevencionista de faena."],
  ]
  await add(run, schema.pdtpDocumentHistory, history.map(([entryKind, name, title, when, description], index) => ({
    id: `dev-pdtp-history-${index + 1}`,
    programId: PROGRAM_ID,
    entryKind,
    stableKey: `dev-${entryKind}-${index + 1}`,
    sequence: index + 1,
    declaredActorName: name,
    declaredActorTitle: title,
    declaredAtText: when,
    description,
    createdAt: `${YEAR}-02-12T14:00:00.000Z`,
    updatedAt: `${YEAR}-02-12T14:00:00.000Z`,
  })))
}

async function seedChangeLog(run: Run): Promise<void> {
  const by = run.context.actor("dev-prev")
  const log: [string, string, string, string, Record<string, unknown> | null][] = [
    ["lifecycle", "lifecycle", `${YEAR}-01-27`, "Programa creado desde la base 2026.", null],
    ["worksites", "worksites", `${YEAR}-02-02`, "Faenas del programa declaradas.", null],
    ["difusion", "difusion:dotacion", `${YEAR}-02-06`, "Difusión del programa a la dotación registrada (2026-02-06).", { diffusedOn: `${YEAR}-02-06`, medium: "reunion", note: "Charla de inicio de turno en cada faena." }],
    ["activity", "activity:33", `${YEAR}-08-18`, "Inspección de equipos: responsable cambiado al prevencionista de faena.", null],
    ["schedule", "schedule", `${YEAR}-09-03`, "Reprogramadas las inspecciones de taller por mantención mayor.", null],
    ["closure", "closure:2026-09", `${YEAR}-10-06`, "Informe mensual de septiembre cerrado.", null],
  ]
  await add(run, schema.pdtpChangeLog, log.map(([key, section, day, note, after]) => ({
    id: `dev-pdtp-log-${key}`,
    programId: PROGRAM_ID,
    version: 1,
    changedByUserId: by,
    changedAt: `${day}T15:00:00.000Z`,
    section,
    before: null,
    after,
    note,
  })))
}

async function seedAcknowledgments(run: Run): Promise<void> {
  const { context } = run
  const roster = await context.db.select({ userId: schema.users.id }).from(schema.users)
    .innerJoin(schema.userRoles, eq(schema.userRoles.userId, schema.users.id))
    .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId))
    .where(and(
      eq(schema.users.isActive, true),
      inArray(schema.roles.name, ["gerente_legal_rrhh", "subgerente_operaciones", "jefe_mantencion", "prevencionista_faena", "jefe_terreno", "supervisor_terreno", "admin_contrato", "cphs"]),
    ))
  const users = [...new Set(roster.map((row) => row.userId))].sort()
  // Uno de cada cuatro todavía no abre el programa.
  await add(run, schema.pdtpProgramAcknowledgments, users.filter((_, index) => index % 4 !== 3).map((userId, index) => ({
    id: `dev-pdtp-ack-${userId}`,
    programId: PROGRAM_ID,
    userId,
    acknowledgedAt: `${YEAR}-02-${String(7 + (index % 18)).padStart(2, "0")}T12:30:00.000Z`,
  })))

  const committees = await context.db.select().from(schema.preventionCommittees).where(eq(schema.preventionCommittees.status, "active"))
  await add(run, schema.preventionCommitteeDocumentDeliveries, committees.slice(0, 3).map((committee, index) => ({
    id: `dev-pdtp-delivery-${committee.id}`,
    committeeId: committee.id,
    kind: "programa",
    refType: "pdtp_program_version",
    refId: PROGRAM_ID,
    title: `Programa de Trabajo Preventivo ${YEAR} · versión 1`,
    deliveredOn: `${YEAR}-02-${10 + index}`,
    receivedByName: ["Marcela Fuentealba", "Héctor Sandoval", "Paola Rifo"][index]!,
    createdByUserId: context.actor("dev-gerente-legal"),
  })))
}

/** Actualizaciones MIPER que el programa tiene que incorporar. */
async function seedUpdateObligations(run: Run): Promise<void> {
  const { context } = run
  const matrices = await context.db.select().from(schema.preventionRiskMatrices).limit(4)
  await add(run, schema.preventionPdtpUpdateObligations, matrices.map((matrix, index) => {
    const done = index % 2 === 1
    return {
      id: `dev-pdtp-update-${matrix.id}`,
      idempotencyKey: `dev-pdtp-update-${matrix.id}`,
      worksiteId: matrix.worksiteId,
      sourceType: "risk_matrix",
      sourceId: matrix.id,
      sourceVersionSnapshot: "1",
      dueAt: dateOnly(addDays(context.today, done ? -20 : 18)),
      status: done ? "addressed" : "pending",
      addressedByProgramId: done ? PROGRAM_ID : null,
      addressedByUserId: done ? context.actor("dev-prev") : null,
      addressedAt: done ? iso(daysAgo(context.today, 24)) : null,
      resolution: done ? "Los riesgos nuevos quedaron cubiertos con las actividades de inspección y capacitación." : null,
    }
  }))
}

/* ── Cierres mensuales ────────────────────────────────────────────────────── */

/**
 * La foto del cierre la arma el mismo código que usa la pantalla. Repara las
 * filas antiguas de `resto-pdtp.ts`, cuya copia estaba incompleta y daba 500.
 */
async function seedClosures(run: Run): Promise<void> {
  const { context, worksites } = run
  const { buildPdtpPeriodClosureSnapshot, pdtpClosureSnapshotDigest } = await import("../../../lib/services/pdtp/period-closures")
  const targets = [
    { id: "dev-pdtp-period-closure-00001", worksite: worksites[0]!, month: 8 },
    { id: "dev-pdtp-period-closure-00002", worksite: worksites[1 % worksites.length]!, month: 9 },
    ...worksites.slice(0, 4).map((worksite) => ({ id: `dev-pdtp-closure-${worksite.id}-10`, worksite, month: 10 })),
  ]
  // La distribución escrita a mano no tenía la forma que lee la pantalla («Falló el envío»).
  await context.db.update(schema.pdtpPeriodClosures).set({ distributedAt: null, distributionJson: [] })
    .where(and(dsql`${schema.pdtpPeriodClosures.id} like 'dev-pdtp-period-closure-%'`, dsql`${schema.pdtpPeriodClosures.distributionJson}::text like '%@demo.cl%'`))
  const existing = await context.db.select().from(schema.pdtpPeriodClosures)
  const [expert] = await context.db.select().from(schema.preventionExperts).where(eq(schema.preventionExperts.isActive, true)).limit(1)

  for (const target of targets) {
    const current = existing.find((row) => row.id === target.id)
    const occupied = existing.some((row) => row.programId === PROGRAM_ID && row.worksiteId === target.worksite.id && row.month === target.month)
    const complete = current && (current.snapshotJson as { schemaVersion?: number }).schemaVersion !== undefined
    if (complete || (!current && occupied)) continue
    const month = current?.month ?? target.month
    const worksiteId = current?.worksiteId ?? target.worksite.id
    const snapshot = await buildPdtpPeriodClosureSnapshot({ programId: PROGRAM_ID, worksiteId, year: YEAR, month, scope: "all" })
    const digest = pdtpClosureSnapshotDigest(snapshot)
    if (current) {
      await context.db.update(schema.pdtpPeriodClosures).set({ snapshotJson: snapshot, digest })
        .where(eq(schema.pdtpPeriodClosures.id, current.id))
      run.notes.push(`Reparada la foto del cierre ${current.id}.`)
      continue
    }
    const closedAt = `${YEAR}-${String(month + 1).padStart(2, "0")}-06T14:00:00.000Z`
    await add(run, schema.pdtpPeriodClosures, [{
      id: target.id,
      programId: PROGRAM_ID,
      worksiteId,
      year: YEAR,
      month,
      status: "closed",
      version: 1,
      snapshotJson: snapshot,
      digest,
      closedByUserId: context.actor("dev-prev"),
      closedAt,
      closeReason: "Cierre mensual con la evidencia del período revisada por prevención.",
      distributionJson: [],
      expertId: expert?.id ?? null,
      expertSignedAt: expert ? closedAt : null,
      deliveredToCphsAt: closedAt,
      createdAt: closedAt,
      updatedAt: closedAt,
    }])
  }
}

/* ── Inspecciones ─────────────────────────────────────────────────────────── */

const DEVIATIONS: [string, "leve" | "moderado" | "grave" | "fatal"][] = [
  ["Extintor obstruido o sin señalética", "moderado"],
  ["Trabajador sin protección auditiva en zona de ruido", "grave"],
  ["Pasillo de tránsito con material acopiado", "leve"],
  ["Tablero eléctrico abierto o sin rotulado", "fatal"],
  ["Derrame de aceite sin contención", "moderado"],
  ["Baranda suelta en plataforma de trabajo", "grave"],
]
const CHECK_KINDS = new Set(["si_no_na_obs", "si_no_obs", "bueno_malo_obs", "bueno_regular_malo_obs"])
const FAILED_NOTES = [
  "No cumple, se informa al supervisor de turno.",
  "Elemento dañado, se retira de servicio.",
  "Falta reposición, pedido ingresado a bodega.",
]
type Definition = { sections?: { id: string; items: { id: string; label: string; kind: string }[] }[] }
type Item = { section: string; id: string; label: string }
type Plan = { id: string; worksite: Worksite; template: Template; index: number; intervalDays: number }

const checkItems = (template: Template): Item[] => ((template.definitionSnapshot as Definition).sections ?? [])
  .flatMap((section) => section.items.filter((item) => CHECK_KINDS.has(item.kind))
    .map((item) => ({ section: section.id, id: item.id, label: item.label })))

async function seedDeviations(run: Run, templates: Template[]): Promise<void> {
  const author = run.context.actor("dev-prev")
  await add(run, schema.preventionDeviationCatalog, DEVIATIONS.map(([label, danoPotencial], index) => ({
    id: `dev-desviacion-${index + 1}`, label, danoPotencial, createdByUserId: author,
  })))
  await add(run, schema.preventionInspectionDeviationCatalog, templates.flatMap((template) => DEVIATIONS.slice(0, 4).map(([label, danoPotencial], index) => ({
    id: `dev-insp-dev-${template.id}-${index + 1}`, templateId: template.id, label, danoPotencial, createdByUserId: author,
  }))))
}

/** Las plantillas base llegan en borrador y así ninguna faena puede usarlas. Se aprueban todas menos dos, para ver ese estado. */
const DRAFT_TEMPLATES = ["auditoria_sgsst", "observacion_ampliroll"]

async function approveTemplates(run: Run): Promise<void> {
  const table = schema.preventionInspectionTemplates
  const at = `${YEAR}-01-20T14:00:00.000Z`
  const approved = await run.context.db.update(table)
    .set({ status: "approved", approvedByUserId: run.context.actor("dev-prev"), approvedAt: at, version: dsql`${table.version} + 1`, updatedAt: at })
    .where(and(eq(table.status, "draft"), eq(table.provenanceKind, "platform_definition"), notInArray(table.code, DRAFT_TEMPLATES)))
    .returning({ id: table.id })
  run.inserted += approved.length
}

async function seedInspections(run: Run): Promise<void> {
  const { context, worksites } = run
  await approveTemplates(run)
  const templates = await context.db.select().from(schema.preventionInspectionTemplates)
    .where(eq(schema.preventionInspectionTemplates.status, "approved"))
    .orderBy(schema.preventionInspectionTemplates.id)
  const usable = templates.filter((template) => checkItems(template).length > 0)
  if (usable.length === 0) {
    run.notes.push("Sin plantillas de inspección aprobadas con ítems; no se sembró la programación.")
    return
  }
  await seedDeviations(run, templates)
  const inspector = context.actor("dev-prev-faena")
  const cadences = [["monthly", 30], ["quarterly", 90], ["biweekly", 14]] as const

  for (const [index, worksite] of worksites.entries()) {
    const [frequency, intervalDays] = cadences[index % cadences.length]!
    const plan: Plan = { id: `dev-insprog-${worksite.id}`, worksite, template: usable[index % usable.length]!, index, intervalDays }
    await add(run, schema.preventionInspectionPrograms, [{
      id: plan.id,
      templateId: plan.template.id,
      worksiteId: worksite.id,
      frequency,
      intervalDays,
      // En el futuro al sembrar: el cron crea como mucho una inspección por vencimiento.
      nextDueOn: dateOnly(addDays(context.today, 4 + index * 3)),
      assignedToUserId: inspector,
      isActive: index !== 5,
      createdByUserId: context.actor("dev-prev"),
    }])
    await seedRun(run, plan, "antigua", "reviewed", intervalDays * 2 + index)
    await seedRun(run, plan, "reciente", index % 2 === 0 ? "completed" : "reviewed", intervalDays + index)
    // La abierta: fuera de plazo, en curso o por venir.
    if (index % 2 === 0) await seedRun(run, plan, "abierta", "planned", 6 + index)
    else await seedRun(run, plan, "abierta", index === 1 ? "in_progress" : "planned", -(5 + index))
  }
}

async function seedRun(
  run: Run,
  plan: Plan,
  slot: "antigua" | "reciente" | "abierta",
  status: "planned" | "in_progress" | "completed" | "reviewed",
  offsetDays: number,
): Promise<void> {
  const { context } = run
  const id = `dev-insrun-${plan.worksite.id}-${slot}`
  const date = daysAgo(context.today, offsetDays)
  const inspector = context.actor("dev-prev-faena")
  const reviewer = context.actor("dev-prev")
  const done = status === "completed" || status === "reviewed"
  const items = checkItems(plan.template).slice(0, 10)
  const answered = done ? items : status === "in_progress" ? items.slice(0, 3) : []
  const failed = answered.filter((_, index) => (index + plan.index + slot.length) % 4 === 1).slice(0, 2)
  const conforming = answered.length - failed.length
  const at = notAfterToday(context, date)
  const reviewedAt = status === "reviewed" ? notAfterToday(context, addDays(date, 2)) : null

  const [inserted] = await context.db.insert(schema.preventionInspectionRuns).values({
    id,
    // Rango 9000: fuera del correlativo que entrega la plataforma.
    code: `INSP-${date.getUTCFullYear()}-${9000 + plan.index * 10 + ["antigua", "reciente", "abierta"].indexOf(slot)}`,
    templateId: plan.template.id,
    programId: plan.id,
    worksiteId: plan.worksite.id,
    subjectLabel: plan.template.sourceDefinitionCode === "inspeccion_extintores" ? "Extintores de la faena" : "Cuadrilla del turno",
    scheduledFor: dateOnly(date),
    status,
    assignedToUserId: inspector,
    executedByUserId: done ? inspector : null,
    executedAt: done ? at : null,
    reviewedByUserId: reviewedAt ? reviewer : null,
    reviewedAt,
    reviewComment: reviewedAt ? "Revisada. Los hallazgos se siguen en el plan de acción." : null,
    conformingCount: conforming,
    nonConformingCount: failed.length,
    compliancePercent: done ? Math.round((conforming / answered.length) * 100) : null,
    createdByUserId: reviewer,
    createdAt: notAfterToday(context, daysAgo(date, 7)),
    updatedAt: at,
  }).onConflictDoNothing().returning({ id: schema.preventionInspectionRuns.id })
  if (!inserted) return
  run.inserted += 1

  await add(run, schema.preventionInspectionAnswers, answered.map((item, index) => ({
    id: `${id}-r${index}`,
    runId: id,
    sectionId: item.section,
    itemId: item.id,
    itemLabel: item.label,
    result: failed.includes(item) ? "non_conforming" : "conforming",
    comment: failed.includes(item) ? FAILED_NOTES[index % FAILED_NOTES.length]! : null,
    createdAt: at,
    updatedAt: at,
  })))
  if (!done) return
  await seedRunPeople(run, id, plan.index, at)
  await seedRunFindings(run, id, plan.index, at, answered, failed)
}

async function seedRunPeople(run: Run, runId: string, planIndex: number, at: string): Promise<void> {
  const people = [["Nelson Gutiérrez", "Supervisor de faena"], ["Carolina Vidal", "Prevencionista de faena"], ["Juan Carlos Muñoz", "Representante del comité paritario"]]
  await add(run, schema.preventionInspectionRunParticipants, people.slice(0, 2 + (planIndex % 2)).map(([name, position], index) => ({
    id: `${runId}-p${index}`, runId, name: name!, position: position!, sortOrder: index,
  })))
  await add(run, schema.preventionInspectionRunDocuments, [{
    id: `${runId}-doc`,
    runId,
    path: `storage/inspection-evidence/dev-planilla-${suffix(runId)}.pdf`,
    fileName: "Planilla firmada en terreno.pdf",
    mimeType: "application/pdf",
    fileSize: 184_220,
    checksumSha256: shortHash(runId),
    kind: "source_form",
    uploadedByUserId: run.context.actor("dev-prev-faena"),
    createdAt: at,
  }])
}

async function seedRunFindings(run: Run, runId: string, planIndex: number, at: string, answered: Item[], failed: Item[]): Promise<void> {
  const inspector = run.context.actor("dev-prev-faena")
  for (const [index, item] of failed.entries()) {
    const findingId = `${runId}-h${index}`
    const answerId = `${runId}-r${answered.indexOf(item)}`
    const open = (index + planIndex) % 2 === 0
    await add(run, schema.preventionInspectionFindings, [{
      id: findingId,
      runId,
      answerId,
      description: `${item.label}: no cumple`,
      criticality: index === 0 ? "high" : "medium",
      immediateMeasure: "Se avisa al supervisor y se deja el elemento fuera de uso.",
      status: open ? "open" : "closed",
      closedByUserId: open ? null : run.context.actor("dev-prev"),
      closedAt: open ? null : at,
      createdAt: at,
      updatedAt: at,
    }])
    await add(run, schema.preventionInspectionFindingEvidence, [{
      id: `${findingId}-ev`,
      findingId,
      path: `storage/inspection-evidence/dev-hallazgo-${suffix(findingId)}.pdf`,
      fileName: "Registro del hallazgo.pdf",
      mimeType: "application/pdf",
      fileSize: 96_480,
      checksumSha256: shortHash(findingId),
      caption: "Respaldo tomado durante la inspección.",
      uploadedByUserId: inspector,
      createdAt: at,
    }])
    if (index > 0) continue
    await add(run, schema.preventionInspectionAnswerEvidence, [{
      id: `${answerId}-ev`,
      answerId,
      path: `storage/inspection-evidence/dev-respuesta-${suffix(answerId)}.pdf`,
      caption: "Respaldo del ítem que no cumple.",
      uploadedByUserId: inspector,
      createdAt: at,
    }])
  }
}

/* ── Acciones correctivas ─────────────────────────────────────────────────── */

const FOLLOWUPS: [string, number][] = [
  ["Se coordinó con bodega la compra de los elementos faltantes.", 30],
  ["Trabajo en terreno avanzado, queda pendiente la señalética.", 65],
  ["Medida implementada; falta que prevención la verifique en faena.", 95],
]

const PDTP_ACTIONS: [string, string, "pending" | "in_progress" | "pending_verification" | "verified" | "reopened", number][] = [
  ["Extintor de la sala de compresores sin carga vigente", "Enviar a recarga y dejar un equipo de reemplazo.", "in_progress", -6],
  ["Charla de inicio de turno sin registro de asistencia", "Usar la planilla firmada en cada turno.", "pending", 9],
  ["Orden y aseo deficiente en el patio de acopio", "Demarcar zonas de acopio y retirar material en desuso.", "pending_verification", 4],
  ["Trabajador nuevo sin prueba de inducción", "Aplicar la evaluación IRL antes del primer turno.", "verified", -30],
  ["Bodega de residuos peligrosos sin rotulado", "Instalar señalética y hojas de seguridad.", "reopened", -12],
  ["Report diario de equipos sin firma del supervisor", "Revisar y firmar los report al cierre del turno.", "in_progress", 15],
]

/** Acciones por hallazgo, colgadas de ejecuciones del programa. */
async function seedPdtpActions(run: Run): Promise<void> {
  const { context, worksites } = run
  const author = context.actor("dev-prev-faena")
  const verifier = context.actor("dev-prev")
  const rows: (typeof schema.preventionCapaActions.$inferInsert)[] = []
  for (const [index, [finding, action, status, dueIn]] of PDTP_ACTIONS.entries()) {
    const [execution] = await context.db.select({ id: schema.pdtpExecutions.id, worksiteId: schema.pdtpExecutions.worksiteId })
      .from(schema.pdtpExecutions)
      .where(and(
        eq(schema.pdtpExecutions.worksiteId, worksites[index % worksites.length]!.id),
        dsql`${schema.pdtpExecutions.id} like 'dev-pdtp-exec-%'`,
      ))
      .orderBy(dsql`${schema.pdtpExecutions.month} desc, ${schema.pdtpExecutions.id}`)
      .limit(1)
    if (!execution) continue
    const created = iso(daysAgo(context.today, 45 - index * 4))
    const verified = status === "verified" || status === "reopened"
    const done = verified || status === "pending_verification"
    rows.push({
      id: `dev-pdtp-capa-${index + 1}`,
      code: `CAPA-${YEAR}-${9001 + index}`,
      sourceType: "pdtp",
      sourceId: execution.id,
      worksiteId: execution.worksiteId,
      finding,
      actionDescription: action,
      responsibleUserId: author,
      priority: index % 3 === 0 ? "high" : "medium",
      targetDate: dateOnly(addDays(context.today, dueIn)),
      status,
      evidenceRequired: true,
      createdByUserId: verifier,
      startedByUserId: status === "pending" ? null : author,
      startedAt: status === "pending" ? null : created,
      completedByUserId: done ? author : null,
      completedAt: done ? iso(daysAgo(context.today, 10)) : null,
      verifiedByUserId: verified ? verifier : null,
      verifiedAt: verified ? iso(daysAgo(context.today, 8)) : null,
      effectivenessStatus: status === "verified" ? "effective" : "pending",
      reopenedByUserId: status === "reopened" ? verifier : null,
      reopenedAt: status === "reopened" ? iso(daysAgo(context.today, 3)) : null,
      reopenedReason: status === "reopened" ? "La señalética se desprendió y hay que reponerla." : null,
      reconciliationStatus: "reconciled",
      createdAt: created,
      updatedAt: created,
    })
  }
  await add(run, schema.preventionCapaActions, rows)
  await add(run, schema.preventionCapaTransitions, rows.map((row) => ({
    id: `${row.id}-creada`,
    actionId: row.id,
    changeType: "created",
    toStatus: "pending",
    reason: "Acción creada desde la verificación de la actividad.",
    actorUserId: verifier,
    createdAt: row.createdAt,
  })))
}

async function seedCapa(run: Run): Promise<void> {
  const { context } = run
  const author = context.actor("dev-prev-faena")
  const actions = await context.db.select().from(schema.preventionCapaActions)
    .where(inArray(schema.preventionCapaActions.status, ["in_progress", "pending_verification", "reopened", "verified", "closed"]))
    .orderBy(dsql`${schema.preventionCapaActions.id} desc`)
    .limit(30)
  const stepsOf = (status: string) => (status === "in_progress" || status === "reopened" ? 2 : 3)
  await add(run, schema.preventionCapaFollowups, actions.flatMap((action) => FOLLOWUPS.slice(0, stepsOf(action.status)).map(([note, progress], index) => ({
    id: `dev-capaf-${action.id}-${index}`,
    actionId: action.id,
    note,
    progress,
    createdByUserId: author,
    createdAt: iso(daysAgo(context.today, 24 - index * 8)),
  }))))
  await add(run, schema.preventionCapaEvidence, actions.slice(0, 12).map((action) => ({
    id: `dev-capae-${action.id}`,
    actionId: action.id,
    kind: "document",
    reference: `storage/capa-evidence/dev-respaldo-${suffix(action.id)}.pdf`,
    description: "Respaldo de la medida implementada.",
    checksumSha256: shortHash(action.id),
    uploadedByUserId: author,
    createdAt: iso(daysAgo(context.today, 7)),
  })))
}

/* ── Indicadores ──────────────────────────────────────────────────────────── */

async function seedDenominators(run: Run): Promise<void> {
  const { context, worksites } = run
  const by = context.actor("dev-prev")
  const lastMonth = context.today.getUTCFullYear() > YEAR ? 12 : context.today.getUTCMonth()
  const periods = [
    ...Array.from({ length: 12 }, (_, index) => ({ year: YEAR - 1, month: index + 1 })),
    ...Array.from({ length: lastMonth }, (_, index) => ({ year: YEAR, month: index + 1 })),
  ]
  await add(run, schema.safetyIndicatorDenominators, worksites.flatMap((worksite) => periods.map(({ year, month }) => {
    const workerCount = 14 + Math.floor(roll(`${worksite.id}-${year}-${month}`) * 4)
    const at = notAfterToday(context, new Date(Date.UTC(year, month, 5, 15)))
    const label = `${String(month).padStart(2, "0")}-${year}`
    return {
      id: `dev-sid-${worksite.id}-${year}-${month}`,
      worksiteId: worksite.id,
      year,
      month,
      workerCount,
      workedHours: workerCount * 176,
      sourceType: "rrhh",
      sourceReference: `Libro de remuneraciones ${label}`,
      evidenceReference: `Planilla de horas ${label}`,
      status: "approved",
      reconciliationStatus: "matched",
      createdByUserId: by,
      updatedByUserId: by,
      approvedByUserId: context.actor("dev-jefa"),
      approvedAt: at,
      createdAt: at,
      updatedAt: at,
    }
  })))
}

/** Los cierres de mes pasan por el servicio: la foto y su huella las calcula el código. */
async function closeIndicatorPeriods(run: Run): Promise<void> {
  const { context, worksites } = run
  const { closeSafetyIndicatorPeriod } = await import("../../../lib/services/prevention-indicadores")
  const closer = context.actor("dev-jefa")
  const snapshots = await context.db.select().from(schema.safetyIndicatorSnapshots)
  // El mes recién terminado queda abierto, como lo tendría prevención.
  const lastMonth = context.today.getUTCFullYear() > YEAR ? 12 : context.today.getUTCMonth() - 1
  let failed = 0
  let reason = ""
  for (const worksite of worksites) {
    for (let month = 1; month <= lastMonth; month += 1) {
      if (snapshots.some((row) => row.worksiteId === worksite.id && row.year === YEAR && row.startMonth === month)) continue
      try {
        await closeSafetyIndicatorPeriod(
          { worksiteId: worksite.id, year: YEAR, month, reason: "Cierre mensual tras conciliar accidentes, días perdidos y horas." },
          closer,
          { mode: "all", ids: [] },
        )
        run.inserted += 1
      } catch (error) {
        failed += 1
        reason = error instanceof Error ? error.message : String(error)
      }
    }
  }
  if (failed > 0) run.notes.push(`${failed} meses de indicadores sin cerrar (casos pendientes o dotación sin aprobar). Último motivo: ${reason.slice(0, 200)}`)
}

export async function seedPrevencionPdtp(context: SeedContext): Promise<SeedResult> {
  const domain = "pantallas-prevencion-pdtp"
  const [program] = await context.db.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))
  const worksites = [...context.base.worksites].sort((a, b) => a.id.localeCompare(b.id))
  if (!program || worksites.length === 0) {
    return { domain, inserted: 0, skipped: 0, notes: ["Falta el programa 2026 o no hay faenas activas; no se sembró."] }
  }
  if (!context.apply) return { domain, inserted: 0, skipped: 0, notes: ["Dry-run: este módulo no calcula su plan sin escribir."] }

  const activities = await context.db.select().from(schema.pdtpActivities)
    .where(and(eq(schema.pdtpActivities.programId, PROGRAM_ID), eq(schema.pdtpActivities.status, "active")))
    .orderBy(schema.pdtpActivities.n)
  const run: Run = { context, activities, worksites, notes: [], inserted: 0 }

  for (const step of [
    alignActivation, seedScope, seedConstancyCells, seedSchedule, seedWorksiteRules, seedExecutions, seedDocumentHistory, seedChangeLog,
    seedAcknowledgments, seedUpdateObligations, seedInspections, seedPdtpActions, seedCapa,
    seedDenominators, closeIndicatorPeriods, approveIndicatorReports,
    // Al final: la foto del mes incluye todo lo anterior.
    seedClosures,
  ]) await step(run)

  return { domain, inserted: run.inserted, skipped: 0, notes: run.notes }
}
