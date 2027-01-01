"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { EquipmentStage, SYSTEM_MARK_LABELS, SystemMarkIcon, SystemToggles } from "@/components/fleet/equipment-stage"
import { OT_STATE_META } from "@/components/mantencion/jefatura/ot/ot-labels"
import { NewWorkOrderSheet, type NewOtSheetProps } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { EquipmentDrawing } from "@/lib/fleet/equipment-drawing"
import { equipmentSystemLabel, equipmentSystemsText, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { formatReading } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import type { FichaWorkSummary } from "@/lib/services/vehicle-ficha-summary"
import { cn, countOf, formatDate } from "@/lib/utils"
import { OrdersPanel, SystemPanel } from "./orders-panel"
import { marksOf, returnToWork, workingLegend } from "./overview-model"
import { PreventiveCard, type PreventiveSummary } from "./preventive-card"
import { Unavailable } from "./summary-card"

type Preset = NonNullable<NewOtSheetProps["preset"]>

export interface VehicleOverviewProps {
  code: string
  /** «Scania P 410 B · 2023 · Ampliroll». */
  title: string
  /** Usa orugas: la parte se llama así y no «Neumáticos». */
  tracked: boolean
  /** El dibujo de su modelo; `null` si no hay: quedan los botones de las partes. */
  drawing: EquipmentDrawing | null
  today: string
  unit: MantUnit
  /** Órdenes, trabajos y repuestos. `null` sin permiso de OT (no se habla de órdenes); «failed» si no se pudieron leer. */
  work: FichaWorkSummary | "failed" | null
  /** Lo que necesita «Nueva orden»; `null` si quien mira no puede pedirla o el equipo no la admite. */
  newOrder: NewOtSheetProps | null
  historyHref: string
  preventive: PreventiveSummary | null
  /** Estado del equipo, responsable y su historial. */
  stateLine: React.ReactNode
  documents: React.ReactNode
  /** Combustible y última posición: van al pie, o en la columna derecha si queda corta. */
  others: React.ReactNode[]
}

/**
 * El Resumen de la ficha con el camión como protagonista (diseño aprobado el 2026-12-31). Tocar una parte, en el dibujo o en los botones,
 * cambia la lista de órdenes por lo de esa parte; desde ahí se pide una orden con la parte ya elegida.
 *
 * En el teléfono las dos columnas se abren (`contents`) y el orden lo ponen las clases `order-*`: el camión, lo que tiene pendiente, la
 * preventiva y lo demás.
 */
export function VehicleOverview({
  code, title, tracked, drawing, today, unit, work, newOrder, historyHref, preventive, stateLine, documents, others,
}: VehicleOverviewProps) {
  const router = useRouter()
  const [active, setActive] = React.useState<EquipmentSystem | null>(null)
  const [highlighted, setHighlighted] = React.useState<EquipmentSystem | null>(null)
  const [preset, setPreset] = React.useState<Preset>({ repair: true, maintenance: false })
  const [creating, setCreating] = React.useState(false)
  const truck = React.useRef<HTMLElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)
  const heading = React.useRef<HTMLHeadingElement>(null)
  // El panel cambió desde adentro: el botón que se usó ya no existe y el foco caería al principio de la página.
  const followPanel = React.useRef(false)
  React.useEffect(() => {
    if (!followPanel.current) return
    followPanel.current = false
    heading.current?.focus({ preventScroll: true })
  }, [active])

  const known = work === "failed" ? null : work
  const orders = known?.orders ?? []
  const notes = known?.notes ?? []
  const marks = marksOf(orders)
  const levels = new Set(marks.values())
  const back = returnToWork(orders, today)
  const ordersOf = (system: EquipmentSystem) => orders.filter((order) => order.systems.includes(system))
  // Una parte sin marca puede tener igual una orden abierta: una mantención, o una reparación terminada que espera recepción.
  const openOrdersOf = (system: EquipmentSystem) => {
    const count = ordersOf(system).length
    return count === 0 ? "sin órdenes abiertas" : countOf(count, "orden abierta", "órdenes abiertas")
  }
  const create = (next: Partial<Preset>) => {
    setPreset({ repair: true, maintenance: false, ...next })
    setCreating(true)
  }
  const createFor = newOrder ? (systems: EquipmentSystem[]) => () => create({ affectedSystems: systems }) : null
  const hint = createFor ? "Toca una parte para ver sus trabajos o crear una orden." : "Toca una parte para ver sus trabajos."

  const showTruck = (when: (box: DOMRect) => boolean) => {
    const box = truck.current?.getBoundingClientRect()
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (box && when(box)) truck.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" })
  }
  const select = (system: EquipmentSystem | null) => {
    setActive(system)
    setHighlighted(null)
    if (!system || window.innerWidth >= 1024) return
    // En el teléfono el panel va justo bajo el camión: si quedó fuera de la vista, se sube el camión al borde para ver los dos a la vez.
    requestAnimationFrame(() => {
      const top = panel.current?.getBoundingClientRect().top ?? 0
      if (top > window.innerHeight - 300) showTruck(() => true)
    })
  }

  const selectInside = (system: EquipmentSystem | null) => {
    followPanel.current = true
    select(system)
  }

  const alt = `${code}${title ? `, ${title}` : ""}, visto de costado.${known ? ` ${marks.size ? `Con falla: ${equipmentSystemsText([...marks.keys()], { tracked })}.` : "Sin fallas pendientes."}` : ""}`
  // Con poco que listar la columna derecha queda corta: combustible y posición suben a ese espacio.
  const rightIsShort = orders.length + notes.length <= 1

  return (
    <>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <Card ref={truck} as="section" variant="floating" aria-label="El equipo" className="order-1 scroll-mt-20 overflow-hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 pb-3 pt-4">
              <h2 className="text-h2 text-[var(--color-text)]">{title || code}</h2>
              {back && (
                <p className="text-sm text-[var(--color-text-muted)]">
                  {back.overdue ? "Debía volver a trabajar: " : "Vuelve a trabajar: "}
                  <span className={cn("font-semibold", back.overdue ? "text-[var(--color-warning-ink)]" : "text-[var(--color-text)]")}>{formatDate(back.date)}</span> (estimado)
                </p>
              )}
            </div>
            {drawing && (
              <EquipmentStage
                drawing={drawing}
                code={code}
                tracked={tracked}
                alt={alt}
                marks={marks}
                active={active}
                highlighted={highlighted}
                onSelect={known ? select : undefined}
                labels={known !== null}
                hint={openOrdersOf}
                labelDetail={(system) => {
                  const [order] = ordersOf(system)
                  return order ? <MetaBadge meta={OT_STATE_META[order.status]} size="sm" /> : <span className="text-xs font-normal text-[var(--color-text-muted)]">sin órdenes</span>
                }}
              />
            )}
            {known && (
              <div className={cn("px-5 pb-5 pt-3.5", drawing && "border-t border-[var(--color-border)]")}>
                <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]">
                  {levels.has("stopped") && <span className="inline-flex items-center gap-1.5"><SystemMarkIcon mark="stopped" />{SYSTEM_MARK_LABELS.stopped}</span>}
                  {levels.has("working") && <span className="inline-flex items-center gap-1.5"><SystemMarkIcon mark="working" />{workingLegend(orders)}</span>}
                  <span className={cn("max-sm:hidden", marks.size > 0 && "sm:ml-auto")}>{hint}</span>
                </div>
                {/* En el teléfono, lo que se viene a hacer va primero y sin bajar. */}
                {createFor && <Button variant="primary" className="mb-3 w-full sm:hidden" aria-haspopup="dialog" onClick={createFor([])}><Plus size={14} className="mr-1.5" aria-hidden />Crear orden</Button>}
                <p className="mb-2 text-xs text-[var(--color-text-muted)] sm:hidden">{hint}</p>
                <SystemToggles label={`Partes de ${code}`} pressed={new Set(active ? [active] : [])} onToggle={(system) => select(system === active ? null : system)} marks={marks} tracked={tracked} />
              </div>
            )}
            {drawing?.credit && (
              <p className="border-t border-[var(--color-border)] px-5 py-2 text-xs text-[var(--color-text-subtle)]">
                Cabina basada en <a href={drawing.credit.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">«{drawing.credit.title}»</a>, de {drawing.credit.author} (CC BY 4.0).
              </p>
            )}
          </Card>
          {(preventive || stateLine) && (
            <Card as="section" variant="floating" aria-label="Mantención preventiva y estado" className="order-3 px-5 py-4">
              <PreventiveCard
                summary={preventive}
                footer={stateLine}
                onCreate={newOrder && preventive?.progress ? () => create({
                  repair: false, maintenance: true,
                  maintenanceItems: [`Mantención de los ${formatReading(preventive.progress!.next, unit)}${preventive.interval !== null ? ` (servicio de ${formatReading(preventive.interval, unit)})` : ""}`],
                }) : undefined}
              />
            </Card>
          )}
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-5">
          {work && (
            <Card as="section" variant="floating" aria-label="Órdenes de trabajo" className="order-2 p-5">
              <p role="status" className="sr-only">{active ? `${equipmentSystemLabel(active, { tracked })}: ${openOrdersOf(active)}` : ""}</p>
              <div ref={panel}>
                {work === "failed" && <><h2 className="mb-1 text-h3 text-[var(--color-text)]">Órdenes abiertas</h2><Unavailable /></>}
                {known && (active
                  ? <SystemPanel
                      key={active} headingRef={heading} system={active} tracked={tracked} orders={ordersOf(active)} notes={notes} works={known.works.filter((item) => item.systems.includes(active))}
                      unit={unit} historyHref={historyHref} onBack={() => selectInside(null)} onCreate={createFor?.([active])}
                    />
                  : <OrdersPanel headingRef={heading} orders={orders} notes={notes} tracked={tracked} onHighlight={setHighlighted} onSelect={selectInside} onCreate={createFor?.([])} />)}
              </div>
            </Card>
          )}
          {documents && <Card as="section" variant="floating" aria-label="Documentos" className="order-4 p-5">{documents}</Card>}
          {rightIsShort && others.map((card, index) => <div key={index} className="order-5">{card}</div>)}
        </div>
      </div>

      {!rightIsShort && others.length > 0 && <div className="mt-5 grid items-stretch gap-5 md:grid-cols-2">{others.map((card, index) => <div key={index}>{card}</div>)}</div>}

      {newOrder && (
        <NewWorkOrderSheet
          {...newOrder}
          preset={preset}
          open={creating}
          onOpenChange={setCreating}
          onCreated={() => {
            setActive(null)
            router.refresh()
            // Al cerrarse, el diálogo devuelve el foco (y la pantalla) al botón; después de eso se vuelve al camión, donde se ve la falla nueva.
            // Si ese botón era de la parte elegida ya no existe: el foco va a la lista, que ahora trae la orden.
            setTimeout(() => {
              if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
              showTruck((box) => box.top < 0 || box.top > window.innerHeight / 2)
            }, 420)
          }}
        />
      )}
    </>
  )
}
