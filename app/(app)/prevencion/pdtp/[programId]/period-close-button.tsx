"use client"

import * as React from "react"
import Link from "next/link"
import { LockKey } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { MONTH_LABELS, MONTH_NAMES, chileDateParts } from "@/lib/utils"
import { closePdtpPeriodAction } from "../actions"
import { CloseBlockerList } from "./close-blocker-list"
import { getPdtpCloseBlockersAction } from "./cierres/actions"
import {
  PDTP_EXPERT_REGISTRY_HREF,
  PDTP_MONTHLY_REPORT_LEGAL,
  PDTP_MONTHLY_REPORT_NAME,
  PDTP_NO_EXPERT_NOTICE,
} from "@/lib/services/pdtp/period-closure-notice"
import type { PdtpPeriodCloseBlocker } from "@/lib/services/pdtp/period-closures"

/** Quién firma el informe: quien cierra (es el experto), otra persona, o nadie registrado. */
export type PdtpCloseExpertStatus =
  | { kind: "self"; name: string }
  | { kind: "other"; name: string }
  | { kind: "none" }

type PdtpPeriodCloseButtonProps = {
  programId: string
  worksiteId: string
  /** Año del programa: el cierre siempre corresponde a ese año. */
  year: number
  /** Mes con que parte el selector; sin él, el anterior. */
  initialMonth?: number
  /** «Volver a cerrar» trae a la ficha con el diálogo ya abierto. */
  initialOpen?: boolean
  /** "Hoy" inyectable para fijar el mes por defecto en los tests. */
  now?: Date
  /** PRG-06: quién firma el informe mensual. Sin dato, no se muestra el aviso. */
  expert?: PdtpCloseExpertStatus
  /** PRG-13: bloqueos ya calculados en el servidor para el mes por defecto. */
  initialBlockers?: PdtpPeriodCloseBlocker[]
  /** Quien cierra no siempre aprueba: sin este permiso no se enlaza la bandeja. */
  canApprove?: boolean
  /** Sin permiso en el Departamento de Prevención no se enlaza: se dice a quién pedirlo. */
  canOpenExpertRegistry?: boolean
}

/**
 * Mes por defecto del cierre: **el mes anterior**, en hora de Chile.
 *
 * Es el único que se cierra en la práctica —el mes en curso todavía está
 * ocurriendo— y ofrecerlo por defecto evita el error más caro del formulario:
 * congelar por accidente un mes a medias y tener que reabrirlo. En enero, el
 * mes anterior cae en el año anterior; el selector de mes queda en diciembre y
 * el año lo fija el programa, que es lo que el servicio valida.
 */
export function defaultPdtpClosureMonth(now: Date = new Date()): number {
  const { month } = chileDateParts(now)
  return month === 1 ? 12 : month - 1
}

/**
 * Cierra el mes del programa en una faena: congela la foto (RE-36,
 * indicadores, desvíos y objetivos), bloquea las escrituras manuales de ese mes
 * y, opcionalmente, lo distribuye por correo.
 *
 * El motivo es obligatorio (≥10 caracteres) y el botón queda deshabilitado
 * hasta que lo haya: el fundamento del cierre es lo que un fiscalizador lee
 * meses después junto a la foto, no un trámite.
 */
export function PdtpPeriodCloseButton({ programId, worksiteId, year, initialMonth, initialOpen = false, now, expert, initialBlockers, canApprove = false, canOpenExpertRegistry = false }: PdtpPeriodCloseButtonProps) {
  const [open, setOpen] = React.useState(initialOpen)
  const [month, setMonth] = React.useState(String(initialMonth ?? defaultPdtpClosureMonth(now)))
  const [reason, setReason] = React.useState("")
  const [distribute, setDistribute] = React.useState(true)
  const [pending, startTransition] = React.useTransition()
  // PRG-13: lo que impide cerrar el mes elegido, a la vista antes de pulsar.
  const [defaultMonth] = React.useState(month)
  const [blockers, setBlockers] = React.useState<PdtpPeriodCloseBlocker[] | null>(initialBlockers ?? null)
  const [blockersError, setBlockersError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    if (month === defaultMonth && initialBlockers) {
      setBlockers(initialBlockers)
      setBlockersError(null)
      return
    }
    let cancelled = false
    setBlockers(null)
    setBlockersError(null)
    void getPdtpCloseBlockersAction({ programId, worksiteId, year, month: Number(month) }).then((result) => {
      if (cancelled) return
      if (result.ok) setBlockers(result.blockers)
      else setBlockersError(result.message)
    })
    return () => { cancelled = true }
  }, [open, month, defaultMonth, programId, worksiteId, year, initialBlockers])

  const blocked = (blockers?.length ?? 0) > 0

  function submit() {
    startTransition(async () => {
      const { toast } = await import("@/lib/toast")
      const result = await closePdtpPeriodAction({
        programId,
        worksiteId,
        year,
        month: Number(month),
        reason,
        distribute,
      })
      if (result.ok) {
        const name = MONTH_NAMES[Number(month) - 1]!
        toast.success(`${name.charAt(0).toUpperCase()}${name.slice(1)} ${year} cerrado.`)
        setOpen(false)
        setReason("")
      } else {
        toast.error(result.message ?? "No se pudo cerrar el mes.")
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost">
          <LockKey size={14} className="mr-1" />
          Cerrar mes
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cerrar el mes de esta faena</DialogTitle>
          <DialogDescription>
            Se congela el {PDTP_MONTHLY_REPORT_NAME.toLowerCase()} ({PDTP_MONTHLY_REPORT_LEGAL}): una copia del programa
            tal como está hoy —planilla RE-36, indicadores, desvíos y avance por objetivo—. El mes deja de admitir cargas
            manuales hasta que alguien lo reabra con un motivo.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Field label="Mes que se cierra" htmlFor="pdtp-close-month">
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger id="pdtp-close-month" className="h-9 text-sm" aria-label="Mes que se cierra">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTH_LABELS.map((label, index) => (
                  <SelectItem key={label} value={String(index + 1)}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {blockersError && <p role="status" className="text-xs text-[var(--color-text-muted)]">{blockersError}</p>}
          {blocked && (
            <Callout tone="warning" role="alert" title="Bloquea el cierre">
              <CloseBlockerList blockers={blockers!} canApprove={canApprove} />
            </Callout>
          )}

          <Field label="Fundamento del cierre" htmlFor="pdtp-close-reason">
            <Textarea
              id="pdtp-close-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={10}
              rows={3}
              placeholder="Qué revisaste y con quién, por ejemplo: evidencias del mes revisadas con la jefatura de faena."
            />
          </Field>

          {expert && <ExpertSignatureNote expert={expert} canOpenRegistry={canOpenExpertRegistry} />}

          <Checkbox
            id="pdtp-close-distribute"
            label="Avisar por correo a jefatura, responsables y comité paritario de la faena"
            checked={distribute}
            onChange={(event) => setDistribute(event.target.checked)}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancelar</Button>
          <Button type="button" onClick={submit} disabled={pending || blocked || reason.trim().length < 10}>
            Cerrar mes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ExpertSignatureNote({ expert, canOpenRegistry }: { expert: PdtpCloseExpertStatus; canOpenRegistry: boolean }) {
  if (expert.kind === "self") {
    return <p className="text-xs text-[var(--color-text-muted)]">Firmas el informe como experto en prevención ({expert.name}).</p>
  }
  if (expert.kind === "other") {
    return (
      <p className="text-xs text-[var(--color-text-muted)]">
        El informe quedará pendiente de la firma de {expert.name}, experto en prevención vigente.
      </p>
    )
  }
  return (
    <p className="text-xs text-[var(--color-warning-ink)]">
      {canOpenRegistry ? (
        <>
          {PDTP_NO_EXPERT_NOTICE}.{" "}
          <Link href={PDTP_EXPERT_REGISTRY_HREF} className="inline-flex min-h-6 items-center font-medium underline pointer-coarse:min-h-11">Ir al Departamento de Prevención</Link>
        </>
      ) : "Sin experto registrado. Pide a Prevención que lo registre."}
    </p>
  )
}
