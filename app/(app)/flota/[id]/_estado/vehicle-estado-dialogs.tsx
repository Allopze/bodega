"use client"

import * as React from "react"
import { Archive, ArrowCounterClockwise } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { decommissionVehicleAction, reactivateVehicleAction } from "./estado-actions"

/**
 * Baja y reactivación de un equipo, desde su ficha (2026-12-02). Son acciones secundarias: la baja pide
 * motivo y fecha; la reactivación, sólo para el administrador, pide motivo. El servidor valida todo y
 * el botón sólo aparece a quien tiene el permiso (la autorización está en la acción).
 */

interface DecommissionProps {
  vehicleId: string
  code: string
  /** Hoy en Chile, calculado en el servidor: la fecha de la baja no puede ser posterior. */
  today: string
}

export function VehicleDecommissionButton({ vehicleId, code, today }: DecommissionProps) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const [effectiveOn, setEffectiveOn] = React.useState(today)
  const { pending, message, fieldError, run } = useOperation()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    run(
      () => decommissionVehicleAction({ vehicleId, reason, effectiveOn }),
      (result) => {
        toast.success(result.message ?? "Equipo dado de baja")
        setOpen(false)
        setReason("")
      },
    )
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Archive size={14} aria-hidden />
        Dar de baja
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dar de baja {code}</DialogTitle>
            <DialogDescription>
              El equipo deja de recibir órdenes de trabajo y programación preventiva, y conserva su historial. Sólo un administrador lo puede reactivar.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Fecha de la baja" htmlFor="estado-baja-fecha" required error={fieldError("effectiveOn")}>
              <DatePicker id="estado-baja-fecha" value={effectiveOn} onChange={setEffectiveOn} max={today} error={!!fieldError("effectiveOn")} />
            </Field>
            <Field label="Motivo" htmlFor="estado-baja-motivo" required helper="Explica por qué sale de la flota (al menos 10 caracteres)." error={fieldError("reason")}>
              <Textarea
                id="estado-baja-motivo"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={1000}
                error={!!fieldError("reason")}
              />
            </Field>
            {message ? <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p> : null}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Cancelar</Button>
              <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Dando de baja…" : "Dar de baja"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

interface ReactivateProps {
  vehicleId: string
  code: string
}

export function VehicleReactivateButton({ vehicleId, code }: ReactivateProps) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const { pending, message, fieldError, run } = useOperation()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    run(
      () => reactivateVehicleAction({ vehicleId, reason }),
      (result) => {
        toast.success(result.message ?? "Equipo reactivado")
        setOpen(false)
        setReason("")
      },
    )
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <ArrowCounterClockwise size={14} aria-hidden />
        Reactivar equipo
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reactivar {code}</DialogTitle>
            <DialogDescription>
              Excepcional: el equipo vuelve como operativo. Queda auditado con el motivo.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Motivo de la reactivación" htmlFor="estado-reactiva-motivo" required helper="Explica por qué vuelve a la flota (al menos 10 caracteres)." error={fieldError("reason")}>
              <Textarea
                id="estado-reactiva-motivo"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={1000}
                error={!!fieldError("reason")}
              />
            </Field>
            {message ? <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p> : null}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? "Reactivando…" : "Reactivar equipo"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
