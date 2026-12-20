import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { WorkerPositionCatalog } from "./catalog"
import { requirePermission } from "@/lib/auth/can"
import { listWorkerCapabilities, listWorkerPositions } from "@/lib/services/worker-positions"
import { PageContainer } from "@/components/ui/page-container"

export const metadata: Metadata = { title: "Cargos y capacidades" }

export default async function WorkerPositionsPage() {
  try {
    await requirePermission("admin:worker_positions")
  } catch {
    redirect("/forbidden")
  }

  const [positions, capabilities] = await Promise.all([
    listWorkerPositions(),
    listWorkerCapabilities(),
  ])

  return (
    <PageContainer>
      {/* El encabezado vive dentro del catálogo: su botón de crear depende de la pestaña activa. */}
      <WorkerPositionCatalog positions={positions} capabilities={capabilities} />
    </PageContainer>
  )
}
