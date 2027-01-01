"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { useSafeShellHeader, useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { DatePicker } from "@/components/ui/date-picker"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { ALL_WORKSITES_LABEL } from "@/lib/auth/worksite-label"
import { useOperation } from "@/lib/hooks/use-operation"
import { parseMaintenanceUnit } from "@/lib/mantencion/equipment-unit"
import { plural, UNIT_OPTIONS, unitName } from "@/lib/mantencion/format"
import { nameKey } from "@/lib/mantencion/normalize"
import type { MantUnit } from "@/lib/mantencion/types"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import type { IncorporationCandidate, IncorporationResult } from "@/lib/services/mantencion/fleet-incorporation"
import { incorporateFleetAction } from "@/app/(app)/mantencion/equipos/actions"
import { INCORPORATE_FROM_FLEET_HINT } from "./incorporation-copy"

/**
 * `brand` es el id de una marca de la lista o, si no es ninguno, el nombre de
 * una marca nueva que se crea al incorporar (sólo quien ve todas las faenas).
 * `unit` nace con la del tipo del vehículo (`IncorporationCandidate.unit`) y se puede cambiar por fila (2026-11-26).
 */
interface Draft { brand: string; unit: MantUnit; scheduleId: string; reading: string; date: string }

const UNIT_SHORT: Record<MantUnit, string> = { km: "km", h: "h" }

/** El control de marca de un vehículo en la vista que se ve (tarjeta o tabla: las dos viven en el DOM). */
function visibleBrandControl(vehicleId: string): HTMLElement | null {
  const found = [document.getElementById(`incorporar-marca-${vehicleId}-m`), document.getElementById(`incorporar-marca-${vehicleId}`)]
  return found.find((el): el is HTMLElement => !!el && el.getClientRects().length > 0) ?? null
}

/**
 * Los campos que se completan para incorporar un vehículo: marca, unidad, pauta, lectura y su fecha. Es la ÚNICA
 * implementación del formulario: la tarjeta (bajo md) y la fila de la tabla (desde md) van en el DOM a la vez y el
 * CSS muestra una u otra. `variant="row"` pone cada campo en su celda; `"card"`, en una columna (UI-EQ-13).
 */
interface RowFieldsProps {
  variant: "card" | "row"
  item: IncorporationCandidate
  draft: Draft
  canCreateBrands: boolean
  brandOptions: Array<{ value: string; label: string }>
  scheduleChoices: Array<{ value: string; label: string }>
  /** La marca escrita no está en la lista: se crea al incorporar. */
  newBrand: boolean
  /** La fila tiene un error del último envío (el control se describe con él). */
  hasError: boolean
  today: string
  onPatch: (change: Partial<Draft>) => void
  onChangeUnit: (value: string) => void
}

function IncorporationRowFields({ variant, item, draft, canCreateBrands, brandOptions, scheduleChoices, newBrand, hasError, today, onPatch, onChangeUnit }: RowFieldsProps) {
  const label = item.code ?? item.plate
  const card = variant === "card"
  const suffix = card ? "-m" : ""
  const size = card ? "h-11" : "h-9"
  const brand = (
    <>
      <Combobox
        id={`incorporar-marca-${item.vehicleId}${suffix}`} aria-describedby={hasError ? `incorporar-error-${item.vehicleId}${suffix}` : undefined}
        aria-label={`Marca de ${label}`} className="w-full" placeholder={canCreateBrands ? "Busca o escribe una marca" : "Busca la marca"}
        options={brandOptions} value={draft.brand} allowCustomValue={canCreateBrands}
        onChange={(value) => onPatch({ brand: value })}
      />
      {newBrand ? (
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">Marca nueva: se agrega a la lista al incorporar.</p>
      ) : item.fleetBrand && !item.suggestedBrandId && !canCreateBrands && (
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">En la flota dice «{item.fleetBrand}», que no está en la lista.</p>
      )}
    </>
  )
  const unit = (
    <>
      <OptionSelect aria-label={`Se mide en (${label})`} className={`${size} w-full`} options={UNIT_OPTIONS} value={draft.unit} onValueChange={onChangeUnit} />
      {draft.unit !== item.unit && <p className="mt-1 text-xs text-[var(--color-text-muted)]">El tipo se mide en {unitName(item.unit)}.</p>}
    </>
  )
  const schedule = (
    <OptionSelect aria-label={`Pauta de ${label}`} className={`${size} w-full`} emptyLabel="Sin pauta" options={scheduleChoices}
      value={draft.scheduleId} onValueChange={(value) => onPatch({ scheduleId: value })} />
  )
  const reading = (
    <div className="flex items-center gap-1.5">
      <Input
        aria-label={`Lectura actual de ${label}, en ${unitName(draft.unit)}`} inputMode="decimal" className={`${size} w-full tabular-nums`}
        placeholder="Opcional" value={draft.reading} onChange={(event) => onPatch({ reading: event.target.value })}
      />
      <span className="text-xs text-[var(--color-text-muted)]">{UNIT_SHORT[draft.unit]}</span>
    </div>
  )
  const date = (
    <DatePicker
      ariaLabel={`Fecha de la lectura de ${label}`} className={`${size} w-full`} placeholder="Hoy" max={today}
      value={draft.date} disabled={!draft.reading.trim()} onChange={(value) => onPatch({ date: value })}
    />
  )
  if (variant === "row") {
    return (
      <>
        <TableCell className="align-top">{brand}</TableCell>
        <TableCell className="align-top">{unit}</TableCell>
        <TableCell className="align-top">{schedule}</TableCell>
        <TableCell className="align-top">{reading}</TableCell>
        <TableCell className="align-top">{date}</TableCell>
      </>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {brand}
      {unit}
      {schedule}
      <div className="grid grid-cols-2 gap-2">
        {reading}
        {date}
      </div>
    </div>
  )
}

/**
 * «Incorporar desde la flota»: la flota ya tiene código, patente, tipo y faena
 * de cada vehículo; aquí sólo se completa lo de Mantención. Esos cuatro datos
 * se muestran como texto, no como campos: no se cambian desde esta pantalla.
 * La búsqueda de la barra superior filtra la tabla (una sola tabla en la página).
 */
export function FleetIncorporationPanel({ candidates, brands, schedules, today, canCreateBrands = false, allWorksitesLabel = ALL_WORKSITES_LABEL, focusVehicleId = null }: {
  candidates: IncorporationCandidate[]
  brands: Array<{ id: string; name: string }>
  schedules: Array<{ id: string; name: string; unit: MantUnit }>
  today: string
  /** Quien ve todas las faenas puede crear la marca de la flota que no está en la lista. */
  canCreateBrands?: boolean
  /** Rótulo de «todas» del selector de faena según el alcance (`allWorksitesLabel`); sin él, el global. */
  allWorksitesLabel?: string
  /**
   * Vehículo desde el que se llegó (`?vehiculo=` de la ficha): la tabla arranca sólo con él, con el foco en su marca, y
   * tras incorporarlo se vuelve a su ficha. Si ya no está entre los pendientes, la lista sale completa.
   */
  focusVehicleId?: string | null
}) {
  const { searchQuery } = useSafeShellHeader()
  const router = useRouter()
  const focusCandidate = focusVehicleId ? candidates.find((item) => item.vehicleId === focusVehicleId) ?? null : null
  const [showAll, setShowAll] = React.useState(false)
  const focusMode = focusCandidate !== null && !showAll
  // La marca viene puesta: la de la lista que coincide con la flota o, si no está y se pueden crear, la de la flota tal cual.
  const initialDraft = (item: IncorporationCandidate): Draft => ({
    brand: item.suggestedBrandId ?? (canCreateBrands ? item.fleetBrand ?? "" : ""),
    unit: item.unit,
    scheduleId: item.suggestedScheduleId ?? "", reading: "", date: "",
  })
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>(() => Object.fromEntries(candidates.map((item) => [item.vehicleId, initialDraft(item)])))
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [errors, setErrors] = React.useState<Record<string, string[]>>({})
  const [worksiteId, setWorksiteId] = React.useState("")
  const op = useOperation({ feedback: "toast" })

  // Lo incorporado desaparece al revalidar: se olvida su selección y sus errores.
  React.useEffect(() => {
    const alive = new Set(candidates.map((item) => item.vehicleId))
    setSelected((current) => new Set([...current].filter((id) => alive.has(id))))
    setDrafts((current) => {
      const next = { ...current }
      for (const item of candidates) {
        next[item.vehicleId] ??= initialDraft(item)
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al cambiar la lista; `initialDraft` depende de props estables
  }, [candidates])

  const worksites = React.useMemo(
    () => [...new Map(candidates.map((item) => [item.worksiteId, item.worksiteName])).entries()].map(([value, label]) => ({ value, label })),
    [candidates],
  )
  useWorksiteFilterPresence(worksites.length > 1)
  const visible = React.useMemo(() => {
    const needle = nameKey(searchQuery)
    return candidates.filter((item) =>
      (!focusMode || item.vehicleId === focusVehicleId)
      && (!worksiteId || item.worksiteId === worksiteId)
      && (!needle || nameKey(`${item.code ?? ""} ${item.plate} ${item.typeName} ${item.fleetBrand ?? ""}`).includes(needle)))
  }, [candidates, searchQuery, worksiteId, focusMode, focusVehicleId])

  // Desde la ficha, el foco va a la marca del vehículo elegido (la lista ya lo muestra solo).
  React.useEffect(() => {
    if (!focusMode || !focusVehicleId) return
    const frame = requestAnimationFrame(() => visibleBrandControl(focusVehicleId)?.focus())
    return () => cancelAnimationFrame(frame)
  }, [focusMode, focusVehicleId])
  const selectable = visible.filter((item) => !item.blocker)
  const allVisibleSelected = selectable.length > 0 && selectable.every((item) => selected.has(item.vehicleId))
  const someVisibleSelected = selectable.some((item) => selected.has(item.vehicleId))
  const blocked = candidates.filter((item) => item.blocker).length
  const brandOptions = brands.map((brand) => ({ value: brand.id, label: brand.name }))
  const brandIds = new Set(brands.map((brand) => brand.id))
  /** Un valor que no es id de la lista es el nombre de una marca por crear. */
  const isNewBrand = (value: string) => value.trim() !== "" && !brandIds.has(value)
  // «Sin pauta» es el valor vacío: lo pinta `emptyLabel` (Radix no admite una opción con valor "").
  const scheduleOptions = (unit: MantUnit) => schedules
    .filter((schedule) => schedule.unit === unit)
    .map((schedule) => ({ value: schedule.id, label: schedule.name }))
  /** La unidad con que se incorporaría cada vehículo: la elegida en su fila o, si aún no hay borrador, la de su tipo. */
  const unitOf = (item: IncorporationCandidate): MantUnit => drafts[item.vehicleId]?.unit ?? item.unit
  const selectedUnits = new Set(candidates.filter((item) => selected.has(item.vehicleId)).map(unitOf))

  const selectAllRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someVisibleSelected && !allVisibleSelected
  }, [someVisibleSelected, allVisibleSelected])

  function patch(vehicleId: string, change: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [vehicleId]: { ...current[vehicleId]!, ...change } }))
    setErrors((current) => (current[vehicleId] ? { ...current, [vehicleId]: [] } : current))
  }
  /** Cambia la unidad de un equipo; una pauta elegida de la otra unidad ya no calza y se suelta. */
  function changeUnit(vehicleId: string, value: string) {
    const unit = parseMaintenanceUnit(value)
    if (!unit) return
    const scheduleFits = (scheduleId: string) => !scheduleId || schedules.some((schedule) => schedule.id === scheduleId && schedule.unit === unit)
    setDrafts((current) => {
      const draft = current[vehicleId]
      return draft ? { ...current, [vehicleId]: { ...draft, unit, scheduleId: scheduleFits(draft.scheduleId) ? draft.scheduleId : "" } } : current
    })
    setErrors((current) => (current[vehicleId] ? { ...current, [vehicleId]: [] } : current))
  }
  function toggle(ids: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      for (const id of ids) { if (on) next.add(id); else next.delete(id) }
      return next
    })
  }
  /** Marca o pauta para todos los marcados; una pauta sólo cae en los equipos de su unidad. */
  function applyToSelected(change: { brand?: string; scheduleId?: string; unit?: MantUnit }) {
    setDrafts((current) => {
      const next = { ...current }
      for (const item of candidates) {
        if (!selected.has(item.vehicleId)) continue
        if (change.brand !== undefined) next[item.vehicleId] = { ...next[item.vehicleId]!, brand: change.brand }
        if (change.scheduleId !== undefined && next[item.vehicleId]!.unit === change.unit) next[item.vehicleId] = { ...next[item.vehicleId]!, scheduleId: change.scheduleId }
      }
      return next
    })
  }
  /** Unidad para todos los marcados; la pauta de otra unidad que ya tuvieran se suelta. */
  function applyUnitToSelected(value: string) {
    for (const item of candidates) if (selected.has(item.vehicleId)) changeUnit(item.vehicleId, value)
  }

  function submit() {
    const chosen = candidates.filter((item) => selected.has(item.vehicleId) && !item.blocker)
    const missing = chosen.filter((item) => !drafts[item.vehicleId]?.brand.trim())
    if (missing.length) {
      setErrors((current) => ({ ...current, ...Object.fromEntries(missing.map((item) => [item.vehicleId, ["Elige la marca."]])) }))
      op.setMessage(`${plural(missing.length, "equipo marcado no tiene", "equipos marcados no tienen")} marca.`, "error")
      // Que el error se vea: se lleva el foco a la primera marca sin elegir (con su texto de error asociado).
      const first = missing[0]!.vehicleId
      requestAnimationFrame(() => {
        const control = visibleBrandControl(first)
        control?.scrollIntoView({ block: "center" })
        control?.focus()
      })
      return
    }
    op.run(async () => {
      const result = await incorporateFleetAction({
        rows: chosen.map((item) => {
          const draft = drafts[item.vehicleId]!
          const newBrandName = isNewBrand(draft.brand) ? draft.brand.trim() : null
          return {
            vehicleId: item.vehicleId, brandId: newBrandName ? "" : draft.brand, newBrandName, scheduleId: draft.scheduleId || null,
            unit: draft.unit,
            initialReading: draft.reading, initialReadingDate: draft.reading.trim() ? draft.date || null : null,
          }
        }),
      })
      if (!result.ok) return { ok: false, message: result.message }
      const data = result.data as IncorporationResult
      setErrors(Object.fromEntries(data.rows.filter((row) => !row.ok).map((row) => [row.vehicleId, row.messages])))
      // Llegó desde la ficha de ese vehículo y ya quedó incorporado: se vuelve a su ficha, que avisa.
      if (focusVehicleId && data.rows.some((row) => row.vehicleId === focusVehicleId && row.ok)) {
        router.push(`${vehicleFichaHref(focusVehicleId, "mantencion")}?incorporado=1`)
      }
      const failed = data.rows.length - data.incorporated
      return {
        ok: data.incorporated > 0,
        message: failed && !data.incorporated ? `Ningún equipo se incorporó: revisa ${plural(failed, "la fila marcada", "las filas marcadas")}.` : result.message,
      }
    })
  }

  const chosenCount = candidates.filter((item) => selected.has(item.vehicleId) && !item.blocker).length
  const header = (
    <PageHeader
      title="Incorporar desde la flota"
      description={INCORPORATE_FROM_FLEET_HINT}
      breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Equipos", href: "/mantencion/equipos" }, { label: "Incorporar desde la flota" }]}
      actions={candidates.length > 0 ? (
        <Button size="sm" onClick={submit} loading={op.pending} disabled={chosenCount === 0}>
          {chosenCount === 0 ? "Marca los equipos" : `Incorporar ${plural(chosenCount, "equipo", "equipos")}`}
        </Button>
      ) : undefined}
    />
  )

  if (candidates.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          title="Toda la flota de tus faenas ya está en Mantención"
          description="Se agrega al crear un vehículo con odómetro u horómetro en Vehículos. Completa aquí marca, unidad y pauta."
          action={<Button asChild variant="secondary"><Link href="/mantencion/equipos">Ver los equipos</Link></Button>}
        />
      </>
    )
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {focusMode && focusCandidate && (
          <Callout tone="info" title={`Incorporas ${focusCandidate.code ?? focusCandidate.plate}`}>
            <p>Esta tabla muestra sólo ese vehículo. <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>Ver todos los pendientes</Button></p>
          </Callout>
        )}
        {blocked > 0 && (
          <Callout tone="info" title={`${plural(blocked, "vehículo necesita", "vehículos necesitan")} un arreglo en Vehículos antes de incorporarse`}>
            Les falta el código interno o su patente no es válida.
          </Callout>
        )}
        {/* La búsqueda es la del TopBar; la faena es estado local para no perder los borradores de las filas. */}
        {worksites.length > 1 && (
          <ListingToolbar className="mb-0">
            <OptionSelect aria-label="Filtrar por faena" className="h-11 w-full text-xs sm:h-8 sm:w-52" emptyLabel={allWorksitesLabel} options={worksites} value={worksiteId} onValueChange={setWorksiteId} />
          </ListingToolbar>
        )}
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Aplicar a los marcados">
            <span className="font-medium text-[var(--color-text)]">{plural(selected.size, "marcado", "marcados")}:</span>
            <Combobox
              aria-label="Marca para todos los marcados" className="w-full sm:w-48" placeholder={canCreateBrands ? "Marca para todos (o escribe una nueva)" : "Marca para todos"}
              options={brandOptions} value="" allowCustomValue={canCreateBrands} onChange={(value) => { if (value.trim()) applyToSelected({ brand: value }) }}
            />
            <OptionSelect
              aria-label="Se mide en para todos los marcados" className="h-11 w-full sm:h-9 sm:w-44" placeholder="Se mide en (todos)"
              options={UNIT_OPTIONS} value="" onValueChange={applyUnitToSelected}
            />
            {[...selectedUnits].map((unit) => (
              <OptionSelect
                key={unit} aria-label={`Pauta para los marcados que se miden en ${unitName(unit)}`} className="h-11 w-full sm:h-9 sm:w-52"
                placeholder={selectedUnits.size > 1 ? `Pauta (${unitName(unit)})` : "Pauta para todos"}
                options={scheduleOptions(unit)} value="" onValueChange={(value) => applyToSelected({ scheduleId: value, unit })}
              />
            ))}
          </div>
        )}
        {op.message && op.messageTone === "error" && <Callout tone="danger" role="alert">{op.message}</Callout>}
        {/* Bajo md, una tarjeta por vehículo con los mismos campos: siete columnas con campos no caben en 390 px (auditoría 2026-11-13, M13).
            Los ids llevan «-m»: las dos vistas viven en el DOM y un id repetido no es válido. */}
        <ul aria-label="Vehículos de la flota por incorporar, como tarjetas" className="grid gap-3 md:hidden">
          {visible.length === 0 && (
            <li className="py-6 text-center text-sm text-[var(--color-text-muted)]">Ningún vehículo coincide con la búsqueda o la faena elegida.</li>
          )}
          {visible.map((item) => {
            const draft = drafts[item.vehicleId] ?? initialDraft(item)
            const rowErrors = errors[item.vehicleId] ?? []
            const label = item.code ?? item.plate
            return (
              <li key={item.vehicleId}>
                <ResponsiveDataListCard
                  title={<VehicleIdentity code={item.code} plate={item.noPlate ? "Sin patente" : item.plate} type={item.typeName} />}
                  description={item.worksiteName}
                  status={(
                    <Checkbox
                      id={`incorporar-m-${item.vehicleId}`} labelHidden label={`Incorporar ${label}`}
                      checked={selected.has(item.vehicleId)} disabled={!!item.blocker}
                      onChange={(event) => toggle([item.vehicleId], event.target.checked)}
                    />
                  )}
                  className={rowErrors.length ? "bg-[var(--color-danger-tint)]/40" : undefined}
                >
                  {/* Cada dato va dentro de un campo de la lista (dt + dd): un `<p>` suelto en la `<dl>` no lo anuncia el lector. */}
                  {rowErrors.length > 0 && (
                    <ResponsiveDataListField label="Revisa" className="col-span-2">
                      <span id={`incorporar-error-${item.vehicleId}-m`} className="text-[var(--color-danger-ink)]">{rowErrors.join(" ")}</span>
                    </ResponsiveDataListField>
                  )}
                  {item.blocker ? (
                    <ResponsiveDataListField label="No se puede incorporar" className="col-span-2">
                      <span className="text-[var(--color-warning-ink)]">{item.blocker}</span>{" "}
                      <Link href={vehicleFichaHref(item.vehicleId, "flota")} className="font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline">Corregir en Vehículos</Link>
                    </ResponsiveDataListField>
                  ) : (
                    <ResponsiveDataListField label="Datos para incorporar" className="col-span-2">
                      <IncorporationRowFields
                        variant="card" item={item} draft={draft} canCreateBrands={canCreateBrands} brandOptions={brandOptions}
                        scheduleChoices={scheduleOptions(draft.unit)} newBrand={isNewBrand(draft.brand)} hasError={rowErrors.length > 0} today={today}
                        onPatch={(change) => patch(item.vehicleId, change)} onChangeUnit={(value) => changeUnit(item.vehicleId, value)}
                      />
                    </ResponsiveDataListField>
                  )}
                </ResponsiveDataListCard>
              </li>
            )
          })}
        </ul>
        <TableRoot aria-label="Vehículos de la flota por incorporar" className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10">
                  <Checkbox
                    ref={selectAllRef} id="incorporar-todos" labelHidden label="Marcar todos los visibles"
                    checked={allVisibleSelected} disabled={selectable.length === 0}
                    onChange={(event) => toggle(selectable.map((item) => item.vehicleId), event.target.checked)}
                  />
                </TableHead>
                <TableHead>Equipo</TableHead>
                <TableHead>Faena</TableHead>
                <TableHead className="min-w-44">Marca</TableHead>
                <TableHead className="min-w-36">Se mide en</TableHead>
                <TableHead className="min-w-52">Pauta</TableHead>
                <TableHead className="min-w-36">Lectura actual</TableHead>
                <TableHead className="min-w-40">Fecha de la lectura</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8} className="py-8 text-center text-sm text-[var(--color-text-muted)]">Ningún vehículo coincide con la búsqueda o la faena elegida.</TableCell>
                </TableRow>
              )}
              {visible.map((item) => {
                const draft = drafts[item.vehicleId] ?? initialDraft(item)
                const rowErrors = errors[item.vehicleId] ?? []
                const label = item.code ?? item.plate
                return (
                  <TableRow key={item.vehicleId} className={rowErrors.length ? "bg-[var(--color-danger-tint)]/40" : undefined}>
                    <TableCell className="align-top">
                      <Checkbox
                        id={`incorporar-${item.vehicleId}`} labelHidden label={`Incorporar ${label}`}
                        checked={selected.has(item.vehicleId)} disabled={!!item.blocker}
                        onChange={(event) => toggle([item.vehicleId], event.target.checked)}
                      />
                    </TableCell>
                    <TableCell className="align-top">
                      <VehicleIdentity code={item.code} plate={item.noPlate ? "Sin patente" : item.plate} type={item.typeName} />
                      {rowErrors.length > 0 && <p id={`incorporar-error-${item.vehicleId}`} className="mt-1 max-w-56 text-xs text-[var(--color-danger-ink)]">{rowErrors.join(" ")}</p>}
                    </TableCell>
                    <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.worksiteName}</TableCell>
                    {item.blocker ? (
                      <TableCell colSpan={5} className="align-top text-sm">
                        <span className="text-[var(--color-warning-ink)]">{item.blocker}</span>{" "}
                        <Link href={vehicleFichaHref(item.vehicleId, "flota")} className="font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline">Corregir en Vehículos</Link>
                      </TableCell>
                    ) : (
                      <IncorporationRowFields
                        variant="row" item={item} draft={draft} canCreateBrands={canCreateBrands} brandOptions={brandOptions}
                        scheduleChoices={scheduleOptions(draft.unit)} newBrand={isNewBrand(draft.brand)} hasError={rowErrors.length > 0} today={today}
                        onPatch={(change) => patch(item.vehicleId, change)} onChangeUnit={(value) => changeUnit(item.vehicleId, value)}
                      />
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      </div>
    </>
  )
}
