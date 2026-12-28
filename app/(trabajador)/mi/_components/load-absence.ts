import { notFound } from "next/navigation"
import type { HrActor } from "@/lib/hr/types"
import { getAbsence } from "@/lib/services/hr/absences"
import { HrError } from "@/lib/services/hr/actor"

/** Lo que no existe y lo que está fuera de alcance se ven igual. */
export async function loadAbsence(actor: HrActor, absenceId: string) {
  try {
    return await getAbsence(actor, absenceId)
  } catch (error) {
    if (error instanceof HrError && error.code === "not_found") notFound()
    throw error
  }
}
