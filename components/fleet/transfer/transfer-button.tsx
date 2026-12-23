"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { listTransferCandidatesAction } from "@/app/(app)/flota/traslados/actions"
import { toast } from "@/lib/toast"
import { TransferDialog } from "./transfer-dialog"

type Loaded = Extract<Awaited<ReturnType<typeof listTransferCandidatesAction>>, { ok: true }>["data"]

/**
 * La apertura del modal de traslado, sin botón: la usan tanto el botón suelto como el menú de
 * acciones de la ficha del equipo (UIUX-198). La lista de equipos se pide al abrir (no al pintar
 * la página): así refleja el estado de ese momento y la página no carga toda la flota para una
 * acción que casi nadie toca a la vez.
 */
export function useVehicleTransfer({ initialVehicleId, awayHref, title }: { initialVehicleId?: string; awayHref?: string; title?: string } = {}) {
  const [loading, setLoading] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  const [loaded, setLoaded] = React.useState<{ data: Loaded; key: number } | null>(null)

  async function openDialog() {
    setLoading(true)
    try {
      const result = await listTransferCandidatesAction()
      if (!result.ok) { toast.error(result.message); return }
      // Cada apertura monta el modal de cero (`key`): no hereda marcas, filtros ni errores de la anterior.
      setLoaded((current) => ({ data: result.data, key: (current?.key ?? 0) + 1 }))
      setOpen(true)
    } catch {
      toast.error("No se pudieron cargar los equipos. Inténtalo de nuevo.")
    } finally {
      setLoading(false)
    }
  }

  const dialog = loaded ? (
    <TransferDialog
      key={loaded.key} open={open} onOpenChange={setOpen}
      candidates={loaded.data.candidates} worksites={loaded.data.worksites} window={loaded.data.window}
      initialVehicleId={initialVehicleId} awayHref={awayHref} title={title}
    />
  ) : null

  return { openDialog, loading, dialog }
}

/**
 * Entrada de «Trasladar equipos». `initialVehicleId` (desde la ficha de un equipo) abre el modal
 * con ese equipo ya marcado. `title` es el título del modal: la ficha lo abre como «Cambiar faena»;
 * la lista, como «Trasladar equipos». `awayHref` (también desde la ficha) es adónde ir si el equipo
 * pasa a una faena que quien traslada no administra.
 */
export function TransferButton({ initialVehicleId, awayHref, label = "Trasladar equipos", title, variant }: {
  initialVehicleId?: string
  awayHref?: string
  label?: string
  title?: string
  variant?: React.ComponentProps<typeof Button>["variant"]
}) {
  const transfer = useVehicleTransfer({ initialVehicleId, awayHref, title })
  return (
    <>
      <Button type="button" variant={variant} onClick={transfer.openDialog} loading={transfer.loading}>{label}</Button>
      {transfer.dialog}
    </>
  )
}
