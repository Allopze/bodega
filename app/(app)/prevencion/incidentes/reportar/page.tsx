import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { listIncidentWorksites } from "@/lib/services/prevention-incidents"
import { listIncidentRoster } from "@/lib/services/prevention-incident-people"
import { getCompanyProfile, getPreventionCompanyProfile } from "@/lib/services/system-settings"
import { todayInChile } from "@/lib/utils"
import { IncidentReportForm } from "./incident-report-form"
import { Re20PwaRegister } from "@/components/pwa/re20-pwa-register"

export const metadata: Metadata = { title: "Reportar incidente" }

// hourCycle h23 y no hour12:false — con es-CL este último rinde "24:15" a las
// 00:15 de Chile, y `<input type="time">` descarta ese valor: el formulario
// nacía con la hora vacía durante la primera hora de cada día.
const CHILE_TIME_FORMAT = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

export default async function ReportIncidentPage() {
  let session
  try { session = await requirePermission("prevention:incidents:report") }
  catch { redirect("/forbidden") }
  const worksites = await listIncidentWorksites({
    ctx: { userId: session.user.id },
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }, "prevention:incidents:report")
  // «Empresa o empleador»: las faenas no guardan razón social, así que se precarga la de
  // la empresa (perfil de la organización); la persona la corrige si reporta por otra.
  const defaultCompanyName = (await getCompanyProfile().catch(() => null))?.name ?? ""
  // INC-01: «Llamar a Prevención» en la tarjeta de aviso inmediato, si Prevención declaró su teléfono.
  const preventionPhone = (await getPreventionCompanyProfile().catch(() => null))?.preventionPhone || null
  // INC-05: dotación de cada faena para elegir a las personas involucradas.
  const roster = await listIncidentRoster(worksites.map((worksite) => worksite.id))
  const now = new Date()
  const defaultDate = todayInChile(now)
  const defaultTime = CHILE_TIME_FORMAT.format(now)

  return (
    <PageContainer width="form">
      <Re20PwaRegister />
      <PageHeader
        title="Reportar incidente"
        description="Captura rápida móvil, con cola offline e idempotencia al sincronizar. En fatal/grave, suspende y documenta medidas inmediatas."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Incidentes", href: "/prevencion/incidentes" },
          { label: "Reportar" },
        ]} />}
      />
      <IncidentReportForm worksites={worksites} defaultDate={defaultDate} defaultTime={defaultTime} userId={session.user.id} defaultCompanyName={defaultCompanyName} roster={roster}  preventionPhone={preventionPhone} />
    </PageContainer>
  )
}
