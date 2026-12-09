/**
 * Constantes puras de los dos registros que el art. 8 del DS 44 pide del
 * programa preventivo (PRG-04): la difusión previa a la dotación y la remisión
 * de un ejemplar al CPHS. Sin base de datos: las usa la tarjeta de la ficha.
 */

/** Cómo se difundió el programa. El art. 8 inc. 3 habla de avisos visibles o correo. */
export const PROGRAM_DIFFUSION_MEDIA = ["aviso_visible", "correo", "reunion", "otro"] as const
export type ProgramDiffusionMedium = (typeof PROGRAM_DIFFUSION_MEDIA)[number]

export const PROGRAM_DIFFUSION_MEDIUM_LABEL: Record<ProgramDiffusionMedium, string> = {
  aviso_visible: "Aviso visible en faena",
  correo: "Correo",
  reunion: "Reunión o charla",
  otro: "Otro",
}

/** Sección del control de cambios donde queda cada difusión (una entrada por registro). */
export const PROGRAM_DIFFUSION_CHANGE_SECTION = "difusion:dotacion"

/** `refType` de la entrega al CPHS: el programa se identifica por su versión aprobada (`programId`). */
export const PROGRAM_VERSION_DELIVERY_REF = "pdtp_program_version"

export type ProgramDiffusionRecord = {
  diffusedOn: string
  medium: ProgramDiffusionMedium
  note: string | null
  recordedByName: string | null
  recordedAt: string
  /** La difusión es de la fecha de activación o posterior: el art. 8 la pide antes de implementar. */
  afterActivation: boolean
}

export type ProgramRemissionRecord = {
  id: string
  committeeName: string
  deliveredOn: string
  receivedByName: string | null
}

/** «Activado sin difusión registrada»: falta alguno de los dos registros en un programa ya activo. */
export function programDiffusionGaps(input: {
  programActive: boolean
  diffusion: ProgramDiffusionRecord | null
  remissions: readonly ProgramRemissionRecord[]
  activeCommitteeCount: number
}): { missingDiffusion: boolean; missingRemission: boolean; activatedWithout: boolean } {
  const missingDiffusion = input.diffusion === null
  // Sin comité activo no hay a quién remitir: no se cuenta como faltante.
  const missingRemission = input.activeCommitteeCount > 0 && input.remissions.length === 0
  return { missingDiffusion, missingRemission, activatedWithout: input.programActive && (missingDiffusion || missingRemission) }
}
