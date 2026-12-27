"use client"

import * as React from "react"
import { Camera, Paperclip } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { attachCertificateAction } from "../actions"
import { CERTIFICATE_ACCEPT, certificateProblem } from "./request-input"

/** Dos botones: la cámara (`capture`) y los archivos del teléfono. Lo elegido se conserva si el envío falla. */
export function CertificateForm({ absenceId }: { absenceId: string }) {
  const [file, setFile] = React.useState<File | null>(null)
  const camera = React.useRef<HTMLInputElement>(null)
  const files = React.useRef<HTMLInputElement>(null)
  const [state, formAction, pending] = useFormAction(async (prev, _data: FormData) => {
    const data = new FormData()
    data.set("absenceId", absenceId)
    if (file) data.set("file", file)
    const next = await attachCertificateAction(prev, data)
    if (next.ok && next.message) toast.success(next.message)
    return next
  })
  const problem = file ? certificateProblem(file) : null

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0] ?? null)

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
      <input ref={camera} type="file" accept="image/jpeg" capture="environment" onChange={pick} className="sr-only" tabIndex={-1} aria-hidden />
      <input ref={files} type="file" accept={CERTIFICATE_ACCEPT} onChange={pick} className="sr-only" tabIndex={-1} aria-hidden />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" onClick={() => camera.current?.click()}>
          <Camera size={18} aria-hidden />
          Sacar foto
        </Button>
        <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" onClick={() => files.current?.click()}>
          <Paperclip size={18} aria-hidden />
          Elegir archivo
        </Button>
      </div>
      {file && <p className="truncate text-sm text-(--color-text)">{file.name}</p>}
      {(problem ?? (!state.ok && state.message)) && <Callout tone="danger" role="alert">{problem ?? state.message}</Callout>}
      <Button type="submit" size="lg" className="h-12 sm:h-12" loading={pending} disabled={!file || !!problem || pending}>
        {file ? "Enviar certificado" : "Primero saca la foto o elige el archivo"}
      </Button>
    </form>
  )
}
