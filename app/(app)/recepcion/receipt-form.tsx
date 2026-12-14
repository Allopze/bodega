"use client"

import * as React from "react"
import { unstable_rethrow } from "next/navigation"
import { toast } from "@/lib/toast"
import { useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { useClientSubmissionId } from "@/lib/hooks/use-client-submission-id"
import { useLocalFormDraft } from "@/lib/hooks/use-local-form-draft"
import { clearLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { LocalDraftNotice } from "@/components/pwa/local-draft-notice"
import { Button } from "@/components/ui/button"
import { CheckCircle, Warning } from "@phosphor-icons/react"
import { SubmitButton } from "@/components/ui/submit-button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { DatePicker } from "@/components/ui/date-picker"
import { INITIAL_STATE } from "@/lib/form-state"
import { registerReceiptAction } from "./actions"
import { formatQty, quantityStep } from "@/lib/utils"
import Link from "next/link"
import { REJECTION_HINT, describeStageProgress, faenaStockEffect, sparePartStockNote } from "./receipt-form-progress"
import type { ReceiptOcItem, ReceiptStage } from "./receipt-form.types"
import { dispositionCapacity, remainingForStage } from "./receipt-remaining"
import type { FaenaGuideNotice } from "./faena-guide"

export type { ReceiptOcItem } from "./receipt-form.types"

/**
 * Una OC puede traer el mismo producto en varias líneas (la reposición EPP crea
 * una por trabajador; OC-2026-0032 traía dos líneas de 50 de EPP-027). Con el
 * nombre solo, sus campos tenían el mismo nombre accesible y ni "Pedido: N" las
 * distinguía a la vista. Al nombre repetido se le agrega su posición; un
 * producto que aparece una vez conserva el rótulo de siempre.
 */
type LineDescription = { label: string; position: string | null }

function describeLines(items: ReceiptOcItem[]): Map<string, LineDescription> {
  const totals = new Map<string, number>()
  for (const item of items) totals.set(item.productName, (totals.get(item.productName) ?? 0) + 1)
  const seen = new Map<string, number>()
  return new Map(items.map((item): [string, LineDescription] => {
    const total = totals.get(item.productName) ?? 1
    if (total < 2) return [item.id, { label: item.productName, position: null }]
    const index = (seen.get(item.productName) ?? 0) + 1
    seen.set(item.productName, index)
    return [item.id, {
      label: `${item.productName}, línea ${index} de ${total}`,
      position: `Línea ${index} de ${total} de este producto`,
    }]
  }))
}

/**
 * Por qué una línea no tiene saldo en esta etapa. «Completamente recibido» sólo es cierto si algo pudo llegar: en faena
 * vía oficina, con nada llegado a la oficina, el tope es 0 y decir «completo» era afirmar que el pedido había llegado
 * cuando no (F41).
 */
function settledNote(item: ReceiptOcItem, stage: ReceiptStage, deliveryMode: "via_oficina" | "directo_faena"): string {
  return dispositionCapacity(item, stage, deliveryMode) === 0
    ? "Aún no llega a la oficina"
    : "Completamente recibido en esta etapa"
}

/* ── Receipt form ─────────────────────────────────────────────────────────────── */

export function ReceiptForm({
  purchaseOrderId,
  orderCode,
  orderWorksiteName,
  officeName,
  items,
  canOffice,
  officeUnavailable = false,
  canFaena,
  faenaGuideNotice = null,
  deliveryMode = "via_oficina",
  userId = null,
}: {
  purchaseOrderId: string
  orderCode:       string
  orderWorksiteName: string
  /** Nombre real de la faena-oficina; nunca un literal (ver officeWorksiteLabel). */
  officeName:      string
  items:           ReceiptOcItem[]
  canOffice:       boolean
  /** La bodega de la oficina no está configurada: la llegada a oficina no se puede guardar (la página lo explica). */
  officeUnavailable?: boolean
  canFaena:        boolean
  /**
   * La OC ya tiene guía de despacho: la faena se recibe en la guía y no aquí
   * (ver `faena-guide.ts`). Ocupa el lugar de la tarjeta de faena y dice adónde ir.
   */
  faenaGuideNotice?: FaenaGuideNotice | null
  deliveryMode?:   "via_oficina" | "directo_faena"
  /** Dueño del borrador local (OFF-5). Sin él no se guarda nada en el equipo. */
  userId?:         string | null
}) {
  // REC-002: la misma fórmula que aplica el servidor —capacidad de la etapa
  // menos lo ya dispuesto (recibido + rechazado + dañado)—. Restar sólo lo
  // recibido ofrecía un saldo que el servidor rechazaba.
  const getRemaining = React.useCallback(
    (item: ReceiptOcItem, stage: ReceiptStage) => remainingForStage(item, stage, deliveryMode ?? "via_oficina"),
    [deliveryMode],
  )

  // A stage is offered only when the user can perform it AND there is something left to receive.
  // Las OC de despacho directo nunca pasan por oficina. El permiso de oficina
  // no cambia ese contrato: mostrar ese botón enviaba al usuario por un camino
  // que `registerReceipt` debía rechazar en el servidor.
  const officeAvailable = deliveryMode !== "directo_faena"
    && canOffice
    && !officeUnavailable
    && items.some((i) => getRemaining(i, "office") > 0)
  const faenaAvailable  = canFaena  && items.some((i) => getRemaining(i, "faena")  > 0)

  const [guideNo, setGuideNo] = React.useState<string>("")
  const [notes,   setNotes]   = React.useState<string>("")
  const [stage,   setStage]   = React.useState<ReceiptStage>(officeAvailable ? "office" : "faena")
  const [qtys,    setQtys]    = React.useState<Record<string, number>>({})
  const [rejs,    setRejs]    = React.useState<Record<string, number>>({})
  const [dmgs,    setDmgs]    = React.useState<Record<string, number>>({})
  const [maintenanceDates, setMaintenanceDates] = React.useState<Record<string, string>>({})
  const [expiryDates, setExpiryDates] = React.useState<Record<string, string>>({})

  // El mismo id en cada reintento: si la señal se cayó después de guardar, el servidor abre la recepción ya
  // registrada en vez de sumar el stock otra vez. Al guardar, la acción redirige a la ficha y el formulario se va.
  const submission = useClientSubmissionId()

  // OFF-5 (M2/M27, D51): lo tecleado sobrevive a una recarga o a una señal caída, en este equipo y por OC. NO se envía
  // solo. Sólo texto y números: ni el certificado (archivo) ni nada parecido a una firma viajan al borrador.
  const draftKey = `recepcion-${purchaseOrderId}`
  const draft = useLocalFormDraft({ formKey: draftKey, userId: userId ?? "" })
  const draftRef = React.useRef(draft)
  const draftValuesRef = React.useRef<Record<string, string | number> | null>(null)
  React.useEffect(() => { draftRef.current = draft })

  const [state, action] = useFormAction<FormActionState>(async (prev, formData) => {
    submission.stamp(formData)
    // El id de envío ya estampado se guarda con el borrador: si la señal cae justo después de guardar, el reintento tras
    // recargar lleva el mismo id y el servidor abre la recepción ya registrada en vez de repetirla.
    if (userId && draftValuesRef.current) draftRef.current.save(draftValuesRef.current, submission.peek())
    try {
      return await registerReceiptAction(prev, formData)
    } catch (error) {
      // El guardado exitoso responde con un `redirect()`: aquí no vuelve ningún estado. Es lo único que confirma el
      // envío, y el borrador ya no tiene nada que recuperar. Un fallo de verdad (red) se relanza y el borrador se conserva.
      try { unstable_rethrow(error) } catch (control) {
        draftRef.current.clear()
        throw control
      }
      throw error
    }
  }, { initialState: INITIAL_STATE })

  // OFF-5: el reinicio de cantidades compara el CONTENIDO de las líneas, no la identidad del arreglo. Una recarga de datos
  // del servidor (revalidación) entrega un arreglo nuevo con las mismas cifras y vaciaba lo tecleado —y con ello el
  // borrador—. Al restaurar un borrador se fija `prevStage` junto con `stage` en la misma tanda, para que este bloque no
  // pise lo restaurado en el render siguiente.
  const itemsSignature = JSON.stringify(items)
  const [prevItems, setPrevItems] = React.useState(itemsSignature)
  const [prevStage, setPrevStage] = React.useState(stage)
  if (itemsSignature !== prevItems || stage !== prevStage) {
    setPrevItems(itemsSignature)
    setPrevStage(stage)
    setQtys(Object.fromEntries(items.map((i) => [i.id, getRemaining(i, stage)])))
    setRejs({})
    setDmgs({})
  }

  // Qué hay teclado, distinto de lo que el formulario ofrece por defecto (cada línea parte con su saldo en «Recibido»).
  // Abrir la pantalla no es «tener cambios»: sin esto cada visita guardaría un borrador idéntico al formulario vacío.
  const edited =
    guideNo.trim() !== "" || notes.trim() !== ""
    || items.some((item) => (qtys[item.id] ?? getRemaining(item, stage)) !== getRemaining(item, stage))
    || Object.values(rejs).some((value) => value > 0) || Object.values(dmgs).some((value) => value > 0)
    || Object.values(maintenanceDates).some(Boolean) || Object.values(expiryDates).some(Boolean)

  const draftValues: Record<string, string | number> = { stage, guideNo, notes }
  for (const item of items) {
    draftValues[`q:${item.id}`] = qtys[item.id] ?? getRemaining(item, stage)
    draftValues[`r:${item.id}`] = rejs[item.id] ?? 0
    draftValues[`d:${item.id}`] = dmgs[item.id] ?? 0
    if (maintenanceDates[item.id]) draftValues[`m:${item.id}`] = maintenanceDates[item.id]!
    if (expiryDates[item.id]) draftValues[`e:${item.id}`] = expiryDates[item.id]!
  }
  const draftSnapshot = JSON.stringify(draftValues)
  React.useEffect(() => { draftValuesRef.current = userId && edited ? (JSON.parse(draftSnapshot) as Record<string, string | number>) : null })

  // Guarda al teclear. Declarado ANTES del efecto que lo arma: en el primer render (formulario sin tocar) no borra un
  // borrador que el hook aún está leyendo para restaurar.
  const draftArmed = React.useRef(false)
  React.useEffect(() => {
    if (!userId) return
    if (edited) draftRef.current.save(JSON.parse(draftSnapshot) as Record<string, string | number>, submission.peek())
    // Quien deshace todo lo tecleado no quiere recuperarlo después.
    else if (draftArmed.current) clearLocalFormDraft(draftKey)
  }, [userId, edited, draftSnapshot, draftKey, submission])
  React.useEffect(() => { draftArmed.current = true }, [])

  // Restaura una sola vez, cuando el hook leyó el borrador (tras hidratar, para que el HTML coincida).
  const restoredDraft = draft.restored
  const restoreOnce = React.useRef(false)
  React.useEffect(() => {
    if (!userId || !restoredDraft || restoreOnce.current) return
    restoreOnce.current = true
    const values = restoredDraft.values
    const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "")
    // Las cantidades son de la etapa en que se tecleó: si esa etapa ya no está disponible (la OC avanzó mientras tanto),
    // sólo se recuperan los textos.
    const savedStage = values.stage === "office" || values.stage === "faena" ? values.stage : null
    const stageUsable = savedStage === "office" ? officeAvailable : savedStage === "faena" ? faenaAvailable : false
    setGuideNo(text("guideNo"))
    setNotes(text("notes"))
    if (!stageUsable || !savedStage) return
    const numbers = (prefix: string) => Object.fromEntries(
      items.flatMap((item) => {
        const value = values[`${prefix}:${item.id}`]
        // Topadas al saldo de hoy: si otra persona recibió parte mientras tanto, no se ofrece lo que el servidor rechazaría.
        return typeof value === "number" && Number.isFinite(value)
          ? [[item.id, Math.min(Math.max(0, value), getRemaining(item, savedStage))] as const]
          : []
      }),
    )
    const dates = (prefix: string) => Object.fromEntries(
      items.flatMap((item) => (typeof values[`${prefix}:${item.id}`] === "string" ? [[item.id, values[`${prefix}:${item.id}`] as string] as const] : [])),
    )
    // Mismo lote que `setStage`: el reinicio en render compara `stage` con `prevStage` y pisaría lo restaurado.
    setPrevStage(savedStage)
    setStage(savedStage)
    setQtys(numbers("q"))
    setRejs(numbers("r"))
    setDmgs(numbers("d"))
    setMaintenanceDates(dates("m"))
    setExpiryDates(dates("e"))
    submission.adopt(restoredDraft.submissionId)
  }, [userId, restoredDraft, officeAvailable, faenaAvailable, items, getRemaining, submission])

  function discardDraft() {
    clearLocalFormDraft(draftKey)
    draftRef.current.rearm()
    setGuideNo("")
    setNotes("")
    setQtys(Object.fromEntries(items.map((item) => [item.id, getRemaining(item, stage)])))
    setRejs({})
    setDmgs({})
    setMaintenanceDates({})
    setExpiryDates({})
  }

  React.useEffect(() => {
    if (state.ok === false && state.message && state !== INITIAL_STATE) {
      toast.error(state.message)
    }
  }, [state])

  // Una línea con las tres cantidades en 0 no viaja (ver el `filter`): el servidor rechaza esa línea («Registra al menos una
  // cantidad») y con ella la recepción entera, así que registrar sólo una parte de la OC —o con una línea ya completa— era
  // imposible. Si ninguna trae cantidad, el servidor responde «Ingresa las cantidades recibidas».
  const itemsJson = JSON.stringify(
    items.map((i) => ({
      purchaseOrderItemId: i.id,
      // El mismo fallback que muestra el input (`qtys[id] ?? remaining`). Antes
      // enviaba `?? 0`: el campo mostraba la cantidad pendiente precargada pero,
      // si el usuario no lo tocaba, `qtys` seguía vacío y el payload iba en 0.
      // Con recibido/rechazado/dañado en 0 el schema rechaza la línea, así que
      // aceptar la cantidad sugerida —el camino feliz del formulario que más se
      // usa en faena— fallaba siempre con "Revisa los datos de recepción".
      // Lo que se ve y lo que se envía tienen que ser el mismo número
      // (auditoría UI/UX 2026-07-29, A-37).
      quantityReceived:    qtys[i.id]     ?? getRemaining(i, stage),
      quantityRejected:    rejs[i.id]     ?? 0,
      quantityDamaged:     dmgs[i.id]     ?? 0,
      maintenanceDate:     i.isEmergencyService && stage === "faena" ? (maintenanceDates[i.id] || null) : null,
      nextExpiryDate:      i.isEmergencyService && stage === "faena" ? (expiryDates[i.id] || null) : null,
      notes:               null,
    })).filter((line) => line.quantityReceived + line.quantityRejected + line.quantityDamaged > 0)
  )
  const progress = describeStageProgress(items, deliveryMode)
  const lines = describeLines(items)
  const lineLabel = (item: ReceiptOcItem) => lines.get(item.id)?.label ?? item.productName
  const linePosition = (item: ReceiptOcItem) => lines.get(item.id)?.position ?? null
  const submitLabel = stage === "office" ? "Registrar llegada a oficina" : "Registrar recepción en faena"
  const pendingLineCount = items.filter((item) => getRemaining(item, stage) > 0).length
  const receivingLineCount = items.filter(
    (item) => ((qtys[item.id] ?? getRemaining(item, stage)) + (rejs[item.id] ?? 0) + (dmgs[item.id] ?? 0)) > 0,
  ).length
  // Una línea está sobre-cargada si recibido+rechazado+dañado excede lo pendiente —
  // antes esto solo se detectaba en el servidor, después de enviar.
  const overBookedItemIds = items
    .filter((item) => {
      const total = (qtys[item.id] ?? getRemaining(item, stage)) + (rejs[item.id] ?? 0) + (dmgs[item.id] ?? 0)
      return total > getRemaining(item, stage)
    })
    .map((item) => item.id)
  const overBookedItemIdSet = new Set(overBookedItemIds)
  const hasOverBooked = overBookedItemIds.length > 0
  // F41: con todo en 0 no hay nada que registrar; antes el botón seguía habilitado y respondía «Revisa los datos».
  const nothingToRegister = receivingLineCount === 0
  const emergencyDatesMissing = stage === "faena" && items.some((item) =>
    item.isEmergencyService
      && (qtys[item.id] ?? getRemaining(item, stage)) > 0
      && (!maintenanceDates[item.id] || !expiryDates[item.id]),
  )

  return (
    <form action={action} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <input type="hidden" name="purchaseOrderId" value={purchaseOrderId} />
      <input type="hidden" name="itemsJson"        value={itemsJson} />
      <input type="hidden" name="stage"            value={stage} />

      {/* `min-w-0` no es cosmético: como grid item hereda `min-width:auto`, así que
          el `min-w-[440px]` de la tabla de ítems fijaba el mínimo de la columna en
          442px. El shell (`main`) tiene `overflow-x-hidden`, de modo que a 390px el
          exceso se recortaba **sin scroll** y la columna "Dañado" quedaba
          inalcanzable. Con el mínimo en 0 la columna cabe y el scroll horizontal
          vuelve a vivir dentro de la tabla (auditoría UI/UX 2026-07-29, A-02). */}
      <div className="min-w-0 space-y-6">
        {/* Header */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field
            label="Guía o factura"
            htmlFor="receiptDispatchGuideNo"
            /* El aviso vivía en la barra lateral, al otro extremo de la pantalla
               del campo que explica. */
            helper={guideNo.trim()
              ? "La guía queda asociada a esta recepción."
              : "Puedes registrar la recepción sin guía si la operación aún no la entrega."}
            error={state.fieldErrors?.dispatchGuideNo?.[0]}
          >
            <Input
              id="receiptDispatchGuideNo"
              name="dispatchGuideNo"
              value={guideNo}
              onChange={(e) => setGuideNo(e.target.value)}
              placeholder="Ej: GD-000123"
              error={!!state.fieldErrors?.dispatchGuideNo}
            />
          </Field>

        <Field label="Tipo de recepción" className="md:col-span-2" error={state.fieldErrors?.stage?.[0]}>
          <div className="grid gap-2 sm:grid-cols-2">
            {deliveryMode !== "directo_faena" && canOffice && (
              <button
                type="button"
                onClick={() => setStage("office")}
                disabled={!officeAvailable}
                aria-pressed={stage === "office"}
                className={`rounded-[var(--radius)] border px-3 py-2 text-left transition-colors disabled:opacity-50 ${stage === "office" ? "border-[var(--color-primary-line)] bg-[var(--color-primary-tint)]" : "border-[var(--color-border)] bg-[var(--color-surface-2)]"}`}
              >
                <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--color-text)]">
                  {stage === "office" && <CheckCircle size={14} weight="fill" className="shrink-0 text-[var(--color-primary)]" />}
                  <span className="min-w-0 flex-1">Recepción en oficina</span>
                  <span className={`shrink-0 text-xs font-normal tabular-nums ${progress.officeComplete ? "text-[var(--color-success)]" : "text-[var(--color-text-subtle)]"}`}>
                    {progress.office}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
                  {officeUnavailable
                    ? "No disponible: la bodega de la oficina no está configurada."
                    : <>Proveedor entrega en {officeName}. No suma stock ni cierra ítems.</>}
                </p>
              </button>
            )}
            {canFaena && (
              /* `disabled:opacity-50` dejaba el texto que explica **por qué** no se
                 puede avanzar en 2.08:1, medido (§5.6). La exención de WCAG 1.4.3
                 para controles inactivos no aplica a la instrucción que el usuario
                 necesita leer justamente cuando el control está bloqueado: se
                 atenúa con color, no con opacidad sobre todo el subárbol. */
              <button
                type="button"
                onClick={() => setStage("faena")}
                disabled={!faenaAvailable}
                aria-pressed={stage === "faena"}
                className={`rounded-[var(--radius)] border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed ${stage === "faena" ? "border-[var(--color-primary-line)] bg-[var(--color-primary-tint)]" : "border-[var(--color-border)] bg-[var(--color-surface-2)]"}`}
              >
                <p className={`flex items-center gap-1.5 text-sm font-medium ${faenaAvailable ? "text-[var(--color-text)]" : "text-[var(--color-text-muted)]"}`}>
                  {stage === "faena" && <CheckCircle size={14} weight="fill" className="shrink-0 text-[var(--color-primary)]" />}
                  <span className="min-w-0 flex-1">Recepción en faena</span>
                  <span className={`shrink-0 text-xs font-normal tabular-nums ${progress.faenaComplete ? "text-[var(--color-success)]" : "text-[var(--color-text-subtle)]"}`}>
                    {progress.faena}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  {faenaAvailable
                    ? deliveryMode === "directo_faena"
                      ? `Proveedor entrega directamente en ${orderWorksiteName}. ${faenaStockEffect(items)}`
                      : `Oficina distribuye a ${orderWorksiteName}. ${faenaStockEffect(items)}`
                    : deliveryMode === "directo_faena"
                      ? "No quedan ítems pendientes de recepción en faena."
                      : "Disponible una vez registrada la llegada a oficina."}
                </p>
              </button>
            )}
            {faenaGuideNotice && (
              <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
                <p className="text-sm font-medium text-[var(--color-text-muted)]">Recepción en faena</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{faenaGuideNotice.title}.</p>
                {faenaGuideNotice.action && (
                  <Link href={faenaGuideNotice.action.href} className="mt-1 inline-flex text-xs font-medium text-[var(--color-primary-ink)] hover:underline">
                    {faenaGuideNotice.action.label}
                  </Link>
                )}
              </div>
            )}
          </div>
        </Field>
        </div>

        {/* Items table */}
        <div className="flex flex-col gap-2">
          <h2 className="text-h2 text-[var(--color-text)]">
            Ítems de la OC {orderCode}
          </h2>

        <div className="hidden overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] divide-y divide-[var(--color-border)] md:block">
          {/* Header */}
          <div className="grid min-w-[440px] grid-cols-[minmax(0,1fr)_84px_84px_84px] gap-3 px-4 py-2 bg-[var(--color-surface-2)] text-xs font-medium text-[var(--color-text-muted)]">
            <span>Producto</span>
            <span className="text-right">Recibido</span>
            <span className="text-right">Rechazado</span>
            <span className="text-right">Dañado</span>
          </div>

          {items.map((item) => {
            const remaining = getRemaining(item, stage)
            const pending   = remaining > 0
            const overBooked = overBookedItemIdSet.has(item.id)
            // La unidad decide el paso de las flechas: con 0.01 fijo un casco
            // se recibía de a centésimos. `min` sigue en 0 porque 0 es válido
            // (una línea 100% rechazada va con Recibido en 0).
            const step = quantityStep(item.unitOfMeasure)

            return (
              <div key={item.id} className={`grid min-w-[440px] grid-cols-[minmax(0,1fr)_84px_84px_84px] gap-3 px-4 py-3 ${!pending ? "opacity-50" : ""}`}>
                <div>
                  <div className="flex items-center gap-2">
                    {item.productSku && (
                      <span className="font-mono text-2xs text-[var(--color-text-subtle)] bg-[var(--color-surface-2)] px-1.5 py-0.5 rounded">
                        {item.productSku}
                      </span>
                    )}
                    <span className="text-sm text-[var(--color-text)]">{item.productName}</span>
                  </div>
                  {linePosition(item) && (
                    <div className="text-xs font-medium text-[var(--color-text-muted)] mt-0.5">{linePosition(item)}</div>
                  )}
                  <div className="text-xs text-[var(--color-text-subtle)] mt-0.5">
                    Pedido: {formatQty(item.quantity, item.unitOfMeasure)}
                    {item.quantityOfficeReceived > 0 && ` · En oficina: ${formatQty(item.quantityOfficeReceived, item.unitOfMeasure)}`}
                    {item.quantityReceived > 0 && ` · Ya recibido: ${formatQty(item.quantityReceived, item.unitOfMeasure)}`}
                    {!pending && ` · ${settledNote(item, stage, deliveryMode)}`}
                    {item.isSparePart && ` · ${sparePartStockNote(stage)}`}
                  </div>
                  {overBooked && (
                    <p className="text-xs text-[var(--color-danger)] mt-0.5">
                      Recibido + rechazado + dañado supera lo pendiente ({formatQty(remaining, item.unitOfMeasure)}).
                    </p>
                  )}
                </div>

                <Input
                  type="number"
                  step={step}
                  min="0"
                  max={remaining}
                  value={qtys[item.id] ?? remaining}
                  onChange={(e) => setQtys((p) => ({ ...p, [item.id]: parseFloat(e.target.value) || 0 }))}
                  className="h-7 text-sm tabular-nums text-right"
                  disabled={!pending}
                  error={overBooked}
                  aria-label={`Cantidad a recibir de ${lineLabel(item)}`}
                />

                <Input
                  type="number"
                  step={step}
                  min="0"
                  max={remaining}
                  value={rejs[item.id] ?? 0}
                  onChange={(e) => setRejs((p) => ({ ...p, [item.id]: parseFloat(e.target.value) || 0 }))}
                  className="h-7 text-sm tabular-nums text-right"
                  disabled={!pending}
                  error={overBooked}
                  aria-label={`Cantidad rechazada de ${lineLabel(item)}`}
                />

                <Input
                  type="number"
                  step={step}
                  min="0"
                  max={remaining}
                  value={dmgs[item.id] ?? 0}
                  onChange={(e) => setDmgs((p) => ({ ...p, [item.id]: parseFloat(e.target.value) || 0 }))}
                  className="h-7 text-sm tabular-nums text-right"
                  disabled={!pending}
                  error={overBooked}
                  aria-label={`Cantidad dañada de ${lineLabel(item)}`}
                />
              </div>
            )
          })}
        </div>
        <div className="grid gap-3 md:hidden">
          {items.map((item) => {
            const remaining = getRemaining(item, stage)
            const pending = remaining > 0
            const overBooked = overBookedItemIdSet.has(item.id)
            const step = quantityStep(item.unitOfMeasure)
            // Sin coma en el teclado del celular cuando la cantidad es entera.
            const inputMode = step === 1 ? "numeric" : "decimal"
            return (
              <fieldset key={item.id} disabled={!pending} className={`rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 ${!pending ? "opacity-60" : ""}`}>
                <legend className="sr-only">Recepción de {lineLabel(item)}</legend>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text)]">{item.productName}</p>
                    {linePosition(item) && (
                      <p className="mt-0.5 text-xs font-medium text-[var(--color-text-muted)]">{linePosition(item)}</p>
                    )}
                    <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
                      Pedido: {formatQty(item.quantity, item.unitOfMeasure)} · pendiente: {formatQty(remaining, item.unitOfMeasure)}
                      {item.isSparePart && ` · ${sparePartStockNote(stage)}`}
                    </p>
                  </div>
                  {item.productSku && <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-2xs text-[var(--color-text-subtle)]">{item.productSku}</span>}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <Field label="Recibido">
                    <Input type="number" inputMode={inputMode} step={step} min="0" max={remaining} value={qtys[item.id] ?? remaining} onChange={(event) => setQtys((current) => ({ ...current, [item.id]: parseFloat(event.target.value) || 0 }))} error={overBooked} aria-label={`Cantidad recibida de ${lineLabel(item)}`} />
                  </Field>
                  <Field label="Rechazado">
                    <Input type="number" inputMode={inputMode} step={step} min="0" max={remaining} value={rejs[item.id] ?? 0} onChange={(event) => setRejs((current) => ({ ...current, [item.id]: parseFloat(event.target.value) || 0 }))} error={overBooked} aria-label={`Cantidad rechazada de ${lineLabel(item)}`} />
                  </Field>
                  <Field label="Dañado">
                    <Input type="number" inputMode={inputMode} step={step} min="0" max={remaining} value={dmgs[item.id] ?? 0} onChange={(event) => setDmgs((current) => ({ ...current, [item.id]: parseFloat(event.target.value) || 0 }))} error={overBooked} aria-label={`Cantidad dañada de ${lineLabel(item)}`} />
                  </Field>
                </div>
                {overBooked && <p className="mt-2 text-xs text-[var(--color-danger)]">La suma supera el saldo pendiente de {formatQty(remaining, item.unitOfMeasure)}.</p>}
                {!pending && <p className="mt-2 text-xs text-[var(--color-text-subtle)]">{settledNote(item, stage, deliveryMode)}.</p>}
              </fieldset>
            )
          })}
        </div>
        <p className="text-xs text-[var(--color-text-subtle)]">
          Registra en <strong>Rechazado</strong> o <strong>Dañado</strong> {REJECTION_HINT}. Una línea 100% rechazada va con Recibido en 0.
        </p>
        </div>

        {stage === "faena" && items.some((item) => item.isEmergencyService && getRemaining(item, stage) > 0) && (
          <section aria-labelledby="emergency-service-receipt-title" className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <h2 id="emergency-service-receipt-title" className="text-base font-semibold text-[var(--color-text)]">Datos de mantención de extintores</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              La recepción final conforme reactiva el activo. El certificado es opcional y queda como evidencia del caso.
            </p>
            <div className="mt-4 space-y-4">
              {items.filter((item) => item.isEmergencyService && getRemaining(item, stage) > 0).map((item) => (
                <fieldset key={item.id} className="grid gap-3 rounded-[var(--radius)] border border-[var(--color-border)] p-3 md:grid-cols-3">
                  <legend className="px-1 text-sm font-medium text-[var(--color-text)]">
                    {item.emergencyResourceLabel ?? lineLabel(item)}
                  </legend>
                  <Field label="Fecha de mantención" required>
                    <DatePicker
                      value={maintenanceDates[item.id] ?? ""}
                      onChange={(value) => setMaintenanceDates((current) => ({ ...current, [item.id]: value }))}
                      ariaLabel={`Fecha de mantención de ${item.emergencyResourceLabel ?? lineLabel(item)}`}
                    />
                  </Field>
                  <Field label="Próximo vencimiento" required>
                    <DatePicker
                      value={expiryDates[item.id] ?? ""}
                      onChange={(value) => setExpiryDates((current) => ({ ...current, [item.id]: value }))}
                      min={maintenanceDates[item.id] || undefined}
                      ariaLabel={`Próximo vencimiento de ${item.emergencyResourceLabel ?? lineLabel(item)}`}
                    />
                  </Field>
                  <Field label="Certificado" hint="Opcional. PDF o imagen.">
                    <Input
                      type="file"
                      name={`certificate-${item.id}`}
                      accept="application/pdf,image/png,image/jpeg"
                      aria-label={`Certificado de ${item.emergencyResourceLabel ?? lineLabel(item)}`}
                    />
                  </Field>
                </fieldset>
              ))}
            </div>
          </section>
        )}

        {/* Notes */}
        <Field label="Observaciones de recepción" htmlFor="receiptNotes" error={state.fieldErrors?.notes?.[0]}>
          <Textarea
            id="receiptNotes"
            name="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Estado del embalaje, condiciones de entrega..."
            error={!!state.fieldErrors?.notes}
          />
        </Field>

        {/* Error */}
        {state.ok === false && state.message && state !== INITIAL_STATE && (
          <p role="alert" className="text-sm text-[var(--color-danger)] flex items-center gap-1.5">
            <Warning size={14} /> {state.message}
            {state.offline && " Si alcanzó a guardarse, volver a registrarla desde aquí no la duplica: se abre la recepción ya registrada."}
          </p>
        )}

        {/* Submit */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[var(--color-border)]">
          <div className="mr-auto flex min-w-0 flex-col gap-1">
            {nothingToRegister && (
              <p className="text-xs text-[var(--color-text-muted)]">Ingresa al menos una cantidad (recibida, rechazada o dañada) para registrar.</p>
            )}
            {/* D51: «guardado en este equipo» no es «enviado». */}
            {userId && (draft.status === "saved" || draft.status === "unavailable") && (
              <div className="flex flex-wrap items-center gap-2">
                <LocalDraftNotice status={draft.status} savedAt={draft.savedAt} />
                {draft.status === "saved" && (
                  <Button type="button" variant="ghost" size="sm" onClick={discardDraft}>Descartar borrador</Button>
                )}
              </div>
            )}
          </div>
          <Link
            href="/recepcion"
            className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
          >
            Cancelar
          </Link>
          {/* El rótulo sigue a la etapa: en oficina nada "se recibe" —la propia
              tarjeta dice que no suma stock ni cierra ítems—, sólo se registra
              que llegó. Mismo vocabulario que el CTA de la cola de pendientes. */}
          <SubmitButton
            label={submitLabel}
            loadingLabel="Guardando..."
            variant="primary"
            disabled={hasOverBooked || emergencyDatesMissing || nothingToRegister}
          />
        </div>
      </div>

      <aside className="h-fit rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)] xl:sticky xl:top-6">
        {/* Sólo lo que no está en ningún otro control de la pantalla: la orden
            está en el título y la etapa en el selector (A5). */}
        <p className="text-eyebrow">Resumen recepción</p>
        <div className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--color-text-muted)]">Líneas pendientes</span>
            <span className="tabular-nums text-[var(--color-text)]">{pendingLineCount}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--color-text-muted)]">Con cantidad</span>
            <span className="tabular-nums text-[var(--color-text)]">{receivingLineCount}</span>
          </div>
          {hasOverBooked && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[var(--color-danger)]">Líneas con error</span>
              <span className="tabular-nums text-[var(--color-danger)]">{overBookedItemIds.length}</span>
            </div>
          )}
        </div>
      </aside>
    </form>
  )
}
