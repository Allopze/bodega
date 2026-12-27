"use client"

import * as React from "react"
import { Camera, Paperclip } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { CERTIFICATE_ACCEPT, CERTIFICATE_PHOTO_PIXELS, certificateProblem } from "@/lib/hr/certificate-file"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { compressPhoto } from "@/lib/pwa/image-compress"
import { toast } from "@/lib/toast"
import { attachCertificateAction } from "../actions"

/** Dos botones: la cámara (`capture`) y los archivos del teléfono. Lo elegido se conserva si el envío falla. */
export function CertificateForm({ absenceId }: { absenceId: string }) {
  const [file, setFile] = React.useState<File | null>(null)
  const [preparing, setPreparing] = React.useState(false)
  const camera = React.useRef<HTMLInputElement>(null)
  const files = React.useRef<HTMLInputElement>(null)
  const [state, formAction, pending] = useFormAction(async (prev, _data: FormData) => {
    const data = new FormData()
    data.set("absenceId", absenceId)
    if (file) data.set("file", file)
    const next = await attachCertificateAction(prev, data)
    if (!next.message) return next
    // En un aviso: la pantalla cambia al guardar, o si alguien resolvió la solicitud mientras tanto.
    ;(next.ok ? toast.success : toast.error)(next.message)
    return { ...next, message: undefined }
  })
  const problem = file ? certificateProblem(file) : null
  const error = problem ?? (state.ok ? null : state.message)

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    event.target.value = ""
    if (!chosen) return
    setPreparing(true)
    // Una foto del teléfono pesa de 3 a 12 MB: con mala señal no termina de subir.
    setFile(await compressPhoto(chosen, CERTIFICATE_PHOTO_PIXELS))
    setPreparing(false)
  }

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
      <input ref={camera} type="file" accept="image/jpeg" capture="environment" onChange={pick} className="sr-only" tabIndex={-1} aria-hidden />
      <input ref={files} type="file" accept={CERTIFICATE_ACCEPT} onChange={pick} className="sr-only" tabIndex={-1} aria-hidden />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" disabled={pending} onClick={() => camera.current?.click()}>
          <Camera size={18} aria-hidden />
          Sacar foto
        </Button>
        <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" disabled={pending} onClick={() => files.current?.click()}>
          <Paperclip size={18} aria-hidden />
          Elegir archivo
        </Button>
      </div>
      {file && <p className="truncate text-sm text-(--color-text)">{file.name}</p>}
      {error && <Callout tone="danger" role="alert">{error}</Callout>}
      {(file || preparing) && (
        <Button type="submit" size="lg" className="h-12 sm:h-12" loading={pending || preparing} disabled={!!problem}>
          Enviar certificado
        </Button>
      )}
    </form>
  )
}

/** El certificado ya está: cambiarlo se ofrece sin ocupar la pantalla. */
export function ReplaceCertificate({ absenceId }: { absenceId: string }) {
  const [open, setOpen] = React.useState(false)
  if (open) return <CertificateForm absenceId={absenceId} />
  return <Button type="button" variant="ghost" size="lg" className="h-12 sm:h-12" onClick={() => setOpen(true)}>Cambiar el certificado</Button>
}
