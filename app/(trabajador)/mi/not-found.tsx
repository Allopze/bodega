import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { MI_BUTTON } from "./_components/mi-screen"

export default function MiNotFound() {
  return (
    <EmptyState
      as="h1"
      title="No encontramos esa solicitud"
      description="Puede que ya no exista o que no sea tuya."
      action={<Button asChild size="lg" className={MI_BUTTON}><Link href="/mi">Volver al inicio</Link></Button>}
    />
  )
}
