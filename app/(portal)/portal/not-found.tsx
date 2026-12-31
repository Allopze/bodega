import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-24">
      <EmptyState
        as="h1"
        title="No encontramos eso"
        description="Puede que el equipo ya no trabaje en tus contratos o que el enlace esté incompleto."
        action={<Button asChild><Link href="/portal">Ver mis equipos</Link></Button>}
      />
    </main>
  )
}
