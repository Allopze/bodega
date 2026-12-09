"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  PROGRAM_DIFFUSION_MEDIA,
  PROGRAM_DIFFUSION_MEDIUM_LABEL,
  programDiffusionGaps,
  type ProgramDiffusionMedium,
  type ProgramDiffusionRecord,
  type ProgramRemissionRecord,
} from "@/lib/prevention/pdtp/program-diffusion"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { recordProgramDiffusionAction, recordProgramRemissionAction } from "../actions/program-acknowledgments"

/**
 * Los dos registros que el art. 8 inc. 3 del DS 44 pide del programa (PRG-04):
 * la difusión a la dotación antes de implementarlo (medio, fecha, quién) y el
 * ejemplar remitido al comité paritario. Ninguno bloquea la activación; con el
 * programa ya activo y alguno faltante, la ficha lo dice: «Activado sin difusión
 * registrada».
 */
export function ProgramDiffusionRecords({ programId, programActive, diffusion, remissions, activeCommitteeCount, canRecord }: {
  programId: string
  programActive: boolean
  diffusion: ProgramDiffusionRecord | null
  remissions: ProgramRemissionRecord[]
  activeCommitteeCount: number
  canRecord: boolean
}) {
  const router = useRouter()
  const operation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const gaps = programDiffusionGaps({ programActive, diffusion, remissions, activeCommitteeCount })
  const [diffusedOn, setDiffusedOn] = React.useState(todayInChile())
  const [medium, setMedium] = React.useState<ProgramDiffusionMedium | "">("")
  const [note, setNote] = React.useState("")
  const [deliveredOn, setDeliveredOn] = React.useState(todayInChile())
  const [receivedBy, setReceivedBy] = React.useState("")

  return (
    <Card as="section" aria-labelledby="pdtp-diffusion-records-title" className="p-4">
      <h2 id="pdtp-diffusion-records-title" className="text-sm font-semibold text-[var(--color-text)]">Difusión y remisión al comité</h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        El art. 8 del DS 44 pide difundir el programa antes de implementarlo (avisos visibles o correo) y remitir un ejemplar al comité paritario, con registro.
      </p>

      {gaps.activatedWithout && (
        <Callout tone="warning" className="mt-3" title="Activado sin difusión registrada">
          {gaps.missingDiffusion && gaps.missingRemission
            ? "Falta registrar la difusión a la dotación y la remisión al comité."
            : gaps.missingDiffusion ? "Falta registrar la difusión a la dotación." : "Falta registrar la remisión al comité."}
          {canRecord ? " Regístralas abajo." : ""}
        </Callout>
      )}

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="pdtp-diffusion-dotacion" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="pdtp-diffusion-dotacion" className="text-sm font-medium">Difusión a la dotación</h3>
            <MetaBadge meta={diffusion ? { label: "Registrada", variant: "success" } : { label: "Sin registrar", variant: "warning" }} />
          </div>
          {diffusion ? (
            <p className="text-sm text-[var(--color-text)]">
              {formatDate(diffusion.diffusedOn)} · {PROGRAM_DIFFUSION_MEDIUM_LABEL[diffusion.medium]}
              <span className="block text-xs text-[var(--color-text-muted)]">
                {diffusion.recordedByName ? `La registró ${diffusion.recordedByName} el ${formatDateTime(diffusion.recordedAt)}` : `Registrada el ${formatDateTime(diffusion.recordedAt)}`}
                {diffusion.note ? ` · ${diffusion.note}` : ""}
              </span>
              {programActive && diffusion.afterActivation && (
                <span className="mt-1 block text-xs text-[var(--color-warning-ink)]">
                  La difusión es de la fecha de activación o posterior: el art. 8 la pide antes de implementar el programa.
                </span>
              )}
            </p>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">Todavía no se registra cómo ni cuándo se difundió el programa.</p>
          )}
          {canRecord && (
            <form
              className="space-y-3 border-t border-[var(--color-border)] pt-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (!medium) return
                operation.run(() => recordProgramDiffusionAction({ programId, diffusedOn, medium, note: note.trim() || undefined }), () => setNote(""))
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fecha" htmlFor="pdtp-diffusion-date" required>
                  <DatePicker id="pdtp-diffusion-date" value={diffusedOn} onChange={setDiffusedOn} max={todayInChile()} />
                </Field>
                <Field label="Medio" htmlFor="pdtp-diffusion-medium" required>
                  <Select value={medium} onValueChange={(value) => setMedium(value as ProgramDiffusionMedium)}>
                    <SelectTrigger id="pdtp-diffusion-medium"><SelectValue placeholder="Elige el medio" /></SelectTrigger>
                    <SelectContent>
                      {PROGRAM_DIFFUSION_MEDIA.map((item) => (
                        <SelectItem key={item} value={item}>{PROGRAM_DIFFUSION_MEDIUM_LABEL[item]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label="Detalle" htmlFor="pdtp-diffusion-note" hint="Dónde se publicó el aviso o a quiénes llegó el correo">
                <Input id="pdtp-diffusion-note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
              </Field>
              <Button type="submit" size="sm" className="min-h-11 sm:min-h-0" loading={operation.pending} disabled={!medium}>
                {diffusion ? "Registrar otra difusión" : "Registrar difusión"}
              </Button>
            </form>
          )}
        </section>

        <section aria-labelledby="pdtp-diffusion-cphs" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="pdtp-diffusion-cphs" className="text-sm font-medium">Remitido al comité paritario</h3>
            <MetaBadge meta={remissions.length > 0
              ? { label: "Registrada", variant: "success" }
              : activeCommitteeCount === 0 ? { label: "Sin comité activo", variant: "neutral" } : { label: "Sin registrar", variant: "warning" }} />
          </div>
          {remissions.length > 0 ? (
            <ul className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
              {remissions.map((remission) => (
                <li key={remission.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
                  <span className="font-medium">{remission.committeeName}</span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {formatDate(remission.deliveredOn)}{remission.receivedByName ? ` · lo recibió ${remission.receivedByName}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">
              {activeCommitteeCount === 0
                ? "No hay comités paritarios activos a quienes remitir el programa (las faenas con Delegado de seguridad no entran aquí)."
                : "Todavía no se registra la remisión de un ejemplar a los comités."}
            </p>
          )}
          {canRecord && activeCommitteeCount > 0 && remissions.length === 0 && (
            <form
              className="space-y-3 border-t border-[var(--color-border)] pt-3"
              onSubmit={(event) => {
                event.preventDefault()
                operation.run(() => recordProgramRemissionAction({ programId, deliveredOn, receivedByName: receivedBy.trim() || undefined }), () => setReceivedBy(""))
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fecha de remisión" htmlFor="pdtp-remission-date" required>
                  <DatePicker id="pdtp-remission-date" value={deliveredOn} onChange={setDeliveredOn} max={todayInChile()} />
                </Field>
                <Field label="Quién la recibió" htmlFor="pdtp-remission-received" hint="Nombre de quien recibe por el comité">
                  <Input id="pdtp-remission-received" value={receivedBy} maxLength={120} onChange={(event) => setReceivedBy(event.target.value)} />
                </Field>
              </div>
              <Button type="submit" size="sm" className="min-h-11 sm:min-h-0" loading={operation.pending}>
                Registrar remisión a los comités
              </Button>
            </form>
          )}
        </section>
      </div>
    </Card>
  )
}
