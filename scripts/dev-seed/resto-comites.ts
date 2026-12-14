/**
 * Órganos de participación y acreditación de prevención para la base de
 * desarrollo: comisiones del CPHS, programa anual del comité con sus sesiones,
 * Comité de Gestión de Riesgo de Desastres (DS 44) con integrantes, actas,
 * amenazas y acuerdos, expediente de certificación Mutual y las constancias de
 * difusión del canal de denuncias (art. 211-A CT).
 *
 * No crea comités ni matrices: reutiliza los CPHS (`prevention_committees`) y la
 * matriz GRD ya sembrados. Sólo agrega integrantes mínimos cuando una comisión
 * los necesita y el comité no tiene ninguno.
 *
 * Determinista e idempotente: ids con prefijo `dev-`, `onConflictDoNothing` y un
 * umbral por tabla, igual que el resto de los módulos de `scripts/dev-seed`.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-comites.ts
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { asc, eq } from "drizzle-orm"
import * as schema from "../../db/schema"
import {
  closeSeedContext,
  countRows,
  dateOnly,
  daysAgo,
  devId,
  insertInBatches,
  iso,
  loadSeedContext,
  shortHash,
  type SeedContext,
  type SeedResult,
} from "./shared"

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
] as const

const COMMISSION_TEMPLATES = [
  {
    name: "Comisión de ergonomía y pausas activas",
    purpose: "Revisar los puestos críticos de la faena, las pausas activas y las medidas ergonómicas acordadas por el comité.",
  },
  {
    name: "Comisión de difusión y capacitación",
    purpose: "Coordinar la difusión de riesgos, las charlas de cinco minutos y la inducción de las personas que se integran a la faena.",
  },
  {
    name: "Comisión de investigación de incidentes",
    purpose: "Analizar los incidentes ocurridos en la faena y proponer al comité acciones correctivas con responsable y plazo.",
  },
] as const

const RISK_TOPICS = ["ergonomia", "psicosocial", "vial", "higiene", "silice"] as const

export async function seedComites(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, base, actors, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  /** Inserta sólo si la tabla todavía no alcanzó el mínimo esperado. */
  const insertMany = async <T>(
    table: string,
    minimum: number,
    rows: T[],
    run: (chunk: T[]) => Promise<number>,
  ): Promise<void> => {
    if (rows.length === 0) return
    if ((await countRows(sql, table)) >= minimum) {
      skipped += rows.length
      return
    }
    if (!apply) {
      skipped += rows.length
      return
    }
    inserted += await insertInBatches(rows, run)
  }

  const userRows = await db.select({ id: schema.users.id }).from(schema.users)
  const knownUsers = new Set(userRows.map((row) => row.id))
  const actor = (preferred: string): string => (knownUsers.has(preferred) ? preferred : actors.adminUserId)

  const preventionUserId = actor("dev-prev")
  const committeeUserId = actor("dev-cphs")
  const stamp = (monthsAgo: number): string => iso(daysAgo(today, monthsAgo * 30))

  const worksites = base.worksites.length > 0 ? base.worksites : await db.select().from(schema.worksites).limit(8)
  if (worksites.length === 0) {
    return { domain: "comites", inserted: 0, skipped: 0, notes: ["Sin faenas sembradas; no se sembraron órganos de prevención."] }
  }

  const workers = base.workers.length > 0
    ? base.workers
    : await db.select().from(schema.workers).where(eq(schema.workers.isActive, true)).limit(120)
  const workersByWorksite = new Map<string, typeof workers>()
  for (const worker of workers) {
    if (!worker.worksiteId) continue
    const list = workersByWorksite.get(worker.worksiteId) ?? []
    list.push(worker)
    workersByWorksite.set(worker.worksiteId, list)
  }

  /* ── Comités existentes ─────────────────────────────────────────────────── */
  const committees = await db
    .select({
      id: schema.preventionCommittees.id,
      worksiteId: schema.preventionCommittees.worksiteId,
      name: schema.preventionCommittees.name,
    })
    .from(schema.preventionCommittees)
    .where(eq(schema.preventionCommittees.status, "active"))
    .orderBy(asc(schema.preventionCommittees.id))
    .limit(4)

  if (committees.length === 0) {
    notes.push("No hay comités paritarios activos; se omiten comisiones, programa y certificación.")
  }

  /* ── Integrantes mínimos para las comisiones ────────────────────────────── */
  const activeMemberRows = await db
    .select({
      id: schema.preventionCommitteeMembers.id,
      committeeId: schema.preventionCommitteeMembers.committeeId,
      workerId: schema.preventionCommitteeMembers.workerId,
    })
    .from(schema.preventionCommitteeMembers)
    .where(eq(schema.preventionCommitteeMembers.status, "active"))

  const membersByCommittee = new Map<string, { id: string; workerId: string }[]>()
  for (const member of activeMemberRows) {
    const list = membersByCommittee.get(member.committeeId) ?? []
    list.push({ id: member.id, workerId: member.workerId })
    membersByCommittee.set(member.committeeId, list)
  }

  const extraMembers: (typeof schema.preventionCommitteeMembers.$inferInsert)[] = []
  let memberSequence = 0
  for (const committee of committees.slice(0, 2)) {
    const current = membersByCommittee.get(committee.id) ?? []
    if (current.length >= 2) continue
    const taken = new Set(current.map((member) => member.workerId))
    const candidates = (workersByWorksite.get(committee.worksiteId) ?? []).filter((worker) => !taken.has(worker.id))
    for (const worker of candidates.slice(0, 2 - current.length)) {
      memberSequence += 1
      extraMembers.push({
        id: devId("cphs-member", memberSequence),
        committeeId: committee.id,
        workerId: worker.id,
        representation: memberSequence % 2 === 1 ? "workers" : "company",
        seat: "titular",
        role: "integrante",
        electedOn: "2025-10-06",
        hasFuero: false,
        status: "active",
        createdAt: stamp(14),
        updatedAt: stamp(14),
      })
    }
  }
  if (extraMembers.length > 0) {
    if (apply) {
      inserted += (await db
        .insert(schema.preventionCommitteeMembers)
        .values(extraMembers)
        .onConflictDoNothing()
        .returning({ id: schema.preventionCommitteeMembers.id })).length
      for (const member of extraMembers) {
        const list = membersByCommittee.get(member.committeeId!) ?? []
        list.push({ id: member.id!, workerId: member.workerId })
        membersByCommittee.set(member.committeeId!, list)
      }
    } else {
      skipped += extraMembers.length
    }
    notes.push(`Integrantes mínimos de CPHS agregados para sostener las comisiones: ${extraMembers.length}.`)
  }

  const membersOf = (committeeId: string) => membersByCommittee.get(committeeId) ?? []

  /* ── Comisiones del comité ──────────────────────────────────────────────── */
  const commissionRows: (typeof schema.preventionCommitteeCommissions.$inferInsert)[] = []
  committees.forEach((committee, committeeIndex) => {
    const templates = [
      COMMISSION_TEMPLATES[committeeIndex % COMMISSION_TEMPLATES.length]!,
      COMMISSION_TEMPLATES[(committeeIndex + 1) % COMMISSION_TEMPLATES.length]!,
    ]
    templates.forEach((template, templateIndex) => {
      commissionRows.push({
        id: devId("cphs-commission", committeeIndex * 10 + templateIndex + 1),
        committeeId: committee.id,
        name: template.name,
        purpose: template.purpose,
        isActive: true,
        createdByUserId: committeeUserId,
        createdAt: iso(new Date(Date.UTC(2026, 1, 9, 12))),
        updatedAt: iso(new Date(Date.UTC(2026, 1, 9, 12))),
      })
    })
  })
  await insertMany("prevention_committee_commissions", 2, commissionRows, async (chunk) =>
    (await db
      .insert(schema.preventionCommitteeCommissions)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCommitteeCommissions.id })).length)

  const commissionMemberRows: (typeof schema.preventionCommitteeCommissionMembers.$inferInsert)[] = []
  commissionRows.forEach((commission, commissionIndex) => {
    const committeeMembers = membersOf(commission.committeeId!)
    committeeMembers.slice(0, 2).forEach((member, memberIndex) => {
      commissionMemberRows.push({
        id: devId("cphs-commission-member", commissionIndex * 10 + memberIndex + 1),
        commissionId: commission.id!,
        memberId: member.id,
        createdAt: iso(new Date(Date.UTC(2026, 1, 12, 12))),
      })
    })
  })
  await insertMany("prevention_committee_commission_members", 2, commissionMemberRows, async (chunk) =>
    (await db
      .insert(schema.preventionCommitteeCommissionMembers)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCommitteeCommissionMembers.id })).length)
  if (commissionRows.length > 0 && commissionMemberRows.length === 0) {
    notes.push("Las comisiones quedaron sin integrantes: ningún comité tenía integrantes activos que asignar.")
  }

  /* ── Programa anual del comité ──────────────────────────────────────────── */
  // Un comité sólo admite un programa por año: los que ya lo tienen (fixture E2E) no reciben uno sintético.
  const committeesWithProgram = new Set(
    (await db
      .select({ committeeId: schema.preventionCommitteePrograms.committeeId })
      .from(schema.preventionCommitteePrograms)
      .where(eq(schema.preventionCommitteePrograms.year, 2026))).map((row) => row.committeeId),
  )
  const programRows: (typeof schema.preventionCommitteePrograms.$inferInsert)[] = committees.flatMap((committee, index) => {
    if (committeesWithProgram.has(committee.id)) return []
    const draft = index === committees.length - 1 && committees.length > 2
    return [{
      id: devId("cphs-program", index + 1),
      committeeId: committee.id,
      year: 2026,
      status: draft ? "draft" : "active",
      approvedByUserId: draft ? null : preventionUserId,
      approvedAt: draft ? null : iso(new Date(Date.UTC(2026, 0, 20, 12))),
      version: 1,
      createdByUserId: committeeUserId,
      createdAt: iso(new Date(Date.UTC(2026, 0, 12, 12))),
      updatedAt: iso(new Date(Date.UTC(2026, 0, 20, 12))),
    }]
  })
  await insertMany("prevention_committee_programs", 2, programRows, async (chunk) =>
    (await db
      .insert(schema.preventionCommitteePrograms)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCommitteePrograms.id })).length)

  const activityRows: (typeof schema.preventionCommitteeProgramActivities.$inferInsert)[] = []
  programRows.forEach((program, programIndex) => {
    const isDraft = program.status === "draft"
    const responsible = membersOf(program.committeeId!)[0]?.id ?? null

    for (let month = 1; month <= 12; month++) {
      const done = !isDraft && month <= 11
      const monthLabel = MONTHS[month - 1]!
      activityRows.push({
        id: devId("cphs-activity", programIndex * 100 + month),
        programId: program.id!,
        title: `Sesión ordinaria de ${monthLabel}`,
        description: "Sesión mensual ordinaria del comité paritario, con tabla previa enviada a sus integrantes.",
        plannedMonth: month,
        dueOn: dateOnly(new Date(Date.UTC(2026, month - 1, 26, 12))),
        responsibleMemberId: responsible,
        commissionLabel: COMMISSION_TEMPLATES[month % 2]!.name,
        riskTopic: RISK_TOPICS[(month - 1) % RISK_TOPICS.length]!,
        status: done ? "done" : "planned",
        completedAt: done ? iso(new Date(Date.UTC(2026, month - 1, 26, 15))) : null,
        completionNote: done ? "Sesión realizada con quórum completo; acta firmada y cargada al expediente del comité." : null,
        evidenceReference: done ? `Acta CPHS 2026-${String(month).padStart(2, "0")}` : null,
        evidenceChecksumSha256: done ? shortHash(`dev-cphs-activity-${programIndex}-${month}`) : null,
        reviewedInMeetingId: null,
        isMandatorySession: true,
        version: 1,
        createdByUserId: committeeUserId,
        createdAt: iso(new Date(Date.UTC(2026, 0, 20, 12))),
        updatedAt: done ? iso(new Date(Date.UTC(2026, month - 1, 26, 15))) : iso(new Date(Date.UTC(2026, 0, 20, 12))),
      })
    }

    activityRows.push({
      id: devId("cphs-activity", programIndex * 100 + 90),
      programId: program.id!,
      title: "Campaña de difusión de pausas activas",
      description: "Actividad extraordinaria propuesta por la comisión de ergonomía: difusión de pausas activas en los frentes de trabajo.",
      plannedMonth: 4,
      dueOn: dateOnly(new Date(Date.UTC(2026, 3, 18, 12))),
      responsibleMemberId: responsible,
      commissionLabel: COMMISSION_TEMPLATES[0]!.name,
      riskTopic: "ergonomia",
      status: isDraft ? "planned" : "done",
      completedAt: isDraft ? null : iso(new Date(Date.UTC(2026, 3, 18, 13))),
      completionNote: isDraft ? null : "Difusión realizada en los cinco frentes de la faena, con registro de asistencia.",
      evidenceReference: isDraft ? null : "Registro de asistencia campaña de pausas activas",
      evidenceChecksumSha256: isDraft ? null : shortHash(`dev-cphs-activity-${programIndex}-pausas`),
      reviewedInMeetingId: null,
      isMandatorySession: false,
      version: 1,
      createdByUserId: committeeUserId,
      createdAt: iso(new Date(Date.UTC(2026, 0, 20, 12))),
      updatedAt: iso(new Date(Date.UTC(2026, 3, 18, 13))),
    })

    activityRows.push({
      id: devId("cphs-activity", programIndex * 100 + 91),
      programId: program.id!,
      title: "Jornada de prevención de sílice",
      description: "Jornada planificada por la comisión de difusión para los frentes con exposición a sílice.",
      plannedMonth: 9,
      dueOn: dateOnly(new Date(Date.UTC(2026, 8, 22, 12))),
      responsibleMemberId: responsible,
      commissionLabel: COMMISSION_TEMPLATES[1]!.name,
      riskTopic: "silice",
      status: "cancelled",
      completedAt: null,
      completionNote: "Se reprograma para el primer trimestre de 2027 por cierre temporal del frente de trabajo.",
      evidenceReference: null,
      evidenceChecksumSha256: null,
      reviewedInMeetingId: null,
      isMandatorySession: false,
      version: 1,
      createdByUserId: committeeUserId,
      createdAt: iso(new Date(Date.UTC(2026, 0, 20, 12))),
      updatedAt: iso(new Date(Date.UTC(2026, 7, 28, 12))),
    })
  })
  const existingPrograms = new Set(
    (await db.select({ id: schema.preventionCommitteePrograms.id }).from(schema.preventionCommitteePrograms)).map((row) => row.id),
  )
  await insertMany("prevention_committee_program_activities", 2, activityRows.filter((row) => existingPrograms.has(row.programId)), async (chunk) =>
    (await db
      .insert(schema.preventionCommitteeProgramActivities)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCommitteeProgramActivities.id })).length)

  /* ── Comité GRD (DS 44) ─────────────────────────────────────────────────── */
  const grdSites = (worksites.length > 5 ? worksites.slice(4, 6) : worksites.slice(0, 2)).slice(0, 2)
  const grdCommitteeRows: (typeof schema.preventionGrdCommittees.$inferInsert)[] = grdSites.map((site, index) => ({
    id: devId("grd-committee", index + 1),
    worksiteId: site.id,
    name: `Comité de Gestión de Riesgo de Desastres — ${site.name}`,
    constitutedOn: "2026-01-15",
    mandateEndsOn: "2028-01-15",
    status: "active",
    evidenceUrl: `dev/prevencion/grd/acta-constitucion-cgrd-${index + 1}.pdf`,
    version: 1,
    createdByUserId: preventionUserId,
    createdAt: iso(new Date(Date.UTC(2026, 0, 15, 12))),
    updatedAt: iso(new Date(Date.UTC(2026, 0, 15, 12))),
  }))
  await insertMany("prevention_grd_committees", 2, grdCommitteeRows, async (chunk) =>
    (await db
      .insert(schema.preventionGrdCommittees)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionGrdCommittees.id })).length)

  const grdMemberRows: (typeof schema.preventionGrdMembers.$inferInsert)[] = []
  const grdRoles = ["presidente", "secretario", "integrante"] as const
  grdCommitteeRows.forEach((committee, committeeIndex) => {
    const candidates = (workersByWorksite.get(committee.worksiteId!) ?? []).slice(0, grdRoles.length)
    candidates.forEach((worker, workerIndex) => {
      grdMemberRows.push({
        id: devId("grd-member", committeeIndex * 10 + workerIndex + 1),
        committeeId: committee.id!,
        workerId: worker.id,
        role: grdRoles[workerIndex]!,
        status: "active",
        createdAt: iso(new Date(Date.UTC(2026, 0, 15, 12))),
        updatedAt: iso(new Date(Date.UTC(2026, 0, 15, 12))),
      })
    })
  })
  await insertMany("prevention_grd_members", 2, grdMemberRows, async (chunk) =>
    (await db
      .insert(schema.preventionGrdMembers)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionGrdMembers.id })).length)
  if (grdMemberRows.length === 0) {
    notes.push("Sin trabajadores en las faenas del CGRD; el comité quedó sin integrantes.")
  }

  const grdMeetingRows: (typeof schema.preventionGrdMeetings.$inferInsert)[] = []
  let grdMeetingSequence = 0
  grdCommitteeRows.forEach((committee, committeeIndex) => {
    const sessions = [
      { heldOn: new Date(Date.UTC(2026, 2, 12, 14)), topic: "revisión de la matriz de amenazas y avance del plan de trabajo de invierno" },
      { heldOn: new Date(Date.UTC(2026, 8, 10, 14)), topic: "cierre de brechas de la matriz y coordinación del simulacro de evacuación" },
    ]
    sessions.forEach((session, sessionIndex) => {
      grdMeetingSequence += 1
      grdMeetingRows.push({
        id: devId("grd-meeting", committeeIndex * 10 + sessionIndex + 1),
        code: `CGRD-DEV-2026-${String(grdMeetingSequence).padStart(4, "0")}`,
        legacyCode: null,
        committeeId: committee.id!,
        heldOn: iso(session.heldOn),
        agenda: [
          `1. Lectura del acta anterior del ${MONTHS[sessionIndex === 0 ? 0 : 6]} de 2026.`,
          "2. Estado de las amenazas identificadas en la matriz GRD.",
          "3. Acuerdos, responsables y plazos.",
          `4. ${session.topic.charAt(0).toUpperCase()}${session.topic.slice(1)}.`,
        ].join(" "),
        minutes: [
          "Se abre la sesión con la asistencia de la totalidad de los integrantes del comité.",
          `Se revisa en detalle la ${session.topic}.`,
          "Se acuerda mantener actualizados el plan de emergencia y los recursos de respuesta del centro de trabajo.",
          "Se levantan acuerdos con responsable y plazo, derivados a acciones correctivas trazables, y se cierra la sesión firmando el acta.",
        ].join(" "),
        quorumReached: true,
        evidenceUrl: `dev/prevencion/grd/acta-cgrd-${grdMeetingSequence}.pdf`,
        annulledAt: null,
        annulledByUserId: null,
        annulledReason: null,
        createdByUserId: preventionUserId,
        createdAt: iso(daysAgo(session.heldOn, -2)),
      })
    })
  })
  await insertMany("prevention_grd_meetings", 2, grdMeetingRows, async (chunk) =>
    (await db
      .insert(schema.preventionGrdMeetings)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionGrdMeetings.id })).length)

  /* ── Amenazas de la matriz GRD ──────────────────────────────────────────── */
  const grdMatrix = (await db
    .select({ id: schema.preventionGrdMatrices.id, worksiteId: schema.preventionGrdMatrices.worksiteId })
    .from(schema.preventionGrdMatrices)
    .orderBy(asc(schema.preventionGrdMatrices.id))
    .limit(1))[0]

  const emergencyScenarios = await db
    .select({ id: schema.preventionEmergencyScenarios.id, title: schema.preventionEmergencyScenarios.title })
    .from(schema.preventionEmergencyScenarios)
    .orderBy(asc(schema.preventionEmergencyScenarios.id))
    .limit(10)

  const threatRows: (typeof schema.preventionGrdThreats.$inferInsert)[] = []
  if (grdMatrix) {
    const threatCatalog = [
      {
        name: "Sismo de gran magnitud",
        origin: "obligatoria" as const,
        historicalAnalysis: "La faena registra tres sismos perceptibles en los últimos cinco años, sin daño estructural pero con interrupción de suministro eléctrico.",
        legalRequirement: "DS 44 art. 25 y N°80 de la lista de verificación: análisis histórico y evaluación legal por amenaza.",
        workPlan: "Revisión semestral de la matriz, inspección de vías de evacuación y simulacro anual de evacuación por sismo.",
        scenarioMatch: "sismo",
      },
      {
        name: "Incendio estructural",
        origin: "obligatoria" as const,
        historicalAnalysis: "Dos conatos de incendio en la bodega de sustancias combustibles durante 2025, ambos controlados con extintores portátiles.",
        legalRequirement: "DS 44 art. 25 y obligación de plan de emergencia con brigada entrenada y equipos de extinción vigentes.",
        workPlan: "Recarga anual de extintores, formación de brigada de emergencia y simulacro de evacuación por incendio.",
        scenarioMatch: "incendio",
      },
      {
        name: "Inundación por lluvias intensas",
        origin: "detectada" as const,
        historicalAnalysis: "El sector de acopio se anegó en junio de 2025, con anegamiento de 20 cm y pérdida de materiales menores.",
        legalRequirement: "DS 44 art. 25: las amenazas detectadas también requieren plan de trabajo documentado.",
        workPlan: "Limpieza de canaletas antes de cada invierno y reubicación del acopio a cota segura.",
        scenarioMatch: "agua",
      },
      {
        name: "Corte prolongado de suministro eléctrico",
        origin: "detectada" as const,
        historicalAnalysis: "Tres cortes de más de cuatro horas en 2026 afectaron la iluminación del turno nocturno y el sistema de vigilancia.",
        legalRequirement: "DS 44 art. 25 y plan de emergencia con respuesta ante falla de servicios básicos.",
        workPlan: "Instalación de generador de respaldo y protocolo de suspensión de tareas nocturnas ante corte mayor a dos horas.",
        scenarioMatch: "eléctric",
      },
    ]

    const byName = (needle: string) => emergencyScenarios.find((scenario) => scenario.title.toLowerCase().includes(needle))?.id ?? null

    threatCatalog.forEach((threat, index) => {
      threatRows.push({
        id: devId("grd-threat", index + 1),
        matrixId: grdMatrix.id,
        name: threat.name,
        origin: threat.origin,
        historicalAnalysis: threat.historicalAnalysis,
        legalRequirement: threat.legalRequirement,
        workPlan: threat.workPlan,
        emergencyScenarioId: byName(threat.scenarioMatch),
        createdAt: iso(new Date(Date.UTC(2026, 2, 5, 12))),
        updatedAt: iso(new Date(Date.UTC(2026, 8, 10, 12))),
      })
    })
  } else {
    notes.push("No hay matriz GRD sembrada; se omiten las amenazas.")
  }
  await insertMany("prevention_grd_threats", 2, threatRows, async (chunk) =>
    (await db
      .insert(schema.preventionGrdThreats)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionGrdThreats.id })).length)

  /* ── Acuerdos de las actas GRD ──────────────────────────────────────────── */
  const capaActions = await db
    .select({ id: schema.preventionCapaActions.id })
    .from(schema.preventionCapaActions)
    .orderBy(asc(schema.preventionCapaActions.id))
    .limit(10)

  const agreementRows: (typeof schema.preventionGrdAgreements.$inferInsert)[] = []
  const agreementTexts = [
    "Actualizar la matriz de amenazas con las observaciones levantadas en la sesión.",
    "Revisar y reponer los equipos de emergencia del centro de trabajo antes del próximo simulacro.",
    "Coordinar con mantención la limpieza de canaletas y el despeje de las vías de evacuación.",
    "Difundir el plan de emergencia actualizado entre las personas trabajadoras de la faena.",
  ]
  grdMeetingRows.forEach((meeting, meetingIndex) => {
    for (let index = 0; index < 2; index++) {
      const sequence = meetingIndex * 2 + index
      agreementRows.push({
        id: devId("grd-agreement", sequence + 1),
        meetingId: meeting.id!,
        description: agreementTexts[sequence % agreementTexts.length]!,
        capaActionId: capaActions[sequence % Math.max(capaActions.length, 1)]?.id ?? null,
        createdAt: meeting.heldOn as string,
        updatedAt: meeting.heldOn as string,
      })
    }
  })
  await insertMany("prevention_grd_agreements", 2, agreementRows, async (chunk) =>
    (await db
      .insert(schema.preventionGrdAgreements)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionGrdAgreements.id })).length)

  /* ── Expediente de certificación Mutual ─────────────────────────────────── */
  const dossierRows: (typeof schema.preventionCertificationDossiers.$inferInsert)[] = committees
    .slice(0, 2)
    .map((committee, index) => {
      const certified = index === 1
      return {
        id: devId("cert-dossier", index + 1),
        committeeId: committee.id,
        level: certified ? "bronce" : "plata",
        periodYear: 2026,
        status: certified ? "certified" : "draft",
        adherenceConfirmed: true,
        sagecopRegistered: true,
        sagecopReference: `SAGECOP-DEV-2026-00${index + 4}`,
        contributionsStatus: "al dia",
        auditedFrom: "2026-01-01",
        auditedTo: "2026-10-31",
        auditedOn: "2026-11-12",
        auditResult: certified ? "certificado" : "pendiente",
        gapsDeadlineOn: certified ? "2027-01-11" : null,
        validUntilOn: certified ? "2027-11-12" : null,
        submittedAt: certified ? iso(new Date(Date.UTC(2026, 10, 5, 12))) : null,
        submittedByUserId: certified ? preventionUserId : null,
        version: 1,
        createdByUserId: preventionUserId,
        createdAt: iso(new Date(Date.UTC(2026, 5, 2, 12))),
        updatedAt: certified ? iso(new Date(Date.UTC(2026, 10, 5, 12))) : iso(new Date(Date.UTC(2026, 9, 30, 12))),
      }
    })
  await insertMany("prevention_certification_dossiers", 2, dossierRows, async (chunk) =>
    (await db
      .insert(schema.preventionCertificationDossiers)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCertificationDossiers.id })).length)

  const requirementCodes = ["CTL-01", "CTL-04", "CTL-06", "CTL-09", "CTL-11", "PLA-02"] as const
  const evaluationRows: (typeof schema.preventionCertificationEvaluations.$inferInsert)[] = []
  dossierRows.forEach((dossier, dossierIndex) => {
    requirementCodes.forEach((code, index) => {
      const unmet = index === 1 || index === 4
      evaluationRows.push({
        id: devId("cert-evaluation", dossierIndex * 10 + index + 1),
        dossierId: dossier.id!,
        requirementCode: code,
        status: unmet ? "not_met" : "met",
        source: index % 2 === 0 ? "auto" : "manual",
        detail: unmet
          ? "El requisito no se cumple en el período auditado: falta el respaldo documental solicitado por Mutual."
          : "El requisito se cumple con la evidencia cargada en el expediente del comité.",
        evidenceReference: unmet ? null : `dev/prevencion/certificacion/${code.toLowerCase()}.pdf`,
        capaActionId: unmet ? capaActions[dossierIndex % Math.max(capaActions.length, 1)]?.id ?? null : null,
        evaluatedAt: iso(new Date(Date.UTC(2026, 10, 3, 12))),
        evaluatedByUserId: preventionUserId,
      })
    })
  })
  await insertMany("prevention_certification_evaluations", 2, evaluationRows, async (chunk) =>
    (await db
      .insert(schema.preventionCertificationEvaluations)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionCertificationEvaluations.id })).length)

  /* ── Traslado de documentos a un dominio reservado ──────────────────────── */
  const documentVersions = await db
    .select({
      id: schema.sstDocumentVersions.id,
      documentId: schema.sstDocumentVersions.documentId,
      fileName: schema.sstDocumentVersions.fileName,
      checksum: schema.sstDocumentVersions.checksum,
    })
    .from(schema.sstDocumentVersions)
    .orderBy(asc(schema.sstDocumentVersions.id))
    .limit(3)

  const relocationRows: (typeof schema.preventionDocumentRelocations.$inferInsert)[] = documentVersions.map(
    (version, index) => {
      const status = (["copying", "source_restricted", "failed"] as const)[index % 3]!
      const sourceChecksum = version.checksum && version.checksum.length === 64
        ? version.checksum
        : shortHash(`dev-doc-relocation-${version.id}`)
      return {
        id: devId("doc-relocation", index + 1),
        sourceDocumentId: version.documentId,
        sourceVersionId: version.id,
        sensitiveFileId: null,
        targetDomain: index % 2 === 0 ? "health" : "reserved_case",
        targetEntityId: index % 2 === 0 ? devId("health-record", index + 1) : devId("reserved-case", index + 1),
        status,
        reason: "El documento contiene antecedentes de salud y debe trasladarse al dominio reservado correspondiente.",
        sourceChecksum,
        targetChecksum: status === "copying" ? null : shortHash(`dev-doc-relocation-target-${index + 1}`),
        initiatedByUserId: preventionUserId,
        initiatedAt: iso(daysAgo(today, 20 + index)),
        completedByUserId: status === "copying" ? null : preventionUserId,
        completedAt: status === "copying" ? null : iso(daysAgo(today, 19 + index)),
        failureReason: status === "failed" ? "El archivo de origen no pudo descifrarse con la versión de clave vigente." : null,
      }
    },
  )
  if (documentVersions.length === 0) {
    notes.push("No hay versiones de documentos SST; se omite el traslado de documentos.")
  }
  await insertMany("prevention_document_relocations", 2, relocationRows, async (chunk) =>
    (await db
      .insert(schema.preventionDocumentRelocations)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionDocumentRelocations.id })).length)

  /* ── Difusión del canal de denuncias (Ley Karin) ────────────────────────── */
  const noticeRows: (typeof schema.preventionKarinChannelNotices.$inferInsert)[] = [
    {
      id: devId("karin-notice", 1),
      period: "2026-S1",
      noticedOn: "2026-01-20",
      medium: "intranet",
      evidencePath: "dev/prevencion/karin/difusion-canal-denuncias-2026-s1.pdf",
      notes: "Difusión semestral del canal de denuncias en la intranet corporativa, con acuse de lectura del personal.",
      createdByUserId: preventionUserId,
      createdAt: iso(new Date(Date.UTC(2026, 0, 20, 12))),
    },
    {
      id: devId("karin-notice", 2),
      period: "2026-S2",
      noticedOn: "2026-07-15",
      medium: "correo",
      evidencePath: "dev/prevencion/karin/difusion-canal-denuncias-2026-s2.pdf",
      notes: "Envío del recordatorio del canal de denuncias a toda la dotación y publicación en los diarios murales de faena.",
      createdByUserId: preventionUserId,
      createdAt: iso(new Date(Date.UTC(2026, 6, 15, 12))),
    },
  ]
  await insertMany("prevention_karin_channel_notices", 2, noticeRows, async (chunk) =>
    (await db
      .insert(schema.preventionKarinChannelNotices)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: schema.preventionKarinChannelNotices.id })).length)

  log(`  comites: ${inserted} filas insertadas, ${skipped} omitidas o planificadas`)
  return { domain: "comites", inserted, skipped, notes }
}

const isEntrypoint = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

async function main(): Promise<void> {
  const context = await loadSeedContext({ apply: true })
  try {
    console.log(await seedComites(context))
  } finally {
    await closeSeedContext(context)
  }
}

if (isEntrypoint) {
  main().then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    },
  )
}
