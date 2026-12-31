"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import { CLIENT_REPORT_MAX_MB } from "@/lib/validation/client-portal"
import { publishReportAction } from "../actions"

interface PublishReportProps {
  client: { id: string; name: string }
  targets: { value: string; label: string }[]
  /** Personas del mandante con acceso: lo ven apenas se publica. */
  readers: number
}

export function PublishReport(props: PublishReportProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Publicar informe</Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent><PublishForm {...props} onClose={() => setOpen(false)} /></SheetContent>
      </Sheet>
    </>
  )
}

function PublishForm({ client, targets, readers, onClose }: PublishReportProps & { onClose: () => void }) {
  const [target, setTarget] = React.useState(targets.length === 1 ? targets[0]!.value : "")
  const [tooBig, setTooBig] = React.useState(false)
  const { pending, message, fieldErrors, run } = useOperation()

  // `onSubmit` y no `action`: al rechazarse, React vaciaría también el archivo elegido.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (tooBig) return
    const data = new FormData(event.currentTarget)
    data.set("clientId", client.id)
    run(() => publishReportAction(INITIAL_STATE, data), (result) => {
      toast.success(result.message ?? "Informe publicado")
      onClose()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>Publicar un informe a {client.name}</SheetTitle>
          <SheetDescription>
            {readers > 0
              ? `Lo ${readers === 1 ? "ve" : "ven"} de inmediato ${countOf(readers, "persona")} de ${client.name}.`
              : `Nadie de ${client.name} tiene acceso todavía: lo verán quienes invites.`}
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody>
        <div className="flex flex-col gap-5">
          {message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p>}
          <Field label="Título" required error={fieldErrors.title?.[0]} helper="Es lo que lee el mandante. Incluye el período, por ejemplo «Informe semanal del 21 al 27 de diciembre».">
            <Input name="title" autoComplete="off" maxLength={160} />
          </Field>
          <Field label="Corresponde a" required error={fieldErrors.target?.[0]}>
            <OptionSelect name="target" value={target} onValueChange={setTarget} options={targets} placeholder="Elige la faena o el contrato" aria-label="Corresponde a" />
          </Field>
          <Field
            label="Archivo" required htmlFor="client-report-file"
            helper={`PDF, Word o Excel, hasta ${CLIENT_REPORT_MAX_MB} MB.`}
            error={tooBig ? `El archivo pesa más de ${CLIENT_REPORT_MAX_MB} MB` : fieldErrors.file?.[0]}
          >
            <FileInput
              id="client-report-file" name="file" accept=".pdf,.docx,.xlsx,.xls"
              onChange={(file) => setTooBig(!!file && file.size > CLIENT_REPORT_MAX_MB * 1024 * 1024)}
            />
          </Field>
        </div>
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <SubmitButton label="Publicar" loadingLabel="Publicando..." pending={pending} />
      </SheetFooter>
    </form>
  )
}
