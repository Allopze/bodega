/**
 * Prevención (gestión) para que sus pantallas no salgan vacías: comités
 * paritarios, riesgo de desastres, permisos e izaje, incidentes y reportes por
 * QR, emergencias y cursos.
 *
 * Ids `dev-pg-*` con el mes (o la semana, en permisos) para que cada período
 * vuelva a tener actividad. Los archivos referenciados (`dev/…`) los crea
 * `archivos.ts` al final de la siembra.
 */
import { and, asc, eq, isNull, sql as dsql } from "drizzle-orm"
import type { PgInsertValue, PgTable } from "drizzle-orm/pg-core"
import * as schema from "../../../db/schema"
import { todayInChile } from "../../../lib/utils"
import { shortHash, type SeedContext, type SeedResult } from "../shared"

type Worker = typeof schema.workers.$inferSelect
type Worksite = typeof schema.worksites.$inferSelect
type Member = typeof schema.preventionCommitteeMembers.$inferSelect

interface Run {
  ctx: SeedContext
  planned: number
  inserted: number
  notes: string[]
  today: string
  month: string
  year: number
  /** Faenas con dotación suficiente, en orden estable. */
  sites: { site: Worksite; crew: Worker[] }[]
}

async function add<T extends PgTable>(run: Run, table: T, rows: PgInsertValue<T>[]): Promise<void> {
  run.planned += rows.length
  if (!run.ctx.apply || rows.length === 0) return
  const done = (await run.ctx.db.insert(table).values(rows).onConflictDoNothing().returning()) as unknown[]
  run.inserted += done.length
}

function plusDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

const at = (date: string, time = "09:00") => `${date}T${time}:00-03:00`
const fullName = (worker: Worker) => `${worker.firstName} ${worker.lastName}`
const short = (id: string) => id.replace(/^(demo|dev)-/, "")

/** Correlativos altos y libres para series con folio; sólo avanzan por las filas que faltan. */
async function folios(run: Run, table: string, prefix: string, ids: string[]): Promise<Map<string, string>> {
  const sql = run.ctx.sql
  const present = await sql`select id from ${sql(table)} where id in ${sql(ids)}`
  const taken = new Set(present.map((row) => String(row.id)))
  const pattern = `^${prefix}-${run.year}-[0-9]{1,9}$`
  const [max] = await sql`select coalesce(max(substring(code from '[0-9]+$')::int), 0) as n from ${sql(table)} where code ~ ${pattern}`
  let next = Math.max(Number(max?.n ?? 0), 8000)
  return new Map(ids.map((id) => {
    if (!taken.has(id)) next += 1
    return [id, `${prefix}-${run.year}-${String(next).padStart(4, "0")}`]
  }))
}

/* ── Comités paritarios ───────────────────────────────────────────────────── */

const SEATS = [
  ["company", "titular"], ["company", "suplente"],
  ["workers", "titular"], ["workers", "suplente"],
] as const

/** Completa 3 titulares y 3 suplentes por parte, respetando a quienes ya integran. */
async function seedMembers(run: Run, committeeId: string, crew: Worker[], electedOn: string): Promise<Member[]> {
  const table = schema.preventionCommitteeMembers
  const active = () => run.ctx.db.select().from(table)
    .where(and(eq(table.committeeId, committeeId), eq(table.status, "active"))).orderBy(asc(table.id))
  const others = (await active()).filter((row) => !row.id.startsWith("dev-pg-"))
  const free = crew.filter((worker) => !others.some((row) => row.workerId === worker.id))
  const has = (role: string) => others.some((row) => row.role === role)
  const rows: (typeof table.$inferInsert)[] = []
  let cursor = 0
  for (const [representation, seat] of SEATS) {
    const covered = others.filter((row) => row.representation === representation && row.seat === seat).length
    for (let n = covered; n < 3; n += 1) {
      const worker = free[cursor++]
      if (!worker) break
      const lead = seat === "titular" && n === covered
      const role = lead && representation === "company" && !has("presidente")
        ? "presidente"
        : lead && representation === "workers" && !has("secretario") ? "secretario" : "integrante"
      const oriented = seat === "titular"
      rows.push({
        id: `dev-pg-cm-${short(committeeId)}-${representation}-${seat}-${n + 1}`,
        committeeId, workerId: worker.id, representation, seat, role, electedOn,
        hasFuero: representation === "workers" && seat === "titular",
        orientationCourseOn: oriented ? plusDays(electedOn, 45) : null,
        orientationCoursePath: oriented ? `dev/cphs/orientacion-${short(committeeId)}.pdf` : null,
      })
    }
  }
  await add(run, table, rows)
  return active()
}

async function seedElection(run: Run, committeeId: string, constitutedOn: string, crew: Worker[]) {
  const heldOn = plusDays(constitutedOn, -6)
  const voters = crew.length
  const registeredOn = plusDays(heldOn, 9)
  const reference = `DT-CPHS-${heldOn.slice(0, 4)}-${short(committeeId).slice(-4).toUpperCase()}`
  // El registro ante la Dirección del Trabajo vive también en el comité (certificación).
  if (run.ctx.apply) {
    const committees = schema.preventionCommittees
    await run.ctx.db.update(committees).set({ dtRegisteredOn: registeredOn, dtRegistrationReference: reference })
      .where(and(eq(committees.id, committeeId), isNull(committees.dtRegisteredOn)))
  }
  await add(run, schema.preventionCommitteeElections, [{
    id: `dev-pg-elec-${short(committeeId)}`,
    committeeId, heldOn,
    convenedOn: plusDays(heldOn, -20),
    modality: "presencial",
    employerDesignation: crew.slice(0, 2).map((worker, i) => ({ name: fullName(worker), seat: i === 0 ? "titular" as const : "suplente" as const })),
    minutesPath: `dev/cphs/acta-eleccion-${short(committeeId)}.pdf`,
    eligibleVoters: voters,
    votesCast: voters - 3,
    results: crew.slice(6, 14).map((worker, i) => ({
      workerId: worker.id,
      name: fullName(worker),
      votes: Math.max(voters - 4 - i * 2, 0),
      seat: i < 3 ? "titular" as const : i < 6 ? "suplente" as const : null,
    })),
    dtRegistrationDueOn: plusDays(heldOn, 21),
    dtRegisteredOn: registeredOn,
    dtReference: reference,
    createdByUserId: run.ctx.actor("dev-prev"),
  }])
}

const AGENDAS = [
  "Seguimiento de acuerdos, revisión de incidentes del mes y estado de extintores.",
  "Resultados de la inspección a casino y servicios higiénicos; uso de protección auditiva.",
  "Investigación del golpe en taller, orden y aseo, y calendario de capacitación.",
  "Plan de verano: radiación UV, hidratación y riesgo de incendio forestal.",
]

const AGREEMENTS = [
  "Reponer señalética de vías de evacuación en el taller.",
  "Difundir en la charla de inicio el uso obligatorio de protector auditivo.",
  "Solicitar dos bidones de agua adicionales para las cuadrillas en terreno.",
  "Revisar el estado de las escaleras tipo tijera y retirar las dañadas.",
  "Programar simulacro de incendio con la brigada antes de fin de mes.",
  "Ordenar el pañol y demarcar el área de cilindros.",
]

async function seedMeetings(run: Run, committeeId: string, members: Member[]) {
  const offsets = [-84, -56, -28, 12]
  const ids = offsets.map((_, i) => `dev-pg-meet-${short(committeeId)}-${run.month}-${i + 1}`)
  const codes = await folios(run, "prevention_committee_meetings", "CPHS", ids)
  const prev = run.ctx.actor("dev-prev")
  await add(run, schema.preventionCommitteeMeetings, offsets.map((offset, i) => {
    const date = plusDays(run.today, offset)
    const closed = offset < 0
    return {
      id: ids[i]!, code: codes.get(ids[i]!)!, committeeId,
      scheduledFor: at(date, "15:00"),
      heldAt: closed ? at(date, "15:05") : null,
      agenda: AGENDAS[i]!,
      agendaSentAt: at(plusDays(date, -5), "10:00"),
      sentToManagementAt: closed ? at(plusDays(date, 3), "10:00") : null,
      minutes: closed ? `Se revisó la tabla completa. ${AGENDAS[i]} Los acuerdos quedaron con responsable y plazo.` : null,
      minutesPath: closed ? `dev/cphs/acta-${ids[i]}.pdf` : null,
      status: closed ? "closed" : "scheduled",
      quorumReached: closed,
      closedByUserId: closed ? prev : null,
      closedAt: closed ? at(plusDays(date, 1), "11:00") : null,
      createdByUserId: prev,
    }
  }))
  await seedAttendance(run, committeeId, members)
  await add(run, schema.preventionCommitteeAgreements, ids.slice(0, 3).flatMap((meetingId, m) => [0, 1].map((n) => ({
    id: `dev-pg-agr-${meetingId}-${n + 1}`,
    meetingId,
    description: AGREEMENTS[m * 2 + n]!,
  }))))
}

/** Asistencia de toda reunión cerrada del comité, incluidas las que ya existían sin ella. */
async function seedAttendance(run: Run, committeeId: string, members: Member[]) {
  const meetings = schema.preventionCommitteeMeetings
  const closed = await run.ctx.db.select({ id: meetings.id }).from(meetings)
    .where(and(eq(meetings.committeeId, committeeId), eq(meetings.status, "closed"))).orderBy(asc(meetings.id))
  const titulares = members.filter((member) => member.seat === "titular")
  const rows: (typeof schema.preventionCommitteeAttendance.$inferInsert)[] = []
  closed.forEach((meeting, m) => {
    titulares.forEach((member, i) => {
      const absent = i === (m % 5) + 1 && m % 2 === 0
      rows.push({
        id: `dev-pg-att-${meeting.id}-${member.id}`,
        meetingId: meeting.id, memberId: member.id,
        attended: !absent,
        excuseReason: absent ? "Turno de noche, avisó con anticipación." : null,
      })
    })
    if (m % 3 === 0) {
      rows.push({ id: `dev-pg-att-${meeting.id}-guest`, meetingId: meeting.id, guestName: "Asesora de la mutualidad", attended: true })
    }
  })
  await add(run, schema.preventionCommitteeAttendance, rows)
}

async function seedDeliveries(run: Run, committeeId: string, receiver: string) {
  const items = [
    ["miper", "Matriz MIPER vigente de la faena", -80],
    ["riohs", "Reglamento interno de orden, higiene y seguridad", -65],
    ["programa", "Programa de trabajo preventivo del año", -40],
    ["informe_mensual", "Informe mensual del experto en prevención", -9],
  ] as const
  await add(run, schema.preventionCommitteeDocumentDeliveries, items.map(([kind, title, offset]) => ({
    id: `dev-pg-deliv-${short(committeeId)}-${run.month}-${kind}`,
    committeeId, kind, title,
    deliveredOn: plusDays(run.today, offset),
    receivedByName: receiver,
    createdByUserId: run.ctx.actor("dev-prev"),
  })))
}

async function seedDocumentLinks(run: Run, committeeId: string, worksiteId: string) {
  const docs = await run.ctx.sql`
    select id from sst_documents where status = 'vigente' and (worksite_id = ${worksiteId} or worksite_id is null)
    order by id limit 2`
  if (docs.length === 0) run.notes.push(`Comité ${committeeId}: sin documentos SST vigentes que vincular.`)
  const notes = ["Acta de constitución del comité", "Comprobante de registro en la Dirección del Trabajo"]
  await add(run, schema.sstDocumentLinks, docs.map((doc, i) => ({
    id: `dev-pg-doclink-${short(committeeId)}-${i + 1}`,
    documentId: String(doc.id), entityType: "committee", entityId: committeeId, notes: notes[i],
    createdAt: at(plusDays(run.today, -60)), createdByUserId: run.ctx.actor("dev-prev"),
  })))
}

async function seedCertification(run: Run, committeeId: string) {
  const dossierId = `dev-pg-cert-${short(committeeId)}-${run.year}`
  const table = schema.preventionCertificationDossiers
  const [current] = await run.ctx.db.select({ id: table.id }).from(table)
    .where(and(eq(table.committeeId, committeeId), eq(table.periodYear, run.year), eq(table.level, "bronce")))
  if (current && current.id !== dossierId) return
  const prev = run.ctx.actor("dev-prev")
  await add(run, table, [{
    id: dossierId, committeeId, level: "bronce", periodYear: run.year, status: "draft",
    adherenceConfirmed: true, sagecopRegistered: true,
    sagecopReference: `SGC-${run.year}-${short(committeeId).slice(-4).toUpperCase()}`,
    contributionsStatus: "Cotizaciones al día",
    createdByUserId: prev,
  }])
  const manual = [
    ["orientation_training", "met", "Titulares con curso de orientación realizado en el primer semestre."],
  ] as const
  await add(run, schema.preventionCertificationEvaluations, manual.map(([code, status, detail]) => ({
    id: `dev-pg-eval-${dossierId}-${code}`,
    dossierId, requirementCode: code, status, source: "manual", detail,
    evidenceReference: `dev/cphs/${code}.pdf`, evaluatedByUserId: prev,
  })))
}

async function seedCommittees(run: Run) {
  const table = schema.preventionCommittees
  const committees = await run.ctx.db.select().from(table).where(eq(table.status, "active")).orderBy(asc(table.id))
  if (committees.length === 0) run.notes.push("Sin comités paritarios activos; no se sembró CPHS.")
  for (const committee of committees) {
    const crew = run.sites.find((entry) => entry.site.id === committee.worksiteId)?.crew
    if (!crew) {
      run.notes.push(`Comité ${committee.id}: faena sin dotación suficiente.`)
      continue
    }
    const members = await seedMembers(run, committee.id, crew, committee.constitutedOn)
    await seedElection(run, committee.id, committee.constitutedOn, crew)
    await seedMeetings(run, committee.id, members)
    const secretary = members.find((member) => member.role === "secretario")
    const receiver = crew.find((worker) => worker.id === secretary?.workerId)
    await seedDeliveries(run, committee.id, receiver ? fullName(receiver) : "Secretaría del comité")
    await seedDocumentLinks(run, committee.id, committee.worksiteId)
    await seedCertification(run, committee.id)
  }
}

/* ── Gestión del riesgo de desastres ──────────────────────────────────────── */

const THREATS = [
  ["Sismo de alta intensidad", "obligatoria", "Zona sísmica; el último evento sentido en la faena fue este año.", "DS 44 art. 19 y plan de emergencia de la empresa.", "Simulacro semestral, anclaje de estanterías y zona de seguridad señalizada."],
  ["Incendio forestal cercano", "detectada", "Dos focos a menos de 5 km durante los últimos dos veranos.", "DS 594 y protocolo de coordinación con CONAF y el mandante.", "Cortafuego despejado, brigada entrenada y alerta diaria en temporada."],
  ["Temporal con viento y lluvia intensa", "obligatoria", "Cortes de luz y anegamiento del patio en invierno.", "Ley 21.364 y alertas de SENAPRED.", "Revisar techumbres en otoño y suspender trabajos en altura con viento sobre 40 km/h."],
  ["Derrame de combustible o aceite", "detectada", "Un derrame menor en el punto de carga durante el año.", "DS 160 y DS 148 sobre residuos peligrosos.", "Kit antiderrame en el punto de carga y capacitación anual de abastecimiento."],
  ["Corte del camino de acceso", "detectada", "El camino principal quedó cerrado dos veces por crecida del estero.", "Plan de emergencia: evacuación y atención de accidentados.", "Ruta alternativa definida y víveres para 24 horas en faena."],
] as const

async function seedGrd(run: Run) {
  const { db, actor } = run.ctx
  const committees = await db.select().from(schema.preventionGrdCommittees)
    .where(eq(schema.preventionGrdCommittees.status, "active"))
  const matrices = schema.preventionGrdMatrices
  const existing = await db.select({ id: matrices.id, worksiteId: matrices.worksiteId }).from(matrices)
  const prev = actor("dev-prev")
  for (const { site, crew } of run.sites) {
    if (!committees.some((row) => row.worksiteId === site.id)) {
      await add(run, schema.preventionGrdCoordinators, [{
        id: `dev-pg-grdcoord-${short(site.id)}`,
        worksiteId: site.id, workerId: crew[crew.length - 1]!.id,
        designatedOn: plusDays(run.today, -200),
        evidenceUrl: `https://example.com/cgrd/designacion-${short(site.id)}.pdf`,
        createdByUserId: prev,
      }])
    }
    const matrixId = `dev-pg-grdm-${short(site.id)}`
    if (existing.some((row) => row.worksiteId === site.id && row.id !== matrixId)) continue
    await add(run, matrices, [{
      id: matrixId, worksiteId: site.id, matrixVersion: 1,
      title: `Matriz de amenazas ${site.name}`, status: "published",
      revisionReason: "Levantamiento anual de amenazas de la faena",
      evidenceUrl: `https://example.com/cgrd/matriz-${short(site.id)}.pdf`,
      publishedByUserId: prev, publishedAt: at(plusDays(run.today, -90)), createdByUserId: prev,
    }])
    await add(run, schema.preventionGrdThreats, THREATS.map(([name, origin, historicalAnalysis, legalRequirement, workPlan], i) => ({
      id: `${matrixId}-threat-${i + 1}`, matrixId, name, origin, historicalAnalysis, legalRequirement, workPlan,
    })))
  }
}

/* ── Permisos de trabajo e izaje ──────────────────────────────────────────── */

const ACCESSORIES = [
  ["eslinga", "ESL", "Eslinga sintética plana de 3 m", 2000, 240, "operativo"],
  ["estrobo", "EST", "Estrobo de acero de 3/4 pulgada con ojales", 5300, 150, "operativo"],
  ["grillete", "GRI", "Grillete tipo lira de 3/4 pulgada", 4750, 320, "operativo"],
  ["gancho", "GAN", "Gancho giratorio con seguro", 3200, 25, "operativo"],
  ["cadena", "CAD", "Cadena grado 80 de dos ramales", 4250, -12, "observado"],
] as const

async function seedAccessories(run: Run) {
  const inspector = run.ctx.actor("dev-prev-faena")
  for (const [s, { site }] of run.sites.slice(0, 4).entries()) {
    const ids = ACCESSORIES.map(([, code]) => `dev-pg-acc-${short(site.id)}-${code.toLowerCase()}`)
    await add(run, schema.preventionLiftingAccessories, ACCESSORIES.map(([kind, code, description, wll, expires, status], i) => ({
      id: ids[i]!, worksiteId: site.id, kind, identifier: `${code}-F${s + 1}-${String(i + 1).padStart(2, "0")}`,
      description, workingLoadLimitKg: wll, status,
      certificatePath: `dev/izaje/certificado-${ids[i]}.pdf`,
      certificateExpiresOn: plusDays(run.today, expires),
      createdByUserId: inspector,
    })))
    await add(run, schema.preventionLiftingAccessoryInspections, ids.flatMap((accessoryId, i) => [-95, -5].map((offset, n) => {
      const result = n === 1 && ACCESSORIES[i]![5] === "observado" ? "observado" : "conforme"
      return {
        id: `dev-pg-accins-${accessoryId}-${run.month}-${n + 1}`,
        accessoryId, inspectedOn: plusDays(run.today, offset), result,
        notes: result === "conforme" ? "Sin deformaciones ni cortes; identificación legible." : "Eslabón con desgaste; retirar hasta recertificar.",
        inspectedByUserId: inspector,
      }
    })))
  }
}

interface PermitPlan {
  key: string
  category: "altura" | "caliente" | "confinado" | "bloqueo" | "izaje"
  status: "draft" | "pending_approval" | "active" | "suspended" | "closed"
  site: number
  /** Días respecto de hoy; los permisos son de esta semana. */
  day: number
  task: string
  location: string
}

const PERMITS: PermitPlan[] = [
  { key: "altura", category: "altura", status: "active", site: 0, day: 0, task: "Cambio de planchas de techumbre en galpón de mantención.", location: "Galpón de mantención, ala norte" },
  { key: "izaje", category: "izaje", status: "active", site: 0, day: 0, task: "Izaje de motor de harvester para retiro y traslado a taller.", location: "Patio de máquinas" },
  { key: "confinado", category: "confinado", status: "suspended", site: 1, day: 0, task: "Limpieza interior de estanque de petróleo en desuso.", location: "Zona de estanques" },
  { key: "caliente", category: "caliente", status: "pending_approval", site: 2, day: 0, task: "Soldadura de refuerzo en balde de excavadora.", location: "Taller de soldadura" },
  { key: "bloqueo", category: "bloqueo", status: "closed", site: 1, day: -1, task: "Cambio de correa del chipeador con bloqueo eléctrico.", location: "Línea de astillado" },
  { key: "descarga", category: "izaje", status: "draft", site: 2, day: 0, task: "Descarga de contenedor bodega con camión pluma.", location: "Acceso principal" },
]

type PermitType = typeof schema.preventionPermitTypes.$inferSelect

async function seedPermitCrewAndControls(run: Run, id: string, plan: PermitPlan, type: PermitType, crew: Worker[], date: string) {
  const supervisor = run.ctx.actor("dev-prev-faena")
  const started = ["active", "suspended", "closed"].includes(plan.status)
  await add(run, schema.preventionPermitCrew, crew.slice(0, 3).map((worker, i) => ({
    id: `${id}-crew-${i + 1}`, permitId: id, workerId: worker.id, role: i === 0 ? "supervisor" : "executor",
    acknowledgedAt: started ? at(date, "08:10") : null,
    acknowledgementSha256: started ? shortHash(`${id}-${worker.id}`) : null,
    acknowledgementChannel: started ? "public_token" : null,
  })))
  const controls = type.minimumControls.length > 0
    ? type.minimumControls.slice(0, 5)
    : ["Área señalizada y delimitada", "Elementos de protección personal revisados", "Charla de inicio realizada con la cuadrilla"]
  await add(run, schema.preventionPermitControls, controls.map((description, i) => {
    const verified = started || (plan.status === "pending_approval" && i === 0)
    return {
      id: `${id}-ctl-${i + 1}`, permitId: id, description, verified,
      verifiedByUserId: verified ? supervisor : null, verifiedAt: verified ? at(date, "08:15") : null,
    }
  }))
  const steps = [
    ["Delimitar el área y revisar herramientas", "Tránsito de equipos", "Conos, cinta y vigía designado"],
    ["Ejecutar la tarea", "Golpes y atrapamiento", "Distancia de seguridad y comunicación por radio"],
    ["Retirar equipos y ordenar", "Caídas al mismo nivel", "Orden y aseo antes de entregar el área"],
  ] as const
  await add(run, schema.preventionJsaSteps, steps.map(([stepDescription, hazard, control], i) => ({
    id: `${id}-jsa-${i + 1}`, permitId: id, stepOrder: i + 1, stepDescription,
    hazards: [hazard], controls: [control], residualRisk: i === 1 ? "medium" : "low",
    createdByUserId: supervisor,
  })))
}

async function seedPermitEnergyAndGases(run: Run, id: string, plan: PermitPlan, type: PermitType, date: string) {
  const supervisor = run.ctx.actor("dev-prev-faena")
  if (type.requiresIsolation || plan.category === "bloqueo") {
    const removed = plan.status === "closed"
    const points = [["electrical", "TAB-CHIP-01", "Corte en tablero general y candado"], ["hydraulic", "HID-CHIP-02", "Purga de presión y bloqueo de válvula"]] as const
    await add(run, schema.preventionPermitIsolations, points.map(([energySource, equipmentTag, isolationMethod], i) => ({
      id: `${id}-iso-${i + 1}`, permitId: id, energySource, equipmentTag, isolationMethod,
      lockTagId: `CAND-${String(14 + i).padStart(3, "0")}`,
      appliedByUserId: supervisor, appliedAt: at(date, "08:20"), verifiedZeroEnergy: true,
      removedByUserId: removed ? supervisor : null, removedAt: removed ? at(date, "12:40") : null,
    })))
  }
  if (type.requiresMeasurement || plan.category === "confinado") {
    const readings = [["Oxígeno", "20.8", "%", "19.5", "23.5"], ["Límite inferior de explosividad", "2", "% LIE", "0", "10"], ["Monóxido de carbono", "38", "ppm", "0", "25"]] as const
    await add(run, schema.preventionPermitMeasurements, readings.map(([parameter, value, unit, min, max], i) => ({
      id: `${id}-med-${i + 1}`, permitId: id, parameter, value, unit, acceptableMin: min, acceptableMax: max,
      withinRange: Number(value) >= Number(min) && Number(value) <= Number(max),
      equipmentTag: "DET-4G-02", calibrationDate: plusDays(run.today, -40),
      takenByUserId: supervisor, takenAt: at(date, "08:30"),
    })))
  }
}

async function seedLiftingPlan(run: Run, permitId: string, siteId: string, crew: Worker[]) {
  const planId = `${permitId}-plan`
  await add(run, schema.preventionLiftingPlans, [{
    id: planId, permitId, craneDescription: "Camión pluma articulada de 12 toneladas", craneIdentifier: "Pluma arrendada 07",
    loadWeightKg: 1450, riggingWeightKg: 65, radiusM: 4.5, configuration: "Estabilizadores extendidos, pluma a 60 grados",
    chartCapacityKg: 2900, maxWindKmh: 30, hasAnemometer: true, powerLinesNearby: false,
    operatorWorkerId: crew[3]!.id, riggerWorkerId: crew[4]!.id, signalerWorkerId: crew[5]!.id,
    notes: "Nadie circula bajo la carga; señalero único con radio.",
    createdByUserId: run.ctx.actor("dev-prev-faena"),
  }])
  await add(run, schema.preventionLiftingPlanAccessories, ["est", "gri", "gan"].map((code) => ({
    planId, accessoryId: `dev-pg-acc-${short(siteId)}-${code}`,
  })))
}

async function seedPermits(run: Run) {
  const typeTable = schema.preventionPermitTypes
  const types = await run.ctx.db.select().from(typeTable).where(eq(typeTable.isActive, true)).orderBy(asc(typeTable.id))
  const weekday = new Date(`${run.today}T12:00:00Z`).getUTCDay()
  const monday = plusDays(run.today, -((weekday + 6) % 7))
  const supervisor = run.ctx.actor("dev-prev-faena")
  const approver = run.ctx.actor("dev-prev")
  const ids = PERMITS.map((plan) => `dev-pg-permit-${monday}-${plan.key}`)
  const codes = await folios(run, "prevention_work_permits", "PT", ids)
  for (const [i, plan] of PERMITS.entries()) {
    const type = types.find((row) => row.category === plan.category)
    const entry = run.sites[plan.site]
    if (!type || !entry) {
      run.notes.push(`Permiso de ${plan.category}: falta el tipo activo o la faena.`)
      continue
    }
    const id = ids[i]!
    const date = plusDays(run.today, plan.day)
    const sent = plan.status !== "draft"
    const approved = sent && plan.status !== "pending_approval"
    const suspended = plan.status === "suspended"
    const closed = plan.status === "closed"
    await add(run, schema.preventionWorkPermits, [{
      id, code: codes.get(id)!, permitTypeId: type.id, worksiteId: entry.site.id,
      taskDescription: plan.task, location: plan.location, supervisorUserId: supervisor,
      plannedStartAt: at(date, "08:00"), plannedEndAt: at(date, closed ? "13:00" : "23:00"),
      status: plan.status, requestedByUserId: supervisor,
      submittedAt: sent ? at(date, "07:20") : null,
      approvedByUserId: approved ? approver : null, approvedAt: approved ? at(date, "07:45") : null,
      activatedByUserId: approved ? supervisor : null, activatedAt: approved ? at(date, "08:30") : null,
      suspendedByUserId: suspended ? approver : null,
      suspendedAt: suspended ? at(date, "10:15") : null,
      suspensionReason: suspended ? "Monóxido de carbono sobre el límite: se evacuó y se ventila el estanque." : null,
      closedByUserId: closed ? supervisor : null,
      closedAt: closed ? at(date, "12:50") : null,
      closureSummary: closed ? "Correa reemplazada, candados retirados y prueba en vacío sin novedad." : null,
    }])
    await seedPermitCrewAndControls(run, id, plan, type, entry.crew, date)
    await seedPermitEnergyAndGases(run, id, plan, type, date)
    if (plan.category === "izaje") await seedLiftingPlan(run, id, entry.site.id, entry.crew)
  }
}

async function seedEquipmentHolds(run: Run) {
  const vehicles = run.ctx.base.fuelVehicles
    .filter((vehicle) => run.sites.some((entry) => entry.site.id === vehicle.worksiteId))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, 3)
  const reasons = ["Fuga de aceite hidráulico en cilindro del brazo.", "Extintor descargado detectado en el chequeo preuso.", "Baliza y alarma de retroceso sin funcionar."]
  const table = schema.preventionEquipmentHolds
  const open = await run.ctx.db.select({ vehicleId: table.vehicleId }).from(table).where(dsql`${table.releasedAt} is null`)
  await add(run, table, vehicles.flatMap((vehicle, i) => {
    const released = i > 0
    if (!released && open.some((row) => row.vehicleId === vehicle.id)) return []
    return [{
      id: `dev-pg-hold-${run.month}-${i + 1}`,
      vehicleId: vehicle.id, worksiteId: vehicle.worksiteId, source: "manual", reason: reasons[i]!,
      heldAt: at(plusDays(run.today, -2 - i * 6), "08:40"), heldByUserId: run.ctx.actor("dev-prev-faena"),
      releasedAt: released ? at(plusDays(run.today, -1 - i * 6), "17:00") : null,
      releasedByUserId: released ? run.ctx.actor("dev-jefe-mant") : null,
      releaseNote: released ? "Reparado y verificado en terreno por el mecánico." : null,
    }]
  }))
}

/* ── Incidentes y reportes por QR ─────────────────────────────────────────── */

interface IncidentPlan {
  key: string
  site: number
  day: number
  eventType: string
  status: "reported" | "under_investigation" | "pending_verification" | "closed"
  actual: string
  potential: string
  location: string
  narrative: string
  measures: string
  lostDays: number
}

const INCIDENTS: IncidentPlan[] = [
  { key: "atrapamiento", site: 0, day: -1, eventType: "work_accident", status: "under_investigation", actual: "lost_time", potential: "high", location: "Taller de mantención, foso 2", narrative: "Al montar la rueda de un skidder, la barra de apoyo resbaló y atrapó la mano izquierda del mecánico contra la llanta.", measures: "Primeros auxilios, traslado a la mutualidad y detención del cambio de neumáticos hasta revisar los apoyos.", lostDays: 6 },
  { key: "tropiezo", site: 1, day: -3, eventType: "work_accident", status: "reported", actual: "medical_treatment", potential: "medium", location: "Patio de acopio", narrative: "Un operador tropezó con una manguera sin guardar y se golpeó la rodilla derecha.", measures: "Atención en la mutualidad y retiro de la manguera del paso peatonal.", lostDays: 0 },
  { key: "colision", site: 2, day: -34, eventType: "vehicle_event", status: "pending_verification", actual: "minor", potential: "critical", location: "Camino forestal, km 7", narrative: "La camioneta de supervisión rozó un camión en una curva sin visibilidad; daño en espejo y puerta, sin lesionados graves.", measures: "Uso de radio antes de la curva y velocidad máxima de 30 km/h.", lostDays: 0 },
  { key: "derrame", site: 3, day: -68, eventType: "environmental_spill", status: "closed", actual: "none", potential: "medium", location: "Punto de carga de combustible", narrative: "Sobrellenado del estanque de un equipo: cerca de 20 litros de petróleo en el suelo.", measures: "Contención con material absorbente y retiro de la tierra contaminada como residuo peligroso.", lostDays: 0 },
]

const EMPLOYER = "Servicios Industriales Chome Limitada"

async function seedIncidentBase(run: Run, id: string, code: string, plan: IncidentPlan, worksiteId: string) {
  const date = plusDays(run.today, plan.day)
  const reporter = run.ctx.actor("dev-prev-faena")
  const prev = run.ctx.actor("dev-prev")
  const triaged = plan.status !== "reported"
  const closed = plan.status === "closed"
  await add(run, schema.preventionIncidents, [{
    id, code, clientSubmissionId: `${id}-sub`, worksiteId, companyName: EMPLOYER,
    eventType: plan.eventType, status: plan.status,
    occurredAt: at(date, "10:40"), knownAt: at(date, "10:55"), location: plan.location,
    initialNarrative: plan.narrative, reportedByUserId: reporter,
    shiftName: "Turno día", taskName: "Operación de faena",
    actualSeverity: plan.actual, potentialSeverity: plan.potential, immediateMeasures: plan.measures,
    operationsSuspended: plan.actual === "lost_time",
    triagedAt: triaged ? at(date, "12:00") : null, triagedByUserId: triaged ? prev : null,
    closedAt: closed ? at(plusDays(date, 25), "16:00") : null,
    closedByUserId: closed ? prev : null,
    closureReason: closed ? "Medidas implementadas y verificadas en terreno." : null,
    createdAt: at(date, "11:05"), updatedAt: at(date, "12:00"),
  }])
  await seedIncidentTimeline(run, id, plan, date)
}

async function seedIncidentTimeline(run: Run, id: string, plan: IncidentPlan, date: string) {
  const events: [string, string | null, string | null, string, number, string][] = [
    ["reported", null, "reported", "Reporte inicial desde la faena", 0, "11:05"],
  ]
  if (plan.status !== "reported") {
    events.push(
      ["immediate_measures", null, null, plan.measures, 0, "11:30"],
      ["triage", "reported", "triage", "Clasificación de severidad real y potencial", 0, "12:00"],
      ["person", null, null, "Se registró la persona afectada", 0, "12:10"],
      ["investigation", "triage", "under_investigation", "Se abrió la investigación con árbol de causas", 0, "13:00"],
      ["evidence", null, null, "Fotografías y declaración del testigo adjuntas", 0, "15:30"],
    )
  }
  if (plan.status === "pending_verification" || plan.status === "closed") {
    events.push(["capa", "under_investigation", "pending_verification", "Medidas correctivas asignadas e implementadas", 14, "10:00"])
  }
  if (plan.status === "closed") events.push(["closure", "pending_verification", "closed", "Cierre del caso", 25, "16:00"])
  await add(run, schema.preventionIncidentHistory, events.map(([changeType, fromStatus, toStatus, reason, offset, time]) => ({
    id: `${id}-hist-${changeType}`, incidentId: id, changeType, fromStatus, toStatus, reason,
    actorUserId: run.ctx.actor(changeType === "reported" ? "dev-prev-faena" : "dev-prev"),
    createdAt: at(plusDays(date, offset), time),
  })))
}

async function seedIncidentPeople(run: Run, id: string, plan: IncidentPlan, worker: Worker) {
  const date = plusDays(run.today, plan.day)
  const personId = `${id}-person`
  const lost = plan.lostDays > 0
  const prev = run.ctx.actor("dev-prev")
  await add(run, schema.preventionIncidentPeople, [{
    id: personId, incidentId: id, workerId: worker.id, displayLabel: fullName(worker),
    employerName: EMPLOYER, sex: "male", positionSnapshot: worker.position,
    seniorityMonths: 26, relationshipType: "employee",
    absenceAtLeastNormalShift: lost, absenceDays: plan.lostDays, absenceAllocation: "periods",
    createdAt: at(date, "12:10"), updatedAt: at(date, "12:10"),
  }])
  if (lost) {
    await add(run, schema.preventionIncidentAbsencePeriods, [{
      id: `${id}-absence`, personId, startDate: date, endDate: plusDays(date, plan.lostDays - 1),
      note: "Licencia médica de la mutualidad.", createdByUserId: prev,
      createdAt: at(date, "17:00"), updatedAt: at(date, "17:00"),
    }])
  }
  if (plan.eventType !== "work_accident") return
  const sent = plan.status !== "reported"
  await add(run, schema.preventionIncidentNotifications, [{
    id: `${id}-diat`, incidentId: id, notificationType: "diat", deadlineAt: at(plusDays(date, 1), "10:55"),
    status: sent ? "sent" : "pending", responsibleUserId: prev,
    sentAt: sent ? at(date, "16:00") : null, channel: sent ? "portal" : null,
    evidenceReference: sent ? `dev/incidentes/diat-${id}.pdf` : null,
    createdAt: at(date, "11:05"), updatedAt: at(date, "16:00"),
  }])
}

async function seedInvestigation(run: Run, id: string, plan: IncidentPlan, worker: Worker) {
  const date = plusDays(run.today, plan.day)
  const prev = run.ctx.actor("dev-prev")
  const done = plan.status !== "under_investigation"
  const investigationId = `${id}-inv`
  await add(run, schema.preventionIncidentInvestigations, [{
    id: investigationId, incidentId: id, status: done ? "completed" : "in_progress", methodology: "Árbol de causas",
    team: [{ userId: prev, role: "Responsable de la investigación" }, { userId: run.ctx.actor("dev-prev-faena"), role: "Prevencionista de faena" }],
    evidenceSummary: "Fotografías del lugar, declaración del testigo y revisión del procedimiento vigente.",
    immediateCauses: ["El apoyo o método usado no era el adecuado para la tarea"],
    basicCauses: ["No existía un método definido en el procedimiento"],
    organizationalCauses: ["La revisión previa no estaba en el programa mensual"],
    failedControls: ["Charla previa sin revisar el método de trabajo"],
    conclusions: done ? "La tarea se hizo sin un método definido. Se define y se incorpora al chequeo previo." : null,
    miperUpdateRequired: true, trainingRequired: true,
    preliminaryReportText: `${plan.narrative} ${plan.measures}`, preliminaryReportAt: at(date, "13:30"),
    definitiveReportSentAt: done ? at(plusDays(date, 6), "11:00") : null,
    startedByUserId: prev, startedAt: at(date, "13:00"),
    completedByUserId: done ? prev : null, completedAt: done ? at(plusDays(date, 6), "10:00") : null,
    updatedAt: at(date, "15:30"),
  }])
  // Las corridas anteriores no traían el informe preliminar, que vence a las tres horas del evento.
  if (run.ctx.apply) await run.ctx.sql`update prevention_incident_investigations set preliminary_report_at = ${at(date, "13:30")}, preliminary_report_text = ${`${plan.narrative} ${plan.measures}`}
    where id = ${investigationId} and preliminary_report_at is null`
  const evidence = [
    ["photo", "Vista general del lugar del evento", "jpg"],
    ["interview", "Declaración del testigo directo", "pdf"],
    ["document", "Procedimiento de trabajo vigente al momento del evento", "pdf"],
  ] as const
  await add(run, schema.preventionIncidentEvidence, evidence.map(([kind, description, extension], i) => ({
    id: `${id}-evid-${i + 1}`, incidentId: id, investigationId, kind, description,
    reference: `dev/incidentes/${id}-${i + 1}.${extension}`,
    checksumSha256: shortHash(`${id}-evid-${i}`), capturedAt: at(date, "11:20"), createdByUserId: prev, createdAt: at(date, "15:30"),
  })))
  await add(run, schema.preventionIncidentStatements, [
    { id: `${id}-st-1`, incidentId: id, kind: "involved", deponentName: fullName(worker), deponentRole: worker.position ?? "Trabajador afectado", statementText: "Estaba haciendo la maniobra cuando se movió el apoyo y no alcancé a salir.", signedAt: at(date, "15:00"), createdByUserId: prev },
    { id: `${id}-st-2`, incidentId: id, kind: "witness", deponentName: "Compañero de turno", deponentRole: "Ayudante", statementText: "Escuché el golpe y di aviso por radio al supervisor.", signedAt: at(date, "15:15"), createdByUserId: prev },
  ])
  await add(run, schema.preventionIncidentFollowups, [{
    id: `${id}-fu-1`, incidentId: id, followupDate: done ? plusDays(date, 15) : run.today,
    note: "Se revisó el estado de la persona afectada y el avance de las medidas.",
    implementedAt: done ? at(plusDays(date, 8), "12:00") : null,
    verified: done, effective: done,
    verifierUserId: done ? prev : null, verifiedAt: done ? at(plusDays(date, 15), "12:00") : null,
    lostDays: plan.lostDays, createdByUserId: prev,
  }])
}

async function seedIncidentClosure(run: Run, id: string, plan: IncidentPlan, worksiteId: string, capaCode: string) {
  const date = plusDays(run.today, plan.day)
  const prev = run.ctx.actor("dev-prev")
  const faena = run.ctx.actor("dev-prev-faena")
  const closed = plan.status === "closed"
  const measure = "Definir el método seguro, capacitar a la cuadrilla y verificar en terreno durante dos semanas."
  await add(run, schema.preventionCapaActions, [{
    id: `${id}-capa`, code: capaCode, sourceType: "incident", sourceId: id, sourceItemId: `${id}-capa`, worksiteId,
    finding: plan.narrative, rootCause: "No existía un método definido para la tarea", actionDescription: measure,
    responsibleUserId: faena, priority: plan.potential === "critical" ? "critical" : "medium",
    targetDate: plusDays(date, 45), status: closed ? "closed" : "pending_verification",
    createdByUserId: prev, completedByUserId: faena, completedAt: at(plusDays(date, 14), "17:00"),
    verifiedByUserId: closed ? prev : null, verifiedAt: closed ? at(plusDays(date, 24), "15:00") : null,
    closedByUserId: closed ? prev : null, closedAt: closed ? at(plusDays(date, 25), "15:00") : null,
    effectivenessStatus: closed ? "effective" : "pending",
    createdAt: at(plusDays(date, 6), "10:00"), updatedAt: at(plusDays(date, 14), "17:00"),
  }])
  await add(run, schema.preventionIncidentDiffusion, [{
    id: `${id}-diff`, incidentId: id, onePageSummary: plan.narrative,
    rootCauseText: "No existía un método definido para la tarea.", actionPlanSummary: measure,
    learning: "Antes de partir, confirmar el método y quién tiene la palabra en el lugar.",
    diffusedAt: at(plusDays(date, 10), "08:00"), evidenceRef: `dev/incidentes/difusion-${id}.pdf`, createdByUserId: prev,
  }])
  await add(run, schema.preventionIncidentShiftDiffusions, (["shift", "corrective_measures"] as const).map((kind) => ({
    id: `${id}-shift-${kind}`, incidentId: id, kind,
    summary: kind === "shift" ? "Difusión del evento en la charla de inicio de ambos turnos." : "Medidas correctivas explicadas a la cuadrilla.",
    status: "confirmed", markedByUserId: faena, markedAt: at(plusDays(date, 10), "08:15"),
    confirmedByUserId: prev, confirmedAt: at(plusDays(date, 11), "09:00"),
  })))
}

async function seedIncidents(run: Run) {
  const ids = INCIDENTS.map((plan) => `dev-pg-inc-${run.month}-${plan.key}`)
  const codes = await folios(run, "prevention_incidents", "EV", ids)
  const capaCodes = await folios(run, "prevention_capa_actions", "CAPA", ids.map((id) => `${id}-capa`))
  for (const [i, plan] of INCIDENTS.entries()) {
    const entry = run.sites[plan.site]
    if (!entry) continue
    const id = ids[i]!
    const worker = entry.crew[7]!
    await seedIncidentBase(run, id, codes.get(id)!, plan, entry.site.id)
    await seedIncidentPeople(run, id, plan, worker)
    if (plan.status !== "reported") await seedInvestigation(run, id, plan, worker)
    if (plan.status === "pending_verification" || plan.status === "closed") {
      await seedIncidentClosure(run, id, plan, entry.site.id, capaCodes.get(`${id}-capa`)!)
    }
  }
}

async function seedPublicReports(run: Run) {
  const reports = [
    { key: "cable", category: "condicion_insegura", day: 0, location: "Casino", narrative: "Hay un alargador pelado cruzando el pasillo del casino.", status: "pending" },
    { key: "velocidad", category: "acto_inseguro", day: -2, location: "Camino de acceso", narrative: "Camionetas entrando muy rápido en el cambio de turno.", status: "pending" },
    { key: "trozo", category: "cuasi_accidente", day: -4, location: "Frente de carga", narrative: "Cayó un trozo desde la grúa a un metro de una persona.", status: "pending" },
    { key: "baranda", category: "condicion_insegura", day: -20, location: "Escala de estanque", narrative: "La baranda de la escala está suelta en el último tramo.", status: "triaged" },
    { key: "llave", category: "otro", day: -27, location: "Baños", narrative: "La llave del lavamanos queda goteando.", status: "discarded" },
  ] as const
  const ids = reports.map((report) => `dev-pg-rpt-${run.month}-${report.key}`)
  const codes = await folios(run, "prevention_incident_public_reports", "RPT", ids)
  const prev = run.ctx.actor("dev-prev")
  await add(run, schema.preventionIncidentPublicReports, reports.map((report, i) => {
    const entry = run.sites[i % run.sites.length]!
    const date = plusDays(run.today, report.day)
    const reviewed = report.status !== "pending"
    const anonymous = i % 2 === 0
    return {
      id: ids[i]!, code: codes.get(ids[i]!)!, worksiteId: entry.site.id, category: report.category,
      occurredAt: date, location: report.location, narrative: report.narrative,
      isAnonymous: anonymous,
      reporterName: anonymous ? null : fullName(entry.crew[9]!),
      reporterContact: anonymous ? null : "+56 9 0000 0412",
      status: report.status,
      triagedByUserId: reviewed ? prev : null,
      triagedAt: reviewed ? at(plusDays(date, 1), "09:00") : null,
      triageNotes: !reviewed ? null : report.status === "triaged" ? "Se envió a mantención y quedó reparada." : "Es un aviso de mantención, no de seguridad.",
      createdAt: at(date, "08:30"), updatedAt: at(date, "08:30"),
    }
  }))
}

/* ── Emergencias ──────────────────────────────────────────────────────────── */

const RESOURCES = [
  ["EXT-01", "Extintor PQS 10 kg", "Extintor", "Acceso al taller", 20, 340, "operational"],
  ["EXT-02", "Extintor CO₂ 5 kg", "Extintor", "Sala eléctrica", -8, 200, "needs_maintenance"],
  ["BOT-01", "Botiquín de primeros auxilios", "Botiquín", "Oficina de faena", 12, 160, "operational"],
  ["CAM-01", "Camilla rígida con inmovilizador", "Camilla", "Sala de primeros auxilios", 45, null, "operational"],
  ["KIT-01", "Kit antiderrame de 200 litros", "Kit antiderrame", "Punto de carga de combustible", 30, null, "operational"],
] as const

async function seedEmergencyResources(run: Run) {
  const { db, actor } = run.ctx
  const plans = await db.select().from(schema.preventionEmergencyPlans).orderBy(asc(schema.preventionEmergencyPlans.id))
  const types = await db.select().from(schema.preventionEmergencyResourceTypes)
  const extinguisher = types.find((type) => type.resourceClass === "extinguisher" && type.agent === "PQS")
  for (const { site } of run.sites) {
    const plan = plans.find((row) => row.worksiteId === site.id)
    const resourceIds = RESOURCES.map(([code]) => `dev-pg-res-${short(site.id)}-${code.toLowerCase()}`)
    await add(run, schema.preventionEmergencyResources, RESOURCES.map(([code, name, kind, location, next, expires, status], i) => ({
      id: resourceIds[i]!, worksiteId: site.id, planId: plan?.id ?? null, assetCode: `${code}-${short(site.id)}`,
      typeId: code === "EXT-01" ? extinguisher?.id ?? null : null, name, kind, location,
      serialNumber: kind === "Extintor" ? `SN-${shortHash(resourceIds[i]!).slice(0, 8).toUpperCase()}` : null,
      lastInspectedAt: plusDays(run.today, -18), lastMaintenanceAt: plusDays(run.today, -190),
      nextInspectionAt: plusDays(run.today, next), expiresAt: expires === null ? null : plusDays(run.today, expires), status,
    })))
    const events = [
      [0, "imported", -180, "Ingreso al inventario de la faena."],
      [0, "used", -40, "Usado en un amago de incendio en el taller."],
      [0, "service_requested", -39, "Se pidió recarga."],
      [0, "service_completed", -25, "Recargado y vuelto a su punto."],
      [1, "classified", -90, "Clasificado como extintor de CO₂."],
      [2, "used", -6, "Curación menor: se repusieron gasa y suero."],
    ] as const
    await add(run, schema.preventionEmergencyResourceEvents, events.map(([resource, eventType, offset, notes], i) => ({
      id: `dev-pg-resev-${short(site.id)}-${run.month}-${i + 1}`,
      worksiteId: site.id, resourceId: resourceIds[resource]!, eventType, occurredAt: at(plusDays(run.today, offset)),
      actorUserId: actor("dev-prev-faena"), notes,
    })))
  }
}

/* ── Capacitación ─────────────────────────────────────────────────────────── */

const COURSES = [
  ["curso_art16", "Prevención de riesgos para trabajadores (art. 16 DS 44)", -710, 480, "organismo_administrador", null],
  ["epp_art13", "Uso y cuidado de elementos de protección personal", -345, 90, "empresa", "CAP-03"],
  ["especifica", "Manejo y uso de extintores", -120, 180, "otec", "CAP-02"],
  ["especifica", "Trabajo en altura y uso de arnés", -45, 240, "otec", "CAP-09"],
  ["epp_art13", "Protección auditiva y respiratoria en astillado", -12, 60, "empresa", "CAP-03"],
  ["especifica", "Primeros auxilios básicos en faena", 9, 240, "organismo_administrador", "CAP-07"],
] as const

const EXECUTORS = { otec: "Capacitaciones del Biobío", organismo_administrador: "Mutualidad", empresa: null } as const

async function seedCourses(run: Run) {
  const prev = run.ctx.actor("dev-prev")
  const catalog = await run.ctx.db.select().from(schema.preventionTrainingCatalogItems)
    .orderBy(asc(schema.preventionTrainingCatalogItems.id))
  for (const [s, { site, crew }] of run.sites.slice(0, 4).entries()) {
    const sessions = COURSES.map(([kind, title, offset, minutes, executorType, code], i) => {
      const date = plusDays(run.today, offset - s)
      const closed = offset < 0
      return {
        id: `dev-pg-course-${short(site.id)}-${run.month}-${i + 1}`,
        worksiteId: site.id, kind, title, topics: [title, "Evaluación escrita"], startsOn: date, endsOn: date,
        durationMinutes: minutes, executorType, executorName: EXECUTORS[executorType],
        trainingCatalogItemId: catalog.find((item) => item.code === code)?.id ?? null,
        facilitatorName: executorType === "empresa" ? "Prevencionista de faena" : "Relatora externa",
        status: closed ? "cerrada" : "borrador",
        closedAt: closed ? at(date, "18:00") : null, closedByUserId: closed ? prev : null,
        createdByUserId: prev, createdAt: at(plusDays(date, -7)), updatedAt: at(plusDays(date, -7)),
      }
    })
    await add(run, schema.preventionCourseSessions, sessions)
    await add(run, schema.preventionCourseAttendees, sessions.flatMap((session, i) => crew.slice(i % 3, (i % 3) + 9).map((worker, w) => {
      const closed = session.status === "cerrada"
      const absent = closed && w === 8
      return {
        id: `${session.id}-att-${w + 1}`, sessionId: session.id, workerId: worker.id,
        attended: !absent, minutes: absent ? null : session.durationMinutes,
        evaluationResult: !closed || absent ? null : w === 7 && i % 2 === 0 ? "reprobado" : "aprobado",
        createdAt: session.createdAt,
      }
    })))
  }
}

/* ── Entrada ──────────────────────────────────────────────────────────────── */

async function loadSites(context: SeedContext): Promise<Run["sites"]> {
  const workers = await context.db.select().from(schema.workers)
    .where(eq(schema.workers.isActive, true)).orderBy(asc(schema.workers.id))
  return [...context.base.worksites]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((site) => ({ site, crew: workers.filter((worker) => worker.worksiteId === site.id) }))
    .filter((entry) => entry.crew.length >= 14)
}

export async function seedPrevencionGestion(context: SeedContext): Promise<SeedResult> {
  const today = todayInChile(context.today)
  const run: Run = {
    ctx: context, planned: 0, inserted: 0, notes: [], today,
    month: today.slice(0, 7), year: Number(today.slice(0, 4)),
    sites: await loadSites(context),
  }
  const domain = "pantallas-prevencion-gestion"
  if (run.sites.length === 0) {
    return { domain, inserted: 0, skipped: 0, notes: ["Sin faenas con dotación; no se sembró."] }
  }
  await seedCommittees(run)
  await seedGrd(run)
  await seedAccessories(run)
  await seedPermits(run)
  await seedEquipmentHolds(run)
  await seedIncidents(run)
  await seedPublicReports(run)
  await seedEmergencyResources(run)
  await seedCourses(run)
  return { domain, inserted: run.inserted, skipped: run.planned - run.inserted, notes: run.notes }
}
