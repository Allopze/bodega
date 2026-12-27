import Link from "next/link"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { getMyHrHome, listMyAbsences } from "@/lib/services/hr/absences"
import { AbsenceSummary } from "../_components/absence-summary"
import { MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function SolicitudesPage() {
  const { actor } = await requireMi()
  const home = await getMyHrHome(actor)
  if (home.state !== "abierto") redirect("/mi")
  const absences = await listMyAbsences(actor)

  return (
    <MiScreen title="Mis solicitudes" back="/mi">
      {absences.length === 0 ? (
        <EmptyState
          title="Todavía no has pedido nada"
          action={<Button asChild size="lg"><Link href="/mi/pedir">Pedir vacaciones o permiso</Link></Button>}
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {absences.map((absence) => (
            <li key={absence.id}>
              <Link href={`/mi/solicitudes/${absence.id}`} className="block rounded-2xl border border-(--color-border) bg-(--color-surface) p-4">
                <AbsenceSummary absence={absence} />
                {absence.needsCertificate && <span className="mt-1 block text-sm font-semibold text-(--color-warning-ink)">Falta el certificado</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </MiScreen>
  )
}
