"use client"

import { useState } from "react"
import { EnvelopeSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { sendFleetReportPreviewAction } from "./actions"

export interface FleetReportPreviewOption {
  id: string
  name: string
  email: string
}

interface FleetReportPreviewButtonProps {
  /** Quien abre la pantalla: es la opción por defecto. */
  selfId: string
  /** Personas a las que se puede mandar la prueba (activas, con correo y con los correos encendidos). */
  options: FleetReportPreviewOption[]
}

/**
 * Manda el informe de ayer a una persona elegida, con lo guardado: los cambios
 * sin guardar del formulario no entran. Es acción de página, va en el encabezado.
 */
export function FleetReportPreviewButton({ selfId, options }: FleetReportPreviewButtonProps) {
  // Sin correo propio no hay opción por defecto: se elige a alguien de la lista.
  const initialId = options.some((person) => person.id === selfId) ? selfId : ""
  const [open, setOpen] = useState(false)
  const [userId, setUserId] = useState(initialId)
  const operation = useOperation({ feedback: "toast" })

  const comboboxOptions = options.map((person) => ({
    value: person.id,
    label: person.id === selfId ? `${person.name} (tú)` : person.name,
    hint: person.email,
  }))

  function openDialog() {
    setUserId(initialId)
    setOpen(true)
  }

  function send() {
    operation.run(
      () => sendFleetReportPreviewAction({ userId }),
      () => setOpen(false),
    )
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={openDialog}>
        <EnvelopeSimple size={16} aria-hidden="true" />
        Enviar una prueba
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!operation.pending) setOpen(next) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enviar una prueba del informe</DialogTitle>
            <DialogDescription>
              Llega el informe de ayer con los parámetros guardados; los cambios sin guardar no entran. No cuenta
              como el envío del día.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Enviar a"
            htmlFor="preview-recipient"
            helper="Sólo aparecen personas activas, con correo y con los correos encendidos en su perfil."
          >
            <Combobox
              id="preview-recipient"
              options={comboboxOptions}
              value={userId}
              onChange={setUserId}
              placeholder="Busca a una persona"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={operation.pending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" loading={operation.pending} disabled={!userId} onClick={send}>
              Enviar prueba
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
