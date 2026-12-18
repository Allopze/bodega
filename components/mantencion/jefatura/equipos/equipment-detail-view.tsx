"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { CaretDown, PencilSimple } from "@phosphor-icons/react"
import { VehiclePurchasesCard } from "@/components/fleet/vehicle-purchases-card"
import { Button } from "@/components/ui/button"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader, type BreadcrumbItem } from "@/components/ui/page-header"
import { useXlsxExport } from "@/components/ui/export-button"
import { usePdfDownload } from "@/components/ui/pdf-download-button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { NewWorkOrderCta, type NewOtSheetProps } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import { updateEquipmentPlanAction } from "@/app/(app)/mantencion/equipos/actions"
import { exportEquipmentHistoryAction } from "@/app/(app)/mantencion/equipos/[id]/actions"
import { useVehicleEditor } from "@/app/(app)/flota/[id]/_ficha/vehicle-edit-button"
import { useVehicleOwnershipEditor } from "@/app/(app)/flota/[id]/_ficha/vehicle-ownership-button"
import { toast } from "@/lib/toast"
import { EquipmentPlanForm } from "./equipment-plan-form"
import { EMPTY_PRIOR_PREVENTIVE, EquipmentPriorPreventiveFields } from "./equipment-prior-preventive-fields"
import { EquipmentHistoryList } from "./equipment-history-list"
import { EquipmentInsuranceCard, insuranceNeedsAttention } from "./equipment-insurance-card"
import { EquipmentLifeSection } from "./equipment-life-section"
import { EquipmentPartsCard } from "./equipment-parts-card"
import { EquipmentPlanCard, EquipmentStatusCard } from "./equipment-read-sections"
import { EquipmentTelematicsCard } from "./equipment-telematics-card"
import type { EquipmentDetailData, EquipmentEditData } from "./equipment-detail-types"

/**
 * Tras incorporar un vehículo que ya estaba en la flota, el alta redirige aquí con `?incorporado=1` (UI-EQ-1): se avisa una
 * vez y se limpia la URL. Va en su propio límite de Suspense porque `useSearchParams` lo exige, y no pinta nada.
 */
function IncorporationNotice({ code }: { code: string }) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const incorporated = searchParams.get("incorporado") === "1"
  const announcedRef = React.useRef(false)
  React.useEffect(() => {
    if (!incorporated || announcedRef.current) return
    announcedRef.current = true
    toast.success(`${code} ya estaba en la flota: se incorporó a Mantención.`)
    router.replace(pathname, { scroll: false })
  }, [incorporated, code, pathname, router])
  return null
}

/** «Más acciones» (atributo `data-mant-acciones`) al que vuelve el foco tras cerrar el plan: la cabecera existe dos veces (escritorio y móvil). */
function focusVisibleMoreActions() {
  const trigger = Array.from(document.querySelectorAll<HTMLElement>("[data-mant-acciones]")).find((el) => el.getClientRects().length > 0)
  trigger?.focus()
}

/**
 * «Más acciones» de la cabecera de la ficha (UI-FIC-7 B, UI-TRV-16): lo que no es la tarea de todos los días. La
 * cabecera sólo muestra «Crear orden de trabajo»; el resto va aquí, como en la ficha de la OT. Los diálogos de la
 * identidad y del propietario se dibujan fuera del menú, que se desmonta al cerrarse.
 */
function EquipmentMoreActions({ vehicleId, canExport, canExportPdf, onEditPlan, vehicleEditable }: {
  vehicleId: string
  canExport: boolean
  /** `mant:export` y lectura del historial: «Exportar PDF completo» y «Exportar PDF resumen». */
  canExportPdf: boolean
  /** Abre «Editar plan de mantención»; `null` si quien mira no puede administrar equipos o ya está editando. */
  onEditPlan: (() => void) | null
  /** `true` si quien mira puede editar el vehículo (padrón): habilita «Editar vehículo» y «Propietario y ubicación». */
  vehicleEditable: boolean
}) {
  const exporter = useXlsxExport(exportEquipmentHistoryAction, vehicleId)
  const pdfBase = `/mantencion/equipos/${encodeURIComponent(vehicleId)}/historial/pdf`
  const pdfFull = usePdfDownload(`${pdfBase}?vista=completo`)
  const pdfSummary = usePdfDownload(`${pdfBase}?vista=resumen`)
  const vehicle = useVehicleEditor(vehicleId)
  const owner = useVehicleOwnershipEditor(vehicleId)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  if (!canExport && !onEditPlan && !vehicleEditable) return null
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="ghost" size="sm" loading={exporter.loading || pdfFull.pending || pdfSummary.pending} data-mant-acciones="">
            Más acciones
            <CaretDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          // Mientras el menú termina su salida (120–150 ms) sigue montado y escucha los clics fuera. Un clic en
          // «Más acciones» lo abriría y, en el mismo gesto, ese cierre lo cerraba de nuevo. Lo decide el disparador.
          onPointerDownOutside={(event) => {
            if (event.target instanceof Node && triggerRef.current?.contains(event.target)) event.preventDefault()
          }}
        >
          {onEditPlan && (
            <DropdownMenuItem onSelect={onEditPlan}>
              <PencilSimple size={14} aria-hidden className="mr-2" />
              Editar plan de mantención
            </DropdownMenuItem>
          )}
          {vehicleEditable && <DropdownMenuItem onSelect={() => vehicle.openEditor()}>Editar vehículo</DropdownMenuItem>}
          {vehicleEditable && <DropdownMenuItem onSelect={() => owner.openEditor()}>Propietario y ubicación</DropdownMenuItem>}
          {canExport && <DropdownMenuItem onSelect={() => exporter.run()}>Exportar Excel</DropdownMenuItem>}
          {canExportPdf && <DropdownMenuItem onSelect={() => pdfFull.download()}>Exportar PDF completo</DropdownMenuItem>}
          {canExportPdf && <DropdownMenuItem onSelect={() => pdfSummary.download()}>Exportar PDF resumen</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {vehicle.dialog}
      {owner.dialog}
    </>
  )
}

/**
 * Pestaña «Mantención» de la ficha única del vehículo (§10; ficha única desde la crítica
 * 2026-11-15). La cabecera y las pestañas son las de la ficha (`header`, `tabs`); las demás acciones son las de
 * Mantención. Se abre en modo LECTURA —estado de mantención (con el taller y las lecturas), plan de mantención,
 * historial de cambios, compras vinculadas, notas de pedido y repuestos usados, seguro, historial de mantenciones
 * y órdenes de trabajo— y «Editar plan de mantención» cambia la columna principal por el formulario de la pauta, la
 * lectura inicial y la baja. La identidad del equipo se edita en «Editar vehículo», en «Más acciones» (paso 4b).
 * Las acciones viven en `PageHeader` (regla de layout 5); por eso este componente de cliente es quien lo rinde.
 */
export function EquipmentDetailView({
  data,
  edit,
  openPlan = false,
  canSeeSchedules,
  canExport,
  canExportPdf = false,
  justCreated,
  newOrder = null,
  header,
  tabs = null,
  fichaActions = null,
  vehicleEdit = null,
  orderNotice = null,
  showInsurance = true,
  showIdentity = true,
}: {
  data: EquipmentDetailData
  /** Título, descripción y miga de pan comunes a las pestañas de la ficha. */
  header: { title: string; description: string; breadcrumb: BreadcrumbItem[] }
  /** Las pestañas de la ficha; `null` cuando quien mira sólo ve Mantención. */
  tabs?: React.ReactNode
  /** Acciones comunes a todas las pestañas de la ficha, que van junto a la cabecera (la insignia «En uso personal»). */
  fichaActions?: React.ReactNode
  /**
   * El vehículo que se edita desde «Más acciones» («Editar vehículo» y «Propietario y ubicación»); `null` si quien mira no
   * puede editarlo (sin `admin:fleet_vehicles` o fuera de su faena).
   */
  vehicleEdit?: { vehicleId: string } | null
  /** Aviso junto a la cabecera cuando el equipo no admite órdenes (dado de baja); `null` si no hay nada que decir. */
  orderNotice?: string | null
  /**
   * Marca, modelo y año: los dice la pestaña Flota. Aquí sólo para quien no la ve (supervisor de mantención); el código, el tipo, la patente y la faena ya van en la cabecera.
   */
  showIdentity?: boolean
  /**
   * El seguro vive en los documentos de la pestaña Flota; aquí sólo se muestra a quien no la ve
   * (supervisor de mantención), para que nadie lo lea dos veces en la misma ficha.
   */
  showInsurance?: boolean
  /** `null` si la persona no puede administrar equipos: la ficha es sólo de lectura. */
  edit: EquipmentEditData | null
  /** El Resumen enlaza el plan incompleto. Sólo se abre si el servidor entregó la edición. */
  openPlan?: boolean
  canSeeSchedules: boolean
  /** `mant:export`: muestra «Exportar Excel» en «Más acciones» (el servidor lo vuelve a exigir). */
  canExport: boolean
  /** `mant:export` y lectura del historial: muestra los dos PDF del historial (la ruta lo vuelve a exigir). */
  canExportPdf?: boolean
  justCreated: boolean
  /**
   * Para «Crear orden de trabajo» con este equipo ya elegido; `null` si quien mira no puede crear órdenes o el equipo está
   * dado de baja (el formulario lo rechazaría). Lo arma la página con el mismo alcance que la lista de órdenes.
   */
  newOrder?: NewOtSheetProps | null
}) {
  const [editing, setEditing] = React.useState(openPlan && edit !== null)
  const router = useRouter()
  const pathname = usePathname()

  // Tras el alta, el servidor redirige aquí con `?creado=1`: se avisa una vez y se limpia la URL.
  // El efecto puede correr de nuevo antes de que la URL limpia llegue (salía el aviso dos veces).
  const announcedRef = React.useRef(false)
  React.useEffect(() => {
    if (!justCreated || announcedRef.current) return
    announcedRef.current = true
    toast.success(`Equipo ${data.code} creado.`)
    router.replace(pathname, { scroll: false })
  }, [justCreated, data.code, pathname, router])

  // Al cerrar el plan (guardado o cancelado) el foco vuelve a «Más acciones», desde donde se abrió (UI-FIC-5).
  const closePlan = React.useCallback(() => {
    setEditing(false)
    if (openPlan) {
      const params = new URLSearchParams(window.location.search)
      params.delete("editar")
      router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false })
    }
    requestAnimationFrame(focusVisibleMoreActions)
  }, [openPlan, pathname, router])

  // El seguro sólo ocupa el primer lugar de la columna cuando hay algo que hacer con él (por vencer o vencido);
  // con datos al día, o sin datos, va después del historial: no es lo primero que se busca en un equipo.
  const insurance = <EquipmentInsuranceCard insurance={data.insurance} vehicleId={data.vehicleId} canViewFleet={data.canViewFleet} />
  const insuranceFirst = showInsurance && insuranceNeedsAttention(data.insurance)

  return (
    <PageContainer width="workbench">
      <React.Suspense fallback={null}>
        <IncorporationNotice code={data.code} />
      </React.Suspense>
      <PageHeader
        title={header.title}
        description={header.description}
        breadcrumb={header.breadcrumb}
        actions={(
          <>
            {newOrder && !editing && <NewWorkOrderCta {...newOrder} triggerLabel="Crear orden de trabajo" triggerVariant="primary" />}
            {orderNotice && !editing && <span className="self-center text-xs text-[var(--color-text-muted)]">{orderNotice}</span>}
            <EquipmentMoreActions
              vehicleId={data.vehicleId}
              canExport={canExport}
              canExportPdf={canExportPdf}
              onEditPlan={edit && !editing ? () => setEditing(true) : null}
              vehicleEditable={Boolean(vehicleEdit)}
            />
            {fichaActions}
          </>
        )}
      />
      {tabs}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          {edit && editing ? (
            <EquipmentPlanForm
              action={updateEquipmentPlanAction}
              vehicleId={data.vehicleId}
              code={data.code}
              unit={data.unit}
              schedules={edit.schedules}
              initial={edit.initial}
              readingLocked={data.recordCount > 0}
              expectedUpdatedAt={edit.expectedUpdatedAt}
              features={edit.features ?? []}
              scheduleFeatures={edit.scheduleFeatures}
              extra={({ error, scheduleId }) => (
                <EquipmentPriorPreventiveFields
                  unit={data.unit}
                  intervals={scheduleId ? (edit.scheduleIntervals?.[scheduleId] ?? []) : []}
                  cyclic={scheduleId ? edit.scheduleCyclic?.[scheduleId] === true : false}
                  hasSchedule={Boolean(scheduleId)}
                  initial={edit.priorPreventive ?? EMPTY_PRIOR_PREVENTIVE}
                  error={error}
                />
              )}
              onCancel={closePlan}
              onSaved={closePlan}
            />
          ) : (
            <EquipmentStatusCard data={data} canEditPlan={edit !== null} />
          )}
          {/* El historial de mantenciones va justo después del estado: es lo que se busca al abrir un equipo (crítica 2026-12-01). */}
          <EquipmentLifeSection life={data.life} code={data.code} vehicleId={data.vehicleId} />
          {!(edit && editing) && (
            <>
              <EquipmentPlanCard data={data} canSeeSchedules={canSeeSchedules} showIdentity={showIdentity} />
              <EquipmentPartsCard parts={data.parts} />
            </>
          )}
        </div>
        <div className="flex flex-col gap-5">
          {/*
            La telemetría de Cat va arriba de la columna lateral, a la par del estado de mantención: es el mismo equipo
            medido por la máquina. No se mete entre el estado y el historial de mantenciones, que debe quedar justo
            después del estado (crítica 2026-12-01). Sin telemetría (`null`/ausente) no se dibuja nada.
          */}
          {data.telematics && <EquipmentTelematicsCard data={data.telematics} />}
          {insuranceFirst && insurance}
          <EquipmentHistoryList entries={data.history} />
          {data.purchases && <VehiclePurchasesCard records={data.purchases} {...data.purchaseLinks} />}
          {showInsurance && !insuranceFirst && insurance}
        </div>
      </div>
    </PageContainer>
  )
}
