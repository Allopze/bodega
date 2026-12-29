/**
 * Prevención: MIPER con su programa y versión aprobada, higiene y vigilancia, calor, riesgo grave
 * e inminente, alcotest, evaluaciones SST e información de riesgos (IRL).
 */
import { createHash } from "node:crypto"
import { and, asc, eq, gte, inArray, like, lt, sql } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import * as schema from "../../../db/schema"
import { heatSeasonOf } from "../../../lib/prevention/heat"
import { deriveSurveillanceObligation } from "../../../lib/prevention/hygiene"
import { normalizeMiperName } from "../../../lib/prevention/miper/names"
import { occurrenceDates, type ProgramScheduleKind } from "../../../lib/prevention/miper/schedule"
import { buildMiperSnapshot, snapshotSha } from "../../../lib/services/miper/snapshots"
import { createCapaActionWithClient } from "../../../lib/services/prevention-capa"
import { createRiskReviewTriggerWithClient } from "../../../lib/services/prevention-risk-legal"
import { buildRiskInformationContent } from "../../../lib/services/prevention-risk-information"
import { getEvaluationApplicableItems, SECTIONS_EXCLUDED_FROM_PERCENTAGE } from "../../../lib/services/sst-module/helpers"
import { calculateCompliance, classifyEfficacy, getAutomaticResultadoFinal } from "../../../lib/sst/compliance"
import { isStatusKind } from "../../../lib/sst/checklist"
import { getDefinition } from "../../../lib/sst/definitions/index"
import type { EvaluatorRole, FieldKind, StatusValue } from "../../../lib/sst/types"
import { addDays, dateOnly, iso, type SeedContext, type SeedResult } from "../shared"

type Tally = { inserted: number; skipped: number; notes: string[] }
type Env = SeedContext & { tally: Tally; todayKey: string; names: Map<string, string> }
type Worker = SeedContext["base"]["workers"][number]

const ELABORATOR = "dev-prev-faena"
const REVIEWER = "dev-prev"
const APPROVER = "dev-gerente-legal"

async function add<T extends PgTable>(env: Env, table: T, rows: T["$inferInsert"][]): Promise<void> {
  if (rows.length === 0) return
  const done = await env.db.insert(table).values(rows as never).onConflictDoNothing().returning()
  env.tally.inserted += (done as unknown[]).length
}

const plus = (env: Env, days: number) => dateOnly(addDays(env.today, days))
const at = (date: string, time = "13:00:00") => `${date}T${time}.000Z`
const person = (env: Env, devUserId: string) => {
  const id = env.actor(devUserId)
  return { id, name: env.names.get(id) ?? env.actors.adminName }
}
const fullName = (worker: Worker) => `${worker.firstName} ${worker.lastName}`.trim()
const workersOf = (env: Env, worksiteId: string) =>
  env.base.workers.filter((worker) => worker.worksiteId === worksiteId).sort((a, b) => a.id.localeCompare(b.id))

/* ── MIPER ───────────────────────────────────────────────────────────────── */

type Hierarchy = "elimination" | "substitution" | "engineering" | "administrative" | "ppe"
/** `due` en días desde hoy: con plazo es una medida por implementar; sin plazo, una existente. */
type Measure = { h: Hierarchy; text: string; due?: number; freq?: string; standard?: string }
type Scale = 1 | 2 | 4
type RiskRow = {
  activity: string; task: string; position: string; location: string; factor: string
  hazard: string; risk: string; damage: string; p: Scale; c: Scale; controlled: "yes" | "partial" | "no"
  residual?: [Scale, Scale]; kind: "seguridad" | "higienico" | "emergencia" | "psicosocial"; measures: Measure[]
}

function row(
  where: [activity: string, task: string, position: string, location: string, factor: string],
  what: [hazard: string, risk: string, damage: string],
  value: [p: Scale, c: Scale, controlled: RiskRow["controlled"]],
  measures: Measure[],
  extra: Partial<Pick<RiskRow, "residual" | "kind">> = {},
): RiskRow {
  const [activity, task, position, location, factor] = where
  const [hazard, risk, damage] = what
  const [p, c, controlled] = value
  return { activity, task, position, location, factor, hazard, risk, damage, p, c, controlled, kind: extra.kind ?? "seguridad", residual: extra.residual, measures }
}

/** El factor es el sufijo del catálogo `riskfactor-*`. */
const RISKS: readonly RiskRow[] = [
  row(["Cosecha forestal", "Volteo y madereo con skidder", "Operador de maquinaria", "Cancha de acopio", "mecanico"],
    ["Maquinaria forestal en movimiento", "Atropello de personal de a pie", "Politraumatismo o muerte"], [2, 4, "partial"],
    [{ h: "administrative", text: "Radio de exclusión de 30 m señalizado alrededor de la máquina", freq: "Diaria", standard: "Ninguna persona dentro del radio sin contacto radial confirmado" },
      { h: "engineering", text: "Instalar cámara de retroceso y alarma sonora en los skidder", due: 45 }], { residual: [1, 4] }),
  row(["Cosecha forestal", "Destrabe de cabezal procesador", "Operador de maquinaria", "Frente de faena", "mecanico"],
    ["Cabezal y rodillos con energía residual", "Atrapamiento de manos o brazos", "Amputación o aplastamiento"], [4, 4, "partial"],
    [{ h: "administrative", text: "Procedimiento de bloqueo y energía cero antes de intervenir el cabezal", freq: "Cada intervención", standard: "Motor detenido, presión liberada y llave en poder de quien interviene" },
      { h: "engineering", text: "Incorporar traba mecánica de seguridad al cabezal", due: 30 }], { residual: [2, 4] }),
  row(["Transporte de madera", "Conducción de camión con carro en camino forestal", "Conductor", "Ruta predio a planta", "transito"],
    ["Jornadas extensas y conducción nocturna", "Volcamiento o choque por fatiga", "Lesiones graves o muerte"], [2, 4, "no"],
    [{ h: "administrative", text: "Programa de pausas cada 4 horas con registro en bitácora", freq: "Semanal" },
      { h: "engineering", text: "Instalar sistema de detección de somnolencia en cabina", due: -12 }], { residual: [1, 4] }),
  row(["Transporte de madera", "Aseguramiento de la carga", "Conductor", "Patio de carga", "locativo"],
    ["Trabajo sobre la plataforma del carro", "Caída de altura", "Fracturas y traumatismos"], [2, 2, "partial"],
    [{ h: "engineering", text: "Tensores operados desde el suelo en todos los carros", due: 60 }, { h: "ppe", text: "Arnés con línea de vida cuando se suba sobre 1,8 m", freq: "Mensual" }]),
  row(["Mantención de maquinaria", "Reparación en terreno bajo equipo suspendido", "Mecánico", "Punto de mantención en faena", "mecanico"],
    ["Equipo suspendido con gata hidráulica", "Aplastamiento", "Muerte o lesión incapacitante"], [2, 4, "partial"],
    [{ h: "engineering", text: "Caballetes certificados bajo todo equipo suspendido", freq: "Cada intervención", standard: "Nadie ingresa bajo un equipo sostenido sólo por la gata" },
      { h: "engineering", text: "Habilitar losa nivelada para reparaciones en terreno", due: 40 }], { residual: [1, 4] }),
  row(["Mantención de maquinaria", "Soldadura de estructuras y chasis", "Soldador", "Taller", "quimico"],
    ["Humos metálicos de soldadura", "Inhalación de contaminantes", "Enfermedad respiratoria profesional"], [2, 2, "partial"],
    [{ h: "engineering", text: "Extracción localizada en el puesto de soldadura", due: 75 }, { h: "ppe", text: "Respirador con filtro P100 para humos metálicos", freq: "Semanal" }], { kind: "higienico" }),
  row(["Mantención de maquinaria", "Corte y esmerilado", "Soldador", "Taller", "fisico"],
    ["Proyección de partículas incandescentes", "Impacto en ojos y quemaduras", "Lesión ocular"], [2, 2, "yes"],
    [{ h: "engineering", text: "Biombos de protección en el área de corte" }, { h: "ppe", text: "Careta facial completa y antiparras" }]),
  row(["Cosecha forestal", "Operación de motosierra", "Operador de maquinaria", "Frente de faena", "fisico"],
    ["Ruido sobre 85 dB(A)", "Exposición prolongada a ruido", "Hipoacusia sensorioneural"], [4, 2, "partial"],
    [{ h: "ppe", text: "Protector auditivo tipo fono con SNR certificado", freq: "Diaria" }, { h: "administrative", text: "Vigilancia auditiva según protocolo PREXOR", due: 20 }], { kind: "higienico", residual: [2, 2] }),
  row(["Cosecha forestal", "Trabajo a la intemperie en temporada estival", "Operador de maquinaria", "Frente de faena", "radiacion-uv"],
    ["Radiación ultravioleta solar", "Exposición acumulada a radiación UV", "Quemaduras y cáncer de piel"], [4, 1, "yes"],
    [{ h: "ppe", text: "Bloqueador solar FPS 50+ y cubrenuca" }, { h: "administrative", text: "Pausas a la sombra entre las 11 y las 16 horas" }], { kind: "higienico" }),
  row(["Cosecha forestal", "Trabajo en frente de faena con altas temperaturas", "Supervisor", "Frente de faena", "calor"],
    ["Temperaturas sobre 30 °C", "Estrés térmico", "Golpe de calor"], [2, 2, "partial"],
    [{ h: "administrative", text: "Plan de hidratación y pausas según alerta de la Dirección Meteorológica", freq: "Diaria" }], { kind: "higienico" }),
  row(["Bodega y abastecimiento", "Carga y descarga de repuestos", "Bodeguero", "Bodega de faena", "ergonomico"],
    ["Manipulación manual de cargas pesadas", "Sobreesfuerzo", "Lesión lumbar"], [2, 2, "partial"],
    [{ h: "engineering", text: "Adquirir mesa elevadora para repuestos sobre 25 kg", due: -30 }, { h: "administrative", text: "Capacitación en manejo manual de cargas", freq: "Anual" }]),
  row(["Bodega y abastecimiento", "Trasvasije de combustibles y lubricantes", "Bodeguero", "Estanque de combustible", "quimico"],
    ["Líquidos inflamables", "Incendio o derrame", "Quemaduras y daño ambiental"], [1, 4, "yes"],
    [{ h: "engineering", text: "Pretil de contención y extintores PQS junto al estanque" }, { h: "administrative", text: "Prohibición de fuentes de ignición a menos de 15 m" }], { kind: "emergencia" }),
  row(["Supervisión de faena", "Recorrido de frentes de trabajo", "Supervisor", "Caminos interiores", "transito"],
    ["Camioneta en caminos de ripio con camiones", "Colisión o desbarranque", "Politraumatismo"], [2, 2, "yes"],
    [{ h: "administrative", text: "Velocidad máxima 40 km/h y comunicación radial en curvas ciegas" }, { h: "engineering", text: "Barra antivuelco en camionetas de faena" }]),
  row(["Supervisión de faena", "Respuesta ante incendio forestal", "Supervisor", "Predio", "emergencias"],
    ["Incendio forestal en el predio o colindante", "Quedar encerrado por el fuego", "Quemaduras graves o muerte"], [1, 4, "partial"],
    [{ h: "administrative", text: "Plan de evacuación con punto de encuentro y vías de escape definidas", freq: "Mensual", standard: "Todo el personal conoce la vía de escape vigente del frente" },
      { h: "administrative", text: "Simulacro de evacuación por incendio forestal", due: 15 }], { kind: "emergencia" }),
  row(["Apoyo a la gestión", "Trabajo administrativo en oficina de faena", "Administrativo", "Oficina de faena", "ergonomico"],
    ["Postura sedente prolongada frente a pantalla", "Trastornos musculoesqueléticos", "Dolor cervical y lumbar"], [2, 1, "yes"],
    [{ h: "engineering", text: "Silla regulable y pantalla a la altura de los ojos" }]),
  row(["Apoyo a la gestión", "Coordinación de turnos y despachos", "Administrativo", "Oficina de faena", "psicosocial"],
    ["Carga de trabajo y plazos simultáneos", "Exposición a factores psicosociales", "Estrés laboral"], [2, 1, "partial"],
    [{ h: "administrative", text: "Aplicar cuestionario CEAL-SM y plan de acción", due: 90 }], { kind: "psicosocial" }),
  row(["Prevención en terreno", "Inspecciones y observaciones de conducta", "Prevencionista", "Frente de faena", "ambiente"],
    ["Terreno irregular con residuos de cosecha", "Caída al mismo nivel", "Esguinces y contusiones"], [2, 1, "yes"],
    [{ h: "ppe", text: "Calzado de seguridad con caña alta" }]),
  row(["Prevención en terreno", "Traslado entre faenas", "Prevencionista", "Ruta predio a planta", "transito"],
    ["Conducción en ruta pública", "Accidente de tránsito", "Lesiones graves"], [1, 4, "yes"],
    [{ h: "administrative", text: "Revisión preuso del vehículo y licencia vigente" }]),
  row(["Mantención de maquinaria", "Trabajo eléctrico en grupo electrógeno", "Mecánico", "Taller", "electrico"],
    ["Partes energizadas expuestas", "Contacto eléctrico", "Electrocución"], [1, 4, "partial"],
    [{ h: "administrative", text: "Bloqueo y etiquetado antes de intervenir el tablero", freq: "Cada intervención", standard: "Candado personal instalado y ausencia de tensión verificada" }]),
  row(["Apoyo a la gestión", "Atención de transportistas y terceros", "Administrativo", "Acceso a faena", "violencia"],
    ["Trato agresivo de terceros", "Violencia externa en el trabajo", "Daño psicológico"], [1, 2, "partial"],
    [{ h: "administrative", text: "Protocolo Ley Karin difundido y canal de denuncia visible", freq: "Semestral" }], { kind: "psicosocial" }),
]

type Matrix = typeof schema.preventionRiskMatrices.$inferSelect
const RESIDUAL_LEVEL: Record<number, "medium" | "high" | "critical"> = { 4: "medium", 8: "high", 16: "critical" }

/** Diccionarios de la faena (actividad, tarea, puesto, lugar); reusa los que ya existan por nombre. */
async function dictionaries(env: Env, worksiteId: string) {
  const suffix = worksiteId.replace(/^dev-/, "")
  const build = (names: string[], prefix: string) => [...new Set(names)].map((name, index) => ({
    id: `dev-miper-${prefix}-${suffix}-${String(index + 1).padStart(2, "0")}`,
    worksiteId, code: `${prefix.toUpperCase()}-${String(index + 1).padStart(2, "0")}`, name, normalizedName: normalizeMiperName(name),
  }))
  await add(env, schema.preventionRiskProcesses, build(RISKS.map((r) => r.activity), "act"))
  await add(env, schema.preventionRiskTasks, build(RISKS.map((r) => r.task), "tar"))
  await add(env, schema.preventionRiskPositions, build(RISKS.map((r) => r.position), "pue").map((p) => ({ ...p, workerPositionKey: p.name })))
  await add(env, schema.preventionRiskLocations,
    build(RISKS.map((r) => r.location), "lug").map(({ id, name, normalizedName }) => ({ id, worksiteId, name, normalizedName })))

  const lookup = (rows: { id: string; name: string | null }[]) => {
    const map = new Map(rows.map((r) => [r.name, r.id]))
    return (name: string) => map.get(normalizeMiperName(name)) ?? null
  }
  const { preventionRiskProcesses: processes, preventionRiskTasks: tasks, preventionRiskPositions: positions, preventionRiskLocations: locations } = schema
  return {
    process: lookup(await env.db.select({ id: processes.id, name: processes.normalizedName }).from(processes).where(eq(processes.worksiteId, worksiteId))),
    task: lookup(await env.db.select({ id: tasks.id, name: tasks.normalizedName }).from(tasks).where(eq(tasks.worksiteId, worksiteId))),
    position: lookup(await env.db.select({ id: positions.id, name: positions.normalizedName }).from(positions).where(eq(positions.worksiteId, worksiteId))),
    location: lookup(await env.db.select({ id: locations.id, name: locations.normalizedName }).from(locations).where(eq(locations.worksiteId, worksiteId))),
  }
}

/** Deja la matriz con encabezado, riesgos y medidas completas; repara las filas de relleno de `gaps.ts`. */
async function fillMatrix(env: Env, matrix: Matrix, slot: number, age = 0) {
  const dict = await dictionaries(env, matrix.worksiteId)
  const worksiteName = env.base.worksites.find((w) => w.id === matrix.worksiteId)?.name ?? "Faena"
  const lead = person(env, "dev-admin-contrato")
  const prevention = person(env, ELABORATOR)
  const headcount = Math.max(workersOf(env, matrix.worksiteId).length, 4)
  const year = Number(env.todayKey.slice(0, 4))

  await env.db.update(schema.preventionRiskMatrices).set({
    title: `MIPER ${year} — ${worksiteName}`,
    period: year,
    methodologySnapshot: { escala: "P×C (1, 2, 4)", guia: "Guía ISP de identificación de peligros y evaluación de riesgos" },
    revisionReason: "Revisión anual y actualización por incorporación de maquinaria y nuevo frente de trabajo.",
    participationSummary: "Elaborada con los operadores de cada frente y revisada en sesión del Comité Paritario de Higiene y Seguridad.",
    consultationEvidenceReference: `Acta de Comité Paritario N° ${slot + 6}-${year} y lista de asistencia a la consulta en faena.`,
    iperCode: `RE-04-${matrix.worksiteId.slice(-2)}-${year}`,
    elaboratedOn: plus(env, -90 - age), updatedOn: plus(env, -60 - age),
    companyName: "Servicios Chome SpA", companyRut: "76.000.040-1", companyAddress: "Camino a Nacimiento km 3", companyCommune: "Los Ángeles",
    economicActivity: "Servicios forestales y de apoyo industrial", adherentNumber: "MUT-048213", worksiteName,
    siteRepresentativeUserId: lead.id, siteRepresentativeName: lead.name,
    headcountTotal: headcount, headcountMale: headcount - 3, headcountFemale: 3, headcountOther: 0,
    createdByUserId: prevention.id,
  }).where(eq(schema.preventionRiskMatrices.id, matrix.id))

  const controls: (typeof schema.preventionRiskControls.$inferInsert)[] = []
  for (const [index, risk] of RISKS.entries()) {
    const entryId = `dev-miper-entry-${slot}-${index + 1}`
    // Desde la tercera faena, algunos riesgos ya están mejor controlados: así no son todas iguales.
    const eased = slot > 2 && (index * 3 + slot) % 4 === 0
    const values = {
      matrixId: matrix.id, rowNumber: index + 1, hazardCode: `H-${slot}-${String(index + 1).padStart(2, "0")}`,
      processId: dict.process(risk.activity), taskId: dict.task(risk.task), positionId: dict.position(risk.position), locationId: dict.location(risk.location),
      riskFactorId: `riskfactor-${risk.factor}`,
      isRoutine: risk.kind !== "emergencia", hazard: risk.hazard, risk: risk.risk, probableDamage: risk.damage,
      probability: (eased ? Math.max(1, risk.p / 2) : risk.p) as Scale, consequence: risk.c, controlledStatus: eased ? "yes" : risk.controlled, riskKind: risk.kind,
      exposedMale: 1 + (index % 4), exposedFemale: index % 3 === 0 ? 1 : 0, exposedOther: 0,
      residualDimensions: risk.residual ? { probability: risk.residual[0], consequence: risk.residual[1] } : null,
      inherentLevel: null, exposedPeopleCount: null,
      // El resumen de la MIPER lee el nivel residual de esta columna.
      residualLevel: risk.residual ? RESIDUAL_LEVEL[risk.residual[0] * risk.residual[1]] ?? "low" : null,
      isCritical: risk.measures.some((m) => m.standard !== undefined),
      responsibleUserId: lead.id, responsibleSnapshot: lead.name,
    }
    await env.db.insert(schema.preventionRiskEntries).values({ id: entryId, ...values })
      .onConflictDoUpdate({ target: schema.preventionRiskEntries.id, set: values })
    risk.measures.forEach((measure, position) => {
      const pending = measure.due !== undefined
      const verified = !pending && measure.standard !== undefined && index % 2 === 0
      const owner = position % 2 === 0 ? prevention : lead
      controls.push({
        id: `dev-miper-control-${slot}-${index + 1}-${position + 1}`, riskEntryId: entryId, description: measure.text, hierarchy: measure.h,
        isExisting: !pending, isCritical: measure.standard !== undefined, performanceStandard: measure.standard ?? null,
        verificationFrequency: measure.freq ?? null, responsibleUserId: owner.id, responsibleSnapshot: owner.name,
        dueDate: measure.due === undefined ? null : plus(env, measure.due),
        status: pending ? "proposed" : verified ? "verified" : "implemented",
        lastVerifiedByUserId: verified ? person(env, REVIEWER).id : null, lastVerifiedAt: verified ? at(plus(env, -18)) : null,
        effectivenessStatus: verified ? "effective" : "not_assessed",
        evidenceReference: verified ? "Lista de chequeo firmada en el frente de trabajo" : null,
      })
    })
  }
  await add(env, schema.preventionRiskControls, controls)
}

type ActionSpec = { text: string; kind: ProgramScheduleKind; month: number; day: number; controls: string[]; activity: string }
const ACTIONS: readonly ActionSpec[] = [
  { text: "Verificar radio de exclusión y comunicación radial en los frentes con maquinaria", kind: "monthly", month: 2, day: 10, controls: ["1-1", "1-2"], activity: "Cosecha forestal" },
  { text: "Auditar bloqueo de energía antes de destrabar cabezales y en trabajos eléctricos", kind: "monthly", month: 3, day: 18, controls: ["2-1", "2-2", "19-1"], activity: "Cosecha forestal" },
  { text: "Revisar bitácoras de pausas y descanso de conductores", kind: "monthly", month: 2, day: 28, controls: ["3-1", "3-2"], activity: "Transporte de madera" },
  { text: "Inspeccionar caballetes, gatas y elementos de izaje del taller", kind: "quarterly", month: 3, day: 5, controls: ["5-1"], activity: "Mantención de maquinaria" },
  { text: "Control de entrega y uso de protección auditiva y vigilancia PREXOR", kind: "quarterly", month: 4, day: 15, controls: ["8-1", "8-2"], activity: "Cosecha forestal" },
  { text: "Simulacro de evacuación por incendio forestal", kind: "semiannual", month: 5, day: 30, controls: ["14-1", "14-2"], activity: "Supervisión de faena" },
  { text: "Capacitación en manejo manual de cargas y ergonomía", kind: "annual", month: 6, day: 12, controls: ["11-1", "11-2"], activity: "Bodega y abastecimiento" },
]

/** Actividades del programa RE-04.1 y sus vínculos con las medidas. */
async function fillProgram(env: Env, matrix: Matrix, slot: number) {
  const programs = schema.preventionRiskPrograms
  const [program] = await env.db.select().from(programs).where(eq(programs.matrixId, matrix.id)).limit(1)
  if (!program) return []
  const [header] = await env.db.select().from(schema.preventionRiskMatrices).where(eq(schema.preventionRiskMatrices.id, matrix.id)).limit(1)
  if (!header) return []
  const owner = person(env, ELABORATOR)
  const year = Number(env.todayKey.slice(0, 4))
  await env.db.update(programs).set({
    period: year, companyName: header.companyName, companyRut: header.companyRut, companyAddress: header.companyAddress,
    companyCommune: header.companyCommune, economicActivity: header.economicActivity, adherentNumber: header.adherentNumber,
    worksiteName: header.worksiteName, siteRepresentativeUserId: header.siteRepresentativeUserId, siteRepresentativeName: header.siteRepresentativeName,
    headcountTotal: header.headcountTotal, headcountMale: header.headcountMale, headcountFemale: header.headcountFemale, headcountOther: header.headcountOther,
    programManagerUserId: header.siteRepresentativeUserId, elaboratedOn: header.elaboratedOn,
  }).where(eq(programs.id, program.id))

  const actions = ACTIONS.map((spec, index) => ({
    id: `dev-miper-pa-${slot}-${index + 1}`, programId: program.id, actionNumber: index + 1, description: spec.text,
    responsibleUserId: owner.id, responsibleSnapshot: owner.name, locationLabel: spec.activity, scheduleKind: spec.kind,
    startsOn: `${year}-${String(spec.month).padStart(2, "0")}-${String(spec.day).padStart(2, "0")}`, createdByUserId: owner.id,
  }))
  await add(env, schema.preventionRiskProgramActions, actions)
  await add(env, schema.preventionRiskProgramActionControls, ACTIONS.flatMap((spec, index) => spec.controls.map((key) => ({
    id: `dev-miper-link-${slot}-${index + 1}-${key}`, actionId: `dev-miper-pa-${slot}-${index + 1}`,
    controlId: `dev-miper-control-${slot}-${key}`, linkedByUserId: owner.id,
  }))))
  return actions
}

/** Ocurrencias del programa ya aprobado: hechas, no realizadas, atrasadas y futuras. */
async function fillOccurrences(env: Env, actions: Awaited<ReturnType<typeof fillProgram>>) {
  const owner = person(env, ELABORATOR)
  const year = env.todayKey.slice(0, 4)
  const occurrences = schema.preventionRiskProgramOccurrences
  for (const [index, action] of actions.entries()) {
    const dates = occurrenceDates({ scheduleKind: action.scheduleKind, startsOn: action.startsOn, periodEnd: `${year}-12-31` })
    for (const [n, dueOn] of dates.entries()) {
      const occurrenceId = `${action.id}-o${n + 1}`
      const recent = dueOn > plus(env, -45) && index % 3 === 0
      const outcome = dueOn >= env.todayKey || recent ? "pending" : (index * 3 + n) % 8 === 5 ? "not_done" : "done"
      await add(env, occurrences, [{ id: occurrenceId, actionId: action.id, dueOn, outcome }])
      if (outcome === "pending") continue
      const recordId = `${occurrenceId}-r`
      const effectiveOn = dateOnly(addDays(new Date(`${dueOn}T12:00:00Z`), -(n % 3)))
      await add(env, schema.preventionRiskProgramOccurrenceRecords, [{
        id: recordId, occurrenceId, outcome, effectiveOn: outcome === "done" ? effectiveOn : null,
        reason: outcome === "not_done" ? "Faena detenida por condiciones climáticas; se reprograma para el mes siguiente." : null,
        notes: outcome === "done" ? "Realizada en terreno con registro de asistencia y hallazgos anotados en el libro de faena." : null,
        recordedByUserId: owner.id, recordedAt: at(effectiveOn, "20:00:00"),
      }])
      await env.db.update(occurrences).set({ currentRecordId: recordId }).where(eq(occurrences.id, occurrenceId))
    }
  }
}

/** MIPER aprobada y vigente: ronda técnica, ronda de Legal y RRHH y versión sellada (inmutable). `age` la envejece, en días. */
async function approvedMiper(env: Env, slot: number, age: number) {
  const matrices = schema.preventionRiskMatrices
  const versions = schema.preventionRiskMatrixVersions
  const [matrix] = await env.db.select().from(matrices).where(eq(matrices.id, `dev-miper-matrix-${slot}`)).limit(1)
  if (!matrix) return void env.tally.notes.push(`Sin dev-miper-matrix-${slot}: no se arma su MIPER aprobada.`)
  const [sealed] = await env.db.select({ id: versions.id }).from(versions).where(eq(versions.matrixId, matrix.id)).limit(1)
  if (sealed) return

  const day = (offset: number) => plus(env, offset - age)
  await fillMatrix(env, matrix, slot, age)
  const actions = await fillProgram(env, matrix, slot)
  const [elaborator, reviewer, approver] = [person(env, ELABORATOR), person(env, REVIEWER), person(env, APPROVER)]
  const submitted = at(day(-55))
  const technical = at(day(-50))
  const approved = at(day(-46))
  const snapshot = await buildMiperSnapshot(env.db, matrix.id)
  const hash = snapshotSha(snapshot)

  const rounds = schema.preventionRiskReviewRounds
  const technicalValues = {
    snapshot, snapshotSha256: hash, submittedByUserId: elaborator.id, submittedAt: submitted, openedAt: at(day(-53)), openedByUserId: reviewer.id,
    decision: "approved", decidedByUserId: reviewer.id, decidedAt: technical, decisionComment: "Medidas críticas con responsable y plazo. Pasa a firma.",
  }
  await env.db.insert(rounds).values({ id: `dev-miper-round-${slot}`, matrixId: matrix.id, roundNumber: 1, stage: "technical", ...technicalValues })
    .onConflictDoUpdate({ target: rounds.id, set: technicalValues })
  await add(env, rounds, [{
    id: `dev-miper-round-${slot}-legal`, matrixId: matrix.id, roundNumber: 2, stage: "legal_rrhh", snapshot, snapshotSha256: hash,
    submittedByUserId: elaborator.id, submittedAt: technical, openedAt: at(day(-48)), openedByUserId: approver.id,
    decision: "approved", decidedByUserId: approver.id, decidedAt: approved, decisionComment: "Aprobada. Difundir a los puestos antes del próximo turno.",
  }])

  const observations = schema.preventionRiskObservations
  const answered = [
    { id: `dev-miper-observation-${slot}-1`, entry: 1, body: "Falta la alarma de retroceso como medida por implementar en los skidder.", response: "Se agregó la medida de ingeniería con plazo y responsable." },
    { id: `dev-miper-observation-${slot}-2`, entry: 3, body: "La fatiga al volante no puede quedar sólo con pausas programadas.", response: "Se incorporó la detección de somnolencia en cabina al programa de trabajo." },
  ]
  for (const item of answered) {
    const values = {
      entryId: `dev-miper-entry-${slot}-${item.entry}`, entryLabel: `#${item.entry} ${RISKS[item.entry - 1]!.risk}`, body: item.body,
      status: "resolved", response: item.response, respondedByUserId: elaborator.id, respondedAt: at(day(-54)),
      resolvedByUserId: reviewer.id, resolvedAt: technical,
    }
    await env.db.insert(observations).values({ id: item.id, matrixId: matrix.id, roundId: `dev-miper-round-${slot}`, stage: "technical", authorUserId: reviewer.id, ...values })
      .onConflictDoUpdate({ target: observations.id, set: values })
  }

  await env.db.update(matrices).set({
    status: "published", reviewState: "none", reviewedByUserId: reviewer.id, reviewedAt: technical,
    approvedByUserId: approver.id, approvedAt: approved, publishedByUserId: approver.id, publishedAt: approved,
    publishedHashSha256: hash, effectiveFrom: day(-46), reviewDueAt: day(319), updatedAt: approved,
  }).where(eq(matrices.id, matrix.id))
  await add(env, versions, [{
    id: `dev-miper-version-${slot}`, matrixId: matrix.id, versionNumber: 1, period: Number(env.todayKey.slice(0, 4)), roundId: `dev-miper-round-${slot}-legal`,
    snapshot, snapshotSha256: hash, changeSummary: "Primera versión del período con maquinaria forestal, taller y transporte.",
    elaboratedByUserId: elaborator.id, technicalReviewerUserId: reviewer.id, approverUserId: approver.id,
    elaboratedByName: elaborator.name, technicalReviewerName: reviewer.name, approverName: approver.name, approvedAt: approved,
  }])
  await fillOccurrences(env, actions)
  await add(env, schema.preventionRiskReviewTriggers, [{
    id: `dev-miper-trigger-annual-${slot}`, idempotencyKey: `miper:annual:${matrix.id}`, worksiteId: matrix.worksiteId, matrixId: matrix.id,
    triggerType: "annual", sourceType: "risk_matrix", sourceId: matrix.id, description: "Revisión anual de la MIPER del período.",
    dueAt: day(319), createdByUserId: approver.id,
  }])
}

/** MIPER enviada a revisión técnica, con una observación abierta y otra respondida. */
async function inReviewMiper(env: Env) {
  const matrices = schema.preventionRiskMatrices
  const [matrix] = await env.db.select().from(matrices).where(eq(matrices.id, "dev-miper-matrix-2")).limit(1)
  if (!matrix || matrix.status !== "draft" || matrix.reviewState !== "none") return

  await fillMatrix(env, matrix, 2)
  await fillProgram(env, matrix, 2)
  const [elaborator, reviewer] = [person(env, ELABORATOR), person(env, REVIEWER)]
  const snapshot = await buildMiperSnapshot(env.db, matrix.id)
  const rounds = schema.preventionRiskReviewRounds
  const values = { snapshot, snapshotSha256: snapshotSha(snapshot), submittedByUserId: elaborator.id, submittedAt: at(plus(env, -6)), openedAt: at(plus(env, -4)), openedByUserId: reviewer.id }
  await env.db.insert(rounds).values({ id: "dev-miper-round-2", matrixId: matrix.id, roundNumber: 1, stage: "technical", ...values })
    .onConflictDoUpdate({ target: rounds.id, set: values })

  const observations = schema.preventionRiskObservations
  const notes = [
    { id: "dev-miper-observation-2-1", entry: 2, status: "open", body: "El destrabe del cabezal necesita indicar quién conserva la llave durante la intervención.", response: null },
    { id: "dev-miper-observation-2-2", entry: 11, status: "answered", body: "La mesa elevadora de bodega tiene el plazo vencido; confirmar nueva fecha.", response: "Cotización aprobada; la entrega está comprometida para el próximo mes." },
  ]
  for (const item of notes) {
    const set = {
      entryId: `dev-miper-entry-2-${item.entry}`, entryLabel: `#${item.entry} ${RISKS[item.entry - 1]!.risk}`, body: item.body, status: item.status,
      response: item.response, respondedByUserId: item.response ? elaborator.id : null, respondedAt: item.response ? at(plus(env, -2)) : null, createdAt: at(plus(env, -4)),
    }
    await env.db.insert(observations).values({ id: item.id, matrixId: matrix.id, roundId: "dev-miper-round-2", stage: "technical", authorUserId: reviewer.id, ...set })
      .onConflictDoUpdate({ target: observations.id, set })
  }
  await env.db.update(matrices).set({ reviewState: "in_review", updatedAt: at(plus(env, -6)) }).where(eq(matrices.id, matrix.id))
}

/** La primera faena tiene su MIPER vigente y la segunda, en revisión. Las demás activas la tienen aprobada, menos la última, para ver ese aviso. */
async function mipers(env: Env) {
  await approvedMiper(env, 1, 0)
  await inReviewMiper(env)
  const matrices = schema.preventionRiskMatrices
  const existing = await env.db.select({ id: matrices.id, worksiteId: matrices.worksiteId, methodologyId: matrices.methodologyId }).from(matrices)
  const model = existing.find((matrix) => matrix.id === "dev-miper-matrix-1")
  if (!model) return
  const missing = env.base.worksites.map((w) => w.id).sort().slice(0, -1).filter((id) => !existing.some((matrix) => matrix.worksiteId === id))
  const first = Math.max(2, existing.filter((matrix) => matrix.id.startsWith("dev-miper-matrix-")).length) + 1
  const period = Number(env.todayKey.slice(0, 4))
  const author = person(env, ELABORATOR).id
  for (const [index, worksiteId] of missing.entries()) {
    const slot = first + index
    // Con 300 días más, a la revisión anual le quedan unas tres semanas.
    const age = [20, 100, 300, 10][index % 4]!
    const createdAt = at(plus(env, -92 - age))
    await add(env, matrices, [{
      id: `dev-miper-matrix-${slot}`, worksiteId, matrixVersion: 1, title: "MIPER", status: "draft", reviewState: "none", period,
      methodologyId: model.methodologyId, methodologySnapshot: {}, revisionReason: "Elaboración inicial.", participationSummary: "Por completar.", consultationEvidenceReference: "Por completar.",
      createdByUserId: author, createdAt, updatedAt: createdAt,
    }])
    await add(env, schema.preventionRiskPrograms, [{ id: `dev-miper-program-${slot}`, matrixId: `dev-miper-matrix-${slot}`, worksiteId, period, createdByUserId: author, createdAt, updatedAt: createdAt }])
    await approvedMiper(env, slot, age)
  }
}

/** Riesgo de `RISKS` y su lugar en el plano que dibuja `archivos.ts`, en porcentaje. */
const SPOTS = [[1, 25, 30], [2, 13, 58], [3, 47, 47], [5, 68, 27], [6, 76, 34], [12, 86, 72], [14, 9, 20], [15, 58, 76]] as const

/** Plano de cada faena con MIPER vigente, con sus riesgos ubicados. */
async function riskMaps(env: Env) {
  const { preventionRiskMatrices: matrices, preventionRiskMatrixVersions: versions, preventionRiskMapLayouts: layouts } = schema
  const rows = await env.db.select({ matrixId: matrices.id, worksiteId: matrices.worksiteId, versionId: versions.id }).from(matrices)
    .innerJoin(versions, eq(versions.matrixId, matrices.id))
    .where(and(eq(matrices.status, "published"), like(matrices.id, "dev-miper-matrix-%"), eq(versions.versionNumber, 1))).orderBy(asc(matrices.id))
  const author = person(env, ELABORATOR).id
  for (const { matrixId, worksiteId, versionId } of rows) {
    const slot = matrixId.replace("dev-miper-matrix-", "")
    const id = `dev-miper-mapa-${slot}`
    await add(env, layouts, [{ id, worksiteId, title: "Plano general de la faena", imagePath: `storage/risk-map/dev-plano-${slot}.jpg`, imageMimeType: "image/jpeg", miperVersionId: versionId, createdByUserId: author }])
    // Cada faena admite un plano vigente: si ya había otro, el nuestro no entró.
    const [own] = await env.db.select({ id: layouts.id }).from(layouts).where(eq(layouts.id, id)).limit(1)
    if (!own) continue
    await add(env, schema.preventionRiskMapMarkers, SPOTS.map(([entry, xPct, yPct]) => ({
      id: `${id}-${entry}`, layoutId: id, riskEntryId: `dev-miper-entry-${slot}-${entry}`, xPct, yPct, createdByUserId: author,
    })))
  }
}

/* ── Higiene: integrantes de los GES y vigilancia (sin dato clínico) ─────── */

async function hygiene(env: Env) {
  const groups = await env.db.select({ group: schema.preventionExposureGroups, agent: schema.preventionExposureAgents })
    .from(schema.preventionExposureGroups)
    .innerJoin(schema.preventionExposureAgents, eq(schema.preventionExposureAgents.id, schema.preventionExposureGroups.agentId))
    .where(eq(schema.preventionExposureGroups.isActive, true)).orderBy(asc(schema.preventionExposureGroups.id))
  if (groups.length === 0) return void env.tally.notes.push("Sin grupos de exposición: no se sembró vigilancia.")
  const prevention = person(env, REVIEWER)
  const measurements = await env.db.select().from(schema.preventionExposureMeasurements)

  for (const [index, { group, agent }] of groups.entries()) {
    // Las mediciones de la siembra entran directo a la tabla: falta lo que la plataforma marca al registrarlas.
    const duty = deriveSurveillanceObligation(measurements.filter((row) => row.groupId === group.id))
    if (duty.required && !group.surveillanceRequired) {
      const marked = await env.db.update(schema.preventionExposureGroups).set({ surveillanceRequired: true, surveillanceReason: duty.basis })
        .where(eq(schema.preventionExposureGroups.id, group.id)).returning({ id: schema.preventionExposureGroups.id })
      env.tally.inserted += marked.length
    }
    const crew = workersOf(env, group.worksiteId).filter((w) => /Operador|Soldador|Mecánico|Conductor/.test(w.position ?? "")).slice(0, 4)
    await add(env, schema.preventionExposureGroupMembers, crew.map((worker) => ({
      id: `dev-ges-member-${group.id}-${worker.id}`, groupId: group.id, workerId: worker.id, joinedOn: plus(env, -240),
    })))
    if (index >= 6 || crew.length === 0) continue

    const noise = agent.code.toUpperCase().includes("RUIDO")
    const programId = `dev-surv-${group.worksiteId}-${agent.code.toLowerCase()}`
    const worksiteName = env.base.worksites.find((w) => w.id === group.worksiteId)?.name ?? group.worksiteId
    await add(env, schema.preventionSurveillancePrograms, [{
      id: programId, code: `${noise ? "PREXOR" : "SILICE"}-${group.worksiteId.slice(-2)}`, agentId: agent.id, worksiteId: group.worksiteId,
      name: `${noise ? "Vigilancia auditiva por ruido" : "Vigilancia por exposición a sílice"} — ${worksiteName}`,
      protocol: noise ? "PREXOR" : "PLANESI (sílice)", periodicityMonths: noise ? 36 : 12,
      legalBasis: noise ? "Protocolo de exposición ocupacional a ruido (PREXOR), MINSAL; DS 594." : "Protocolo de vigilancia de trabajadores expuestos a sílice, MINSAL; DS 594.",
      createdByUserId: prevention.id,
    }])
    const states = ["attended", "summoned", "pending", "absent"] as const
    await add(env, schema.preventionSurveillanceEnrollments, crew.map((worker, n) => {
      const status = states[(n + index) % states.length]!
      const due = status === "pending" ? (n % 2 === 0 ? 25 : -20) : status === "summoned" ? 10 : -35
      return {
        id: `${programId}-${worker.id}`, programId, workerId: worker.id, groupId: group.id, enrolledOn: plus(env, -200), dueOn: plus(env, due), status,
        summonedAt: status === "pending" ? null : at(plus(env, due - 10)), attendedOn: status === "attended" ? plus(env, due - 2) : null,
        absenceReason: status === "absent" ? "Se encontraba con licencia médica el día de la citación." : null,
      }
    }))
  }
}

/* ── Calor: registro diario de la temporada ──────────────────────────────── */

async function heat(env: Env) {
  const season = heatSeasonOf(env.todayKey)
  const plans = await env.db.select({ worksiteId: schema.preventionHeatPlans.worksiteId }).from(schema.preventionHeatPlans)
  const sites = [...new Set([...plans.map((p) => p.worksiteId), ...env.base.worksites.map((w) => w.id).sort()])].slice(0, 3)
  const end = env.todayKey < `${season + 1}-03-31` ? env.todayKey : `${season + 1}-03-31`
  const author = person(env, ELABORATOR)
  const rows: (typeof schema.preventionHeatAlertLog.$inferInsert)[] = []
  for (let day = new Date(`${season}-11-01T12:00:00Z`), n = 0; dateOnly(day) <= end; day = addDays(day, 1), n++) {
    const date = dateOnly(day)
    for (const [s, worksiteId] of sites.entries()) {
      // La segunda faena queda sin el registro de hoy: es el pendiente del día.
      if (s === 1 && date === env.todayKey) continue
      const step = (n + s * 2) % 13
      const level = step === 6 ? "alerta" : step === 3 || step === 4 ? "aviso" : step === 11 && s === 2 ? "amarilla" : "sin_alerta"
      rows.push({
        id: `dev-heat-alert-${worksiteId}-${date}`, worksiteId, alertDate: date, source: level === "amarilla" ? "senapred" : "dmc", level,
        maxTemperatureC: level === "sin_alerta" ? 22 + (n % 7) : level === "aviso" ? 31 : 34,
        measures: level === "sin_alerta" ? null
          : level === "aviso" ? "Agua fresca en el frente, pausas de 10 minutos cada hora y bloqueador solar."
            : "Se adelanta el turno, se suspende el trabajo pesado entre 13 y 16 horas y se controla a cada persona.",
        recordedByUserId: author.id, createdAt: at(date, "11:30:00"),
      })
    }
  }
  await add(env, schema.preventionHeatAlertLog, rows)
}

/* ── Riesgo grave e inminente: uno cerrado y uno en curso ────────────────── */

async function imminent(env: Env) {
  const events = schema.preventionImminentRiskEvents
  const sites = env.base.worksites.map((w) => w.id).sort()
  const cases = [
    { id: "dev-imminent-1", site: 0, ago: 38, entry: "dev-miper-entry-1-2", hazard: "Cabezal procesador con fuga hidráulica y cuchillas sin traba", task: "Destrabe de cabezal procesador", location: "Frente 3, sector norte", resumedAgo: 37 },
    { id: "dev-imminent-2", site: 1, ago: 1, entry: "dev-miper-entry-2-4", hazard: "Carro con estacas fisuradas y trozos con riesgo de rodar durante la descarga", task: "Aseguramiento de la carga", location: "Patio de carga", resumedAgo: null },
  ]
  for (const item of cases) {
    const worksiteId = sites[item.site]
    if (!worksiteId) continue
    const [exists] = await env.db.select({ id: events.id }).from(events).where(eq(events.id, item.id)).limit(1)
    if (exists) continue
    const entries = schema.preventionRiskEntries
    const [entry] = await env.db.select({ id: entries.id }).from(entries).where(eq(entries.id, item.entry)).limit(1)
    const declarer = person(env, ELABORATOR)
    const boss = person(env, "dev-jt")
    const day = plus(env, -item.ago)
    await env.db.transaction(async (tx) => {
      await tx.insert(events).values({
        id: item.id, worksiteId, hazard: item.hazard, task: item.task, location: item.location, riskEntryId: entry?.id ?? null,
        interruptedByUserId: declarer.id, interruptedByName: declarer.name, interruptedAt: at(day, "14:20:00"),
        committeeNotifiedAt: at(day, "15:05:00"), mandanteNotifiedAt: item.resumedAgo === null ? null : at(day, "16:10:00"),
        createdByUserId: declarer.id, createdAt: at(day, "14:25:00"),
      })
      const trigger = await createRiskReviewTriggerWithClient(tx, {
        worksiteId, triggerType: "grave_imminent", sourceType: "imminent_risk", sourceId: item.id,
        description: `Riesgo grave e inminente en ${item.location}: ${item.hazard}`, dueAt: plus(env, 14 - item.ago), idempotencyKey: `imminent:${item.id}`,
      }, declarer.id)
      const capa = await createCapaActionWithClient(tx, {
        sourceType: "emergency", sourceId: item.id, worksiteId, finding: `${item.hazard} (${item.task}, ${item.location})`,
        immediateMeasure: "Labor interrumpida hasta controlar el riesgo.",
        actionDescription: "Controlar la causa del riesgo, verificar el control y autorizar por escrito la reanudación de la labor.",
        responsibleUserId: boss.id, priority: "high", requiresImmediateStop: true, targetDate: plus(env, 7 - item.ago), evidenceRequired: true,
        sourceRef: { kind: "imminent_risk", eventId: item.id },
      }, declarer.id)
      await tx.update(events).set({
        riskTriggerId: trigger.id, capaActionId: capa.id,
        ...(item.resumedAgo === null ? {} : {
          resumedAt: at(plus(env, -item.resumedAgo), "12:00:00"), resumedByUserId: boss.id,
          resumeAuthorization: "Se reemplazó la manguera, se instaló la traba de cuchillas y se probó el equipo sin personas en el radio.",
        }),
      }).where(eq(events.id, item.id))
    })
    env.tally.inserted += 1
  }
}

/* ── Alcotest: controles mensuales, envíos y casillas ────────────────────── */

async function alcotest(env: Env) {
  const sites = env.base.worksites.map((w) => w.id).sort().slice(0, 3)
  const supervisor = person(env, ELABORATOR)
  const sender = person(env, REVIEWER)
  const month = (back: number) => {
    const date = new Date(Date.UTC(env.today.getUTCFullYear(), env.today.getUTCMonth() - back, 1))
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, key: dateOnly(date).slice(0, 7) }
  }
  const dispatches = schema.alcoholTestDispatches
  const slots = schema.preventionAlcotestSlots
  for (const [s, worksiteId] of sites.entries()) {
    const crew = workersOf(env, worksiteId)
    if (crew.length === 0) continue
    for (let back = 5; back >= 0; back--) {
      const period = month(back)
      const days = ["04", "17"].map((d) => `${period.key}-${d}`).filter((d) => d < env.todayKey)
      await add(env, schema.alcoholTests, days.flatMap((day, n) => [0, 1].map((k) => ({
        id: `dev-alcohol-m-${worksiteId}-${period.key}-${n}${k}`, worksiteId, performedByUserId: supervisor.id,
        testedWorkerId: crew[(back * 4 + n * 2 + k + s) % crew.length]!.id, shift: n === 0 ? "diurno" : "nocturno",
        performedAt: at(day, "11:15:00"), result: "negativo", selectionMethod: "sorteo" as const, createdAt: at(day, "11:20:00"), updatedAt: at(day, "11:20:00"),
      }))))
      // La tercera faena queda con el último mes sin enviar.
      if (back === 0 || (s === 2 && back === 1)) continue
      const next = month(back - 1)
      const sentAt = at(`${next.key}-03`, "15:00:00")
      if (sentAt >= iso(env.today)) continue
      const [count] = await env.db.select({ n: sql<number>`count(*)::int` }).from(schema.alcoholTests).where(and(
        eq(schema.alcoholTests.worksiteId, worksiteId),
        gte(schema.alcoholTests.performedAt, `${period.key}-01T03:00:00Z`),
        lt(schema.alcoholTests.performedAt, `${next.key}-01T03:00:00Z`),
      ))
      const dispatchId = `dev-alcohol-dispatch-${worksiteId}-${period.key}`
      await add(env, dispatches, [{
        id: dispatchId, worksiteId, year: period.year, month: period.month, sentByUserId: sender.id, sentAt,
        recipient: "Departamento de Prevención y Gerencia de RR.HH.", testCount: count?.n ?? 0, createdAt: sentAt, updatedAt: sentAt,
      }])
      const [sent] = await env.db.select({ id: dispatches.id }).from(dispatches).where(eq(dispatches.id, dispatchId)).limit(1)
      if (!sent) continue
      await env.db.update(slots).set({ status: "completed", dispatchId, completedAt: sentAt, completedByUserId: sender.id }).where(and(
        eq(slots.worksiteId, worksiteId), eq(slots.year, next.year), eq(slots.kind, "envio"),
        eq(slots.scheduledMonth, next.month), eq(slots.status, "pending"),
      ))
    }
  }
}

/** Firmas en papel: cada una apunta a una subida registrada (el archivo no se escribe). */
async function paperSignatures(env: Env, subjectType: "risk_information" | "sst_evaluation", subjectId: string, worksiteId: string, day: string,
  signers: { role: string; name: string; userId?: string; workerId?: string; unable?: string }[]) {
  const capturedBy = person(env, ELABORATOR).id
  const signedAt = at(day, "14:00:00")
  const path = (role: string) => `storage/signature-evidence/${subjectId}-${role}.pdf`
  await add(env, schema.preventionEvidenceUploads, signers.filter((s) => !s.unable).map((s) => ({
    path: path(s.role), domain: "signature", uploadedByUserId: capturedBy, worksiteId, sha256: createHash("sha256").update(path(s.role)).digest("hex"),
    sizeBytes: 84_000, mimeType: "application/pdf", createdAt: signedAt, claimedAt: signedAt,
  })))
  await add(env, schema.preventionSignatures, signers.map((s) => ({
    id: `${subjectId}-sig-${s.role}`, subjectType, subjectId, worksiteId, role: s.role, signerName: s.name, signerUserId: s.userId ?? null,
    signerWorkerId: s.workerId ?? null, signedAt, capturedByUserId: capturedBy, createdAt: signedAt,
    ...(s.unable ? { method: "no_pudo_firmar", unableReason: s.unable } : { method: "papel", paperEvidencePath: path(s.role) }),
  })))
}

/* ── Evaluaciones SST ────────────────────────────────────────────────────── */

const POSITIVE: Partial<Record<FieldKind, StatusValue>> = { cumple_nocumple_na_obs: "cumple", entregado_obs: "entregado", apto_obs: "apto", si_no_obs: "no" }

type EvaluationSpec = {
  id: string; code: "trabajador_nuevo" | "trabajador_antiguo"; worksite: number; worker: number; ago: number; closed: boolean
  role: EvaluatorRole; cargo: string; motivo?: string; event?: string; failing?: string[]; share?: number; weeks?: number
}

const EVALUATIONS: readonly EvaluationSpec[] = [
  { id: "dev-sst-eval-1", code: "trabajador_nuevo", worksite: 0, worker: 13, ago: 52, closed: true, role: "prevencionista_faena", cargo: "operador_maquinaria_pesada" },
  { id: "dev-sst-eval-2", code: "trabajador_antiguo", worksite: 0, worker: 6, ago: 33, closed: true, role: "prevencionista_faena", cargo: "conductor_batea", motivo: "post_incidente_material", event: "Golpe del carro contra la baranda de la báscula al retroceder.", failing: ["incumplimiento_procedimiento"] },
  { id: "dev-sst-eval-3", code: "trabajador_nuevo", worksite: 1, worker: 2, ago: 16, closed: false, role: "conductor_lider", cargo: "conductor_ampliroll", weeks: 2 },
  { id: "dev-sst-eval-4", code: "trabajador_antiguo", worksite: 1, worker: 4, ago: 3, closed: false, role: "prevencionista_faena", cargo: "operador_maquinaria_pesada", motivo: "control_periodico", share: 0.4 },
]

async function evaluations(env: Env) {
  const sites = env.base.worksites.map((w) => w.id).sort()
  const table = schema.sstEvaluations
  for (const spec of EVALUATIONS) {
    const [exists] = await env.db.select({ id: table.id }).from(table).where(eq(table.id, spec.id)).limit(1)
    const worksiteId = sites[spec.worksite]
    const worker = worksiteId ? workersOf(env, worksiteId)[spec.worker] : undefined
    if (exists || !worksiteId || !worker) continue

    const definition = getDefinition(spec.code)
    const author = person(env, spec.role === "conductor_lider" ? "dev-cond-lider" : ELABORATOR)
    const date = plus(env, -spec.ago)
    const applicable = getEvaluationApplicableItems(definition, [spec.cargo], spec.role)
    // La ficha muestra también las secciones que no puntúan (clasificación del evento): se responden igual.
    const scored = new Set(applicable.map(({ seccionId }) => seccionId))
    const shown = definition.sections
      .filter((section) => !scored.has(section.id) && !section.weekNumber && (!section.appliesWhen || section.appliesWhen.includes(spec.cargo)))
      .flatMap((section) => section.items.filter((item) => isStatusKind(item.kind)).map((item) => ({ seccionId: section.id, item })))
    const items = [...shown, ...applicable]
    const answered = items
      .filter((_, index) => spec.share === undefined || index < items.length * spec.share)
      .filter(({ seccionId }) => spec.weeks === undefined || Number(/_s(\d)$/.exec(seccionId)?.[1] ?? 9) <= spec.weeks)
      .map(({ seccionId, item }) => {
        const failed = spec.failing?.includes(item.id) === true
        const estado: StatusValue = failed ? (item.kind === "si_no_obs" ? "si" : "no_cumple") : POSITIVE[item.kind] ?? "cumple"
        // La ficha pide nota en todo «No» y «No cumple».
        const note = failed ? "Retrocedió sin señalero; se reinstruye en el procedimiento de maniobras."
          : estado === "no" ? "No se presentó en este evento." : null
        return { seccionId, itemId: item.id, estado, observacion: note }
      })

    const excluded = new Set(SECTIONS_EXCLUDED_FROM_PERCENTAGE[spec.code] ?? [])
    const counted = answered.filter((r) => scored.has(r.seccionId))
    const percentage = calculateCompliance(counted.filter((r) => !excluded.has(r.seccionId))).percentage
    const visitId = `${spec.id}-visit`
    const updatedAt = spec.closed ? at(date, "19:00:00") : at(date)
    await add(env, schema.sstEvaluationVisits, [{
      id: visitId, worksiteId, workerId: worker.id, fechaVisita: date, estado: spec.closed ? "cerrada" : "borrador",
      closedByUserId: spec.closed ? author.id : null, closedAt: spec.closed ? updatedAt : null, createdBy: author.id, createdAt: at(date), updatedAt,
    }])
    await add(env, table, [{
      id: spec.id, visitId, worksiteId, workerId: worker.id, createdBy: author.id, definicionCode: spec.code, definicionVersion: definition.version,
      tipo: definition.tipo, evaluatorRole: spec.role, motivo: spec.motivo ?? null, descripcionEvento: spec.event ?? null, fechaEvaluacion: date,
      estado: spec.closed ? "cerrado" : "borrador", cargosJson: [spec.cargo],
      porcentajeCumplimiento: spec.closed ? percentage : null,
      resultadoFinal: spec.closed ? getAutomaticResultadoFinal(spec.code, percentage, counted) : null,
      resultadoEficacia: spec.closed && spec.code === "trabajador_antiguo" ? classifyEfficacy(percentage, false, false, false).classification : null,
      observacionesGenerales: spec.closed ? `Evaluación realizada en terreno a ${fullName(worker)}, con participación de su jefatura directa.` : null,
      schemaJson: spec.closed ? JSON.stringify(definition) : null, createdAt: at(date), updatedAt,
    }])
    await add(env, schema.sstResponses, answered.map((r) => ({ id: `${spec.id}-${r.seccionId}-${r.itemId}`, evaluationId: spec.id, ...r })))

    if (definition.tipo === "seguimiento" && definition.schedulesFollowups !== false) {
      await add(env, schema.sstScheduledFollowups, [0, 7, 15, 30].map((days) => {
        const fecha = plus(env, days - spec.ago)
        const done = spec.closed && fecha < env.todayKey && days < 30
        return {
          id: `${spec.id}-dia-${days}`, evaluationId: spec.id, instancia: `dia_${days}`, fechaProgramada: fecha, realizado: done,
          cumple: done ? true : null, observaciones: done ? "Maniobra ejecutada con señalero y según el procedimiento." : null,
        }
      }))
    }
    if (spec.closed && spec.code === "trabajador_nuevo") {
      await paperSignatures(env, "sst_evaluation", spec.id, worksiteId, date, [{ role: "trabajador", name: fullName(worker), workerId: worker.id }])
    }
    const weeks = spec.weeks
    if (weeks !== undefined) {
      await add(env, schema.sstWeeklyEvaluations, [1, 2, 3, 4].map((semana) => ({
        id: `${spec.id}-s${semana}`, evaluationId: spec.id, semana, fechaDesbloqueo: plus(env, (semana - 1) * 7 - spec.ago),
        estado: semana <= weeks ? "completada" : "pendiente", fechaCompletada: semana <= weeks ? plus(env, semana * 7 - 2 - spec.ago) : null,
      })))
    }
  }
}

/* ── Información de riesgos (IRL) ────────────────────────────────────────── */

async function riskInformation(env: Env) {
  const sites = env.base.worksites.map((w) => w.id).sort()
  const records = schema.preventionRiskInformationRecords
  const matrices = schema.preventionRiskMatrices
  const informer = person(env, ELABORATOR)
  const statuses = ["firmado", "firmado", "firmado", "firmado", "firma_pendiente", "pendiente", "pendiente", "firmado", "firmado", "firma_pendiente"] as const
  const plan = [
    ...statuses.map((status, index) => ({ id: `dev-irl-${index + 1}`, status, worksiteId: sites[index < 7 ? 0 : 1], place: index < 7 ? index + 4 : index - 6 })),
    ...sites.slice(2).flatMap((worksiteId, site) => (["firmado", "firma_pendiente", "firmado", "pendiente", "firmado"] as const).slice(site % 2)
      .map((status, n) => ({ id: `dev-irl-${worksiteId.replace(/^dev-/, "")}-${n + 1}`, status, worksiteId, place: n + 1 }))),
  ]
  for (const [index, { id, status, worksiteId, place }] of plan.entries()) {
    const worker = worksiteId ? workersOf(env, worksiteId)[place] : undefined
    if (!worksiteId || !worker) continue
    const [exists] = await env.db.select({ id: records.id }).from(records).where(eq(records.id, id)).limit(1)
    if (exists) continue

    const informed = status !== "pendiente"
    const day = plus(env, -(informed ? 40 - (index % 10) * 3 : 6))
    const preview = await buildRiskInformationContent(env.db, worker.id)
    const [matrix] = await env.db.select({ id: matrices.id, hash: matrices.publishedHashSha256 }).from(matrices)
      .where(and(eq(matrices.worksiteId, worksiteId), eq(matrices.status, "published"))).limit(1)
    await add(env, records, [{
      id, workerId: worker.id, worksiteId, matrixId: matrix?.id ?? null, matrixHashSha256: matrix?.hash ?? null,
      reason: index % 4 === 3 ? "reinduccion" : "ingreso", status, workStartedOn: day, workStartedSource: "alta",
      dueOn: status === "firma_pendiente" ? plus(env, 3) : null,
      informedAt: informed ? at(day) : null, informerUserId: informed ? informer.id : null, informerName: informed ? informer.name : null,
      informerRole: informed ? "Prevencionista de faena" : null, medium: informed ? "presencial" : null,
      contentSnapshot: informed ? {
        ...preview.content,
        sustancias: { ...preview.content.sustancias, delivered: true, notes: preview.content.sustancias.items.length === 0 ? "No aplica al puesto" : "Se entregan las hojas de datos de seguridad." },
        checks: { lugar: true, riesgos: true, pts: true, sustancias: true },
      } : null,
      createdByUserId: informer.id, createdAt: at(day), updatedAt: at(day),
    }])
    if (!informed) continue
    await paperSignatures(env, "risk_information", id, worksiteId, day, [
      { role: "informante", name: informer.name, userId: informer.id },
      { role: "trabajador", name: fullName(worker), workerId: worker.id, unable: status === "firmado" ? undefined : "Terminó el turno antes de firmar; firmará al volver del descanso." },
    ])
  }
}

export async function seedPrevencionRiesgos(context: SeedContext): Promise<SeedResult> {
  const domain = "pantallas-prevencion-riesgos"
  if (!context.apply) return { domain, inserted: 0, skipped: 0, notes: ["Dry-run: no se planifica fila a fila."] }
  const actorIds = [ELABORATOR, REVIEWER, APPROVER, "dev-admin-contrato", "dev-jt", "dev-cond-lider"].map(context.actor)
  const users = await context.db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, actorIds))
  const env: Env = {
    ...context,
    tally: { inserted: 0, skipped: 0, notes: [] },
    todayKey: dateOnly(context.today),
    names: new Map(users.map((user) => [user.id, user.name])),
  }
  for (const step of [mipers, riskMaps, hygiene, heat, imminent, alcotest, evaluations, riskInformation]) await step(env)
  return { domain, ...env.tally }
}
