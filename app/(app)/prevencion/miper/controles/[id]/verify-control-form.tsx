"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { verifyRiskControlAction } from "../../actions"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { MIPER_EVIDENCE_UPLOAD_URL } from "@/lib/prevention/miper/evidence-url"
import { OperationMessage } from "@/components/prevention/operation-message"

/**
 * Verificación segregada de un control (MIPER-08).
 *
 * `conflicted` lo calcula el servidor con las mismas identidades que valida el
 * servicio: si el actor es quien creó la versión MIPER o responde por el control
 * o por el peligro, el formulario pide la excepción fundamentada en vez de
 * ocultar el botón — el servidor la exige igual, y esconderla dejaba al usuario
 * sin saber por qué no puede verificar.
 */
export function VerifyControlForm({ controlId, expectedVersion, conflicted, canOverride }: {
  controlId: string
  expectedVersion: number
  conflicted: boolean
  canOverride: boolean
}) {
  const [open, setOpen] = useState(false)
  const [effectivenessStatus, setEffectivenessStatus] = useState("effective")
  const [evidencePath, setEvidencePath] = useState("")
  const router = useRouter()
  /* Con `feedback: "message"` y un `onSuccess` que cierra el diálogo, el éxito no
  * lo veía nadie y la ficha seguía mostrando el estado viejo hasta recargar a
   * mano — justo en el acto que más importa auditar. El toast con el mensaje de
   * la acción y el refresh de la ficha cierran las dos cosas. */
  const operation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    operation.run(() => verifyRiskControlAction({
      controlId,
      expectedVersion,
      effectivenessStatus,
      evidenceReference: values.get("evidenceReference"),
      verificationNote: values.get("verificationNote"),
      evidenceUploadId: evidencePath || null,
      segregationExceptionReason: String(values.get("segregationExceptionReason") ?? "") || undefined,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Verificar control</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Verificar control</DialogTitle>
            <DialogDescription>Comprueba si la medida funciona según su estándar. La realiza una persona distinta de quien creó la versión o responde por el control, salvo una excepción autorizada y fundamentada.</DialogDescription>
          </DialogHeader>
          <Field label="Resultado" htmlFor="control-effectiveness">
            <OptionSelect
              id="control-effectiveness"
              value={effectivenessStatus}
              onValueChange={setEffectivenessStatus}
              options={[
                { value: "effective", label: "Eficaz: el control opera según su estándar" },
                { value: "ineffective", label: "Ineficaz: abre una revisión de la MIPER" },
              ]}
            />
          </Field>
          <Field label="Referencia de evidencia" htmlFor="control-evidence" hint="Indica cómo localizar el acta, foto o checklist que respalda esta comprobación (nombre, fecha y ubicación). Si tienes el archivo, adjúntalo abajo.">
            <Input id="control-evidence" name="evidenceReference" required minLength={5} maxLength={3000} />
          </Field>
          <EvidenceField
            label="Archivo de evidencia (opcional)"
            helper="PDF o imagen, hasta 25 MB. Queda ligado a esta verificación."
            uploadUrl={MIPER_EVIDENCE_UPLOAD_URL}
            value={evidencePath}
            onChange={setEvidencePath}
            disabled={operation.pending}
          />
          <p className="text-sm text-[var(--color-text-muted)]">Esta verificación comprueba la eficacia de la medida. Registrar que una actividad del programa se hizo no reemplaza esta comprobación.</p>
          <Field label="Qué se verificó" htmlFor="control-note">
            <Textarea id="control-note" name="verificationNote" required minLength={5} maxLength={3000} />
          </Field>
          {conflicted && (
            <Field
              label="Excepción a la segregación"
              htmlFor="control-exception"
              hint={canOverride
                ? "Creaste esta versión o respondes por el control: fundamenta por qué la verificas igual (mínimo 10 caracteres)."
                : "Creaste esta versión o respondes por el control, y no tienes el permiso de excepción: la verificación la debe hacer otra persona."}
            >
              <Textarea id="control-exception" name="segregationExceptionReason" minLength={10} maxLength={2000} disabled={!canOverride} />
            </Field>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || (conflicted && !canOverride)}>Registrar verificación</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
