import { getVacationBalance } from "@/lib/services/hr/balances"
import { todayInChile } from "@/lib/utils"
import { AbsenceRequestForm } from "../_components/absence-request-form"
import { MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function PedirPage() {
  const { actor } = await requireMi(["abierto"])
  return (
    <MiScreen title="Pedir vacaciones o permiso" back="/mi">
      <AbsenceRequestForm today={todayInChile()} balance={await getVacationBalance(actor.workerId!)} />
    </MiScreen>
  )
}
