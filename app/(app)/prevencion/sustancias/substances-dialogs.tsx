"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { SDS_AGE_NOTICE, UN_NUMBER_HELP } from "@/lib/prevention/substances"
import { WASTE_BASIS } from "@/lib/prevention/waste-transport"
import { toast } from "@/lib/toast"
import { keptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import {
  recordSdsDeliveryAction,
  retireSludgeGeneratorAction,
  retireSubstanceAction,
  saveSludgeGeneratorAction,
  saveSubstanceAction,
  saveWasteRecordAction,
} from "./actions"
import { SIDREP_VERIFY_TEXT } from "./sidrep-verify-note"

type Option = { value: string; label: string }

/** Cierra el diálogo, avisa y recarga cuando la acción responde bien (un solo aviso por respuesta). */
function useDialogResult(state: ActionState, onDone: () => void, fallback: string) {
  const router = useRouter()
  const handled = React.useRef<ActionState | null>(null)
  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? fallback)
    onDone()
    router.refresh()
    // `onDone` cambia en cada render del diálogo; sólo importa la respuesta nueva.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, router])
}

export interface SubstanceFormValue {
  id: string
  name: string
  productId: string | null
  sdsPath: string | null
  sdsIssuedOn: string | null
  sdsVersion: string | null
  hazardClasses: string[]
  unNumber: string | null
  storage: string | null
  incompatibilities: string | null
  riskEntryId: string | null
  positionIds: string[]
}

export function SubstanceDialog({ substance, hazardOptions, products, positions, risks, trigger }: {
  substance?: SubstanceFormValue
  hazardOptions: Option[]
  products: Option[]
  positions: Option[]
  risks: Option[]
  trigger?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(saveSubstanceAction, {
    keep: ["name", "sdsVersion", "unNumber", "storage", "incompatibilities"],
  })
  const kept = keptValues(state)
  const [productId, setProductId] = React.useState(substance?.productId ?? "")
  const [riskEntryId, setRiskEntryId] = React.useState(substance?.riskEntryId ?? "")
  const [sdsPath, setSdsPath] = React.useState(substance?.sdsPath ?? "")
  const [classes, setClasses] = React.useState<string[]>(substance?.hazardClasses ?? [])
  const [positionIds, setPositionIds] = React.useState<string[]>(substance?.positionIds ?? [])
  useDialogResult(state, () => setOpen(false), "Sustancia guardada.")

  const toggle = (list: string[], set: (next: string[]) => void, value: string) =>
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button type="button" variant="primary" className="min-h-11 sm:min-h-0">Nueva sustancia</Button>}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{substance ? `Editar ${substance.name}` : "Registrar sustancia peligrosa"}</DialogTitle>
          <DialogDescription>
            Hoja de datos de seguridad en formato SGA (DS 57/2019). Los puestos que marques la reciben en la información de riesgos (art. 15 N°4 DS 44).
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          {substance && <input type="hidden" name="id" value={substance.id} />}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Nombre" required error={fieldError("name")}>
              <Input name="name" required maxLength={200} defaultValue={kept("name") ?? substance?.name ?? ""} />
            </Field>
            <Field label="Producto de bodega" helper="Opcional: así se reconoce al entregarla." error={fieldError("productId")}>
              <Combobox options={products} value={productId} onChange={setProductId} clearLabel="Sin producto de bodega" placeholder="Buscar producto…" aria-label="Producto de bodega" />
              <input type="hidden" name="productId" value={productId} />
            </Field>
            <Field label="N° ONU" helper={UN_NUMBER_HELP} error={fieldError("unNumber")}>
              <Input name="unNumber" maxLength={8} placeholder="UN1993" defaultValue={kept("unNumber") ?? substance?.unNumber ?? ""} />
            </Field>
            <Field label="Riesgo de la MIPER que controla su uso" error={fieldError("riskEntryId")}>
              <Combobox options={risks} value={riskEntryId} onChange={setRiskEntryId} clearLabel="Sin riesgo vinculado" placeholder="Buscar riesgo…" aria-label="Riesgo de la MIPER" />
              <input type="hidden" name="riskEntryId" value={riskEntryId} />
            </Field>
          </div>

          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Clases de peligro (SGA)</legend>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {hazardOptions.map((option) => (
                <Checkbox
                  key={option.value}
                  name="hazardClasses"
                  value={option.value}
                  label={option.label}
                  checked={classes.includes(option.value)}
                  onChange={() => toggle(classes, setClasses, option.value)}
                />
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Almacenamiento" helper="Dónde y cómo se guarda (DS 43/2015)." error={fieldError("storage")}>
              <Textarea name="storage" rows={2} maxLength={1000} defaultValue={kept("storage") ?? substance?.storage ?? ""} />
            </Field>
            <Field label="Incompatibilidades" helper="Con qué no puede almacenarse ni transportarse." error={fieldError("incompatibilities")}>
              <Textarea name="incompatibilities" rows={2} maxLength={1000} defaultValue={kept("incompatibilities") ?? substance?.incompatibilities ?? ""} />
            </Field>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Emisión de la HDS" error={fieldError("sdsIssuedOn")}>
              <DatePicker name="sdsIssuedOn" defaultValue={kept("sdsIssuedOn") ?? substance?.sdsIssuedOn ?? ""} />
            </Field>
            <Field label="Versión de la HDS" error={fieldError("sdsVersion")}>
              <Input name="sdsVersion" maxLength={60} defaultValue={kept("sdsVersion") ?? substance?.sdsVersion ?? ""} />
            </Field>
          </div>
          <input type="hidden" name="sdsPath" value={sdsPath} />
          <EvidenceField
            label="Hoja de datos de seguridad (archivo)"
            helper={`PDF o imagen. ${SDS_AGE_NOTICE}`}
            uploadUrl="/api/prevencion/sustancias/evidence"
            value={sdsPath}
            onChange={setSdsPath}
          />

          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Puestos que la usan</legend>
            {positions.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">No hay puestos de trabajo cargados.</p>
            ) : (
              <div className="grid max-h-48 gap-x-4 overflow-y-auto rounded-md border border-[var(--color-border)] p-2 sm:grid-cols-2">
                {positions.map((option) => (
                  <Checkbox
                    key={option.value}
                    name="positionIds"
                    value={option.value}
                    label={option.label}
                    checked={positionIds.includes(option.value)}
                    onChange={() => toggle(positionIds, setPositionIds, option.value)}
                  />
                ))}
              </div>
            )}
          </fieldset>

          <div className="flex justify-end">
            <SubmitButton label="Guardar" loadingLabel="Guardando…" pending={pending} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Retiro con motivo, para una sustancia o un generador de lodos. */
export function RetireDialog({ kind, id, name }: { kind: "substance" | "generator"; id: string; name: string }) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(kind === "substance" ? retireSubstanceAction : retireSludgeGeneratorAction, { keep: ["reason"] })
  const kept = keptValues(state)
  useDialogResult(state, () => setOpen(false), "Retirado.")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost-danger" size="sm" className="min-h-11 sm:min-h-0" aria-label={`Retirar ${name}`}>Retirar</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Retirar {name}</DialogTitle>
          <DialogDescription>
            {kind === "substance"
              ? "Deja de aparecer en la información de riesgos de los puestos. Las constancias de entrega ya registradas se conservan."
              : "Deja de aparecer entre los generadores vigentes."}
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="id" value={id} />
          <Field label="Motivo" required helper="Mínimo 5 caracteres." error={fieldError("reason")}>
            <Textarea name="reason" required minLength={5} maxLength={500} defaultValue={kept("reason")} />
          </Field>
          <div className="flex justify-end">
            <SubmitButton label="Retirar" loadingLabel="Retirando…" pending={pending} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SdsDeliveryDialog({ substances, worksites, documentTypes, today, triggerLabel = "Registrar entrega" }: {
  substances: Option[]
  worksites: Option[]
  documentTypes: Option[]
  today: string
  triggerLabel?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(recordSdsDeliveryAction, { keep: ["tripOrClient", "documentNumber"] })
  const kept = keptValues(state)
  const [substanceId, setSubstanceId] = React.useState("")
  const [worksiteId, setWorksiteId] = React.useState("")
  const [documentType, setDocumentType] = React.useState("")
  useDialogResult(state, () => { setOpen(false); setSubstanceId(""); setDocumentType("") }, "Entrega registrada.")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="primary" className="min-h-11 sm:min-h-0">{triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Constancia de entrega de la hoja de datos</DialogTitle>
          <DialogDescription>
            El transportista no recibe la carga sin la hoja de datos de seguridad del expedidor y deja constancia en la guía de despacho o en la factura (art. 31 DS 298/1994 MTT).
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Sustancia" required error={fieldError("substanceId")}>
              <OptionSelect name="substanceId" value={substanceId} onValueChange={setSubstanceId} placeholder="Selecciona" options={substances} />
            </Field>
            <Field label="Fecha de la entrega" required error={fieldError("deliveredOn")}>
              <DatePicker name="deliveredOn" defaultValue={kept("deliveredOn") ?? today} max={today} />
            </Field>
            <Field label="Viaje o cliente" required error={fieldError("tripOrClient")}>
              <Input name="tripOrClient" required maxLength={200} defaultValue={kept("tripOrClient")} />
            </Field>
            <Field label="Faena" helper="Opcional." error={fieldError("worksiteId")}>
              <OptionSelect name="worksiteId" value={worksiteId} onValueChange={setWorksiteId} emptyLabel="Sin faena" options={worksites} />
            </Field>
            <Field label="Documento" required error={fieldError("documentType")}>
              <OptionSelect name="documentType" value={documentType} onValueChange={setDocumentType} placeholder="Selecciona" options={documentTypes} />
            </Field>
            <Field label="N° de la guía o de la factura" required error={fieldError("documentNumber")}>
              <Input name="documentNumber" required maxLength={60} defaultValue={kept("documentNumber")} />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton label="Registrar" loadingLabel="Registrando…" pending={pending} disabled={!substanceId || !documentType} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export interface GeneratorFormValue {
  id: string
  name: string
  worksiteId: string | null
  sludgeClass: string
  authorizationNumber: string | null
  authorizationPath: string | null
  authorizationExpiresOn: string | null
}

export function SludgeGeneratorDialog({ generator, worksites, classes, trigger }: {
  generator?: GeneratorFormValue
  worksites: Option[]
  classes: Option[]
  trigger?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(saveSludgeGeneratorAction, { keep: ["name", "authorizationNumber"] })
  const kept = keptValues(state)
  const [sludgeClass, setSludgeClass] = React.useState(generator?.sludgeClass ?? "")
  const [worksiteId, setWorksiteId] = React.useState(generator?.worksiteId ?? "")
  const [path, setPath] = React.useState(generator?.authorizationPath ?? "")
  useDialogResult(state, () => setOpen(false), "Generador guardado.")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button type="button" variant="primary" className="min-h-11 sm:min-h-0">Nuevo generador</Button>}
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{generator ? `Editar ${generator.name}` : "Registrar generador de lodos"}</DialogTitle>
          <DialogDescription>
            Antes de cargar se exige al generador la clase del lodo y su autorización sanitaria vigente (DS 4/2009).
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          {generator && <input type="hidden" name="id" value={generator.id} />}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Generador" required error={fieldError("name")}>
              <Input name="name" required maxLength={200} defaultValue={kept("name") ?? generator?.name ?? ""} />
            </Field>
            <Field label="Faena" helper="Opcional." error={fieldError("worksiteId")}>
              <OptionSelect name="worksiteId" value={worksiteId} onValueChange={setWorksiteId} emptyLabel="Sin faena" options={worksites} />
            </Field>
            <Field label="Clase del lodo" required error={fieldError("sludgeClass")}>
              <OptionSelect name="sludgeClass" value={sludgeClass} onValueChange={setSludgeClass} placeholder="Selecciona" options={classes} />
            </Field>
            <Field label="N° de autorización sanitaria" error={fieldError("authorizationNumber")}>
              <Input name="authorizationNumber" maxLength={100} defaultValue={kept("authorizationNumber") ?? generator?.authorizationNumber ?? ""} />
            </Field>
            <Field label="Vencimiento de la autorización" error={fieldError("authorizationExpiresOn")}>
              <DatePicker name="authorizationExpiresOn" defaultValue={kept("authorizationExpiresOn") ?? generator?.authorizationExpiresOn ?? ""} />
            </Field>
          </div>
          <input type="hidden" name="authorizationPath" value={path} />
          <EvidenceField
            label="Autorización sanitaria (archivo)"
            helper="PDF o imagen."
            uploadUrl="/api/prevencion/sustancias/evidence"
            value={path}
            onChange={setPath}
          />
          <div className="flex justify-end">
            <SubmitButton label="Guardar" loadingLabel="Guardando…" pending={pending} disabled={!sludgeClass} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export interface WasteFormValue {
  id: string
  worksiteId: string
  wasteName: string
  hazardClass: string
  quantity: string
  unit: string
  generatedOn: string | null
  removedOn: string | null
  carrierName: string | null
  destinationName: string | null
  sidrepReference: string | null
  evidencePath: string | null
  notes: string | null
}

/** Registro de un residuo peligroso y su retiro (RIE-17, DS 148/2003). */
export function WasteRecordDialog({ record, worksites, hazardClasses, units, trigger }: {
  record?: WasteFormValue
  worksites: Option[]
  hazardClasses: Option[]
  units: Option[]
  trigger?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(saveWasteRecordAction, { keep: ["wasteName", "quantity", "carrierName", "destinationName", "sidrepReference", "notes"] })
  const kept = keptValues(state)
  const [worksiteId, setWorksiteId] = React.useState(record?.worksiteId ?? "")
  const [hazardClass, setHazardClass] = React.useState(record?.hazardClass ?? "")
  const [unit, setUnit] = React.useState(record?.unit ?? "")
  const [path, setPath] = React.useState(record?.evidencePath ?? "")
  useDialogResult(state, () => setOpen(false), "Residuo registrado.")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button type="button" variant="primary" className="min-h-11 sm:min-h-0">Registrar residuo</Button>}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{record ? `Editar ${record.wasteName}` : "Registrar residuo peligroso"}</DialogTitle>
          <DialogDescription>{WASTE_BASIS}</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          {record && <input type="hidden" name="id" value={record.id} />}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Faena" required error={fieldError("worksiteId")}>
              <OptionSelect name="worksiteId" value={worksiteId} onValueChange={setWorksiteId} placeholder="Selecciona" options={worksites} />
            </Field>
            <Field label="Residuo" required error={fieldError("wasteName")}>
              <Input name="wasteName" required maxLength={200} defaultValue={kept("wasteName") ?? record?.wasteName ?? ""} />
            </Field>
            <Field label="Característica de peligrosidad" required error={fieldError("hazardClass")}>
              <OptionSelect name="hazardClass" value={hazardClass} onValueChange={setHazardClass} placeholder="Selecciona" options={hazardClasses} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cantidad" required error={fieldError("quantity")}>
                <Input name="quantity" inputMode="decimal" required maxLength={40} defaultValue={kept("quantity") ?? record?.quantity ?? ""} />
              </Field>
              <Field label="Unidad" required error={fieldError("unit")}>
                <OptionSelect name="unit" value={unit} onValueChange={setUnit} placeholder="Selecciona" options={units} />
              </Field>
            </div>
            <Field label="Generado el" error={fieldError("generatedOn")}>
              <DatePicker name="generatedOn" defaultValue={kept("generatedOn") ?? record?.generatedOn ?? ""} />
            </Field>
            <Field label="Retirado el" helper="Déjalo vacío mientras siga almacenado." error={fieldError("removedOn")}>
              <DatePicker name="removedOn" defaultValue={kept("removedOn") ?? record?.removedOn ?? ""} />
            </Field>
            <Field label="Transportista" error={fieldError("carrierName")}>
              <Input name="carrierName" maxLength={200} defaultValue={kept("carrierName") ?? record?.carrierName ?? ""} />
            </Field>
            <Field label="Destinatario autorizado" error={fieldError("destinationName")}>
              <Input name="destinationName" maxLength={200} defaultValue={kept("destinationName") ?? record?.destinationName ?? ""} />
            </Field>
            <Field label="N° de declaración SIDREP" hint={`Verificar: ${SIDREP_VERIFY_TEXT}`} error={fieldError("sidrepReference")}>
              <Input name="sidrepReference" maxLength={100} defaultValue={kept("sidrepReference") ?? record?.sidrepReference ?? ""} />
            </Field>
          </div>
          <Field label="Observaciones" error={fieldError("notes")}>
            <Textarea name="notes" maxLength={1000} defaultValue={kept("notes") ?? record?.notes ?? ""} />
          </Field>
          <input type="hidden" name="evidencePath" value={path} />
          <EvidenceField
            label="Comprobante de retiro (archivo)"
            helper="Guía, manifiesto o declaración. PDF o imagen."
            uploadUrl="/api/prevencion/sustancias/evidence"
            value={path}
            onChange={setPath}
          />
          <div className="flex justify-end">
            <SubmitButton label="Guardar" loadingLabel="Guardando…" pending={pending} disabled={!worksiteId || !hazardClass || !unit} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
