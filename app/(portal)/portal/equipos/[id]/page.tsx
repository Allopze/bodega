import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { DocumentStatus, MaintenanceStatus, readingOn, WorkshopStatus } from "@/components/client-portal/equipment-status"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatReading } from "@/lib/mantencion/format"
import { getClientEquipment } from "@/lib/services/client-portal/equipment"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { PortalScreen } from "../../_components/portal-screen"
import { requireClientPortal } from "../../_components/portal-session"

export const metadata: Metadata = { title: "Equipo" }

const LIST = { href: "/portal", label: "Todos los equipos" }

export default async function PortalEquipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, access] = await Promise.all([params, requireClientPortal()])
  if (access.closed) return <PortalScreen access={access} section="equipos" title="Equipo">{null}</PortalScreen>
  if (!access.blocks.includes("equipos")) notFound()
  const [item, { warningDays }] = await Promise.all([getClientEquipment(access.scope, id, access.blocks), getFleetAdminSettings()])
  // De otro mandante, sin contrato o inexistente: la misma respuesta.
  if (!item) notFound()
  access.visited({ page: "equipo", targetId: item.id })
  const { maintenance, preventives } = item
  // La última puede ser anterior a la plataforma: manda en el estado, pero no está entre las registradas.
  const { last } = maintenance
  const done = last && !preventives.some(({ date, reading }) => date === last.date && reading === last.reading) ? [last, ...preventives] : preventives

  return (
    <PortalScreen
      access={access}
      section="equipos"
      back={LIST}
      title={item.code ?? item.plate ?? item.typeName}
      description={[item.typeName, item.plate, item.brandModel, item.year].filter(Boolean).join(" · ")}
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <Card as="section">
          <CardHeader><CardTitle as="h2">Hoy</CardTitle></CardHeader>
          <CardContent>
            <Facts rows={[
              ["Estado", <WorkshopStatus key="estado" workshop={item.workshop} align="end" />],
              ["Contrato", item.contractName],
              ["Faena", item.worksiteName ?? "Sin información"],
            ]} />
          </CardContent>
        </Card>
        {access.blocks.includes("documentos") && <Card as="section">
          <CardHeader><CardTitle as="h2">Documentos</CardTitle></CardHeader>
          <CardContent>
            <Facts rows={item.documents.map((document) => [
              document.type, <DocumentStatus key={document.type} document={document} warningDays={warningDays} />,
            ])} />
          </CardContent>
        </Card>}
        {access.blocks.includes("mantencion") && <Card as="section" className="lg:col-span-2">
          <CardHeader><CardTitle as="h2">Mantención preventiva</CardTitle></CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <Facts rows={[
              ["Estado", <MaintenanceStatus key="estado" maintenance={maintenance} />],
              ["Próxima", maintenance.next && maintenance.unit ? `A los ${formatReading(maintenance.next.reading, maintenance.unit)}` : "Sin información"],
            ]} />
            <div>
              <h3 className="text-sm font-medium text-(--color-text)">Últimas hechas</h3>
              {done.length === 0 ? (
                <p className="mt-2 text-sm text-(--color-text-muted)">Sin información</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm tabular-nums text-(--color-text)">
                  {done.map((preventive) => (
                    <li key={`${preventive.date}-${preventive.reading}`}>{readingOn(preventive.date, preventive.reading, maintenance.unit)}</li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>}
      </div>
    </PortalScreen>
  )
}

function Facts({ rows }: { rows: Array<[label: string, value: React.ReactNode]> }) {
  return (
    <dl className="divide-y divide-(--color-border)">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
          <dt className="text-sm text-(--color-text-muted)">{label}</dt>
          <dd className="text-right text-sm text-(--color-text)">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
