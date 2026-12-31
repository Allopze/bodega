import type { Metadata } from "next"
import { EquipmentTable } from "@/components/client-portal/equipment-table"
import { loadClientEquipment } from "@/lib/services/client-portal/equipment"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { formatDateTime } from "@/lib/utils"
import { PortalScreen } from "./_components/portal-screen"
import { requireClientPortal } from "./_components/portal-session"

export const metadata: Metadata = { title: "Equipos" }

export default async function PortalEquipmentPage() {
  const access = await requireClientPortal()
  if (!access.closed) access.visited({ page: "equipos" })
  const [items, { warningDays }] = access.closed
    ? [[], { warningDays: 0 }]
    : await Promise.all([loadClientEquipment(access.scope), getFleetAdminSettings()])

  return (
    <PortalScreen
      access={access}
      section="/portal"
      title="Equipos en tus contratos"
      description={`Al ${formatDateTime(new Date().toISOString())}`}
    >
      <EquipmentTable
        items={items}
        warningDays={warningDays}
        hrefBase="/portal/equipos/"
        ownSearch
        emptyDescription="Chome todavía no asigna equipos a tus contratos. Pregunta a tu contacto."
      />
    </PortalScreen>
  )
}
