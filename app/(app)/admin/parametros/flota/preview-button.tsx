"use client"

import { EnvelopeSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { sendFleetReportPreviewAction } from "./actions"

/**
 * Manda el informe de ayer sólo a quien lo pide, con lo guardado: los cambios
 * sin guardar del formulario no entran. Es acción de página, va en el encabezado.
 */
export function FleetReportPreviewButton({ email }: { email: string | null }) {
  const operation = useOperation({ feedback: "toast" })
  return (
    <Button
      type="button"
      variant="secondary"
      loading={operation.pending}
      disabled={!email}
      title={email ? `Se envía a ${email}, con los parámetros guardados` : "Tu usuario no tiene correo registrado"}
      onClick={() => operation.run(() => sendFleetReportPreviewAction())}
    >
      <EnvelopeSimple size={16} aria-hidden="true" />
      Enviarme una prueba
    </Button>
  )
}
