"use client"

import { useState } from "react"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { DetailItem } from "@/components/ui/detail-item"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { createWorker, updateWorker } from "./actions"
import { sizeFamilyForWorkerField } from "@/lib/products/size-catalog"
import type { WorkerSizeField } from "@/lib/products/product-size"
import type { SizeFamilyOption } from "@/app/(app)/admin/productos/product-form.types"
import type { WorkerPositionOption } from "@/app/(app)/admin/cargos/types"
import { PERSON_SEX_LABELS, PERSON_SEX_VALUES } from "@/lib/person-sex"
import { expiryState } from "@/lib/expiry"
import { titleCase } from "@/lib/integrations/talana/mapping"
import { CONTRACT_STATE_LABELS, CONTRACT_WARNING_DAYS } from "@/lib/integrations/talana/worker-hr-status"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import type { WorkerTalanaInfo } from "./talana-info"

// Qué campo del padrón alimenta cada familia del catálogo ya no vive acá: el
// cruce se deriva de `attributeName` con `sizeFamilyForWorkerField` y las
// tallas salen de `size_catalog`. Era la cuarta copia del mismo mapa y la que
// más se había separado del resto. El tipo del campo lo declara
// `product-size.ts`, que es el dueño del cruce.

interface WorksiteOption { id: string; name: string }

interface WorkerForEdit {
  id:         string
  rut:        string | null
  firstName:  string
  lastName:   string
  sex:        string | null
  position:   string | null
  positionId: string | null
  positionNeedsReview: boolean
  worksiteId: string
  isActive:   boolean
  sizeTop:    string | null
  sizeBottom: string | null
  sizeShoe:   string | null
  sizeGloves: string | null
  sizeHelmet: string | null
  /** Lo que dice Talana; sólo llega con `admin:workers_hr`. */
  talana?:    WorkerTalanaInfo
}

interface WorkerFormProps {
  open:        boolean
  onClose:     () => void
  editWorker?: WorkerForEdit | null
  worksites:   WorksiteOption[]
  /** Familias de `size_catalog`, resueltas en el servidor. */
  sizeFamilies: SizeFamilyOption[]
  positions: WorkerPositionOption[]
}

export function WorkerForm({ open, onClose, editWorker, worksites, sizeFamilies, positions }: WorkerFormProps) {
  const codesByFamily = new Map(sizeFamilies.map((family) => [family.family, family.codes]))
  const presetsFor = (field: WorkerSizeField) => {
    const family = sizeFamilyForWorkerField(field)
    return (family ? codesByFamily.get(family) : undefined) ?? []
  }
  const isEdit = !!editWorker
  // Sin cargo preseleccionado: el cargo es obligatorio y hay que elegirlo, también «Sin clasificar» si de
  // verdad no se sabe. Antes el formulario lo dejaba en «Sin clasificar» y nadie decidía nada.
  const defaultPositionId = editWorker?.positionId ?? ""
  const [selectedPositionId, setSelectedPositionId] = useState(defaultPositionId)
  const [selectedWorksiteId, setSelectedWorksiteId] = useState(editWorker?.worksiteId ?? "")
  const [selectedSex, setSelectedSex] = useState(editWorker?.sex ?? "")
  const [sizes, setSizes] = useState({
    sizeTop: editWorker?.sizeTop ?? "",
    sizeBottom: editWorker?.sizeBottom ?? "",
    sizeShoe: editWorker?.sizeShoe ?? "",
    sizeGloves: editWorker?.sizeGloves ?? "",
    sizeHelmet: editWorker?.sizeHelmet ?? "",
  })

  function setSize(key: keyof typeof sizes, value: string) {
    setSizes((prev) => ({ ...prev, [key]: value }))
  }

  const selectedPosition = positions.find((position) => position.id === selectedPositionId)
  const selectablePositions = positions.filter((position) => position.isActive || position.id === selectedPositionId)

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editWorker?.id}
      title={isEdit ? "Editar trabajador" : "Nuevo trabajador"}
      description={
        isEdit
          ? `${editWorker.firstName} ${editWorker.lastName}${editWorker.rut ? ` · ${editWorker.rut}` : ""}`
          : "Registra un trabajador para asignación de EPP y entregas"
      }
      create={createWorker}
      update={updateWorker}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear trabajador"}
      successMessage={isEdit ? "Trabajador actualizado" : "Trabajador creado"}
      // Cinco tallas en una fila sin hueco.
      contentClassName="sm:max-w-2xl"
      hiddenFields={(
        <>
          {Object.entries(sizes).map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value || ""} />
          ))}
        </>
      )}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre" htmlFor="wrk-first" required error={state.fieldErrors?.firstName?.[0]}>
              <Input id="wrk-first" name="firstName" defaultValue={editWorker?.firstName ?? ""} placeholder="Juan" error={!!state.fieldErrors?.firstName} />
            </Field>
            <Field label="Apellido" htmlFor="wrk-last" required error={state.fieldErrors?.lastName?.[0]}>
              <Input id="wrk-last" name="lastName" defaultValue={editWorker?.lastName ?? ""} placeholder="Pérez" error={!!state.fieldErrors?.lastName} />
            </Field>
          </div>

          <Field label="RUT" htmlFor="wrk-rut" helper="Con o sin puntos y guion." error={state.fieldErrors?.rut?.[0]}>
            <Input id="wrk-rut" name="rut" defaultValue={editWorker?.rut ?? ""} placeholder="12.345.678-9" error={!!state.fieldErrors?.rut} className="font-mono" />
          </Field>

          <Field label="Sexo" htmlFor="wrk-sex" helper="Se usa en la desagregación por sexo de los indicadores de accidentabilidad." error={state.fieldErrors?.sex?.[0]}>
            <input type="hidden" name="sex" value={selectedSex} />
            <Select value={selectedSex || NONE} onValueChange={(v) => setSelectedSex(v === NONE ? "" : v)}>
              <SelectTrigger id="wrk-sex" error={Boolean(state.fieldErrors?.sex)}>
                <SelectValue placeholder="Sin registrar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin registrar</SelectItem>
                {PERSON_SEX_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>{PERSON_SEX_LABELS[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Cargo" htmlFor="wrk-pos" required error={state.fieldErrors?.positionId?.[0]} helper="Si aún no se sabe, elige «Sin clasificar»: quedará en la pestaña «Sin cargo».">
            <input type="hidden" name="positionId" value={selectedPositionId} />
            <Select value={selectedPositionId} onValueChange={setSelectedPositionId} searchable>
              <SelectTrigger id="wrk-pos" error={Boolean(state.fieldErrors?.positionId)}>
                <SelectValue placeholder="Selecciona un cargo" />
              </SelectTrigger>
              <SelectContent>
                {selectablePositions.map((position) => (
                  <SelectItem key={position.id} value={position.id}>
                    {position.name}{position.isActive ? "" : " · Inactivo"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {selectedPosition?.needsReview && (
            <div role="status" className="flex items-start gap-2 rounded-[var(--radius-lg)] bg-[var(--color-warning-tint)] p-3">
              <Badge variant="warning" size="sm">Revisar cargo</Badge>
              <p className="text-xs leading-relaxed text-[var(--color-warning-ink)]">
                Este cargo está pendiente de revisión. Aún no aporta capacidades automáticas al padrón preventivo.
              </p>
            </div>
          )}

          <Field label="Faena" htmlFor="wrk-ws" required error={state.fieldErrors?.worksiteId?.[0]}>
            <input type="hidden" name="worksiteId" value={selectedWorksiteId} />
            <Select value={selectedWorksiteId} onValueChange={setSelectedWorksiteId}>
              <SelectTrigger id="wrk-ws" error={!!state.fieldErrors?.worksiteId?.[0]}>
                <SelectValue placeholder="Selecciona una faena" />
              </SelectTrigger>
              <SelectContent>
                {worksites.map((w) => (
                  <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Checkbox id="wrk-isActive" name="isActive" value="on" defaultChecked={editWorker?.isActive ?? true} label="Trabajador activo" />

          <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
            <p className="mb-3 text-eyebrow">Tallas EPP</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 max-sm:[&>*:last-child]:col-span-2">
              <SizeSelect label="Camisa/Polera" value={sizes.sizeTop} onChange={(v) => setSize("sizeTop", v)} presets={presetsFor("sizeTop")} id="wrk-sizeTop" />
              <SizeSelect label="Pantalón" value={sizes.sizeBottom} onChange={(v) => setSize("sizeBottom", v)} presets={presetsFor("sizeBottom")} id="wrk-sizeBottom" />
              <SizeSelect label="Calzado" value={sizes.sizeShoe} onChange={(v) => setSize("sizeShoe", v)} presets={presetsFor("sizeShoe")} id="wrk-sizeShoe" />
              <SizeSelect label="Guantes" value={sizes.sizeGloves} onChange={(v) => setSize("sizeGloves", v)} presets={presetsFor("sizeGloves")} id="wrk-sizeGloves" />
              <SizeSelect label="Casco" value={sizes.sizeHelmet} onChange={(v) => setSize("sizeHelmet", v)} presets={presetsFor("sizeHelmet")} id="wrk-sizeHelmet" />
            </div>
          </div>

          {isEdit && editWorker?.talana && <TalanaPanel info={editWorker.talana} />}
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}

/**
 * Sólo lectura: lo que Talana dice del contrato y las ausencias. No hay campos
 * que editar acá —se corrige en Talana—, y el panel no envía nada con el
 * formulario.
 */
function TalanaPanel({ info }: { info: WorkerTalanaInfo }) {
  const { contract, absence, syncedAt } = info.summary
  const contractText = contract
    ? [contract.type, (contract.startsOn ?? contract.hiredOn) ? `desde ${formatDate((contract.startsOn ?? contract.hiredOn)!)}` : null].filter(Boolean).join(" · ") || null
    : null
  const absenceText = absence
    ? absence.current
      ? `${absence.label} · hasta ${formatDate(absence.endsOn)}`
      : `Próxima: ${absence.label} · del ${formatDate(absence.startsOn)} al ${formatDate(absence.endsOn)}`
    : null

  return (
    <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
      <p className="mb-3 text-eyebrow">Datos de Talana</p>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <DetailItem layout="stacked" label="Contrato" value={contractText} className="col-span-2" />
        {/* Un indefinido vigente no tiene término que mostrar: «Contrato» ya lo dice. */}
        {contract && (contract.fixedTerm || contract.state !== "vigente") && (
          <DetailItem layout="stacked" label="Término" value={<ContractEnd contract={contract} />} className="col-span-2" />
        )}
        <DetailItem layout="stacked" label="Centro de costo" value={contract?.costCenterName} />
        <DetailItem layout="stacked" label="Cargo en Talana" value={contract?.cargo} />
        <DetailItem layout="stacked" label="Jefe en Talana" value={contract?.jefeName ? titleCase(contract.jefeName) : null} />
        <DetailItem layout="stacked" label="Ausencia" value={absenceText} />
      </dl>
      <p className="mt-3 text-xs text-[var(--color-text-subtle)]">
        {syncedAt ? `Al ${formatDateTime(syncedAt)}. ` : ""}Se corrige en Talana.
      </p>
    </div>
  )
}

function ContractEnd({ contract }: { contract: NonNullable<WorkerTalanaInfo["summary"]["contract"]> }) {
  if (contract.state === "finiquitado") {
    return <>{CONTRACT_STATE_LABELS.finiquitado}{contract.endsOn ? ` · ${formatDate(contract.endsOn)}` : ""}</>
  }
  if (!contract.fixedTerm && contract.state !== "vencido_sin_renovar") return <>Indefinido</>
  if (!contract.endsOn) return <>Plazo fijo sin fecha de término</>
  // Una sola representación: pastilla + frase relativa. «Sin renovar ni
  // finiquitar» reemplaza el rótulo cuando el plazo venció y Talana no lo cerró.
  return (
    <ExpiryStatus
      status={expiryState(contract.endsOn, todayInChile(), CONTRACT_WARNING_DAYS)}
      warningDays={CONTRACT_WARNING_DAYS}
      label={contract.state === "vencido_sin_renovar" ? "Sin renovar ni finiquitar" : undefined}
    />
  )
}

// Radix Select prohíbe `value=""` en un SelectItem (la cadena vacía está
// reservada para limpiar la selección). Usarla lanza en cliente y tumba la
// pantalla. El centinela es sólo para Radix: el valor enviado sigue siendo "".
const NONE = "_none"

function SizeSelect({ label, value, onChange, presets, id }: { label: string; value: string; onChange: (v: string) => void; presets: string[]; id: string }) {
  // Una talla guardada que el catálogo ya no ofrece sigue siendo elegible: si
  // desapareciera de la lista, abrir la ficha y guardar la borraría en silencio.
  const options = value && !presets.includes(value) ? [...presets, value] : presets

  return (
    <Field label={label} htmlFor={id}>
      <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
        <SelectTrigger id={id} className="h-8 text-xs">
          <SelectValue placeholder="Sin talla" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Sin talla</SelectItem>
          {options.map((size) => (
            <SelectItem key={size} value={size}>{size}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
