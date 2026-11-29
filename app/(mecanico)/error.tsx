"use client"

import Link from "next/link"
import { useEffect } from "react"
import { Splash } from "@/components/mantencion/app/boot-screens"
import { reportBoundaryError } from "@/lib/observability/sentry-client"

/**
 * Límite de error de la app del mecánico. Va dentro de `(mecanico)/layout.tsx`, así que hereda `.mant` y el
 * `Splash` de la PWA. No borra nada del teléfono: lo registrado vive en el almacén local (`lib/mantencion/client/db.ts`),
 * y por eso el mensaje lo dice. Antes caía al `global-error` genérico, que no decía nada de eso (UI-TRV-4).
 */
export default function MecanicoError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
    reportBoundaryError(error)
  }, [error])

  return (
    <Splash
      title="No pudimos mostrar esta pantalla"
      action={(
        <div style={{ display: "grid", gap: 8, width: "100%", maxWidth: 320 }}>
          <button type="button" className="btns wide" onClick={reset}>Reintentar</button>
          <Link className="btns wide" href="/m/mantencion">Salir al inicio de la app</Link>
        </div>
      )}
    >
      Lo ya guardado sigue en este teléfono.
    </Splash>
  )
}
