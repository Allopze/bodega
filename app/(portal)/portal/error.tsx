"use client"

import Link from "next/link"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

export default function PortalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="mx-auto max-w-xl px-4 py-24">
      <EmptyState
        as="h1"
        title="No pudimos mostrar esta pantalla"
        description="Vuelve a intentarlo en un momento."
        action={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => retry()}>Intentar de nuevo</Button>
            <Button asChild variant="secondary"><Link href="/portal">Ver mis equipos</Link></Button>
          </div>
        )}
      />
    </main>
  )
}
