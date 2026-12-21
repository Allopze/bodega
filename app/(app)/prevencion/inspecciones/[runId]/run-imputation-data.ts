import "server-only"
import type { Session } from "next-auth"
import { can } from "@/lib/auth/can"
import { assertPermissionModuleEnabled } from "@/lib/services/module-toggles"
import { pdtpFactImputationPermissions } from "@/lib/services/pdtp/instrument-catalog"
import { describePdtpFactImputation, pdtpLinkActorFromSession } from "@/lib/services/pdtp/instrument-links"
import type { PdtpInstrumentRef } from "@/lib/services/pdtp/instrument-links-contract"
import { todayInChile } from "@/lib/utils"
import type { RunImputationInfo } from "./_components/run-view-types"

type RunImputationInput = {
  templateId: string
  worksiteId: string
  status: string
  executedAt: Date | string | null
  reviewedAt: Date | string | null
}

/**
 * A qué compromiso del programa preventivo cuenta cada hecho de una inspección,
 * calculado al renderizar la ficha: la ejecución siempre (con la fecha en que se
 * ejecutó si ya ocurrió; hoy, si no) y la revisión sólo cuando la inspección ya
 * está ejecutada.
 *
 * Se calcula aquí y no desde el cliente: la ficha es la pantalla de terreno con
 * cola sin conexión, y una acción de servidor al montar se encolaba con el
 * autoguardado y el cierre (Next despacha las acciones de a una). Cada hecho
 * vuelve `null` si la persona no puede verlo —ni el programa ni el módulo del
 * instrumento— o si la consulta falla: la ficha calla antes que afirmar «no está
 * vinculada» sin haberlo podido ver.
 */
export async function loadRunImputation(session: Session, input: RunImputationInput): Promise<RunImputationInfo | null> {
  if (input.status === "cancelled") return null
  const access = pdtpLinkActorFromSession(session).access

  async function describe(eventType: "execute" | "review", at: Date | string | null) {
    const instrument: PdtpInstrumentRef = { sourceType: "inspeccion", sourceId: input.templateId, eventType }
    const granted = pdtpFactImputationPermissions(instrument).find((permission) => can(session, permission))
    if (!granted) return null
    try {
      await assertPermissionModuleEnabled(granted)
      return await describePdtpFactImputation(
        { instrument, worksiteId: input.worksiteId, ...(at ? { date: todayInChile(at) } : {}) },
        access,
      )
    } catch {
      return null
    }
  }

  const executed = input.status === "completed" || input.status === "reviewed"
  const [execute, review] = await Promise.all([
    describe("execute", executed ? input.executedAt : null),
    input.status === "completed" ? describe("review", null)
      : input.status === "reviewed" ? describe("review", input.reviewedAt)
        : Promise.resolve(null),
  ])
  return { execute, review }
}
