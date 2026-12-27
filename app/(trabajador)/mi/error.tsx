"use client"

import Link from "next/link"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { MI_BUTTON } from "./_components/mi-screen"

export default function MiError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <EmptyState
      as="h1"
      title="No pudimos mostrar esta pantalla"
      description="Revisa la señal y vuelve a intentarlo."
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="lg" className={MI_BUTTON} onClick={() => retry()}>Intentar de nuevo</Button>
          <Button asChild size="lg" variant="secondary" className={MI_BUTTON}><Link href="/mi">Volver al inicio</Link></Button>
        </div>
      )}
    />
  )
}
