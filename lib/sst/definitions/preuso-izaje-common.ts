import type { ChecklistDefinition, ChecklistItem, ChecklistSection } from '../types'
import { NORMALIZED_ONLY_SCORING } from '../scoring-policies'

/**
 * Piezas comunes de los chequeos preuso de equipos de izaje (Tanda 3, CTL-01 y
 * CTL-03): grúa móvil o pluma, plataforma elevadora, grúa horquilla y accesorios.
 *
 * Marco: derivan del control y vigilancia del programa (art. 8 inc. final DS 44) y
 * del programa de operación y mantenimiento de máquinas (art. 10 DS 44), sobre el
 * deber de protección del art. 184 CT. La certificación de equipos y accesorios, el
 * chequeo diario y los ítems del fabricante son exigencia del mandante [MANDANTE] o
 * buena práctica [BP]: fuera de la minería no hay una ley general que certifique
 * grúas, operadores o riggers. Ningún texto de estas definiciones cita una NCh como
 * obligación.
 *
 * Criterio de «no operar»: un ítem vital en «No cumple» detiene el equipo hasta que
 * Mantención lo autorice. Los ítems vitales llevan daño potencial `fatal`.
 */

const SCALE = 'cumple_nocumple_na_obs' as const

/** Ítem de chequeo con su daño potencial. `fatal` = vital: si falla, no se opera. */
export function chequeo(id: string, label: string, danoPotencial: NonNullable<ChecklistItem['danoPotencial']>): ChecklistItem {
  return { id, label, kind: SCALE, danoPotencial }
}

export const PREUSO_LEGAL_FRAMEWORK = [
  'Art. 184 Código del Trabajo',
  'DS 44 (arts. 8 y 10)',
  'Ley 16.744',
]

const NO_OPERAR_CRITERIA =
  'Cada ítem se evalúa como Cumple / No cumple / N/A. Una falla en un ítem vital (daño fatal) significa NO OPERAR el equipo hasta que Mantención lo autorice: el hallazgo exige detención inmediata. Las certificaciones y los ítems del fabricante son exigencia del mandante [MANDANTE] o buena práctica [BP].'

export const PREUSO_OBSERVATIONS_SECTION: ChecklistSection = {
  id: 'observaciones_preuso',
  title: 'Observaciones',
  countsForCompliance: false,
  items: [
    { id: 'observaciones', label: 'Observaciones del chequeo', kind: 'textarea', placeholder: 'Lo encontrado que no calza con un ítem, o lo que se hizo para corregirlo…' },
  ],
}

export function datosEquipoSection(horometroLabel = 'Horómetro'): ChecklistSection {
  return {
    id: 'datos_equipo',
    title: 'Datos del equipo',
    countsForCompliance: false,
    items: [
      { id: 'horometro', label: horometroLabel, kind: 'number', placeholder: 'Lectura observada en el equipo…' },
    ],
  }
}

export function preusoDefinition(spec: {
  code: string
  title: string
  subtitle: string
  applicableTo: string
  objective: string
  sections: ChecklistSection[]
}): ChecklistDefinition {
  return {
    code: spec.code,
    version: '01',
    revisionDate: '2026-12-09',
    tipo: 'seguimiento',
    title: spec.title,
    subtitle: spec.subtitle,
    legalFramework: PREUSO_LEGAL_FRAMEWORK,
    applicableTo: spec.applicableTo,
    objective: spec.objective,
    frequencySuggested: 'Diaria, antes de operar el equipo.',
    evaluationCriteria: NO_OPERAR_CRITERIA,
    /* Cierra al declararse ejecutado: el chequeo lo hace el supervisor en la
     * puerta del equipo y hacerlo ES la revisión. Una falla vital sí cae en la
     * cola de revisión (la regla del motor para hallazgos graves no se salta). */
    closesOnCompletion: true,
    sections: spec.sections,
    scoringPolicy: NORMALIZED_ONLY_SCORING,
    closingAct: {
      title: 'Cierre del chequeo preuso',
      resultOptions: [
        { value: 'operativo', label: 'Equipo operativo' },
        { value: 'operativo_con_observaciones', label: 'Operativo con observaciones' },
        { value: 'no_operar', label: 'NO OPERAR: equipo detenido' },
      ],
      hasRestrictions: true,
      signatureRoles: ['operador', 'supervisor'],
    },
  }
}
