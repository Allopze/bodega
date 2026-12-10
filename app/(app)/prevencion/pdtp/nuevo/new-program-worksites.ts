import { setPdtpProgramWorksites } from "@/lib/services/prevention-pdtp"

/**
 * PRG-16: faenas elegidas en el alta (casillas `worksiteId`). Sin ninguna
 * marcada no se toca nada: el programa conserva el alcance de su origen
 * (programa copiado o Base). Con alguna, la membresía queda exactamente en
 * ellas, con su auditoría en el control de cambios.
 *
 * `scope` es el del usuario: cambiar la cobertura del programa exige alcance
 * global (ver `setPdtpProgramWorksites`), y se propaga tal cual.
 */
export async function applyNewProgramWorksites(
  programId: string,
  formData: FormData,
  userId: string,
  scope: "all" | string[],
): Promise<number> {
  const ids = [...new Set(formData.getAll("worksiteId").map((value) => String(value).trim()).filter(Boolean))]
  if (ids.length === 0) return 0
  await setPdtpProgramWorksites(programId, ids, userId, scope)
  return ids.length
}
