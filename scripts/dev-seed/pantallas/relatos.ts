/**
 * La muestra antigua (`demo-…`) y los primeros módulos dejaron filas con un texto único («Evento registrado en el
 * entorno de demostración»). Acá reciben uno creíble, y los incidentes, además, su investigación y su cierre; el
 * formulario por etapas lo llena `expedientes.ts`.
 *
 * Lo de los incidentes no es sólo presentación: el programa anual abre una obligación por cada paso del protocolo que
 * falta, y todas las vencidas avisan por correo a cada responsable de la faena.
 */
import { asc, eq, ilike, inArray } from "drizzle-orm"
import * as schema from "../../../db/schema"
import { iso, shortHash, type SeedContext, type SeedResult } from "../shared"

type Incident = typeof schema.preventionIncidents.$inferSelect

interface Story { narrative: string; measures: string; cause: string; action: string }

const INCIDENT_STORIES: Record<string, Story[]> = {
  work_accident: [
    { narrative: "Al bajar de la cabina de un skidder, el operador pisó un peldaño con barro y se torció el tobillo derecho.", measures: "Primeros auxilios y traslado a la mutualidad. Se limpiaron los peldaños de los equipos del turno.", cause: "Peldaños sin limpieza al cambio de turno.", action: "Sumar la limpieza de peldaños y pasamanos al chequeo diario del equipo." },
    { narrative: "Un ayudante se cortó la palma de la mano izquierda al retirar un alambre tensado de una carga de tubos.", measures: "Curación en la posta y descarga detenida hasta contar con tenazas y guantes anticorte.", cause: "Descarga sin herramienta de corte ni guante adecuado.", action: "Entregar guantes anticorte y tenazas al equipo de descarga y capacitar en su uso." },
    { narrative: "Durante el cambio de una cadena, la llave resbaló y golpeó el antebrazo del mecánico.", measures: "Atención en la mutualidad y revisión de las herramientas del taller.", cause: "Llave con la boca gastada que seguía en uso.", action: "Revisar cada mes las herramientas manuales y retirar las gastadas." },
    { narrative: "Una persona del aseo resbaló en el piso mojado del comedor y se golpeó el codo.", measures: "Atención en la mutualidad y señalización del piso mojado.", cause: "Aseo en horario de almuerzo, sin señalizar.", action: "Mover el aseo del comedor fuera del horario de almuerzo y señalizar siempre." },
  ],
  dangerous_incident: [
    { narrative: "Una rama de gran tamaño cayó a tres metros de dos personas que conversaban junto al camino.", measures: "Se despejó el sector y se amplió el perímetro de seguridad.", cause: "Zona de seguridad marcada sin considerar el viento.", action: "Definir la distancia mínima según la altura del árbol y el viento, y demarcarla antes de partir." },
    { narrative: "Un extintor no descargó al usarlo en un amago de fuego en un tambor con huaipe; se apagó con arena.", measures: "Reemplazo inmediato del extintor y revisión de los demás de la faena.", cause: "La revisión mensual de extintores estaba atrasada.", action: "Programar la revisión mensual de extintores con responsable y aviso." },
    { narrative: "La eslinga de un izaje se cortó con la carga a veinte centímetros del suelo; no había personas debajo.", measures: "Izaje detenido y retiro de las eslingas del mismo lote.", cause: "Eslinga usada sobre un borde vivo, sin protección.", action: "Usar protectores de canto y registrar la inspección previa de cada eslinga." },
    { narrative: "Otra persona retiró el bloqueo de un equipo en mantención antes de que terminara el trabajo.", measures: "Tarea detenida y nuevo bloqueo con candado personal.", cause: "Un solo candado para dos personas.", action: "Un candado por persona y verificación de energía cero antes de partir." },
  ],
  vehicle_event: [
    { narrative: "La camioneta de supervisión se deslizó en una curva con barro y quedó apoyada en la berma, sin lesionados.", measures: "Rescate con el tractor de la faena y tránsito controlado por radio.", cause: "Velocidad alta para el estado del camino.", action: "Velocidad máxima de 30 km/h con lluvia y aviso por radio en las curvas cerradas." },
    { narrative: "Al retroceder en el patio, un camión rozó la baranda del estanque de agua.", measures: "Se cerró el paso y se enderezó la baranda el mismo día.", cause: "Retroceso sin guía ni cámara operativa.", action: "Retroceder siempre con guía y reparar las cámaras fuera de servicio." },
    { narrative: "Un minibús de personal golpeó un tronco al esquivar un animal en el camino forestal.", measures: "Traslado del personal en otro vehículo y revisión del tren delantero.", cause: "Poca distancia de frenado en un tramo con cruce de animales.", action: "Señalizar el tramo y bajar la velocidad entre el atardecer y el amanecer." },
    { narrative: "El camión aljibe salió del camino marcado, quedó atascado y dañó la barra de dirección.", measures: "Equipo detenido y retirado con grúa hacia el taller.", cause: "Desvío por un camino no autorizado para camiones.", action: "Marcar los caminos autorizados y revisarlos en la charla de inicio." },
  ],
  material_damage: [
    { narrative: "Una rama rompió el vidrio lateral de la cabina de una cosechadora durante el volteo.", measures: "Equipo detenido y vidrio reemplazado antes de volver a operar.", cause: "Rejilla lateral retirada en la última mantención.", action: "Verificar las protecciones de cabina al recibir un equipo del taller." },
    { narrative: "El portón del taller se salió del riel y abolló un compresor.", measures: "Portón asegurado y acceso por la puerta lateral.", cause: "Riel sin tope en el extremo.", action: "Instalar topes en los portones y revisarlos cada seis meses." },
    { narrative: "Se cortó la manguera hidráulica de una excavadora al enganchar una raíz.", measures: "Equipo detenido, manguera cambiada y aceite recogido con material absorbente.", cause: "Manguera sin su protección espiral.", action: "Reponer las protecciones espirales y sumarlas a la pauta de mantención." },
    { narrative: "Una sobretensión quemó el cargador de baterías del contenedor de oficinas.", measures: "Corte de energía y revisión del tablero por un electricista autorizado.", cause: "Tablero sin protección contra sobretensión.", action: "Instalar la protección en los tableros de los contenedores." },
  ],
  environmental_spill: [
    { narrative: "Se soltó la manguera de la bomba de traspaso y unos 15 litros de petróleo llegaron al suelo.", measures: "Contención con material absorbente y retiro de la tierra como residuo peligroso.", cause: "Abrazadera de la manguera gastada.", action: "Cambiar las abrazaderas cada seis meses y tener un kit de derrames en cada punto de carga." },
    { narrative: "Un tambor de aceite usado se volcó durante el traslado y dejó cerca de 10 litros en el patio.", measures: "Limpieza inmediata y traslado de los demás tambores con carro.", cause: "Traslado a mano de tambores llenos.", action: "Mover los tambores sólo con carro y sobre la bandeja de contención." },
    { narrative: "En la ronda de la mañana se detectó una filtración en el estanque de un generador: menos de 5 litros.", measures: "Generador detenido, bandeja vaciada y sello reemplazado.", cause: "Sello del estanque vencido.", action: "Incluir el cambio de sellos en la pauta anual de los generadores." },
  ],
}
/** Tipos de evento que la muestra no usa hoy. */
const OTHER_STORY = INCIDENT_STORIES.dangerous_incident!

interface Measure { finding: string; action: string; cause: string }

const CAPA_TEXTS: Record<string, Measure[]> = {
  cphs: [
    { finding: "El comité observó que las duchas de emergencia no tienen señalización.", action: "Instalar la señalización y mostrar su ubicación en la charla de inicio.", cause: "Se instalaron sin incluirlas en el plano de seguridad." },
    { finding: "Los casilleros del cambio de ropa no alcanzan para el segundo turno.", action: "Comprar doce casilleros y reasignar los que están sin uso.", cause: "La dotación creció sin revisar la capacidad." },
    { finding: "Falta un paso peatonal separado entre el comedor y el patio de equipos.", action: "Demarcar el paso peatonal e instalar barreras en el cruce.", cause: "El patio se amplió sobre la ruta que usaban las personas." },
  ],
  inspection: [
    { finding: "Extintor de la bodega con la carga vencida y sin señalización.", action: "Recargar el extintor, instalar la señal y sumarlo a la ronda mensual.", cause: "La bodega no estaba en la lista de revisión." },
    { finding: "Escala portátil con un peldaño suelto en el taller.", action: "Dar de baja la escala y reponerla por una de fibra.", cause: "Las escalas no tenían revisión periódica." },
    { finding: "Tablero eléctrico abierto y con cables a la vista.", action: "Cerrar el tablero, ordenar el cableado y rotular los circuitos.", cause: "Una ampliación quedó sin terminar." },
    { finding: "Residuos peligrosos acopiados fuera del área techada.", action: "Trasladar los residuos y ampliar la bodega de acopio.", cause: "El retiro se atrasó y la bodega se llenó." },
    { finding: "Botiquín de la camioneta con insumos vencidos.", action: "Reponer los insumos y revisar los botiquines cada tres meses.", cause: "Nadie tenía a cargo la revisión." },
  ],
  manual: [
    { finding: "En el recorrido de la semana se vio a dos personas sin protección auditiva junto al generador.", action: "Señalizar el área de ruido y dejar un dispensador de tapones en el acceso.", cause: "El generador se movió y la señal quedó en el lugar anterior." },
    { finding: "El camino de acceso no tiene berma en un tramo de 80 metros.", action: "Construir la berma y poner tachas reflectantes.", cause: "La lluvia desarmó la berma y no se repuso." },
    { finding: "Los conductores nuevos no conocen los puntos de encuentro.", action: "Incluir los puntos de encuentro en la inducción y entregar el plano.", cause: "La inducción usaba un plano antiguo." },
    { finding: "La campana de extracción de la cocina no funciona.", action: "Reparar el motor y programar la limpieza de los filtros.", cause: "Filtros saturados por falta de limpieza." },
    { finding: "Se guardan herramientas de corte sin funda en el carro de terreno.", action: "Comprar fundas y ordenar el carro con siluetas.", cause: "El carro no tiene un lugar definido para cada herramienta." },
  ],
  pdtp: [
    { finding: "La charla mensual del programa se hizo sin registro de asistencia.", action: "Usar la lista de la plataforma y revisar el registro al cierre de la semana.", cause: "Se usó una hoja suelta que se perdió." },
    { finding: "La difusión del plan no llegó al turno de noche.", action: "Repetir la difusión en el turno de noche y dejar constancia.", cause: "La actividad se programó sólo de día." },
    { finding: "La revisión de elementos de protección quedó incompleta en la cuadrilla de apoyo.", action: "Completar la revisión y reponer los elementos gastados.", cause: "La cuadrilla estaba en otro frente ese día." },
  ],
}

/** Textos sueltos: en cada fila que todavía diga «demostración» entra uno, en orden. */
const TEXTS: [table: string, column: string, values: string[]][] = [
  ["prevention_inspection_findings", "description", [
    "Extintor con la carga vencida en el acceso al taller.", "Pasillo de evacuación obstruido con cajas.",
    "Guarda de la correa del compresor suelta.", "Falta la rotulación de un envase con solvente.",
    "Baranda de la plataforma con un tramo desprendido.", "Extensión eléctrica con el enchufe quebrado.",
    "Kit de derrames sin material absorbente.", "Eslinga con cortes en un ojo.",
    "Iluminación insuficiente en el patio de acopio.", "Botiquín con insumos vencidos.",
    "Escala portátil sin zapatas antideslizantes.", "Sin registro de la revisión diaria del equipo.",
  ]],
  ["prevention_work_permits", "task_description", [
    "Cambio de luminarias en el techo del taller.", "Soldadura del soporte del estanque de agua.", "Limpieza interior del estanque de petróleo.",
    "Reparación del tablero del generador con bloqueo de energía.", "Montaje del motor de una cosechadora con pluma.",
    "Reparación de canaletas de la bodega.", "Corte y soldadura de la reja perimetral.",
  ]],
  ["feedback_reports", "titulo", [
    "Agregar la faena al Excel de entregas", "¿Cómo cambio la talla de una persona?", "Buscar equipos por patente",
    "Ordenar las solicitudes por fecha de entrega", "La foto de la guía no se ve en el teléfono", "Recordar la última faena elegida",
    "¿Dónde veo mis solicitudes rechazadas?", "¿Quién aprueba una compra urgente?",
  ]],
  ["feedback_reports", "descripcion", [
    "Lo pide el administrador de contrato: hoy tiene que cruzarlo a mano con otra planilla.",
    "Una persona cambió de talla de zapato y la ficha sigue mostrando la anterior.",
    "En terreno se conoce la patente, no el código interno.",
    "Con más de veinte solicitudes cuesta saber cuál vence primero.",
    "Al abrir la recepción desde el teléfono aparece el recuadro vacío. En el computador se ve bien.",
    "Entro varias veces al día y siempre parto eligiendo la misma faena.",
    "Me avisaron por correo, pero no encuentro la lista.",
    "Necesito saber a quién llamar cuando el aprobador está con permiso.",
  ]],
  ["fuel_anomaly_cases", "description", [
    "Rindió menos que su historial en las últimas cargas.", "Dos cargas el mismo día con pocos kilómetros entre ellas.",
    "La lectura de esta carga no calza con la anterior.", "Consumo alto para las horas trabajadas en la semana.",
    "Rendimiento muy sobre su historial: puede faltar una carga.",
  ]],
  ["fuel_anomaly_comments", "body", [
    "Pedí la boleta a la faena para comparar los litros.", "El conductor confirma que hizo un viaje adicional a Concepción.",
    "La lectura se digitó con un número de menos. La corrijo.", "El equipo estuvo con el motor detenido en pendiente; se revisa en taller.",
    "Queda en seguimiento hasta la próxima carga.",
  ]],
  ["purchase_request_items", "product_name_free", [
    "Filtro de aceite de motor", "Correa del ventilador", "Sello hidráulico de 80 mm", "Rodamiento de rueda delantera",
    "Manguera hidráulica de 3/4 con terminales", "Batería de 12 V y 150 Ah", "Filtro de petróleo separador de agua",
    "Pastillas de freno delanteras", "Foco de trabajo LED", "Pernos de zapata, juego de 40",
  ]],
  ["purchase_request_items", "notes", [
    "Repuesto original o equivalente.", "Confirmar la medida con el mecánico antes de comprar.", "Se necesita para la mantención de esta semana.",
  ]],
  ["pdtp_obligations", "manual_reason", [
    "Acordada en la reunión de coordinación de la faena.", "Pedida por el mandante en la última visita.",
    "Compromiso del comité paritario.", "Queda pendiente del mes anterior.",
  ]],
]

export async function seedRelatos(context: SeedContext): Promise<SeedResult> {
  const domain = "pantallas-relatos"
  if (!context.apply) return { domain, inserted: 0, skipped: 0, notes: ["dry-run: sin escritura."] }
  const stories = await completeIncidents(context)
  await renameMeasures(context, stories.byIncident)
  let renamed = 0
  for (const [table, column, values] of TEXTS) {
    const rows = await context.sql`select id from ${context.sql(table)} where ${context.sql(column)} ilike '%demostraci%' order by id`
    for (const [index, row] of rows.entries()) {
      await context.sql`update ${context.sql(table)} set ${context.sql(column)} = ${values[index % values.length]!} where id = ${row.id}`
    }
    renamed += rows.length
  }
  const notes = [`${stories.completed} incidentes completados y ${renamed} textos de relleno reemplazados.`]
  return { domain, inserted: stories.inserted, skipped: 0, notes }
}

/* ── Incidentes ────────────────────────────────────────────────────────── */

async function completeIncidents(context: SeedContext) {
  const incidents = schema.preventionIncidents
  // La primera versión cerraba el informe a las 40 horas, después de su propia difusión (hora 20).
  await context.sql`update prevention_incident_investigations set completed_at = started_at + interval '16 hours', definitive_report_sent_at = started_at + interval '18 hours'
    where id like 'dev-rel-%' and completed_at > started_at + interval '16 hours'`
  const pending = await context.db.select().from(incidents).where(ilike(incidents.initialNarrative, "%demostraci%")).orderBy(asc(incidents.createdAt), asc(incidents.id))
  const byIncident = new Map<string, Story>()
  if (pending.length === 0) return { completed: 0, inserted: 0, byIncident }
  // Un incidente no se cierra con una acción correctiva todavía abierta.
  const open = new Set((await context.sql<{ id: string }[]>`
    select distinct source_id as id from prevention_capa_actions
    where source_type = 'incident' and status not in ('verified', 'closed', 'cancelled')`).map((row) => row.id))
  const seen = new Map<string, number>()
  let inserted = 0
  for (const incident of pending) {
    const options = INCIDENT_STORIES[incident.eventType] ?? OTHER_STORY
    const turn = seen.get(incident.eventType) ?? 0
    seen.set(incident.eventType, turn + 1)
    const story = options[turn % options.length]!
    byIncident.set(incident.id, story)
    const injured = incident.eventType === "work_accident" ? await nameInjured(context, incident) : null
    inserted += await addFile(context, incident, story, injured !== null)
    await updateIncident(context, incident, story, injured, open.has(incident.id))
  }
  return { completed: pending.length, inserted, byIncident }
}

const after = (incident: Incident, hours: number) => iso(new Date(new Date(incident.createdAt).getTime() + hours * 3_600_000))

/** Las personas venían como «Trabajador 1»: pasan a ser alguien de la dotación de la faena. */
async function nameInjured(context: SeedContext, incident: Incident): Promise<{ lostDays: number }> {
  const people = schema.preventionIncidentPeople
  const crew = await context.db.select().from(schema.workers).where(eq(schema.workers.worksiteId, incident.worksiteId)).orderBy(asc(schema.workers.id))
  const rows = await context.db.select().from(people).where(eq(people.incidentId, incident.id)).orderBy(asc(people.id))
  for (const [index, row] of rows.entries()) {
    const worker = crew[(index * 3 + 2) % Math.max(crew.length, 1)]
    if (row.workerId || !worker) continue
    await context.db.update(people).set({ workerId: worker.id, displayLabel: `${worker.firstName} ${worker.lastName}`, positionSnapshot: worker.position })
      .where(eq(people.id, row.id))
  }
  return { lostDays: Math.max(0, ...rows.map((row) => row.absenceDays)) }
}

/** Investigación, declaración, difusiones, DIAT e historial: cada paso dentro del plazo que le da el programa anual. */
async function addFile(context: SeedContext, incident: Incident, story: Story, withDiat: boolean): Promise<number> {
  const { db } = context
  const id = incident.id
  const prev = context.actor("dev-prev")
  const faena = context.actor("dev-prev-faena")
  const crew = await db.select({ firstName: schema.workers.firstName, lastName: schema.workers.lastName, position: schema.workers.position })
    .from(schema.workers).where(eq(schema.workers.worksiteId, incident.worksiteId)).orderBy(asc(schema.workers.id))
  const witness = crew[Number.parseInt(shortHash(id).slice(0, 4), 16) % Math.max(crew.length, 1)]
  const event = (key: string, changeType: string, hours: number, reason: string, from: string | null = null, to: string | null = null, actor = prev) => ({
    id: `dev-rel-${id}-${key}`, incidentId: id, changeType, fromStatus: from, toStatus: to, reason, actorUserId: actor, createdAt: after(incident, hours),
  })

  const done = await Promise.all([
    db.insert(schema.preventionIncidentInvestigations).values({
      id: `dev-rel-${id}-inv`, incidentId: id, status: "completed", methodology: "Árbol de causas",
      team: [{ userId: prev, role: "Responsable de la investigación" }, { userId: faena, role: "Prevencionista de faena" }],
      evidenceSummary: "Fotografías del lugar y declaración de quien vio el evento.",
      immediateCauses: [story.cause], basicCauses: ["El chequeo previo no consideraba esta condición"], organizationalCauses: [], failedControls: ["Revisión del lugar antes de partir"],
      conclusions: `${story.cause} ${story.action}`, miperUpdateRequired: false, trainingRequired: false,
      preliminaryReportText: `${story.narrative} ${story.measures}`, preliminaryReportAt: after(incident, 2),
      definitiveReportSentAt: after(incident, 19), startedByUserId: prev, startedAt: after(incident, 1),
      completedByUserId: prev, completedAt: after(incident, 17), updatedAt: after(incident, 19),
    }).onConflictDoNothing().returning({ id: schema.preventionIncidentInvestigations.id }),
    db.insert(schema.preventionIncidentStatements).values({
      id: `dev-rel-${id}-st`, incidentId: id, kind: "witness", deponentName: witness ? `${witness.firstName} ${witness.lastName}` : "Compañero de turno",
      deponentRole: witness?.position ?? "Ayudante", statementText: "Estaba cerca, avisé por radio al supervisor y esperamos a prevención en el lugar.",
      signedAt: after(incident, 5), createdByUserId: prev, createdAt: after(incident, 5),
    }).onConflictDoNothing().returning({ id: schema.preventionIncidentStatements.id }),
    db.insert(schema.preventionIncidentDiffusion).values({
      id: `dev-rel-${id}-diff`, incidentId: id, onePageSummary: story.narrative, rootCauseText: story.cause, actionPlanSummary: story.action,
      learning: "Revisar el lugar y el equipo antes de partir, y detener la tarea si algo cambia.", diffusedAt: after(incident, 20),
      evidenceRef: `dev/incidentes/difusion-${id}.pdf`, createdByUserId: prev,
    }).onConflictDoNothing().returning({ id: schema.preventionIncidentDiffusion.id }),
    db.insert(schema.preventionIncidentShiftDiffusions).values((["shift", "corrective_measures"] as const).map((kind) => ({
      id: `dev-rel-${id}-${kind}`, incidentId: id, kind, status: "confirmed",
      summary: kind === "shift" ? "Difusión del evento en la charla de ambos turnos." : "Medidas correctivas explicadas a la cuadrilla.",
      markedByUserId: faena, markedAt: after(incident, kind === "shift" ? 4 : 44),
      confirmedByUserId: prev, confirmedAt: after(incident, kind === "shift" ? 6 : 46),
    }))).onConflictDoNothing().returning({ id: schema.preventionIncidentShiftDiffusions.id }),
    db.insert(schema.preventionIncidentHistory).values([
      event("h1", "reported", 0, "Reporte inicial desde la faena", null, "reported", incident.reportedByUserId),
      event("h2", "immediate_measures", 0.5, story.measures),
      event("h3", "triage", 1, "Clasificación de severidad real y potencial", "reported", "triage"),
      event("h4", "investigation", 1.5, "Se abrió la investigación con árbol de causas", "triage", "under_investigation"),
    ]).onConflictDoNothing().returning({ id: schema.preventionIncidentHistory.id }),
    withDiat ? db.insert(schema.preventionIncidentNotifications).values({
      id: `dev-rel-${id}-diat`, incidentId: id, notificationType: "diat", status: "sent", deadlineAt: after(incident, 24), responsibleUserId: prev,
      sentAt: after(incident, 5), channel: "portal", evidenceReference: `dev/incidentes/diat-${id}.pdf`, createdAt: after(incident, 0), updatedAt: after(incident, 5),
    }).onConflictDoNothing().returning({ id: schema.preventionIncidentNotifications.id }) : [],
  ])
  return done.reduce((sum, rows) => sum + rows.length, 0)
}

/** Va al final: el texto nuevo es la marca de que el expediente quedó completo. */
async function updateIncident(context: SeedContext, incident: Incident, story: Story, injured: { lostDays: number } | null, hasOpenAction: boolean) {
  const incidents = schema.preventionIncidents
  const prev = context.actor("dev-prev")
  const closed = incident.status === "closed" || !hasOpenAction
  const closedAt = incident.closedAt ?? after(incident, 6 * 24)
  await context.db.update(incidents).set({
    initialNarrative: story.narrative, immediateMeasures: story.measures, triagedAt: after(incident, 1), triagedByUserId: prev,
    ...(injured ? { actualSeverity: injured.lostDays > 0 ? "lost_time" : "medical_treatment" } : {}),
    ...(closed
      ? { status: "closed", closedAt, closedByUserId: incident.closedByUserId ?? prev, closureReason: "Medidas implementadas y verificadas en terreno.", updatedAt: closedAt }
      : { status: "pending_verification" }),
  }).where(eq(incidents.id, incident.id))
  if (closed) {
    await context.db.insert(schema.preventionIncidentHistory).values({
      id: `dev-rel-${incident.id}-h5`, incidentId: incident.id, changeType: "closure", fromStatus: "pending_verification", toStatus: "closed",
      reason: "Cierre del caso", actorUserId: prev, createdAt: closedAt,
    }).onConflictDoNothing()
  }
}

/* ── Acciones correctivas ──────────────────────────────────────────────── */

async function renameMeasures(context: SeedContext, byIncident: Map<string, Story>) {
  const capa = schema.preventionCapaActions
  const rows = await context.db.select({ id: capa.id, sourceType: capa.sourceType, sourceId: capa.sourceId, rootCause: capa.rootCause })
    .from(capa).where(ilike(capa.finding, "%demostraci%")).orderBy(asc(capa.id))
  const missing = rows.flatMap((row) => row.sourceType === "incident" && !byIncident.has(row.sourceId) ? [row.sourceId] : [])
  const narratives = new Map(missing.length === 0 ? [] : (await context.db.select({ id: schema.preventionIncidents.id, text: schema.preventionIncidents.initialNarrative })
    .from(schema.preventionIncidents).where(inArray(schema.preventionIncidents.id, missing))).map((row) => [row.id, row.text] as const))
  const stories = Object.values(INCIDENT_STORIES).flat()
  const seen = new Map<string, number>()
  for (const row of rows) {
    const story = byIncident.get(row.sourceId) ?? stories.find((item) => item.narrative === narratives.get(row.sourceId))
    const turn = seen.get(row.sourceType) ?? 0
    seen.set(row.sourceType, turn + 1)
    const options = CAPA_TEXTS[row.sourceType] ?? CAPA_TEXTS.manual!
    const text = row.sourceType === "incident" && story ? { finding: story.narrative, action: story.action, cause: story.cause } : options[turn % options.length]!
    await context.db.update(capa).set({ finding: text.finding, actionDescription: text.action, rootCause: row.rootCause ?? text.cause }).where(eq(capa.id, row.id))
  }
}
