export const PERMIT_STATUS_LABELS: Record<string, string> = {
  draft: "Borrador",
  pending_approval: "Pendiente de aprobación",
  approved: "Aprobado",
  active: "Vigente en terreno",
  suspended: "Suspendido",
  closed: "Cerrado",
  rejected: "Rechazado",
  cancelled: "Cancelado",
}

export const PERMIT_CREW_ROLE_LABELS: Record<string, string> = {
  executor: "Ejecutante",
  supervisor: "Supervisor",
  standby: "Vigía / apoyo",
  observer: "Observador",
}

export const ENERGY_SOURCE_LABELS: Record<string, string> = {
  electrical: "Eléctrica",
  mechanical: "Mecánica",
  hydraulic: "Hidráulica",
  pneumatic: "Neumática",
  thermal: "Térmica",
  chemical: "Química",
  gravitational: "Gravitacional",
  other: "Otra",
}

export const RESIDUAL_RISK_LABELS: Record<string, string> = {
  low: "Bajo",
  medium: "Medio",
  high: "Alto",
  critical: "Crítico",
}

export function permitStatusBadgeVariant(status: string): "default" | "info" | "success" | "warning" | "danger" | "outline" {
  if (status === "active") return "success"
  if (status === "approved") return "info"
  if (status === "suspended") return "warning"
  if (status === "rejected" || status === "cancelled") return "danger"
  if (status === "closed") return "outline"
  return "default"
}

/**
 * Estado a mostrar. Un permiso aprobado cuya ventana planificada ya pasó sigue
 * `approved` en la base —cancelarlo solo exigiría un actor de sistema que el
 * CHECK de cancelación no admite— pero ya no se puede activar
 * (`window_expired`, mismo corte que este). Rotularlo «Aprobado» hacía creer
 * que seguía disponible.
 */
export function permitStatusMeta(
  permit: { status: string; plannedEndAt: string },
  now: string = new Date().toISOString(),
): { label: string; variant: ReturnType<typeof permitStatusBadgeVariant> } {
  if (permit.status === "approved" && Date.parse(permit.plannedEndAt) <= Date.parse(now)) {
    return { label: "Vencido sin activar", variant: "warning" }
  }
  return { label: PERMIT_STATUS_LABELS[permit.status] ?? permit.status, variant: permitStatusBadgeVariant(permit.status) }
}

export const PERMIT_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["pending_approval", "cancelled"],
  pending_approval: ["approved", "rejected", "cancelled"],
  approved: ["active", "cancelled"],
  active: ["suspended", "closed"],
  suspended: ["active", "closed", "cancelled"],
  closed: [],
  rejected: [],
  cancelled: [],
}

/**
 * D21: el motivo escrito se exige donde lo pide un control —rechazar, detener, cancelar y
 * cerrar con novedades— y se abarata donde el paso es positivo: sin motivo, queda el texto
 * por defecto en la bitácora. «Con novedades» = el permiso pasó por una suspensión (manual
 * o automática) o tiene una medición fuera de rango.
 */
export const DEFAULT_TRANSITION_REASON: Record<string, string> = {
  pending_approval: "Enviado a aprobación",
  approved: "Aprobado",
  active: "Habilitado",
  closed: "Cerrado sin novedades",
}

export function permitTransitionReasonRule(args: {
  fromStatus: string
  toStatus: string
  closeNeedsSummary?: boolean
}): { required: boolean; defaultReason: string | null } {
  const { fromStatus, toStatus, closeNeedsSummary = false } = args
  if (toStatus === "closed" && closeNeedsSummary) return { required: true, defaultReason: null }
  if (toStatus === "rejected" || toStatus === "suspended" || toStatus === "cancelled") return { required: true, defaultReason: null }
  if (toStatus === "active" && fromStatus === "suspended") return { required: false, defaultReason: "Reanudado" }
  return { required: false, defaultReason: DEFAULT_TRANSITION_REASON[toStatus] ?? null }
}

/**
 * F83 (D8): quien reanuda un permiso detenido es quien tiene `permits:activate` (Prevención). El diálogo de «Detener
 * trabajo» decía «Se reactiva desde este mismo panel» incluso a quien no ve el botón de habilitar: dice la verdad según
 * el permiso de quien lo mira.
 */
export function stopWorkDescription(canActivate: boolean): string {
  return canActivate
    ? "Detiene el trabajo en el acto. Lo reanudas tú desde este mismo panel."
    : "Detiene el trabajo en el acto. Lo reanuda Prevención, a quien se avisa ahora."
}

/**
 * F82: motivos frecuentes de una extensión, de un toque. «Extender» sigue pidiendo motivo (la base exige 10 o más caracteres,
 * `prevention_work_permit_extension_valid`): son atajos que rellenan el texto y se pueden editar, no un valor por defecto que
 * lo vacíe. Cada texto cumple el mínimo por sí solo.
 */
export const PERMIT_EXTENSION_REASON_PRESETS: ReadonlyArray<{ label: string; text: string }> = [
  { label: "Falta terminar la tarea", text: "Condiciones del trabajo sin cambios; falta terminar la tarea." },
  { label: "Retraso por clima", text: "Retraso por clima." },
  { label: "Espera de material o equipo", text: "Retraso por espera de material o equipo." },
]

/**
 * Qué texto queda al tocar un motivo frecuente: reemplaza lo que haya si está vacío o es otro motivo frecuente (cambiar de
 * opinión es un toque) y, si la persona ya escribió algo suyo, lo conserva y suma el motivo a continuación.
 */
export function applyExtensionReasonPreset(current: string, presetText: string): string {
  const trimmed = current.trim()
  if (trimmed === "" || PERMIT_EXTENSION_REASON_PRESETS.some((preset) => preset.text === trimmed)) return presetText
  return trimmed.includes(presetText) ? current : `${trimmed} ${presetText}`
}

/**
 * F82: lo que dice el diálogo de «Cerrar permiso». La advertencia de los aislamientos sin retirar sólo va si los hay;
 * antes se repetía en todo cierre, también en permisos que nunca tuvieron aislamientos.
 */
export function closeWorkDescription(hasOpenIsolations: boolean): string {
  return hasOpenIsolations
    ? "No se puede cerrar con aislamientos aplicados sin retirar."
    : "Cierra el permiso: el trabajo termina y el cierre queda registrado en el historial."
}

/** F83: la nota que ve, en un permiso detenido, quien no puede reanudarlo (no queda solo con un «Cancelar»). */
export const SUSPENDED_RESUMED_BY_PREVENTION = "Detenido. Lo reanuda Prevención."

/** PT-4: lo que falta para poder crear el permiso, en palabras de quien lo pide. */
export function permitCreateMissing(args: {
  typeId: string
  worksiteId: string
  supervisorUserId: string
  riskRequired: boolean
  riskCount: number
}): string[] {
  const missing: string[] = []
  if (!args.typeId) missing.push("tipo de permiso")
  if (!args.worksiteId) missing.push("faena")
  if (!args.supervisorUserId) missing.push("supervisor")
  if (args.riskRequired && args.riskCount === 0) missing.push("peligro de la MIPER vigente")
  return missing
}

/** PT-6 (D23): lo que quien verifica en lote declara; se muestra en la casilla y se guarda tal cual en la bitácora. */
export const PERMIT_CONTROLS_BATCH_DECLARATION = "Verifiqué en terreno estos controles"

/**
 * PT-6 (D23): lo que falta para enviar la verificación en lote, en palabras de quien verifica. Sin la declaración o con
 * una excepción sin motivo no se envía; el botón dice cuál de las dos es.
 */
export function permitControlsBatchMissing(args: {
  declared: boolean
  /** Motivos de las excepciones marcadas, en el orden de la lista (vacío = sin motivo aún). */
  exceptionReasons: readonly string[]
}): string[] {
  const missing: string[] = []
  const withoutReason = args.exceptionReasons.filter((reason) => reason.trim().length < 3).length
  if (withoutReason > 0) {
    missing.push(withoutReason === 1 ? "el motivo de la excepción" : `el motivo de ${withoutReason} excepciones`)
  }
  if (!args.declared) missing.push("la declaración de que los verificaste en terreno")
  return missing
}

/**
 * PREV-M06 (D27): ¿se puede acusar el AST de un permiso en este estado?
 *
 * La ventana sale de la tabla de transiciones —un estado es terminal cuando ya
 * no tiene salida— y no de una lista copiada en cada llamador, que es como una
 * lista se desincroniza. Abierta en borrador, pendiente, aprobado, vigente y
 * suspendido; cerrada en cerrado, rechazado y cancelado. Sin TTL: el enlace no
 * caduca por tiempo, caduca cuando el permiso termina.
 */
export function permitCrewAckWindow(status: string): { open: true; reason: null } | { open: false; reason: string } {
  const next = PERMIT_TRANSITIONS[status]
  if (next && next.length > 0) return { open: true, reason: null }
  const label = PERMIT_STATUS_LABELS[status]
  return {
    open: false,
    reason: label
      ? `El permiso está ${label.toLowerCase()}: ya no admite acuse del AST.`
      : "El permiso está en un estado que ya no admite acuse del AST.",
  }
}

export interface PermitBlocker {
  kind:
    | "control_pending"
    | "isolation_missing"
    | "isolation_not_verified"
    | "measurement_missing"
    | "measurement_invalid"
    | "measurement_stale"
    | "measurement_out_of_range"
    | "measurement_uncalibrated"
    | "jsa_missing"
    | "crew_empty"
    /** PER-001: integrante de la cuadrilla que no ha acusado el AST. */
    | "crew_ack_missing"
    | "window_expired"
    /** Tanda 3: plan de izaje faltante o incompleto en un permiso de izaje. */
    | "lifting_plan_incomplete"
    /** Tanda 3: el operador del plan de izaje no tiene licencia de conducir vigente [MANDANTE]. */
    | "lifting_operator_license"
  detail: string
}

export interface PermitTypeSpec {
  requiresIsolation: boolean
  requiresMeasurement: boolean
  requiresJsa: boolean
  /**
   * PER-001: ¿este tipo exige que cada integrante de la cuadrilla haya acusado
   * el AST antes de activar? Configurable por tipo; ver `permits.ts` del schema.
   */
  requiresCrewAcknowledgement: boolean
  measurementValidityMinutes: number | null
  /** `null` = este tipo no exige calibración vigente del instrumento (opt-in). */
  measurementCalibrationValidityDays: number | null
  maxDurationHours: number
}

export interface PermitControlRow {
  id: string
  description: string
  isMandatory: boolean
  verified: boolean
  notApplicableReason: string | null
}

export interface PermitIsolationRow {
  id: string
  equipmentTag: string
  appliedAt: string | null
  verifiedZeroEnergy: boolean
  removedAt: string | null
}

export interface PermitMeasurementRow {
  parameter: string
  withinRange: boolean
  takenAt: string
  calibrationDate: string | null
}

export interface PermitCrewRow {
  id: string
  workerId: string
  label: string
  /**
   * PER-001: momento del acuse del AST (`null` = no ha acusado). Se pide
   * explícito y no opcional para que ningún llamador pueda omitirlo y obtener
   * por silencio un permiso habilitado sin acuses, que es justo el defecto.
   */
  acknowledgedAt: string | null
}

/**
 * Decide si un permiso puede pasar a `active`. Devuelve TODOS los bloqueadores
 * y no sólo el primero: en terreno interesa saber la lista completa de lo que
 * falta, no descubrirla de a uno.
 *
 * Hasta el 2026-09-19 recibía además la habilitación de cada integrante ya
 * resuelta contra el módulo de competencias. Ese módulo se retiró y el
 * bloqueador `crew_competency` con él: lo que queda son los controles que el
 * propio permiso declara.
 */
export function assessPermitActivation(args: {
  type: PermitTypeSpec
  controls: PermitControlRow[]
  isolations: PermitIsolationRow[]
  measurements: PermitMeasurementRow[]
  jsaStepCount: number
  crew: PermitCrewRow[]
  plannedEndAt: string
  now: string
  /**
   * Tanda 3: lo que falta del plan de izaje (`getLiftingPlanGaps`), sólo en un
   * permiso de categoría `izaje`. Cada brecha bloquea la habilitación.
   */
  liftingGaps?: readonly string[]
  /** Tanda 3: bloqueos de competencia de la cuadrilla (`assessCrewCompetence`). */
  competenceBlockers?: readonly PermitBlocker[]
}): { allowed: boolean; blockers: PermitBlocker[] } {
  const blockers: PermitBlocker[] = []

  for (const control of args.controls) {
    // Un control obligatorio se cumple verificándolo o declarando por qué no
    // aplica; no basta con dejarlo en blanco.
    if (control.isMandatory && !control.verified && !control.notApplicableReason) {
      blockers.push({ kind: "control_pending", detail: control.description })
    }
  }

  if (args.type.requiresIsolation) {
    const live = args.isolations.filter((item) => !item.removedAt)
    if (live.length === 0) {
      blockers.push({ kind: "isolation_missing", detail: "El tipo de permiso exige aislamiento de energías y no hay ninguno registrado." })
    }
    for (const isolation of live) {
      if (!isolation.appliedAt) {
        blockers.push({ kind: "isolation_missing", detail: `Aislamiento sin aplicar en ${isolation.equipmentTag}.` })
      } else if (!isolation.verifiedZeroEnergy) {
        blockers.push({ kind: "isolation_not_verified", detail: `Falta verificar energía cero en ${isolation.equipmentTag}.` })
      }
    }
  }

  if (args.type.requiresMeasurement) {
    if (args.measurements.length === 0) {
      blockers.push({ kind: "measurement_missing", detail: "El tipo de permiso exige mediciones y no hay ninguna registrada." })
    } else {
      // Sólo cuenta la medición más reciente de cada parámetro: una lectura
      // antigua fuera de rango no invalida una nueva dentro de rango, y una
      // lectura vieja no habilita aunque esté dentro de rango.
      const latestByParameter = new Map<string, PermitMeasurementRow>()
      for (const measurement of args.measurements) {
        const current = latestByParameter.get(measurement.parameter)
        if (!current || measurement.takenAt > current.takenAt) latestByParameter.set(measurement.parameter, measurement)
      }
      const validity = args.type.measurementValidityMinutes ?? 0
      for (const measurement of latestByParameter.values()) {
        if (!measurement.withinRange) {
          blockers.push({ kind: "measurement_out_of_range", detail: `${measurement.parameter} fuera del rango aceptable.` })
          continue
        }
        const ageMinutes = (Date.parse(args.now) - Date.parse(measurement.takenAt)) / 60_000
        // Una hora futura ya la rechaza la validación de entrada; esto atrapa
        // las filas mal grabadas antes de esa guardia, que de otro modo nunca
        // vencerían y habilitarían el permiso para siempre.
        if (ageMinutes < 0) {
          blockers.push({ kind: "measurement_invalid", detail: `La medición de ${measurement.parameter} tiene hora futura y no es válida.` })
          continue
        }
        if (validity > 0 && ageMinutes > validity) {
          blockers.push({ kind: "measurement_stale", detail: `La medición de ${measurement.parameter} venció (${Math.floor(ageMinutes)} min, máximo ${validity}).` })
        }
        // Vigencia de calibración del instrumento: opt-in por tipo de permiso.
        // Una fecha de calibración futura ya la rechaza la validación de entrada.
        const calDays = args.type.measurementCalibrationValidityDays
        if (calDays !== null && calDays > 0) {
          if (!measurement.calibrationDate) {
            blockers.push({ kind: "measurement_uncalibrated", detail: `La medición de ${measurement.parameter} no declara fecha de calibración del equipo.` })
            continue
          }
          const calAgeDays = (Date.parse(args.now) - Date.parse(`${measurement.calibrationDate}T00:00:00.000Z`)) / 86_400_000
          if (calAgeDays > calDays) {
            blockers.push({ kind: "measurement_uncalibrated", detail: `La calibración del equipo de ${measurement.parameter} venció (${Math.floor(calAgeDays)} días, máximo ${calDays}).` })
          }
        }
      }
    }
  }

  if (args.type.requiresJsa && args.jsaStepCount === 0) {
    blockers.push({ kind: "jsa_missing", detail: "El tipo de permiso exige un AST/JSA con al menos un paso." })
  }

  if (args.crew.length === 0) {
    blockers.push({ kind: "crew_empty", detail: "El permiso no tiene cuadrilla asignada." })
  }
  /*
   * PER-001 (auditoría 2026-09-14): la lista de bloqueadores no incluía el
   * acuse del AST. El acuse existía —sólo el propio integrante, de un solo uso,
   * sellado con SHA-256— pero era opcional: el permiso pasaba a `active` con
   * cero acuses, de modo que el registro de que la cuadrilla fue informada de
   * los riesgos no condicionaba la autorización, a diferencia de los otros doce
   * controles. Ahora bloquea, y el tipo de permiso decide si lo exige.
   *
   * DECISIÓN DE PRODUCTO PENDIENTE: el valor por defecto para los tipos nuevos
   * es «exigir» (columna `requires_crew_acknowledgement DEFAULT true`) y los
   * tipos ya existentes heredaron su `requiresJsa`. Que ese default sea el
   * correcto para toda faena, y si debe existir además una vía de excepción
   * motivada del supervisor, no lo declara la plataforma en ninguna parte.
   */
  if (args.type.requiresCrewAcknowledgement) {
    for (const member of args.crew) {
      if (member.acknowledgedAt) continue
      blockers.push({ kind: "crew_ack_missing", detail: `${member.label} no ha acusado el AST del permiso.` })
    }
  }

  for (const gap of args.liftingGaps ?? []) {
    blockers.push({ kind: "lifting_plan_incomplete", detail: `Plan de izaje: ${gap}.` })
  }
  blockers.push(...(args.competenceBlockers ?? []))

  if (Date.parse(args.plannedEndAt) <= Date.parse(args.now)) {
    blockers.push({ kind: "window_expired", detail: "La ventana planificada del permiso ya venció." })
  }

  return { allowed: blockers.length === 0, blockers }
}

/**
 * Un permiso vigente cuya ventana expiró deja de habilitar trabajo aunque su
 * estado siga siendo `active`: la vigencia manda sobre el registro.
 */
export function isPermitExpired(permit: { status: string; plannedEndAt: string; extendedUntilAt: string | null }, now: string) {
  if (permit.status !== "active" && permit.status !== "approved") return false
  const effectiveEnd = permit.extendedUntilAt ?? permit.plannedEndAt
  return Date.parse(effectiveEnd) <= Date.parse(now)
}

/** Duración planificada en horas, para contrastar con el máximo del tipo. */
export function plannedDurationHours(startAt: string, endAt: string) {
  return (Date.parse(endAt) - Date.parse(startAt)) / 3_600_000
}

/* ── Categorías y tipos de Chome (Tanda 3, CTL-15) ────────────────────────── */

export const PERMIT_CATEGORIES = ["altura", "caliente", "confinado", "bloqueo", "izaje", "otro"] as const
export type PermitCategory = (typeof PERMIT_CATEGORIES)[number]

export const PERMIT_CATEGORY_LABELS: Record<PermitCategory, string> = {
  altura: "Trabajo en altura",
  caliente: "Trabajo en caliente",
  confinado: "Espacio confinado",
  bloqueo: "Bloqueo y aislación de energías",
  izaje: "Izaje",
  otro: "Otro trabajo crítico",
}

export function isPermitCategory(value: unknown): value is PermitCategory {
  return typeof value === "string" && (PERMIT_CATEGORIES as readonly string[]).includes(value)
}

/**
 * Un permiso de una categoría crítica nace amarrado a la MIPER: peligros y
 * controles coherentes con la matriz (arts. 9-10 DS 44; skill 7.7). `otro` es el
 * tipo configurable sin clase propia y no lo exige.
 */
export function permitCategoryRequiresRiskLink(category: string): boolean {
  return category !== "otro"
}

/**
 * Categorías donde el estándar de Chome pide licencia de conducir vigente en la
 * cuadrilla [MANDANTE]. Hoy sólo el izaje: el operador sin licencia bloquea.
 */
export const PERMIT_CATEGORIES_REQUIRING_LICENSE: readonly PermitCategory[] = ["izaje"]

export interface ChomePermitTypeSeed {
  code: string
  name: string
  description: string
  category: PermitCategory
  requiresIsolation: boolean
  requiresMeasurement: boolean
  requiresJsa: boolean
  requiresCrewAcknowledgement: boolean
  measurementValidityMinutes: number | null
  maxDurationHours: number
  legalBasis: string
  minimumControls: readonly string[]
}

/**
 * Tipos de permiso de Chome (skill 7.7 y sección 5). La base legal es el deber de
 * fondo —art. 184 CT y arts. 9-10 DS 44— y lo propio del estándar va rotulado
 * [BP] o [MANDANTE]: no hay formato legal del permiso y el detalle lo fija el
 * mandante. Las duraciones máximas y la vigencia de la medición son valores por
 * defecto de la plataforma, no un umbral normativo: Prevención los ajusta.
 */
export const CHOME_PERMIT_TYPES: readonly ChomePermitTypeSeed[] = [
  {
    code: "ALT",
    name: "Trabajo en altura",
    description: "Trabajo con riesgo de caída de altura: plataformas elevadoras, techos, estructuras y andamios.",
    category: "altura",
    requiresIsolation: false,
    requiresMeasurement: false,
    requiresJsa: true,
    requiresCrewAcknowledgement: true,
    measurementValidityMinutes: null,
    maxDurationHours: 8,
    legalBasis: "Art. 184 CT; arts. 9-10 DS 44. Regla Clave 1 «Sube seguro» (detención de caídas) de Arauco [MANDANTE].",
    minimumControls: [
      "Punto de anclaje definido y resistente para el sistema de detención de caídas",
      "Arnés y equipo de detención de caídas con certificación vigente, revisados antes del uso",
      "Línea de vida o sistema de protección contra caídas instalado",
      "Plan de rescate definido y personal para ejecutarlo disponible",
      "Área bajo el trabajo segregada y señalizada contra caída de objetos",
      "Condiciones del clima (viento, lluvia) aptas para trabajar en altura",
    ],
  },
  {
    code: "CAL",
    name: "Trabajo en caliente",
    description: "Soldadura, corte y otros trabajos con llama, chispa o calor que pueden iniciar un incendio.",
    category: "caliente",
    requiresIsolation: false,
    requiresMeasurement: false,
    requiresJsa: true,
    requiresCrewAcknowledgement: true,
    measurementValidityMinutes: null,
    maxDurationHours: 8,
    legalBasis: "Art. 184 CT; arts. 9-10 DS 44. Procedimiento de soldadura y trabajo en caliente de Chome [BP].",
    minimumControls: [
      "Extintor vigente y al alcance en el punto de trabajo",
      "Vigía designado durante el trabajo",
      "Área despejada de materiales combustibles e inflamables",
      "Equipos de soldadura y cables revisados antes de usarlos",
      "EPP para soldadura en uso (pantalla, guantes y ropa resistente al calor)",
      "Extracción o ventilación de humos en el lugar",
    ],
  },
  {
    code: "ECF",
    name: "Espacio confinado",
    description: "Ingreso a un espacio con acceso restringido y ventilación limitada, donde la atmósfera puede ser peligrosa.",
    category: "confinado",
    requiresIsolation: false,
    requiresMeasurement: true,
    requiresJsa: true,
    requiresCrewAcknowledgement: true,
    measurementValidityMinutes: 60,
    maxDurationHours: 8,
    legalBasis: "Art. 184 CT; arts. 9-10 DS 44. Regla Clave 3 «Ingresa seguro» (espacios confinados sólo con autorización) de Arauco [MANDANTE].",
    minimumControls: [
      "Medición atmosférica previa al ingreso (oxígeno, gases inflamables y tóxicos) dentro del rango aceptable",
      "Vigía en el exterior con comunicación permanente con quien entra",
      "Plan de rescate y equipo de rescate disponibles antes de ingresar",
      "Ventilación del espacio confinado",
      "Energías y líneas que llegan al espacio aisladas",
      "Ingreso sólo con la autorización del permiso vigente",
    ],
  },
  {
    code: "LOTO",
    name: "Bloqueo y aislación de energías",
    description: "Intervención de un equipo o instalación con energías peligrosas: se bloquean, se aíslan y se comprueba energía cero.",
    category: "bloqueo",
    requiresIsolation: true,
    requiresMeasurement: false,
    requiresJsa: true,
    requiresCrewAcknowledgement: true,
    measurementValidityMinutes: null,
    maxDurationHours: 12,
    legalBasis: "Art. 184 CT; arts. 9-10 DS 44. Regla Clave 4 «Interviene seguro» (energías bloqueadas y aisladas) de Arauco [MANDANTE].",
    minimumControls: [
      "Energías del equipo identificadas (eléctrica, hidráulica, neumática, mecánica, térmica, gravitacional)",
      "Cada energía aislada y bloqueada con candado y tarjeta de quien interviene",
      "Energía residual liberada y energía cero comprobada antes de intervenir",
      "Personas del equipo informadas de los bloqueos aplicados",
    ],
  },
  {
    code: "IZA",
    name: "Izaje de cargas",
    description: "Movimiento de cargas con grúa u otro equipo de izaje. Exige plan de izaje y accesorios certificados.",
    category: "izaje",
    requiresIsolation: false,
    requiresMeasurement: false,
    requiresJsa: true,
    requiresCrewAcknowledgement: true,
    measurementValidityMinutes: null,
    maxDurationHours: 8,
    legalBasis: "Art. 184 CT; arts. 9-10 DS 44. Plan de izaje y Regla Clave 2 «Ubícate seguro» (fuera de la línea de fuego y de cargas suspendidas) de Arauco [MANDANTE/BP].",
    minimumControls: [
      "Plan de izaje completo y aprobado",
      "Certificación vigente de la grúa y de los accesorios (eslingas, grilletes, gancho)",
      "Operador y rigger designados, con licencia, curso y certificación según exija el mandante",
      "Peso de la carga y de los accesorios dentro de la capacidad de la tabla de carga al radio de trabajo",
      "Área segregada y nadie bajo la carga suspendida",
      "Viento bajo el límite del plan y distancia a líneas eléctricas verificada",
      "Señalero y forma de comunicación definidos",
    ],
  },
]

const normalizeControl = (text: string) => text.trim().toLocaleLowerCase("es-CL").replace(/\s+/g, " ")

/**
 * Controles con que nace un permiso: primero los mínimos del tipo (siempre
 * obligatorios) y después los que escribió quien lo solicita. Un control que ya
 * viene del tipo no se repite.
 */
export function mergePermitControls(
  minimumControls: readonly string[],
  extra: readonly { description: string; isMandatory: boolean }[],
): { description: string; isMandatory: boolean }[] {
  const seen = new Set<string>()
  const merged: { description: string; isMandatory: boolean }[] = []
  for (const description of minimumControls) {
    const key = normalizeControl(description)
    if (!key || seen.has(key)) continue
    seen.add(key)
    merged.push({ description: description.trim(), isMandatory: true })
  }
  for (const control of extra) {
    const key = normalizeControl(control.description)
    if (!key || seen.has(key)) continue
    seen.add(key)
    merged.push({ description: control.description.trim(), isMandatory: control.isMandatory })
  }
  return merged
}

/* ── AST precargado desde la MIPER (Tanda 3, CTL-14) ──────────────────────── */

export interface RiskEntryForAst {
  id: string
  hazard: string
  risk: string | null
  /** `tolerable` | `moderate` | `important` | `intolerable` (RE-04) o el nivel anterior. */
  level: string | null
  controls: readonly string[]
}

const RESIDUAL_BY_LEVEL: Record<string, string> = {
  tolerable: "low", moderate: "medium", important: "high", intolerable: "critical",
  low: "low", medium: "medium", high: "high", critical: "critical",
}

/**
 * Un paso del AST por peligro de la MIPER vinculado, con sus controles. Los
 * peligros sin controles registrados no generan paso: un AST con un control
 * inventado sería peor que uno en blanco, y la persona que solicita lo completa
 * a mano.
 */
export function buildJsaStepsFromRisks(entries: readonly RiskEntryForAst[]): {
  stepOrder: number
  stepDescription: string
  hazards: string[]
  controls: string[]
  residualRisk: string
}[] {
  const steps: ReturnType<typeof buildJsaStepsFromRisks> = []
  for (const entry of entries) {
    const controls = [...new Set(entry.controls.map((item) => item.trim()).filter((item) => item.length >= 3))]
    const hazard = entry.hazard.trim()
    if (controls.length === 0 || hazard.length < 3) continue
    const risk = entry.risk?.trim()
    steps.push({
      stepOrder: steps.length + 1,
      stepDescription: `Controlar el peligro «${hazard}»`.slice(0, 2000),
      hazards: [risk && risk.length >= 3 && risk !== hazard ? `${hazard}: ${risk}` : hazard].map((item) => item.slice(0, 500)),
      controls: controls.map((item) => item.slice(0, 500)),
      residualRisk: RESIDUAL_BY_LEVEL[entry.level ?? ""] ?? "medium",
    })
  }
  return steps
}

/* ── Competencia de la cuadrilla (Tanda 3, CTL-17) ────────────────────────── */

export interface CrewCompetenceInput {
  workerId: string
  label: string
  /**
   * Estado del curso del art. 16 (`CourseStatus`) o `null` cuando quien mira no
   * tiene permiso para ver capacitación: no se afirma nada sobre lo que no se ve.
   */
  art16Status: string | null
  art16ExpiresOn: string | null
  /** `null` = la persona no tiene licencia registrada. */
  license: { classes: readonly string[]; expiresOn: string | null } | null
}

export type CompetenceTone = "ok" | "warning" | "unknown"

export interface CrewCompetenceRow {
  workerId: string
  label: string
  art16: { label: string; tone: CompetenceTone }
  /** `null` cuando el tipo de permiso no exige licencia. */
  license: { label: string; tone: CompetenceTone } | null
  /** Advertencias legibles (no bloquean salvo el operador de un izaje). */
  warnings: string[]
}

const ART16_OK = new Set(["vigente", "por_vencer"])
const ART16_LABELS: Record<string, string> = {
  vigente: "Curso vigente",
  por_vencer: "Curso por vencer",
  vencido: "Curso vencido",
  en_curso: "Curso en curso, sin completar",
  no_completado_a_tiempo: "Curso no completado a tiempo",
  sin_curso: "Sin curso",
}

function licenseState(license: CrewCompetenceInput["license"], today: string): { label: string; ok: boolean } {
  if (!license) return { label: "Sin licencia registrada", ok: false }
  const classes = license.classes.join(", ")
  if (!license.expiresOn) return { label: `Licencia ${classes} sin fecha de vencimiento`, ok: false }
  if (license.expiresOn < today) return { label: `Licencia ${classes} vencida`, ok: false }
  return { label: `Licencia ${classes} vigente`, ok: true }
}

/**
 * Competencia de cada integrante: curso del art. 16 y, cuando el tipo la exige,
 * licencia de conducir. Es advertencia y no bloqueo (el modelo de capacitación se
 * reconstruyó y el curso no habilita por sí solo), con una excepción: el operador
 * de un izaje sin licencia vigente bloquea, porque el mandante la exige [MANDANTE].
 */
export function assessCrewCompetence(args: {
  members: readonly CrewCompetenceInput[]
  category: string
  /**
   * Operador declarado en el plan de izaje. Puede no estar en la cuadrilla del
   * permiso, así que se pasa aparte. `undefined` = no hay plan o no declara operador
   * (esa brecha ya la reporta el plan).
   */
  operator?: { label: string; license: CrewCompetenceInput["license"] } | null
  today: string
}): { rows: CrewCompetenceRow[]; blockers: PermitBlocker[] } {
  const needsLicense = (PERMIT_CATEGORIES_REQUIRING_LICENSE as readonly string[]).includes(args.category)
  const blockers: PermitBlocker[] = []
  const rows = args.members.map((member): CrewCompetenceRow => {
    const warnings: string[] = []
    let art16: CrewCompetenceRow["art16"]
    if (member.art16Status === null) {
      art16 = { label: "Capacitación no visible con tu rol", tone: "unknown" }
    } else {
      const ok = ART16_OK.has(member.art16Status)
      art16 = { label: ART16_LABELS[member.art16Status] ?? member.art16Status, tone: ok ? "ok" : "warning" }
      if (!ok) warnings.push(`${member.label}: ${art16.label.toLowerCase()} (art. 16 DS 44)`)
    }
    let license: CrewCompetenceRow["license"] = null
    if (needsLicense) {
      const state = licenseState(member.license, args.today)
      license = { label: state.label, tone: state.ok ? "ok" : "warning" }
      if (!state.ok) warnings.push(`${member.label}: ${state.label.toLowerCase()}`)
    }
    return { workerId: member.workerId, label: member.label, art16, license, warnings }
  })

  if (needsLicense && args.operator) {
    const state = licenseState(args.operator.license, args.today)
    if (!state.ok) {
      blockers.push({ kind: "lifting_operator_license", detail: `Operador ${args.operator.label}: ${state.label.toLowerCase()}. El operador del izaje necesita licencia vigente.` })
    }
  }
  return { rows, blockers }
}
