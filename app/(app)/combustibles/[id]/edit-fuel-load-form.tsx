"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { updateFuelLoadAction, correctFuelLoadMeterAction } from "../actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Label } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { MetaBadge } from "@/components/states/state-badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"

import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { deleteFuelLoadAction, registerFuelLoadAction } from "../actions"
import { formatCLP } from "@/lib/utils"
import { FUEL_LOAD_STATUS_LABELS } from "@/lib/combustibles/labels"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import { SERVICE_TYPE_LABELS } from "../pagos/invoice-params"
import { useFormAction } from "@/lib/hooks/use-form-action"

interface LoadData {
  id: string
  loadDate: string
  month: string
  serviceType: string
  vehicleId: string
  fuelSupplierId: string
  worksiteId: string
  product: string
  receiptNumber: string | null
  odometerReading: number | null
  hourMeterReading: number | null
  liters: number
  iecFixed: number
  iecVariable: number
  baseAmount: number
  iecTotal: number
  ivaAmount: number
  totalAmount: number
  status: string
  notes: string | null
  // COM-002: la declaración de medidor reemplazado ahora vive en la fila.
  meterReplaced: boolean
  meterReplacementReason: string | null
}

interface EditFuelLoadFormProps {
  load: LoadData
  /**
  * `combustibles:view_costs`. Sin él la página ya entrega los montos en 0 (no
   * viajan al cliente) y aquí no se pintan: ni la tarjeta «Montos» ni los campos
   * ocultos que el formulario enviaría al guardar.
   */
  showCosts: boolean
  /** `combustibles:create`: quien sólo puede ver recibe la ficha en lectura. */
  canWrite: boolean
  /** `combustibles:delete`: el botón de eliminar no se deriva de `canWrite`. */
  canDelete: boolean
  vehicles: Array<{ id: string; plate: string; type: string }>
  suppliers: Array<{ id: string; name: string }>
  worksites: Array<{ id: string; name: string }>
}

export function EditFuelLoadForm({ load, showCosts, canWrite, canDelete, vehicles, suppliers, worksites }: EditFuelLoadFormProps) {
  const router = useRouter()
  const [state, formAction, isPending] = useFormAction(updateFuelLoadAction, {
    initialState: { ok: false, message: "" },
    keep: ["receiptNumber", "odometerReading", "hourMeterReading", "meterReplaced", "meterReplacementReason", "notes"],
  })
  const [meterState, meterFormAction, meterPending, , meterSucceeded] = useFormAction(correctFuelLoadMeterAction, {
    initialState: { ok: false, message: "" },
    keep: ["odometerReading", "hourMeterReading", "meterReplaced", "meterReplacementReason"],
  })
  const kept = keptValues(state)
  const keptMeter = keptValues(meterState)
  // Una casilla desmarcada no viaja en el FormData: tras un rechazo, «sin valor
  // conservado» quiere decir «desmarcada», no «la del registro». Sin rechazo
  // (no hay `data.values`) manda lo guardado en la carga.
  const meterReplacedChecked = (sent: Parameters<typeof keptValues>[0]) =>
    !sent.ok && sent.data?.values ? keptValues(sent)("meterReplaced") === "1" : load.meterReplaced
  const [liters, setLiters] = useState(load.liters)
  const [baseAmount, setBaseAmount] = useState(load.baseAmount)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  // Las tasas de IEC (CLP/litro) viven en system_settings y no están disponibles
  // en el cliente: acá se muestra el IEC vigente de la carga. Si cambian los
  // litros, el servidor lo recalcula al guardar — de ahí el aviso de abajo.
  const { iecFixed, iecVariable, iecTotal } = load
  const ivaAmount = Math.round(baseAmount * 0.19 * 100) / 100
  const totalAmount = Math.round((baseAmount + iecTotal + ivaAmount) * 100) / 100
  const litersChanged = Number(liters) !== Number(load.liters)
  useEffect(() => {
    if (state.ok) {
      toast.success(state.message)
      router.push(FUEL_PATHS.pagos)
    } else if (state.message && !state.ok) {
      toast.error(state.message)
    }
  }, [state, router])
  useEffect(() => {
    // El éxito lo dice el check de «Corregir lectura»: la persona se queda en la ficha.
    if (meterState.ok) router.refresh()
    else if (meterState.message) toast.error(meterState.message)
  }, [meterState, router])
  // Editar la ficha regenera montos: exige poder verlos y poder escribirlos. Las
  // acciones del servidor repiten esa condición (`requireFuelLoadSession`).
  const isEditable = load.status === "draft" && showCosts && canWrite
  const canDeleteLoad = canDelete && load.status === "draft"
  // La corrección de medidor no toca dinero, así que no depende de `showCosts`;
  // una carga en borrador sin costos tampoco tiene otro modo de corregirla.
  const canCorrectMeter = canWrite && !isEditable && load.status !== "cancelled"
  async function handleDelete() {
    setConfirmDeleteOpen(false)
    const result = await deleteFuelLoadAction(load.id)
    if (result.ok) {
      toast.success(result.message)
      router.push(FUEL_PATHS.pagos)
    } else {
      toast.error(result.message)
    }
  }
  async function handleRegister() {
    const result = await registerFuelLoadAction(load.id)
    if (result.ok) {
      toast.success(result.message)
      router.refresh()
    } else {
      toast.error(result.message)
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <MetaBadge meta={{ label: `${FUEL_LOAD_STATUS_LABELS[load.status]?.label ?? load.status}`, variant: FUEL_LOAD_STATUS_LABELS[load.status]?.variant ?? "danger" }} />
        {isEditable && (
          <Button size="sm" onClick={handleRegister}>Registrar</Button>
        )}
      </div>

      {!showCosts && (
        <p className="text-sm text-[var(--color-text-muted)]">
          Los montos de esta carga requieren el permiso para ver costos de combustible.
        </p>
      )}

      {/* El formulario principal sólo se habilita en borrador, así que sin esta

      tarjeta una carga registrada o conciliada con el odómetro mal tecleado
          no tenía forma de arreglarse desde la pantalla. */}
      {canCorrectMeter && (
        <Card>
          <CardHeader><CardTitle>Corregir lectura del medidor</CardTitle></CardHeader>
          <CardContent>
            {/* La carga conciliada está cerrada para todo lo demás: sus litros y
            montos ya cuadraron contra el documento tributario. El odómetro no
                aparece en ese documento, así que un dígito perdido sí se puede
                arreglar sin reabrir nada. */}
            <form action={meterFormAction} className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <input type="hidden" name="id" value={load.id} />
              <div className="space-y-2">
                <Label htmlFor="correctOdometer">Kilometraje</Label>
                <Input id="correctOdometer" name="odometerReading" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={keptMeter("odometerReading") ?? load.odometerReading ?? ""} />
                {meterState.fieldErrors?.odometerReading && <p className="text-sm text-[var(--color-danger-ink)]">{meterState.fieldErrors.odometerReading[0]}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="correctHourMeter">Horómetro</Label>
                <Input id="correctHourMeter" name="hourMeterReading" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={keptMeter("hourMeterReading") ?? load.hourMeterReading ?? ""} />
                {meterState.fieldErrors?.hourMeterReading && <p className="text-sm text-[var(--color-danger-ink)]">{meterState.fieldErrors.hourMeterReading[0]}</p>}
              </div>
              {/* COM-002: la casilla apagaba el control y no dejaba rastro. */}
              <div className="md:col-span-2 space-y-2">
                {/* Prellenado: corregir un número no debe borrar en silencio una
                declaración ya hecha; desmarcar es la forma de retractarse. */}
                <Checkbox name="meterReplaced" value="1" label="El medidor fue reemplazado o reiniciado" defaultChecked={meterReplacedChecked(meterState)} />
                <Label htmlFor="correctMeterReplacementReason">Motivo del reemplazo</Label>
                <Textarea
                id="correctMeterReplacementReason"
                  name="meterReplacementReason"
                  rows={2}
                  defaultValue={keptMeter("meterReplacementReason") ?? load.meterReplacementReason ?? ""}
                  placeholder="Qué pasó con el medidor y quién lo constató (mínimo 10 caracteres)"
                />
                {meterState.fieldErrors?.meterReplacementReason && <p className="text-sm text-[var(--color-danger-ink)]">{meterState.fieldErrors.meterReplacementReason[0]}</p>}
              </div>
              <div className="md:col-span-2 flex justify-end">
                <Button type="submit" size="sm" variant="secondary" disabled={meterPending} done={meterSucceeded} doneLabel="Corregida">
                  {meterPending ? "Guardando…" : "Corregir lectura"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <form action={formAction} className="space-y-6">
        <input type="hidden" name="id" value={load.id} />
        {showCosts && (
          <>
            <input type="hidden" name="iecFixed" value={iecFixed} />
            <input type="hidden" name="iecVariable" value={iecVariable} />
            <input type="hidden" name="iecTotal" value={iecTotal} />
            <input type="hidden" name="ivaAmount" value={ivaAmount} />
            <input type="hidden" name="totalAmount" value={totalAmount} />
          </>
        )}

        <Card>
          <CardHeader><CardTitle>Editar la carga</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit-load-date">Fecha *</Label>
              <DatePicker id="edit-load-date" name="loadDate" defaultValue={load.loadDate} disabled={!isEditable} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-service">Servicio *</Label>
              <Select name="serviceType" defaultValue={load.serviceType} disabled={!isEditable}>
                <SelectTrigger id="edit-load-service"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TCT">{SERVICE_TYPE_LABELS.TCT}</SelectItem>
                  <SelectItem value="TAE">{SERVICE_TYPE_LABELS.TAE}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-vehicle">Vehículo *</Label>
              <Select name="vehicleId" defaultValue={load.vehicleId} disabled={!isEditable}>
                <SelectTrigger id="edit-load-vehicle"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {vehicles.map(v => <SelectItem key={v.id} value={v.id}>{v.plate} ({v.type})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-supplier">Proveedor *</Label>
              <Select name="fuelSupplierId" defaultValue={load.fuelSupplierId} disabled={!isEditable}>
                <SelectTrigger id="edit-load-supplier"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {suppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-worksite">Faena *</Label>
              <Select name="worksiteId" defaultValue={load.worksiteId} disabled={!isEditable}>
                <SelectTrigger id="edit-load-worksite"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {worksites.map(w => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-product">Producto *</Label>
              <Select name="product" defaultValue={load.product} disabled={!isEditable}>
                <SelectTrigger id="edit-load-product"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PETROLEO DIESEL">Petróleo diésel</SelectItem>
                  <SelectItem value="BLUEMAX">BlueMax</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-receipt">N.º de factura o boleta</Label>
              <Input id="edit-load-receipt" name="receiptNumber" defaultValue={kept("receiptNumber") ?? load.receiptNumber ?? ""} disabled={!isEditable} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-odometer">Kilometraje</Label>
              <Input id="edit-load-odometer" name="odometerReading" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={kept("odometerReading") ?? load.odometerReading ?? ""} disabled={!isEditable} />
              {state.fieldErrors?.odometerReading && <p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors.odometerReading[0]}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-load-hourmeter">Horómetro</Label>
              <Input id="edit-load-hourmeter" name="hourMeterReading" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={kept("hourMeterReading") ?? load.hourMeterReading ?? ""} disabled={!isEditable} />
              {state.fieldErrors?.hourMeterReading && <p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors.hourMeterReading[0]}</p>}
            </div>
            {isEditable && (
              <div className="space-y-2 sm:col-span-2">
                <Checkbox name="meterReplaced" value="1" label="El medidor fue reemplazado o reiniciado" defaultChecked={meterReplacedChecked(state)} />
                <p className="text-xs text-[var(--color-text-muted)]">
                  Márcalo sólo si el equipo estrenó medidor. Sin esto, una lectura menor que la anterior se rechaza como error de tipeo.
                </p>
                <Label htmlFor="meterReplacementReason">Motivo del reemplazo</Label>
                <Textarea
                id="meterReplacementReason"
                  name="meterReplacementReason"
                  rows={2}
                  defaultValue={kept("meterReplacementReason") ?? load.meterReplacementReason ?? ""}
                  placeholder="Qué pasó con el medidor y quién lo constató (mínimo 10 caracteres)"
                />
                {state.fieldErrors?.meterReplacementReason && <p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors.meterReplacementReason[0]}</p>}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{showCosts ? "Montos" : "Consumo"}</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit-load-liters">Litros *</Label>
              <Input id="edit-load-liters" name="liters" type="number" step="0.01" min="0" required
              value={liters} onChange={(e) => setLiters(Number(e.target.value))} disabled={!isEditable} />
            </div>
            {showCosts && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="edit-load-base">Base afecta (CLP) *</Label>
                  <Input id="edit-load-base" name="baseAmount" type="number" step="0.01" min="0" required
                  value={baseAmount} onChange={(e) => setBaseAmount(Number(e.target.value))} disabled={!isEditable} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-load-iec-fixed">IEC fijo</Label>
                  <Input id="edit-load-iec-fixed" value={formatCLP(iecFixed)} disabled className="bg-[var(--color-surface-2)]" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-load-iec-variable">IEC variable</Label>
                  <Input id="edit-load-iec-variable" value={formatCLP(iecVariable)} disabled className="bg-[var(--color-surface-2)]" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-load-iva">IVA (19 %)</Label>
                  <Input id="edit-load-iva" value={formatCLP(ivaAmount)} disabled className="bg-[var(--color-surface-2)]" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-load-total" className="text-lg font-semibold">Total</Label>
                  <Input id="edit-load-total" value={formatCLP(totalAmount)} disabled className="bg-[var(--color-surface-2)] text-lg font-semibold" />
                </div>
                {litersChanged && (
                  <p className="sm:col-span-2 text-xs text-[var(--color-warning-ink)]">
                    Cambiaste los litros. El IEC (CLP por litro) y el total se recalculan al guardar con las tasas vigentes; los valores de arriba son los actuales.
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Notas</CardTitle></CardHeader>
          <CardContent>
            <Textarea name="notes" aria-label="Notas" defaultValue={kept("notes") ?? load.notes ?? ""} disabled={!isEditable} rows={3} />
          </CardContent>
        </Card>

        {(isEditable || canDeleteLoad) && (
          <div className="flex justify-between">
            {canDeleteLoad ? <Button type="button" variant="destructive" onClick={() => setConfirmDeleteOpen(true)}>Eliminar</Button> : <span />}
      <ConfirmDialog
      open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="¿Eliminar carga de combustible?"
        description="Se elimina la carga y sus montos. No se puede deshacer."
        confirmLabel="Eliminar"
        variant="destructive"
        loading={isPending}
        onConfirm={handleDelete}
      />
            {isEditable && (
              <div className="flex gap-3">
                <Button type="button" variant="secondary" onClick={() => router.back()}>Cancelar</Button>
                <Button type="submit" disabled={isPending}>{isPending ? "Guardando…" : "Guardar cambios"}</Button>
              </div>
            )}
          </div>
        )}
      </form>
    </div>
  )
}
