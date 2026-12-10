"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { setTransportVehicleRecorderAction } from "./actions"

/**
 * Control DS 298 del registrador de velocidad y distancia. La flota no lo
 * lleva: se anota aquí, en una tabla de Prevención, y el veredicto del equipo
 * deja de quedar «por completar».
 */
export function RecorderControl({ vehicleId, vehicleLabel, hasRecorder }: { vehicleId: string; vehicleLabel: string; hasRecorder: boolean | null }) {
  const router = useRouter()
  const operation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  function mark(value: boolean) {
    operation.run(() => setTransportVehicleRecorderAction({ vehicleId, hasSpeedRecorder: value }))
  }
  return (
    <div role="group" aria-label={`Registrador de velocidad y distancia de ${vehicleLabel}`} className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant={hasRecorder === true ? "primary" : "secondary"} aria-pressed={hasRecorder === true} disabled={operation.pending} className="min-h-11 sm:min-h-0" onClick={() => mark(true)}>
        Con registrador
      </Button>
      <Button type="button" size="sm" variant={hasRecorder === false ? "primary" : "secondary"} aria-pressed={hasRecorder === false} disabled={operation.pending} className="min-h-11 sm:min-h-0" onClick={() => mark(false)}>
        Sin registrador
      </Button>
    </div>
  )
}
