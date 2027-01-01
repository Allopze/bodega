import type { Metadata } from "next"
import { EquipmentTable } from "@/components/client-portal/equipment-table"
import { loadClientEquipment } from "@/lib/services/client-portal/equipment"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { formatDateTime } from "@/lib/utils"
import { PortalScreen } from "./_components/portal-screen"
import { requirePortalSection } from "./_components/portal-session"

export const metadata: Metadata = { title: "Equipos" }

export default async function PortalEquipmentPage() {
  const access = await requirePortalSection("equipos")
  const [items, { warningDays }] = access.blocks.length === 0
    ? [[], { warningDays: 0 }]
    : await Promise.all([loadClientEquipment(access.scope, { blocks: access.blocks }), getFleetAdminSettings()])

  return (
    <PortalScreen
      access={access}
      section="equipos"
      title="Equipos en tus contratos"
      description={`Al ${formatDateTime(new Date().toISOString())}`}
    >
      <EquipmentTable
        items={items}
        blocks={access.blocks}
        warningDays={warningDays}
        hrefBase="/portal/equipos/"
        ownSearch
        emptyDescription="Chome todavía no asigna equipos a tus contratos. Pregunta a tu contacto."
      />
    </PortalScreen>
  )
}
