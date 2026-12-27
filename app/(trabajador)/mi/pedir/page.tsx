import { redirect } from "next/navigation"
import { getMyHrHome } from "@/lib/services/hr/absences"
import { todayInChile } from "@/lib/utils"
import { AbsenceRequestForm } from "../_components/absence-request-form"
import { MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function PedirPage() {
  const { actor } = await requireMi()
  const home = await getMyHrHome(actor)
  if (home.state !== "abierto") redirect("/mi")
  return (
    <MiScreen title="Pedir vacaciones o permiso" back="/mi">
      <AbsenceRequestForm today={todayInChile()} balance={home.balance} />
    </MiScreen>
  )
}
