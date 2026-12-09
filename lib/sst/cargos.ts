export const CARGO_KEYS = {
  conductor_ampliroll: 'Conductor Ampliroll',
  conductor_batea: 'Conductor Batea',
  operador_maquinaria_pesada: 'Operador Maquinaria Pesada',
} as const

export type CargoKey = keyof typeof CARGO_KEYS

export const CARGO_OPTIONS = Object.entries(CARGO_KEYS).map(([value, label]) => ({ value, label }))

/** Claves de actas anteriores que ya no están en el catálogo y siguen guardadas en `cargos_json`. */
const LEGACY_CARGO_LABELS: Record<string, string> = {
  operador_maquinaria: 'Operador Maquinaria Pesada',
  conductor: 'Conductor',
}

/**
 * Nombre legible de un cargo guardado en un acta. Nunca devuelve la clave
 * técnica: si no está en el catálogo, la deja en caja de oración.
 */
export function cargoLabel(key: string): string {
  const known = (CARGO_KEYS as Record<string, string>)[key] ?? LEGACY_CARGO_LABELS[key]
  if (known) return known
  const spaced = key.replace(/[_-]+/g, ' ').trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase() : key
}

/**
 * Qué cargo del acta corresponde al cargo de la persona en la dotación. Sólo
 * compara el texto del cargo con los tres instrumentos que existen; el resto
 * devuelve `null` y se elige a mano.
 */
export function cargoKeyForPosition(positionName: string | null | undefined): CargoKey | null {
  const text = (positionName ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
  if (!text) return null
  if (text.includes('ampliroll')) return 'conductor_ampliroll'
  if (text.includes('batea')) return 'conductor_batea'
  if (text.includes('maquinaria')) return 'operador_maquinaria_pesada'
  return null
}

/**
 * Versión del acta de trabajador nuevo desde la que la persona trabajadora
 * firma dentro de la plataforma (art. 15 DS 44: información de riesgos con su
 * firma). Las actas anteriores se siguen cerrando como siempre: «01» y las
 * versiones con punto («1.0») no exigen la firma.
 */
export const WORKER_SIGNATURE_FROM_VERSION = 2

export function actaRequiresWorkerSignature(input: { definicionCode: string; definicionVersion: string; evaluatorRole?: string | null }): boolean {
  if (input.definicionCode !== 'trabajador_nuevo' || input.evaluatorRole === 'conductor_lider') return false
  return /^\d+$/.test(input.definicionVersion) && Number(input.definicionVersion) >= WORKER_SIGNATURE_FROM_VERSION
}

/**
 * Human-readable labels for evaluation signature roles.
 * Used in the PDF acta and the evaluation detail page.
 */
export const SIGNATURE_ROLE_LABELS: Record<string, string> = {
  trabajador: 'Persona trabajadora',
  supervisor: 'Administrador de contrato',
  prevencionista: 'Prevencionista',
  jefe_area: 'Supervisor de faena/Jefe de terreno',
}
