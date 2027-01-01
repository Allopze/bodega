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
import type { ClientChoice } from "./client-field"

export interface ReportClient extends ClientChoice {
  /** A qué faenas o contratos suyos puede corresponder el informe. */
  targets: { value: string; label: string }[]
  /** Personas suyas que ya pueden entrar: lo ven apenas se sube. */
  readers: number
}

/** Botón de la cabecera, con su formulario. */
export function PublishReport({ client }: { client: ReportClient }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Subir informe</Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent><PublishForm client={client} onClose={() => setOpen(false)} /></SheetContent>
      </Sheet>
    </>
  )
}

/** Lo primero que se pregunta quien sube uno: si lo ven, y si alguien les avisa. */
function whoSeesIt(client: ReportClient): string {
  if (client.readers === 0) return `Nadie de ${client.name} tiene acceso todavía: lo verán cuando lo tengan.`
  const one = client.readers === 1
  return `${countOf(client.readers, "persona")} de ${client.name} lo ${one ? "verá" : "verán"} en su portal de inmediato. No ${one ? "le" : "les"} llega un correo.`
}

function PublishForm({ client, onClose }: { client: ReportClient; onClose: () => void }) {
  const [target, setTarget] = React.useState(client.targets.length === 1 ? client.targets[0]!.value : "")
  const [tooBig, setTooBig] = React.useState(false)
  const { pending, message, fieldErrors, run } = useOperation()

  // `onSubmit` y no `action`: al rechazarse, React vaciaría también el archivo elegido.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (tooBig) return
    const data = new FormData(event.currentTarget)
    data.set("clientId", client.id)
    run(() => publishReportAction(INITIAL_STATE, data), (result) => {
      toast.success(result.message ?? "Informe subido")
      onClose()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>Subir un informe a {client.name}</SheetTitle>
          <SheetDescription>{whoSeesIt(client)}</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody>
        <div className="flex flex-col gap-5">
          {message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p>}
          <Field label="Título" required error={fieldErrors.title?.[0]} helper="Es lo que lee el mandante. Incluye el período, por ejemplo «Informe semanal del 21 al 27 de diciembre».">
            <Input name="title" autoComplete="off" maxLength={160} />
          </Field>
          <Field label="Corresponde a" required error={!target ? fieldErrors.target?.[0] : undefined}>
            <OptionSelect
              name="target" value={target} onValueChange={setTarget} options={client.targets}
              placeholder="Elige la faena o el contrato" aria-label="Corresponde a"
            />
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
        <SubmitButton label="Subir informe" loadingLabel="Subiendo..." pending={pending} />
      </SheetFooter>
    </form>
  )
}
