"use client"

import * as React from "react"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { SubmitButton } from "@/components/ui/submit-button"
import { HR_FILE_ACCEPT, hrFileProblem } from "@/lib/hr/document-file"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { attachCertificateAction } from "./actions"

/** Con `key` por certificado: al guardar uno, el formulario parte limpio. */
export function CertificateForm({ absenceId, replaces }: { absenceId: string; replaces: boolean }) {
  const [state, action, pending] = useFormAction(async (prev, data: FormData) => {
    // Antes de subirlo: uno muy pesado no llega al servidor, y el error no diría por qué.
    const problem = hrFileProblem(data.get("file") as File)
    const next = problem ? { ok: false, message: problem } : await attachCertificateAction(absenceId, prev, data)
    if (next.ok) toast.success(next.message!)
    return next
  })

  return (
    <form onSubmit={submitWithoutReset(action)} className="flex flex-col items-start gap-3">
      <Field
        label={replaces ? "Cambiar el certificado" : "Archivo del certificado"}
        htmlFor="certificate-file"
        helper="PDF o foto, hasta 10 MB."
        error={!state.ok ? state.message : undefined}
      >
        <FileInput id="certificate-file" name="file" accept={HR_FILE_ACCEPT} required />
      </Field>
      <SubmitButton label={replaces ? "Guardar el nuevo" : "Adjuntar certificado"} variant="secondary" pending={pending} className="min-h-11 sm:min-h-0" />
    </form>
  )
}
