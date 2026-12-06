import { listPdtpPrograms } from "@/lib/services/prevention-pdtp"
import type { PdtpYearState } from "@/components/prevention/pdtp-no-active-program-state"

export type PdtpYearProgramState = {
  state: PdtpYearState
  programId: string | null
  programVersion: number | null
  programStatus: string | null
}

/**
 * El programa del año y en qué estado está, para las pantallas que exigen uno
 * vigente. Antes cada una consultaba sólo el activo y, al no encontrarlo,
 * ofrecía crearlo aunque existiera un borrador (UIUX-12).
 */
export async function readPdtpYearProgramState(year: number): Promise<PdtpYearProgramState> {
  const [latest] = await listPdtpPrograms({ year })
  if (!latest) return { state: "ninguno", programId: null, programVersion: null, programStatus: null }
  const state: PdtpYearState = latest.status === "active"
    ? "activo"
    : latest.status === "in_review"
      ? "en revisión"
      : "borrador"
  return {
    state,
    programId: latest.id,
    programVersion: latest.version,
    programStatus: latest.status,
  }
}
