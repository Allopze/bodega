"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus, Signature } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import {
  NO_MIPER_POSITION_NOTICE,
  RISK_INFO_BLOCKS,
  RISK_INFO_MEDIUMS,
  RISK_INFO_MEDIUM_LABELS,
  RISK_INFO_REASONS,
  RISK_INFO_REASON_LABELS,
  type RiskInfoContent,
} from "@/lib/prevention/risk-information"
import { SIGNATURE_PRESENCE_NOTICE } from "@/lib/prevention/signatures"
import { hazardClassLabel, substanceEvidenceUrl, substanceItemsOf, substancesNotesDraft } from "@/lib/prevention/substances"
import { recordRiskInformationAction } from "@/app/(app)/prevencion/informacion-riesgos/actions"

const RISK_LEVEL_LABELS: Record<string, string> = { tolerable: "Tolerable", moderate: "Moderado", important: "Importante", intolerable: "Intolerable" }

export interface RiskInformationFormProps {
  workerId: string
  workerName: string
  content: RiskInfoContent
  /** Registro pendiente (alta, traslado, cambio de proceso) que este formulario completa. */
  pendingRecordId?: string | null
  defaultReason?: (typeof RISK_INFO_REASONS)[number]
  informerName: string
  informerRole: string
  /** El inicio de labores ya se conoce (Talana o alta); si no, se pide a mano. */
  workStartKnown: boolean
  triggerLabel: string
  triggerVariant?: "primary" | "secondary"
  /** Fecha en que la persona ya firmó en el acta de trabajador nuevo (firma efectiva): no se le pide firmar de nuevo. */
  actaSignedOn?: string | null
}

export function RiskInformationForm({
  workerId, workerName, content, pendingRecordId = null, defaultReason = "ingreso", informerName, informerRole, workStartKnown, triggerLabel, triggerVariant = "primary", actaSignedOn = null,
}: RiskInformationFormProps) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(recordRiskInformationAction, { keep: ["informerName", "informerRole", "substancesNotes", "manualWorkStartedOn"] })
  const kept = keptValues(state)
  const handled = React.useRef<typeof state | null>(null)

  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Información de riesgos registrada.")
    setOpen(false)
    router.refresh()
  }, [state, router])

  const risks = content.riesgos
  // Bloque N°4: sustancias del puesto según el catálogo de «Sustancias y lodos».
  const substanceItems = substanceItemsOf(content.sustancias)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} className="min-h-11 sm:min-h-0">
          <Plus size={14} aria-hidden="true" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Información de riesgos laborales de {workerName}</DialogTitle>
          <DialogDescription>
            Art. 15 DS 44: se informa a la persona, antes de iniciar labores y ante cambios de proceso, tecnología, materiales o sustancias, los riesgos de su puesto. Lo que ves abajo queda guardado tal como está hoy.
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="space-y-5">
          <input type="hidden" name="workerId" value={workerId} />
          {pendingRecordId && <input type="hidden" name="pendingRecordId" value={pendingRecordId} />}

          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}

          <section className="space-y-2" aria-labelledby="ri-lugar">
            <h3 id="ri-lugar" className="text-sm font-semibold">N°1 · {RISK_INFO_BLOCKS[0].title}</h3>
            <p className="text-sm text-[var(--color-text-muted)]">
              {content.lugar.worksiteName}{content.lugar.address ? ` · ${content.lugar.address}` : ""}
              {content.lugar.positionName ? ` · Puesto: ${content.lugar.positionName}` : " · La persona no tiene cargo registrado"}
            </p>
            <Checkbox name="check.lugar" label={RISK_INFO_BLOCKS[0].checkLabel} />
          </section>

          <section className="space-y-2" aria-labelledby="ri-riesgos">
            <h3 id="ri-riesgos" className="text-sm font-semibold">N°2 · {RISK_INFO_BLOCKS[1].title}</h3>
            {risks.linked ? (
              <p className="text-xs text-[var(--color-text-subtle)]">MIPER vigente de la faena, versión {risks.matrixVersion}, puesto «{risks.riskPositionName}».</p>
            ) : (
              <Callout tone="warning">{NO_MIPER_POSITION_NOTICE}</Callout>
            )}
            {risks.items.length > 0 && (
              <ul className="max-h-56 space-y-2 overflow-y-auto rounded-md border border-[var(--color-border)] p-3 text-sm">
                {risks.items.map((item, index) => (
                  <li key={`${item.hazard}-${index}`}>
                    <p className="font-medium">{item.hazard}{item.level ? ` · ${RISK_LEVEL_LABELS[item.level] ?? item.level}` : ""}</p>
                    {item.risk && <p className="text-[var(--color-text-muted)]">Riesgo: {item.risk}{item.probableDamage ? ` · Daño probable: ${item.probableDamage}` : ""}</p>}
                    {item.controls.length > 0 && <p className="text-[var(--color-text-muted)]">Medidas: {item.controls.join("; ")}</p>}
                  </li>
                ))}
              </ul>
            )}
            {risks.emergencyPlan ? (
              <p className="text-sm text-[var(--color-text-muted)]">Plan de emergencia: {risks.emergencyPlan.title} (versión {risks.emergencyPlan.version}).</p>
            ) : (
              <Callout tone="warning">La faena no tiene un plan de emergencia aprobado: informa las vías de evacuación y los mecanismos de actuación de manera verbal y déjalo anotado en el registro.</Callout>
            )}
            <Checkbox name="check.riesgos" label={RISK_INFO_BLOCKS[1].checkLabel} />
          </section>

          <section className="space-y-2" aria-labelledby="ri-pts">
            <h3 id="ri-pts" className="text-sm font-semibold">N°3 · {RISK_INFO_BLOCKS[2].title}</h3>
            {content.pts.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-[var(--color-text-muted)]">
                {content.pts.map((doc) => <li key={doc.documentId}>{doc.internalCode ? `${doc.internalCode} · ` : ""}{doc.title}</li>)}
              </ul>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]">No hay procedimientos de trabajo seguro vigentes para esta faena en la biblioteca.</p>
            )}
            <Checkbox name="check.pts" label={RISK_INFO_BLOCKS[2].checkLabel} />
          </section>

          <section className="space-y-2" aria-labelledby="ri-sustancias">
            <h3 id="ri-sustancias" className="text-sm font-semibold">N°4 · {RISK_INFO_BLOCKS[3].title}</h3>
            {substanceItems.length > 0 ? (
              <ul className="space-y-1 rounded-md border border-[var(--color-border)] p-3 text-sm">
                {substanceItems.map((item) => {
                  const url = substanceEvidenceUrl(item.sdsPath)
                  return (
                    <li key={item.id}>
                      <span className="font-medium">{item.name}</span>
                      {item.unNumber ? ` · ${item.unNumber}` : ""}
                      {item.hazardClasses.length > 0 ? ` · ${item.hazardClasses.map(hazardClassLabel).join("; ")}` : ""}
                      {" · "}
                      {url ? <a className="underline" href={url} target="_blank" rel="noreferrer">Hoja de datos{item.sdsVersion ? ` (versión ${item.sdsVersion})` : ""}</a> : <span className="text-[var(--color-warning-ink)]">Sin hoja de datos cargada</span>}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]">El puesto no tiene sustancias peligrosas registradas en «Sustancias y lodos».</p>
            )}
            <Checkbox name="check.sustancias" label={RISK_INFO_BLOCKS[3].checkLabel} />
            <Field label="Sustancias y hojas de datos entregadas" htmlFor="ri-substances" helper="Nombra las sustancias o escribe «No aplica al puesto».">
              <Textarea id="ri-substances" name="substancesNotes" rows={Math.min(Math.max(substanceItems.length, 2), 6)} maxLength={1000} defaultValue={kept("substancesNotes") ?? (substanceItems.length > 0 ? substancesNotesDraft(substanceItems) : undefined)} />
            </Field>
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Motivo" htmlFor="ri-reason" required>
              <OptionSelect id="ri-reason" name="reason" defaultValue={defaultReason} options={RISK_INFO_REASONS.map((value) => ({ value, label: RISK_INFO_REASON_LABELS[value] }))} />
            </Field>
            <Field label="Medio" htmlFor="ri-medium" required>
              <OptionSelect id="ri-medium" name="medium" defaultValue="presencial" options={RISK_INFO_MEDIUMS.map((value) => ({ value, label: RISK_INFO_MEDIUM_LABELS[value] }))} />
            </Field>
            <Field label="Quien informa" htmlFor="ri-informer" required error={fieldError("informerName")}>
              <Input id="ri-informer" name="informerName" defaultValue={kept("informerName") ?? informerName} autoComplete="off" />
            </Field>
            <Field label="Cargo de quien informa" htmlFor="ri-informer-role" required error={fieldError("informerRole")}>
              <Input id="ri-informer-role" name="informerRole" defaultValue={kept("informerRole") ?? informerRole} autoComplete="off" />
            </Field>
            {!workStartKnown && (
              <Field label="Inicio de labores" htmlFor="ri-start" helper="No hay contrato en Talana ni alta registrada: indica desde cuándo trabaja. Sin ella no se puede comprobar si se informó antes de iniciar labores.">
                <DatePicker id="ri-start" name="manualWorkStartedOn" defaultValue={kept("manualWorkStartedOn")} />
              </Field>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-xs text-[var(--color-text-subtle)]">{SIGNATURE_PRESENCE_NOTICE}</p>
            {actaSignedOn ? (
              <Callout tone="success" title="Firma de la persona trabajadora">
                Ya firmó en el acta de trabajador nuevo ({formatDate(actaSignedOn)}): no hace falta que firme de nuevo.
              </Callout>
            ) : (
              <SignatureCapture name="firmaTrabajador" title="Firma de la persona trabajadora" defaultSignerName={workerName} signerNameEditable={false} allowUnable showPresenceNotice={false} />
            )}
            <SignatureCapture name="firmaInformante" title="Firma de quien informa" defaultSignerName={informerName} allowUnable showPresenceNotice={false} />
          </div>

          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>Cancelar</Button>
            </DialogClose>
            <SubmitButton label="Registrar información" loadingLabel="Registrando… " pending={pending}>
              <Signature size={14} aria-hidden="true" />
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
