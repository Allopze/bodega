"use client"

import * as React from "react"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { SubmitButton } from "@/components/ui/submit-button"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { attachCertificateAction } from "./actions"

export function CertificateForm({ absenceId }: { absenceId: string }) {
  const [state, action, pending] = useFormAction(React.useMemo(() => attachCertificateAction.bind(null, absenceId), [absenceId]))

  React.useEffect(() => {
    if (state.ok) toast.success(state.message ?? "Certificado adjuntado.")
  }, [state])

  return (
    <form onSubmit={submitWithoutReset(action)} className="flex flex-col items-start gap-3">
      <Field label="Archivo del certificado" htmlFor="certificate-file" helper="PDF o foto." error={!state.ok ? state.message : undefined}>
        <FileInput id="certificate-file" name="file" accept="application/pdf,image/jpeg,image/png" required />
      </Field>
      <SubmitButton label="Adjuntar certificado" variant="secondary" pending={pending} className="min-h-11 sm:min-h-0" />
    </form>
  )
}
