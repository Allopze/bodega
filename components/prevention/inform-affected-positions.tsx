"use client"

import { useRouter } from "next/navigation"
import { Users } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { informAffectedPositionsAction } from "@/app/(app)/prevencion/informacion-riesgos/actions"

/**
 * «Informar a los puestos afectados» (art. 15 DS 44): al publicar una MIPER
 * nueva cambia el proceso de los puestos que describe, y cada persona activa de
 * esos puestos debe recibir la información de riesgos otra vez. El botón abre un
 * registro pendiente (cambio de proceso) por persona; no manda correos ni
 * pide confirmación, porque no hace nada que no se pueda anular y es
 * idempotente por versión de la matriz.
 *
 * Se monta junto a la matriz publicada, para quien puede registrar la
 * información de riesgos (`prevention:risk_information:record`).
 */
export function InformAffectedPositionsButton({ matrixId, variant = "secondary" }: { matrixId: string; variant?: "primary" | "secondary" }) {
  const router = useRouter()
  const { pending, message, run } = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  return (
    <>
      <Button type="button" variant={variant} className="min-h-11 sm:min-h-0" loading={pending} onClick={() => run(() => informAffectedPositionsAction(matrixId))}>
        <Users size={14} aria-hidden="true" />
        Informar a los puestos afectados
      </Button>
      {message && <span role="status" className="sr-only">{message}</span>}
    </>
  )
}
