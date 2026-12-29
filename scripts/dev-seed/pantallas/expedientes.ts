/**
 * Expediente RE-20 de los incidentes de muestra: el formulario por etapas, la revisión de calidad y el seguimiento.
 * Sin esto un caso cerrado abre con «0 de 13 datos obligatorios». Todo sale de lo que el caso ya tiene (relato,
 * investigación, acción correctiva), así que también completa los que crea cada mes `prevencion-gestion.ts`.
 *
 * Las declaraciones y el detalle de la DIAT no van: son datos reservados, la plataforma los cifra y desarrollo no
 * tiene la clave.
 */
import { and, asc, eq, isNull, like, notInArray, or } from "drizzle-orm"
import * as schema from "../../../db/schema"
import { DEFAULT_RE20_SLA_POLICY, RE20_QUALITY_CRITERIA, RE20_TASK_DEFINITIONS, re20ApplicableTaskIds } from "../../../lib/prevention/incidents"
import {
  LEGACY_POTENTIAL, RE20_ANNEX_CODES, RE20_INSTRUMENT_IDS, RE20_TEAM_CHECKLIST_KEYS, re20PublicDataSchema,
} from "../../../lib/services/prevention-incident-re20-schema"
import { todayInChile } from "../../../lib/utils"
import { iso, type SeedContext, type SeedResult } from "../shared"

const {
  preventionIncidents: incidents, preventionIncidentInvestigations: investigations, preventionIncidentRe20Workspaces: workspaces,
  preventionIncidentFollowups: followups, preventionIncidentNotifications: notices, preventionIncidentDiffusion: onePages,
  preventionIncidentPeople: people, preventionCapaActions: capas,
} = schema

type Incident = typeof incidents.$inferSelect
type Investigation = typeof investigations.$inferSelect

const hours = (from: string, amount: number) => iso(new Date(new Date(from).getTime() + amount * 3_600_000))
const instant = (value: string | null | undefined) => (value ? iso(new Date(value)) : null)

/** Hecho final del árbol (H1): el daño con que termina el evento. */
const FINAL_FACT: Record<string, string> = {
  work_accident: "Una persona resultó lesionada",
  vehicle_event: "El vehículo resultó con daños",
  material_damage: "El equipo quedó con daños",
  environmental_spill: "El producto llegó al suelo",
}
const NEAR_MISS_FACT = "Una persona quedó expuesta a un golpe grave"

const ACTIVITY: Record<string, string> = {
  work_accident: "Mantención de equipos en terreno",
  vehicle_event: "Conducción de vehículos",
  material_damage: "Operación de maquinaria pesada",
  environmental_spill: "Operaciones con sustancias peligrosas",
}

/** La lesión según lo que dice el relato: zona del cuerpo, descripción y qué la provocó. */
const INJURIES: [match: RegExp, zone: string, description: string, element: string][] = [
  [/hombro/, "Brazos (y/u hombros)", "Contusión en el hombro derecho", "El suelo, tras la caída"],
  [/tobillo/, "Pies", "Esguince del tobillo", "Peldaño de la cabina"],
  [/palma/, "Manos (y/o dedos)", "Corte en la palma de la mano", "Alambre tensado"],
  [/antebrazo/, "Brazos (y/u hombros)", "Contusión en el antebrazo", "Llave de cadena"],
  [/codo/, "Brazos (y/u hombros)", "Golpe en el codo", "Piso mojado"],
  [/atrapó la mano/, "Manos (y/o dedos)", "Atrapamiento de la mano", "Barra de apoyo"],
]
const MINOR_INJURY = [/./, "Tronco", "Contusión leve, sin tiempo perdido", "Cinturón de seguridad"] as const

export async function seedExpedientes(context: SeedContext): Promise<SeedResult> {
  const domain = "pantallas-expedientes"
  if (!context.apply) return { domain, inserted: 0, skipped: 0, notes: ["dry-run: sin escritura."] }
  let inserted = await seedSeriousCase(context)
  const pending = await context.db.select({ incident: incidents, investigation: investigations }).from(incidents)
    .innerJoin(investigations, eq(investigations.incidentId, incidents.id))
    .leftJoin(workspaces, eq(workspaces.incidentId, incidents.id))
    .where(and(isNull(workspaces.id), or(like(incidents.id, "demo-inc-%"), like(incidents.id, "dev-%"))))
    .orderBy(asc(incidents.createdAt), asc(incidents.id))
  const names = new Map((await context.db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users)).map((row) => [row.id, row.name]))
  for (const [index, row] of pending.entries()) inserted += await seedWorkspace(context, row.incident, row.investigation, names, index)
  return { domain, inserted, skipped: 0, notes: [`${pending.length} expedientes completados.`] }
}

/* ── Un expediente ─────────────────────────────────────────────────────── */

async function seedWorkspace(context: SeedContext, incident: Incident, investigation: Investigation, names: Map<string, string>, index: number): Promise<number> {
  const { db } = context
  const id = incident.id
  const prev = context.actor("dev-prev")
  const [[onePage], [capa], [person], crew] = await Promise.all([
    db.select().from(onePages).where(eq(onePages.incidentId, id)).orderBy(asc(onePages.diffusedAt)).limit(1),
    db.select().from(capas).where(and(eq(capas.sourceType, "incident"), eq(capas.sourceId, id))).orderBy(asc(capas.id)).limit(1),
    db.select().from(people).where(eq(people.incidentId, id)).orderBy(asc(people.id)).limit(1),
    db.select().from(schema.workers).where(eq(schema.workers.worksiteId, incident.worksiteId)).orderBy(asc(schema.workers.id)),
  ])
  const boss = crew.find((worker) => /supervisor/i.test(worker.position ?? ""))
  const finished = investigation.status === "completed" && investigation.completedAt !== null
  const verifiedAt = finished && incident.closedAt ? hours(incident.closedAt, -24) : null
  const data = buildData({
    incident, investigation, person, names, verifiedAt, learning: onePage?.learning ?? null, diffusedAt: onePage?.diffusedAt ?? null,
    action: capa?.actionDescription ?? onePage?.actionPlanSummary ?? "Definir el método seguro y verificarlo en terreno.",
    capa: capa ? { id: capa.id, dueDate: capa.targetDate } : null, manager: boss ? `${boss.firstName} ${boss.lastName}` : "Jefatura de terreno", context,
  })
  const done: { id: string }[][] = [await db.insert(workspaces).values({
    id: `dev-exp-${id}`, incidentId: id, version: finished ? 3 : 1, data: re20PublicDataSchema.parse(data) as Record<string, unknown>,
    policyVersion: DEFAULT_RE20_SLA_POLICY.version, policySnapshot: { ...DEFAULT_RE20_SLA_POLICY },
    createdByUserId: prev, updatedByUserId: prev, createdAt: hours(incident.createdAt, 1), updatedAt: verifiedAt ?? investigation.completedAt ?? hours(incident.createdAt, 5),
  }).onConflictDoNothing().returning({ id: workspaces.id })]
  if (!finished) return done.flat().length

  // Una de cada cuatro revisiones se aprueba con una observación, para que el historial no sea todo igual.
  const observed = index % 4 === 3
  const reviews = schema.preventionIncidentRe20QualityReviews
  done.push(await db.insert(reviews).values({
    id: `dev-exp-${id}-qa`, incidentId: id, workspaceVersion: 1, decision: observed ? "approved_with_observations" : "approved",
    criteria: RE20_QUALITY_CRITERIA.map((criterion) => (observed && criterion.id === "planning"
      ? { id: criterion.id, result: "partial" as const, observation: "Falta indicar los recursos de la segunda medida." }
      : { id: criterion.id, result: "meets" as const })),
    observation: observed ? "Completar los recursos de la segunda medida antes de difundir." : null,
    reviewerRole: "jefa_chome", reviewerUserId: context.actor("dev-jefa"), reviewedAt: hours(investigation.completedAt!, 1),
  }).onConflictDoNothing().returning({ id: reviews.id }))

  // El seguimiento va por medida: los que venían sueltos se asignan a la primera.
  const followup = {
    kind: ["material_damage", "environmental_spill"].includes(incident.eventType) ? "damage" : "accident", controlType: "Administrativa",
    implementedAt: hours(investigation.completedAt!, 48), verified: verifiedAt !== null, effective: verifiedAt !== null,
    verifiedAt, verifierUserId: verifiedAt ? prev : null, residualRisk: verifiedAt ? "Bajo" : null,
  }
  const linked = await db.update(followups).set({ ...followup, measureId: "M1", rootCauseId: "H3" })
    .where(and(eq(followups.incidentId, id), isNull(followups.measureId))).returning({ id: followups.id })
  const followedAt = verifiedAt ?? hours(investigation.completedAt!, 14 * 24)
  done.push(await db.insert(followups).values([
    { measureId: "M1", rootCauseId: "H3", note: "La medida está implementada y la cuadrilla la conoce." },
    { measureId: "M2", rootCauseId: "H4", note: "La ronda semanal incluye el punto y quedó registrada." },
  ].slice(linked.length > 0 ? 1 : 0).map((row) => ({
    ...followup, ...row, id: `dev-exp-${id}-${row.measureId}`, incidentId: id, followupDate: todayInChile(followedAt), createdByUserId: prev, createdAt: followedAt,
  }))).onConflictDoNothing().returning({ id: followups.id }))
  return done.flat().length
}

interface CaseFile {
  context: SeedContext
  incident: Incident
  investigation: Investigation
  person: typeof people.$inferSelect | undefined
  names: Map<string, string>
  manager: string
  action: string
  capa: { id: string; dueDate: string | null } | null
  learning: string | null
  diffusedAt: string | null
  /** Cuándo se comprobó la eficacia; nulo mientras el caso siga abierto. */
  verifiedAt: string | null
}

function buildData(file: CaseFile) {
  const { incident, investigation, manager } = file
  const finished = investigation.status === "completed"
  const injured = ["work_accident", "commute_accident"].includes(incident.eventType) || !["none", "low"].includes(incident.actualSeverity)
  const [, bodyZone, injuryDescription, injuryElement] = INJURIES.find(([match]) => match.test(incident.initialNarrative)) ?? MINOR_INJURY
  const injury = injured ? { bodyZone, injuryDescription, injuryElement } : {}
  const cause = investigation.immediateCauses[0] ?? "La condición no se detectó antes de partir"
  const measures = incident.immediateMeasures ?? "Se detuvo la tarea y se aisló el lugar."
  const month = Number(todayInChile(incident.occurredAt).slice(5, 7))
  const winter = month >= 5 && month <= 9
  const potential = LEGACY_POTENTIAL[incident.potentialSeverity] ?? "Medio"
  const mark = { marked: true, responsible: manager }
  const prev = file.context.actor("dev-prev")
  return {
    methodology: "causal_tree",
    conflictOfInterestNotes: "Ninguna persona del equipo declaró conflicto de interés.",
    nearMiss: { potential },
    tasks: buildTasks(file, potential),
    team: [
      { userId: prev, role: "Responsable de la investigación" },
      { userId: file.context.actor("dev-prev-faena"), role: "Prevención de Riesgos" },
      { userId: file.context.actor("dev-cphs"), role: "Representante Comité Paritario" },
    ].map((member) => ({ ...member, visitedSite: true, impartialityDeclared: true, signedAt: hours(incident.createdAt, 2) })),
    preliminary: {
      managerName: manager, reportDate: todayInChile(incident.createdAt), subManagement: "Operaciones", area: incident.location,
      eventDescription: incident.initialNarrative, activity: ACTIVITY[incident.eventType] ?? "Operación en terreno", ...injury,
      hazardSource: "No aplica", hazardSourceOther: cause, deviation: cause,
      temperature: winter ? "Bajas temperaturas" : month === 12 || month <= 2 ? "Altas temperaturas" : "No aplica", weather: winter ? "Lluvia" : "Soleado",
      shiftSystem: "Día", shiftEntryTime: "07:30", shiftExitTime: "17:30",
      immediateActions: { isolation: mark, evidencePreservation: mark, supervisorNotice: mark, committeeNotice: mark, ...(injured ? { firstAid: mark, administratorNotice: mark } : {}) },
      immediateActionsDetail: measures, proposedMeasures: [file.action],
    },
    affectedPerson: injured ? {
      tenureCompany: file.person?.seniorityMonths ? `${file.person.seniorityMonths} meses` : "3 años", taskExperience: "2 años", shift: "Día", hoursWorkedBefore: "2 horas",
      contractType: "Indefinido", directSupervisor: manager, trainedForTask: "Sí", authorization: "Vigente", odiInformed: "Sí", procedureKnown: "Sí",
      ppeRequired: "Casco, lentes, guantes y zapatos de seguridad", ppeUsed: "Casco, lentes, guantes y zapatos de seguridad", injurySummary: injuryDescription,
    } : {},
    evidences: [
      { id: "E1", type: "Fotografía o video", description: "Vista general del lugar del evento" },
      { id: "E2", type: "Declaración", description: "Declaración de quien vio el evento" },
      { id: "E3", type: "Procedimiento de trabajo", description: "Procedimiento vigente al momento del evento" },
    ].map((item) => ({ ...item, origin: incident.location, date: todayInChile(incident.createdAt), custody: "Carpeta del caso, en Prevención" })),
    causalTree: buildTree(file, cause),
    ...(finished ? { measures: buildMeasures(file), definitive: buildDefinitive(file, { cause, measures, injured }) } : {}),
    ...(finished && incident.eventType === "work_accident" ? { postAccidentMeeting: {
      causesReviewed: "La persona revisó las causas con el equipo y está de acuerdo.", newMeasures: "No se acordaron medidas adicionales.",
      reinstruction: "Repasó la tarea con su jefatura antes de retomarla.",
    } } : {}),
  }
}

/** Las que piden los pasos del protocolo para este tipo de evento, cada una a la hora en que el caso la cumplió. */
function buildTasks({ context, incident, investigation, person, diffusedAt, verifiedAt }: CaseFile, potential: string) {
  const completedAt = investigation.completedAt
  const at: Record<string, string | null> = {
    notify: hours(incident.createdAt, 0.5), preliminary_report: investigation.preliminaryReportAt, witness_statements: hours(incident.createdAt, 5), diat: hours(incident.createdAt, 5),
    injured_interview: completedAt && hours(incident.createdAt, 10), definitive_report: completedAt, quality_review: completedAt && hours(completedAt, 1),
    diffusion: diffusedAt, post_accident_meeting: verifiedAt, accident_followup: verifiedAt, effectiveness_verification: verifiedAt,
  }
  const applicable = re20ApplicableTaskIds(incident.eventType, { nearMissPotential: potential, isFatalOrSerious: incident.isFatalOrSerious })
  return RE20_TASK_DEFINITIONS.filter((task) => applicable.includes(task.id)).map((task) => {
    const doneAt = instant(at[task.id])
    return {
      id: task.id, sheet: task.sheet, label: task.label, responsibleRole: task.role, status: doneAt ? "completed" : "pending", completedAt: doneAt,
      ...(doneAt ? { completedByUserId: context.actor(task.id === "quality_review" ? "dev-jefa" : "dev-prev") } : {}),
      ...(task.id === "post_accident_meeting" && doneAt ? { dueAt: hours(incident.createdAt, 24 * Math.max(1, person?.absenceDays ?? 0)) } : {}),
    }
  })
}

/** Dos hechos concurren en la causa inmediata: son las causas raíz, y cada una tiene su medida. */
function buildTree({ incident, investigation }: CaseFile, cause: string) {
  const fact = (id: string, description: string, source: string) => ({ id, description, source, verified: true, causal: true, requiresVerification: false })
  return {
    events: [
      fact("H1", FINAL_FACT[incident.eventType] ?? NEAR_MISS_FACT, "Reporte inicial"), fact("H2", cause, "Fotografías del lugar"),
      fact("H3", investigation.basicCauses[0] ?? "El chequeo previo no consideraba esta condición", "Revisión del procedimiento"),
      fact("H4", "La ronda de la jefatura no revisaba este punto", "Registro de rondas"),
    ],
    relations: [
      { from: "H2", to: "H1", type: "chain", justification: "Lo confirman la declaración y las fotografías." },
      { from: "H3", to: "H2", type: "conjunction", justification: "El documento vigente no lo menciona." },
      { from: "H4", to: "H2", type: "conjunction", justification: "Las rondas del último mes no lo registran." },
    ],
  }
}

function buildMeasures({ context, investigation, action, capa, verifiedAt }: CaseFile) {
  const dueAt = capa?.dueDate ? `${capa.dueDate}T15:00:00.000Z` : hours(investigation.completedAt!, 30 * 24)
  const verification = verifiedAt ? {
    status: "Eficaz", verifiedAt: instant(verifiedAt),
    effectiveness: { criterion: "Sin eventos iguales en el período", method: "Visita a terreno y revisión de registros", result: "Eficaz", residualRisk: "Bajo" },
  } : { status: "Implementada" }
  return [
    { id: "M1", rootCauseId: "H3", description: action, controlType: /instal|repon|repar|cambi|constru/i.test(action) ? "Ingeniería" : "Administrativa", priority: "Alta", capaId: capa?.id ?? null },
    { id: "M2", rootCauseId: "H4", description: "Sumar este punto a la ronda semanal de la jefatura.", controlType: "Administrativa", priority: "Media", capaId: null },
  ].map((measure) => ({
    ...measure, ...verification, correctivePreventive: "Correctiva", scope: "Local", resources: "Materiales y horas de la faena", evidence: "Fotografías y registro firmado",
    responsibleUserId: context.actor("dev-jt"), responsibleRole: "Jefatura de terreno", verifierUserId: context.actor("dev-prev"), dueAt,
  }))
}

const INSTRUMENT_CHANGES: Partial<Record<(typeof RE20_INSTRUMENT_IDS)[number], string>> = {
  iper: "Agregar el peligro y su control a la matriz de la faena.",
  procedure: "Sumar la verificación al chequeo previo del procedimiento.",
  training: "Incluir el caso en la capacitación del cargo.",
}

function buildDefinitive({ context, incident, investigation, names, action, learning }: CaseFile, { cause, measures, injured }: { cause: string; measures: string; injured: boolean }) {
  const completedOn = todayInChile(investigation.completedAt!)
  const dueDate = todayInChile(hours(investigation.completedAt!, 30 * 24))
  const changes = { ...INSTRUMENT_CHANGES, ...(investigation.miperUpdateRequired ? {} : { iper: undefined }), ...(investigation.trainingRequired ? {} : { training: undefined }) }
  const signer = (role: string, user: string) => ({ role, name: names.get(context.actor(user)) ?? null, date: completedOn })
  const notApplicable = new Set<string>(injured ? ["H", "I"] : ["C", "H", "I"])
  return {
    reconstruction: `${incident.initialNarrative} ${measures}`,
    chronology: [
      { occurredAt: instant(incident.occurredAt), description: incident.initialNarrative, evidenceReference: "Declaración del testigo" },
      { occurredAt: instant(incident.knownAt), description: "Aviso por radio a la jefatura y a Prevención.", evidenceReference: "Registro de radio" },
      { occurredAt: hours(incident.createdAt, 0.5), description: measures, evidenceReference: "Fotografías del lugar" },
    ],
    variations: [{ aspect: "equipment", expected: "Condición segura al partir la tarea", actual: cause, existingControl: "Chequeo previo", controlFailure: "El chequeo no incluía este punto" }],
    instruments: RE20_INSTRUMENT_IDS.map((id) => (changes[id]
      ? { id, requiresChange: true, change: changes[id], responsibleUserId: context.actor("dev-prev"), dueDate }
      : { id, requiresChange: false })),
    conclusion: investigation.conclusions ?? `${cause} ${action}`,
    closure: {
      informedTo: "Administración del contrato, Comité Paritario y cuadrillas de la faena", communicationMeansAndDate: "Charla de inicio de ambos turnos y correo",
      proposedClosureDate: incident.closedAt ? todayInChile(incident.closedAt) : dueDate, learningReplicated: true,
      learningDetail: learning ?? "Revisar el lugar y el equipo antes de partir.", executiveSummary: `${incident.initialNarrative} Medida principal: ${action}`,
    },
    teamChecklist: Object.fromEntries(RE20_TEAM_CHECKLIST_KEYS.map((key) => [key, true])),
    cphs: {
      sessionDate: completedOn, minutesNumber: `Acta ${incident.code}`, quorum: true, reviewed: true, decision: injured ? "No se determina negligencia inexcusable" : "No aplica",
      rationale: "El comité revisó el informe y está de acuerdo con las causas y las medidas.",
    },
    annexes: RE20_ANNEX_CODES.map((code) => (notApplicable.has(code) ? { code, included: "No aplica" } : { code, included: "Sí", location: "Carpeta digital del caso" })),
    signatures: [signer("investigator", "dev-prev"), signer("cphs", "dev-cphs"), signer("contract_admin", "dev-admin-contrato"), signer("area_manager", "dev-subgerente-ops")],
  }
}

/* ── Un accidente grave ────────────────────────────────────────────────── */

const SERIOUS = {
  narrative: "Al revisar la tapa de un estanque de agua, un trabajador perdió el equilibrio y cayó al suelo desde 2,4 metros. Quedó consciente, con dolor en el hombro derecho.",
  measures: "Se llamó a la ambulancia, se aisló el lugar y se suspendieron los trabajos en altura de la faena.",
  cause: "Acceso al estanque sin baranda ni punto de anclaje.",
  action: "Instalar baranda y línea de vida en los estanques, y exigir permiso de trabajo en altura.",
}

/**
 * La muestra marcaba como graves cinco eventos que no lo eran. Queda uno solo, y lo es: una caída de más de 1,8 m ya
 * cerrada, con los avisos a la autoridad y la autorización para reanudar, que ningún otro caso muestra.
 */
async function seedSeriousCase({ db, actor }: SeedContext): Promise<number> {
  const flagged = and(like(incidents.id, "demo-inc-%"), eq(incidents.isFatalOrSerious, true), notInArray(incidents.actualSeverity, ["serious", "fatal"]))
  const [chosen] = await db.select().from(incidents).where(and(flagged, eq(incidents.eventType, "work_accident"), eq(incidents.status, "closed"))).orderBy(asc(incidents.id)).limit(1)
  let inserted = 0
  if (chosen) {
    const id = chosen.id
    const at = (amount: number) => hours(chosen.createdAt, amount)
    const [prev, jefa] = [actor("dev-prev"), actor("dev-jefa")]
    await db.update(investigations).set({
      immediateCauses: [SERIOUS.cause], conclusions: `${SERIOUS.cause} ${SERIOUS.action}`, preliminaryReportText: `${SERIOUS.narrative} ${SERIOUS.measures}`,
    }).where(eq(investigations.incidentId, id))
    await db.update(onePages).set({ onePageSummary: SERIOUS.narrative, rootCauseText: SERIOUS.cause, actionPlanSummary: SERIOUS.action }).where(eq(onePages.incidentId, id))
    const lane = { incidentId: id, responsibleUserId: prev, createdAt: at(0) }
    const authority = { ...lane, status: "sent", channel: "telefono", notifiedByName: "Prevención de Riesgos", updatedAt: at(1) }
    const lanes = await db.insert(notices).values([
      { ...authority, id: `dev-exp-${id}-dt`, notificationType: "fatal_dt", sentAt: at(0.6), registeredAt: at(0.8), receivedByName: "Central de turno de la Inspección", evidenceReference: `dev/incidentes/aviso-dt-${id}.pdf` },
      { ...authority, id: `dev-exp-${id}-seremi`, notificationType: "fatal_seremi", sentAt: at(0.7), registeredAt: at(0.8), receivedByName: "Central de turno de la SEREMI", evidenceReference: `dev/incidentes/aviso-seremi-${id}.pdf` },
      {
        ...lane, id: `dev-exp-${id}-reinicio`, notificationType: "restart_authorization", status: "authorized", administratorName: "Inspección del Trabajo", sentAt: at(72), updatedAt: at(74),
        restartAuthorizedAt: at(74), restartAuthorizedByUserId: jefa, evidenceReference: `dev/incidentes/reinicio-${id}.pdf`,
        restartAuthorizationReason: "Baranda instalada y verificada en terreno por la autoridad.",
      },
    ]).onConflictDoNothing().returning({ id: notices.id })
    const history = schema.preventionIncidentHistory
    const events = await db.insert(history).values([
      { id: `dev-exp-${id}-h1`, incidentId: id, changeType: "notification", reason: "Aviso inmediato a la Inspección del Trabajo y a la SEREMI de Salud", actorUserId: prev, createdAt: at(0.8) },
      { id: `dev-exp-${id}-h2`, incidentId: id, changeType: "restart", reason: "La autoridad autorizó reanudar los trabajos en altura", actorUserId: jefa, createdAt: at(74) },
    ]).onConflictDoNothing().returning({ id: history.id })
    inserted = lanes.length + events.length
    // Va al final: la severidad es la marca de que el caso quedó completo.
    await db.update(incidents).set({
      initialNarrative: SERIOUS.narrative, immediateMeasures: SERIOUS.measures, location: "Estanque de agua del patio", actualSeverity: "serious", potentialSeverity: "fatal", seriousCriteria: { fallOver18m: true },
    }).where(eq(incidents.id, id))
  }
  await db.update(incidents).set({ isFatalOrSerious: false }).where(flagged)
  return inserted
}
