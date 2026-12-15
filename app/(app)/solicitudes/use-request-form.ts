import { useEffect, useRef, useState, useCallback, useMemo, startTransition, useTransition } from "react"
import { useRouter, unstable_rethrow } from "next/navigation"
import { toast } from "@/lib/toast"
import { DELETABLE_REQUEST_STATUSES } from "@/lib/services/requests-delete.constants"
import { isRequestCancellable } from "@/lib/services/requests-cancel.constants"
import { INITIAL_STATE } from "@/lib/form-state"
import { useActionWatchers } from "@/lib/hooks/use-action-watchers"
import { useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { useLocalFormDraft } from "@/lib/hooks/use-local-form-draft"
import { clearLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { keptValues } from "@/lib/validation/action-values"
import { URGENCY_OPTS } from "./request-form.constants"
import type { ActionState } from "@/lib/validation/operations"
import type { ItemRow, ProductOption, SparePartOption, WorksiteOption, SupplierOption, WorkerOption, EditRequest, PrefillItem, VehicleOption } from "./request-form.types"
import { nanoid } from "@/lib/id"
import { QUOTATION_TYPES, visibleRequestTypeOptions } from "@/lib/request-types"
import type { RequestType } from "@/lib/request-types"
import { saveDraft, submitRequest, cancelRequest, deleteRequestAction, getStockGlanceAction } from "./actions"
import {
  applyPrefillAttributeValues, blankItemForType, buildAttrsFromProduct, buildRequestSummaryIssues,
  equipmentFromAttributes, evaluateRequestQuotations, parseAttributeOptions, parseEstimatedPrice,
  firstInvalidHeaderFieldId, quotationRuleHint, requestStatusLabel, suggestedRequiredDate,
} from "./request-form.helpers"
import { groupProductVariants } from "@/lib/products/variant-grouping"
import { normalizeSizeLabel, suggestedWorkerSize } from "@/lib/products/product-size"
import { closestVariant } from "./variant-selector.helpers"
import { prefillPriceForPart } from "./spare-part-options"
import { buildRequestDraftValues, readRequestDraft, requestDraftKey } from "./request-local-draft"

const AUTOSAVE_INTERVAL_MS = 60_000

/**
 * M12: guardar el borrador no es idempotente cuando crea la solicitud (sin
 * `id`, cada envío abre una nueva) ni cuando lleva cotizaciones (cada envío las
 * vuelve a adjuntar). Si la red cayó con el envío en vuelo, el borrador pudo
 * quedar guardado: lo mismo que avisan Recepción y Entrega antes de reenviar.
 */
const DRAFT_MAY_HAVE_SAVED = "El borrador pudo haberse guardado: revisa tus solicitudes antes de volver a guardarlo, o quedará repetido."

type EppStockWarningItem = {
  productId: string
  productName: string
  requestedQuantity: number
  availableQuantity: number
  locationName: string
  coverage: "total" | "partial"
}

type EppStockWarning = {
  kind: "epp-stock-warning"
  confirmationToken: string
  worksiteName: string
  items: EppStockWarningItem[]
}

/**
 * ActionState.data crosses the server/client boundary as untrusted data. Keep
 * this guard here instead of letting a malformed response control the dialog or
 * carry a confirmation token into a later request.
 */
function isEppStockWarning(value: ActionState["data"]): value is EppStockWarning {
  if (!value
    || value.kind !== "epp-stock-warning"
    || typeof value.confirmationToken !== "string"
    || value.confirmationToken.length === 0
    || typeof value.worksiteName !== "string"
    || !Array.isArray(value.items)
    || value.items.length === 0) return false

  return value.items.every((item) => {
    if (!item || typeof item !== "object") return false
    const line = item as Partial<EppStockWarningItem>
    return typeof line.productId === "string"
      && typeof line.productName === "string"
      && typeof line.locationName === "string"
      && typeof line.requestedQuantity === "number"
      && Number.isFinite(line.requestedQuantity)
      && typeof line.availableQuantity === "number"
      && Number.isFinite(line.availableQuantity)
      && line.requestedQuantity > 0
      && line.availableQuantity >= 0
      && (line.coverage === "total" || line.coverage === "partial")
  })
}

/**
 * Talla habitual del trabajador para un atributo. El mapa atributo → campo del
 * padrón vive en `lib/products/product-size`: la copia local exigía el nombre
 * exacto («Talla calzado» y no «talla calzado») y no cruzaba `T42` con `42`.
 */
function suggestSize(attributeName: string, worker: WorkerOption | undefined): string | null {
  return suggestedWorkerSize(attributeName, worker)
}

interface AutosaveSnapshot {
  savedId: string | undefined; itemsJson: string; worksiteId: string
  requestType: string; urgency: string; deliveryMode: string; requiredDate: string; notes: string; canSave: boolean
}

function useDraftPersistence({
  enabled, isDraft, dirty, hasRealContent,
  savedId, setSavedId, setDirty, setLastSavedAt,
  itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes,
  items, setItems,
  draftState, draftAction, draftPending,
}: {
  enabled: boolean; isDraft: boolean; dirty: boolean; hasRealContent: boolean
  savedId: string | undefined; setSavedId: React.Dispatch<React.SetStateAction<string | undefined>>
  setDirty: React.Dispatch<React.SetStateAction<boolean>>
  setLastSavedAt: React.Dispatch<React.SetStateAction<Date | null>>
  itemsJson: string; worksiteId: string; requestType: string; urgency: string; deliveryMode: string; requiredDate: string; notes: string
  items: ItemRow[]; setItems: React.Dispatch<React.SetStateAction<ItemRow[]>>
  draftState: FormActionState & { requestId?: string }; draftAction: (fd: FormData) => void; draftPending: boolean
}): { buildDraftFormData: (overrides?: { id?: string }) => FormData } {
  const autoSaveRef = useRef(false)
  // Tras un envío que pudo haber llegado (M12), el autoguardado espera a que la
  // persona revise y guarde a mano: reintentarlo solo duplicaba en silencio.
  const autosaveHeldRef = useRef(false)
  const handledDraftRef = useRef<typeof draftState | null>(null)

  // ── DraftState watcher (success/error toasts + state reset) ──
  useEffect(() => {
    // Un resultado se procesa una sola vez. El formulario sigue montado tras
    // guardar, así que cambiar el tipo después volvía a correr este efecto con
    // el mismo `draftState`: repetía el toast y vaciaba las cotizaciones
    // adjuntadas desde entonces.
    if (handledDraftRef.current === draftState) return
    handledDraftRef.current = draftState
    if (draftState.ok) {
      autosaveHeldRef.current = false
      setDirty(false)
      setLastSavedAt(new Date())
      if (draftState.requestId) setSavedId(draftState.requestId)
      // Archivos que el servidor rechazó: se conservan en el formulario para
      // que el usuario pueda corregirlos, y el aviso va como error persistente
      // aunque el borrador se haya guardado. El autosave silencia el toast de
      // éxito, pero nunca este: perder cotizaciones en silencio era el peor caso.
      const wasAutoSave = autoSaveRef.current
      autoSaveRef.current = false
      const failedFiles = (draftState.data?.failedFiles as string[] | undefined) ?? []
      if (failedFiles.length > 0) toast.error(draftState.message ?? "Algunas cotizaciones no se subieron")
      else if (!wasAutoSave) toast.success(draftState.message ?? "Borrador guardado")
      if (QUOTATION_TYPES.has(requestType)) {
        const failed = new Set(failedFiles)
        setItems((prev: ItemRow[]) => prev.map((item) => {
          if (item.cotizaciones.length === 0) return item
          const kept = item.cotizaciones.filter((c) => failed.has(c.fileName))
          return kept.length === item.cotizaciones.length ? item : { ...item, cotizaciones: kept }
        }))
      }
    } else if (draftState.message && !draftState.ok && draftState.message !== "Sin permisos para crear solicitudes") {
      const wasAutoSave = autoSaveRef.current
      autoSaveRef.current = false
      const mayHaveSaved = draftState.offline === true
        && (!savedId || items.some((item) => (item.cotizaciones?.length ?? 0) > 0))
      if (mayHaveSaved) {
        // También si fue el autoguardado: la persona tiene que saber que se
        // detuvo y por qué, o lo volvería a disparar sin revisar.
        autosaveHeldRef.current = true
        toast.error(`${draftState.message} ${DRAFT_MAY_HAVE_SAVED}`)
      } else if (!wasAutoSave) {
        toast.error(draftState.message)
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setState functions are referentially stable
  }, [draftState, requestType])

  // ── Ref sync — keeps refs in sync with latest state ──
  const itemsDataRef = useRef(items)
  useEffect(() => { itemsDataRef.current = items })

  // ── buildDraftFormData (stable with explicit deps) ──
  const buildDraftFormData = useCallback((overrides?: { id?: string }) => {
    const fd = new FormData()
    const id = overrides?.id ?? savedId
    if (id) fd.set("id", id)
    fd.set("itemsJson", itemsJson)
    fd.set("worksiteId", worksiteId); fd.set("requestType", requestType)
    fd.set("urgency", urgency); fd.set("deliveryMode", deliveryMode); fd.set("requiredDate", requiredDate); fd.set("notes", notes)
    if (QUOTATION_TYPES.has(requestType)) {
      for (const item of itemsDataRef.current) {
        for (const cot of item.cotizaciones ?? []) {
          // Clave por el id propio de la cotización (no por _key del ítem):
          // el backend adjunta cotizaciones a la SOLICITUD, no al ítem, así
          // que lo único que hace falta es un id único por archivo para
          // llevar su metadata (proveedor, monto) junto a él (LOG-9/UX-3).
          fd.append(`cotizacion_${cot._id}`, cot.file)
          fd.set(`cotizacion_meta_${cot._id}`, JSON.stringify({
            totalAmount: cot.totalAmount, supplierId: cot.supplierId, supplierNameFree: cot.supplierNameFree,
          }))
        }
      }
    }
    return fd
  }, [savedId, itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes])

  // ── Dirty tracking — compare snapshot with previous to detect changes ──
  const prevSnapshotRef = useRef<string | null>(null)
  useEffect(() => {
    const snapshot = JSON.stringify([itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes])
    if (prevSnapshotRef.current === null) { prevSnapshotRef.current = snapshot; return }
    if (prevSnapshotRef.current !== snapshot) { prevSnapshotRef.current = snapshot; setDirty(true) }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setDirty is a stable setState function
  }, [itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes])

  // ── Ref for stable timer callback (avoids resetting autosave timer) ──
  const buildDraftRef = useRef(buildDraftFormData)
  useEffect(() => { buildDraftRef.current = buildDraftFormData })

  // ── Snapshot ref for autosave — captures latest form values ──
  const snapshotRef = useRef<AutosaveSnapshot>({ savedId, itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes, canSave: false })
  useEffect(() => { snapshotRef.current = { savedId, itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes, canSave: Boolean(worksiteId && requiredDate && hasRealContent) } })

  // ── Autosave timer (60s) ──
  // Sólo para los tipos con cotización, que sí tienen borrador: EPP/otro se
  // crean y envían en un acto, así que no hay nada que autoguardar.
  useEffect(() => {
    if (!enabled || !isDraft || !dirty || draftPending) return
    const timer = window.setTimeout(() => {
      const snap = snapshotRef.current
      if (!snap.canSave || autosaveHeldRef.current) return
      autoSaveRef.current = true
      startTransition(() => draftAction(buildDraftRef.current()))
    }, AUTOSAVE_INTERVAL_MS)
    return () => window.clearTimeout(timer)
  }, [enabled, isDraft, dirty, draftPending, draftAction])

  return { buildDraftFormData }
}

/** El equipo y la OT son de una faena: al dejarla, el vínculo ya no tiene sentido. */
function withoutFleetLink(item: ItemRow): ItemRow {
  return item.vehicleId || item.workOrderId
    ? { ...item, vehicleId: "", vehicleLabel: "", workOrderId: "", workOrderFolio: "", partsNoteItemId: "" }
    : item
}

const NO_SPARE_PARTS: SparePartOption[] = []

export function useRequestForm({
  worksites, products, workers, editRequest,
  userPermissions = [], initialRequestType, prefillItems, initialWorksiteId,
  vehicles = [], initialUrgency, quotationThresholdClp, servicesQuotationThresholdClp, quotationMinCount, attachedQuotationTotals,
  spareParts = NO_SPARE_PARTS, userId = null,
}: {
  worksites: WorksiteOption[]; products: ProductOption[]; suppliers: SupplierOption[]; workers?: WorkerOption[]
  /**
   * Repuestos que el formulario ya conoce al abrir (los que la solicitud o la
   * copia referencian). El resto llega del buscador, que pregunta al servidor;
   * al elegir uno, `selectSparePart` lo suma a `spareParts`.
   */
  spareParts?: SparePartOption[]
  editRequest?: EditRequest; maxFileSizeMb: number; userRoles?: string[]; userPermissions?: string[]
  initialRequestType?: RequestType; prefillItems?: PrefillItem[]
  /** Faena sugerida por el enlace de entrada (ya validada contra el alcance en
   *  el servidor). Sin esto, "Reponer" desde Bodega abría la solicitud en la
   *  primera faena de la lista, que casi nunca es la que tiene el quiebre. */
  initialWorksiteId?: string
  /** Equipos de flota ofrecidos en «Equipo de flota» (repuestos y servicios). */
  vehicles?: VehicleOption[]
  /** Urgencia con la que se abre el creador (p. ej. «alta» al pedir repuestos desde una OT). */
  initialUrgency?: string
  /** Umbral de cotizaciones de repuestos (Parámetros operativos); `null`/ausente = regla legada. */
  quotationThresholdClp?: number | null
  /**
   * Umbral de cotizaciones de servicios (`/admin/parametros/compras`). `0`/ausente
   * = el monto nunca exime, que es la conducta histórica de servicios.
   */
  servicesQuotationThresholdClp?: number | null
  /** Cotizaciones exigidas para enviar sin justificación (`purchasing.quotation.min_count`). */
  quotationMinCount?: number
  /** Totales de las cotizaciones ya guardadas en el borrador (ficha de la solicitud). */
  attachedQuotationTotals?: number[]
  /**
   * Dueño del borrador local de la solicitud nueva (OFF-3). Sin él no se guarda nada en el equipo; la ficha de una
   * solicitud ya guardada tampoco lo usa: ahí manda el borrador del servidor.
   */
  userId?: string | null
}) {
  const router = useRouter()
  const isEdit = !!editRequest
  const isDraft = !isEdit || editRequest.status === "draft"
  const requestTypeOpts = visibleRequestTypeOptions(userPermissions)
  const allowedInitialRequestType = initialRequestType && requestTypeOpts.some((option) => option.value === initialRequestType)
    ? initialRequestType
    : undefined
  const canDeleteRequest = isEdit
    && (editRequest.canDelete ?? (
      (DELETABLE_REQUEST_STATUSES as readonly string[]).includes(editRequest.status)
      && (userPermissions.includes("requests:delete") || userPermissions.includes("requests:view_own"))
    ))
  const canCancelRequest = isEdit
    && isRequestCancellable(editRequest.status)
    && (editRequest.canCancel ?? (userPermissions.includes("requests:create") || userPermissions.includes("requests:view_all")))
  // F98: en la ficha de una solicitud ya enviada, «Eliminar» y «Cancelar solicitud» juntos no se distinguían. Quien no administra
  // (`requests:delete`) ve sólo «Cancelar», que conserva la solicitud y su historial; «Eliminar» sólo queda como única salida cuando
  // no se puede cancelar (una solicitud en compras con la OC aún en borrador, caso SOL-0073). El administrador ve las dos, y la que
  // borra se rotula como tal (`deleteBesideCancel`).
  const canDeleteAnyRequest = userPermissions.includes("requests:delete")
  const showDeleteAction = canDeleteRequest && (!canCancelRequest || canDeleteAnyRequest)
  const deleteBesideCancel = showDeleteAction && canCancelRequest

  const [draftState, draftAction, draftPending] = useFormAction<FormActionState & { requestId?: string }>(saveDraft, { initialState: INITIAL_STATE })
  // OFF-3: el envío que sale bien responde con un `redirect()`, que es lo único que confirma que la solicitud existe: ahí el
  // borrador local ya no tiene nada que recuperar. Un fallo de red se relanza tal cual y el borrador se conserva.
  const localDraftClearRef = useRef<() => void>(() => {})
  const submitAndForgetLocalDraft = useCallback(async (prev: ActionState, formData: FormData): Promise<ActionState> => {
    try {
      return await submitRequest(prev, formData)
    } catch (error) {
      try { unstable_rethrow(error) } catch (control) {
        localDraftClearRef.current()
        throw control
      }
      throw error
    }
  }, [])
  const [submitState, submitAction] = useFormAction<ActionState>(submitAndForgetLocalDraft, { initialState: INITIAL_STATE })
  // A7: cancelar sale bien con un `redirect()` al listado, así que el resultado nunca vuelve y no había dónde avisar: la persona
  // aterrizaba en la lista sin saber si quedó cancelada. Ese redirect es la confirmación; el aviso sale aquí, desde la acción de
  // cliente, que sobrevive a la navegación (un efecto de esta pantalla se desmonta con ella).
  const requestCode = editRequest?.code
  const cancelAndConfirm = useCallback(async (prev: ActionState, formData: FormData): Promise<ActionState> => {
    try {
      return await cancelRequest(prev, formData)
    } catch (error) {
      try { unstable_rethrow(error) } catch (control) {
        toast.success(requestCode ? `Solicitud ${requestCode} cancelada` : "Solicitud cancelada")
        throw control
      }
      throw error
    }
  }, [requestCode])
  const [cancelState, cancelAction] = useFormAction<ActionState>(cancelAndConfirm, {
    initialState: INITIAL_STATE,
    keep: ["reason"],
  })
  const [deleteState, deleteAction] = useFormAction<ActionState>(deleteRequestAction, { initialState: INITIAL_STATE })
  const cancelKept = keptValues(cancelState)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [isDeleting, startDeleteTransition] = useTransition()
  const [isSaving, startSaveTransition] = useTransition()
  const [isSubmitting, startSubmitTransition] = useTransition()
  // Se vuelve `true` al intentar enviar con problemas: desde ahí se marcan los campos y se lista todo lo que falta.
  const [issuesShown, setIssuesShown] = useState(false)
  const [revealTick, setRevealTick] = useState(0)
  // La misma clave acompaña el primer preflight y la decisión posterior. Así el
  // servidor puede hacer idempotente un doble clic o un reintento de red.
  const [submissionKey, setSubmissionKey] = useState(() => nanoid())
  const [stockWarning, setStockWarning] = useState<EppStockWarning | null>(null)
  const submittedSnapshotRef = useRef<string | null>(null)
  const invalidateStockWarning = useCallback(() => {
    // También invalida una respuesta que siga en vuelo: si llega después de
    // editar el formulario, no puede abrir un diálogo para el payload anterior.
    submittedSnapshotRef.current = null
    setStockWarning(null)
  }, [])

  const [savedId, setSavedId] = useState(editRequest?.id)
  const [worksiteId, setWorksiteIdState] = useState(editRequest?.worksiteId ?? initialWorksiteId ?? (worksites[0]?.id ?? ""))
  const [requestType, setRequestTypeState] = useState(editRequest?.requestType ?? allowedInitialRequestType ?? requestTypeOpts[0]?.value ?? "epp")
  const [urgency, setUrgencyState] = useState(editRequest?.urgency ?? initialUrgency ?? "normal")
  // Repuestos y servicios llegan a la faena sin pasar por la oficina: ése es el
  // despacho por defecto de los tipos con cotización. El resto (EPP, otros) sigue
  // pasando por la oficina. La persona puede cambiarlo; ver `deliveryModeEditedRef`.
  const [deliveryMode, setDeliveryModeState] = useState<string>(
    editRequest?.deliveryMode ?? (QUOTATION_TYPES.has(requestType) ? "directo_faena" : "via_oficina"),
  )
  const deliveryModeEditedRef = useRef(false)
  // La fecha parte sugerida (hoy + plazo de la urgencia, en días hábiles) y sigue
  // a la urgencia mientras la persona no la haya elegido. Un borrador ya guardado
  // conserva la suya, también si venía vacía: la sugerencia es sólo para solicitudes
  // nuevas, o se persistiría en silencio una fecha que nadie eligió.
  const [requiredDate, setRequiredDateState] = useState(() => (editRequest ? (editRequest.requiredDate ?? "") : suggestedRequiredDate(urgency)))
  const [requiredDateTouched, setRequiredDateTouched] = useState(false)
  const [notes, setNotesState] = useState(editRequest?.notes ?? "")
  const setRequestType = useCallback((value: string) => { invalidateStockWarning(); setRequestTypeState(value) }, [invalidateStockWarning])
  const setUrgency = useCallback((value: string) => {
    invalidateStockWarning()
    setUrgencyState(value)
    if (!isEdit && !requiredDateTouched) setRequiredDateState(suggestedRequiredDate(value))
  }, [invalidateStockWarning, isEdit, requiredDateTouched])
  const setDeliveryMode = useCallback((value: string) => {
    invalidateStockWarning()
    deliveryModeEditedRef.current = true
    setDeliveryModeState(value)
  }, [invalidateStockWarning])
  const setRequiredDate = useCallback((value: string) => {
    invalidateStockWarning()
    setRequiredDateTouched(true)
    setRequiredDateState(value)
  }, [invalidateStockWarning])
  const setNotes = useCallback((value: string) => { invalidateStockWarning(); setNotesState(value) }, [invalidateStockWarning])

  // Repuestos conocidos: los iniciales más los que se van eligiendo del buscador.
  // La ficha del ítem y el precio/proveedor precargados salen de aquí.
  const [knownSpareParts, setKnownSpareParts] = useState<SparePartOption[]>(spareParts)

  const [items, setItems] = useState<ItemRow[]>(() => {
    if (editRequest && editRequest.items.length > 0) {
      const isQuotation = QUOTATION_TYPES.has(editRequest.requestType)
      return editRequest.items.map((item) => {
        const prod = item.productId ? products.find((p) => p.id === item.productId) : null
        const part = item.productId ? spareParts.find((p) => p.id === item.productId) : undefined
        return {
          _key: item.id ?? `edit-${item.productId ?? item.productNameFree ?? "item"}`,
          id: item.id, updatedAt: item.updatedAt, productId: item.productId, productNameFree: item.productNameFree ?? "",
          quantity: String(item.quantity), unitOfMeasure: item.unitOfMeasure,
          urgency: item.urgency, suggestedSupplierId: item.suggestedSupplierId ?? "",
          supplierHint: item.supplierHint ?? "", notes: item.notes ?? "", status: item.status,
          isEpp: prod?.isEpp ?? false, productName: prod?.name ?? part?.name ?? item.productNameFree ?? "",
          // Sin esto la ficha de una solicitud ya enviada mostraba el selector de
          // colaborador vacío aunque el ítem sí tuviera uno asignado.
          variantQuantities: {}, workerId: item.workerId ?? "", workerName: item.workerName ?? "",
          equipmentCode: item.equipmentCode ?? "", equipmentLabel: item.equipmentLabel ?? "",
          emergencyResourceId: item.emergencyResourceId ?? "", emergencyResourceLabel: item.emergencyResourceLabel ?? "",
          vehicleId: item.vehicleId ?? "",
          vehicleLabel: item.vehicleLabel ?? vehicles.find((vehicle) => vehicle.id === item.vehicleId)?.label ?? "",
          workOrderId: item.workOrderId ?? "", workOrderFolio: item.workOrderFolio ?? "",
          partsNoteItemId: item.partsNoteItemId ?? "",
          estimatedUnitPrice: item.estimatedUnitPrice == null ? "" : String(item.estimatedUnitPrice),
          showAttrs: !isQuotation && item.attributes.length > 0, cotizaciones: [],
          ...equipmentFromAttributes(editRequest.requestType, item.attributes),
          attributes: isQuotation ? [] : item.attributes.map((a) => {
            const prodAttr = prod?.attributes.find((pa) => pa.id === a.attributeId)
            return {
              attributeId: a.attributeId, attributeName: a.attributeName, value: a.value,
              isRequired: prodAttr?.isRequired ?? false, type: prodAttr?.type ?? "text",
              drivesQuantity: prodAttr?.drivesQuantity ?? false,
              options: parseAttributeOptions(prodAttr?.options),
            }
          }),
        }
      })
    }
    if (prefillItems && prefillItems.length > 0) {
      return prefillItems.map((prefill, index) => {
        const prod = prefill.productId ? products.find((p) => p.id === prefill.productId) : null
        const part = prefill.productId ? spareParts.find((p) => p.id === prefill.productId) : undefined
        const attrs = applyPrefillAttributeValues(prod ? buildAttrsFromProduct(prod) : [], prefill.attributes)
        return {
          // Esta llave llega a los id/htmlFor de los controles. Debe ser idéntica
          // durante SSR e hidratación; los UUID quedan reservados para ítems que
          // el usuario agrega después de montar el formulario.
          ...blankItemForType(`prefill-${index}`, requestType),
          productId:           prefill.productId,
          productNameFree:     prefill.productNameFree,
          productName:         prod?.name ?? part?.name ?? prefill.productNameFree,
          quantity:            String(prefill.quantity),
          unitOfMeasure:       prefill.unitOfMeasure,
          urgency:             prefill.urgency,
          notes:               prefill.notes,
          workerId:            prefill.workerId ?? "",
          workerName:          prefill.workerName ?? "",
          equipmentCode:       prefill.equipmentCode ?? "",
          equipmentLabel:      prefill.equipmentLabel ?? "",
          emergencyResourceId: prefill.emergencyResourceId ?? "",
          emergencyResourceLabel: prefill.emergencyResourceLabel ?? "",
          suggestedSupplierId: prefill.suggestedSupplierId ?? "",
          supplierHint:        prefill.supplierHint ?? "",
          vehicleId:           prefill.vehicleId ?? "",
          vehicleLabel:        prefill.vehicleLabel ?? vehicles.find((vehicle) => vehicle.id === prefill.vehicleId)?.label ?? "",
          workOrderId:         prefill.workOrderId ?? "",
          workOrderFolio:      prefill.workOrderFolio ?? "",
          partsNoteItemId:     prefill.partsNoteItemId ?? "",
          estimatedUnitPrice:  prefill.estimatedUnitPrice == null ? "" : String(prefill.estimatedUnitPrice),
          isEpp:               prod?.isEpp ?? false,
          attributes:          attrs,
          showAttrs:           attrs.length > 0,
          replenishmentGapKey: prefill.replenishmentGapKey,
        }
      })
    }
    // La primera fila se renderiza también en el servidor. Una clave estable
    // evita IDs distintos entre el HTML inicial y el primer render del cliente.
    return [blankItemForType("new-0", requestType)]
  })

  // Cambiar de faena con un equipo ya elegido limpia el equipo y la OT de todos
  // los ítems: son de la faena anterior, y si se conservaran el servidor rechazaría
  // el borrador con «El equipo pertenece a otra faena» sin que el selector (que
  // sólo ofrece los de la faena actual) mostrara cuál es.
  const setWorksiteId = useCallback((value: string) => {
    invalidateStockWarning()
    if (value === worksiteId) return
    setWorksiteIdState(value)
    setItems((prev) => prev.some((item) => item.vehicleId || item.workOrderId) ? prev.map(withoutFleetLink) : prev)
  }, [invalidateStockWarning, worksiteId])

  const [dirty, setDirty] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
  /**
   * Los tipos con cotización conservan el borrador (hay que adjuntar PDFs antes
   * de enviar). EPP/otro se crean y envían en un solo paso: sin borrador, sin
   * autoguardado y con una sola acción primaria.
   */
  const isQuotation = QUOTATION_TYPES.has(requestType)

  /*
   * SRE-4 (M23): cuánto hay en la bodega de la faena de los productos que se van eligiendo, a la
   * vista en la fila del ítem y no sólo en el aviso al enviar (cuando ya se llenó todo). Sólo EPP y
   * «otro», sólo mientras se edita. Sólo informa: lectura sin bloqueo, y el aviso de stock al
   * enviar sigue siendo el que decide. La respuesta lleva su llave: una que llega después de
   * cambiar de faena o de producto no se muestra (se descarta al leerla, sin limpiar estado).
   */
  // La llave es un texto: `items` cambia con cada tecla (cantidad, observación…) y un arreglo nuevo en cada
  // render volvería a consultar al servidor en cada una. Con la llave sólo se consulta cuando cambia la faena
  // o el conjunto de productos. Los ids son de nanoid o de catálogo: nunca llevan «|» ni «,».
  const glanceKey = useMemo(() => {
    const productIds = [...new Set(items.flatMap((item) => (item.productId ? [item.productId] : [])))].sort()
    return isDraft && !isQuotation && worksiteId && productIds.length > 0 ? `${worksiteId}|${productIds.join(",")}` : null
  }, [items, isDraft, isQuotation, worksiteId])
  const [stockGlance, setStockGlance] = useState<{ key: string; worksiteName: string; byProduct: Record<string, number> } | null>(null)
  useEffect(() => {
    if (!glanceKey) return
    let active = true
    const separator = glanceKey.indexOf("|")
    getStockGlanceAction({ worksiteId: glanceKey.slice(0, separator), productIds: glanceKey.slice(separator + 1).split(",") })
      .then((result) => {
        if (active && result.ok) setStockGlance({ key: glanceKey, worksiteName: result.worksiteName, byProduct: result.byProduct })
      })
      .catch(() => { /* Sólo informa: sin la cifra el formulario sigue igual. */ })
    return () => { active = false }
  }, [glanceKey])
  const currentStockGlance = stockGlance && stockGlance.key === glanceKey ? stockGlance : null

  // ── Action-state watchers (toast on error / success) ──
  useActionWatchers({ submitState, cancelState, deleteState, router })

  const prevRequestTypeRef = useRef(requestType)
  useEffect(() => {
    const prev = prevRequestTypeRef.current
    prevRequestTypeRef.current = requestType
    if (prev === requestType || isEdit) return
    if (QUOTATION_TYPES.has(requestType) || QUOTATION_TYPES.has(prev)) {
      setItems([blankItemForType(nanoid(), requestType)])
    }
    // El despacho por defecto sigue al tipo mientras la persona no lo haya
    // elegido: repuestos y servicios van directo a faena, el resto vía oficina.
    // Una elección explícita no se pisa.
    // EPP y «otro» no muestran el campo (el despacho lo decide la jefatura al
    // aprobar): no puede quedar un «directo a faena» elegido antes de cambiar de tipo.
    if (!QUOTATION_TYPES.has(requestType)) {
      setDeliveryModeState("via_oficina")
      deliveryModeEditedRef.current = false
    } else if (!deliveryModeEditedRef.current) {
      setDeliveryModeState("directo_faena")
    }
  }, [requestType, isEdit])

  /**
   * `nanoid` y no `crypto.randomUUID`: esta llave se genera dentro del updater
   * de `setItems`, que React ejecuta en fase de render. `randomUUID` sólo existe
   * en contextos seguros (https o localhost), así que abriendo la plataforma por
   * `http://<ip-del-servidor>` la llamada reventaba en pleno render, el error
   * boundary desmontaba el formulario y agregar un ítem se veía como si se
   * borraran los datos del anterior. `crypto.getRandomValues` —lo que usa
   * `nanoid`— está disponible en cualquier contexto.
   *
   * El ítem nuevo entra ARRIBA de la lista, junto al botón «Agregar ítem»: al
   * final quedaba fuera de la vista en una solicitud larga. El orden guardado
   * (`sortOrder`) sale de esta misma posición.
   */
  const addItem = useCallback(() => {
    invalidateStockWarning()
    setItems((prev) => [blankItemForType(nanoid(), requestType), ...prev])
  }, [invalidateStockWarning, requestType])
  const removeItem = useCallback((key: string) => {
    invalidateStockWarning()
    setItems((prev) => prev.length > 1 ? prev.filter((i) => i._key !== key) : prev)
  }, [invalidateStockWarning])
  const updateItem = useCallback((key: string, patch: Partial<ItemRow>) => {
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => i._key === key ? { ...i, ...patch } : i))
  }, [invalidateStockWarning])

  /**
   * Elegir un repuesto del catálogo. El nombre, el SKU, el N° de parte y la marca
   * los dice el repuesto, así que lo escrito como N° de parte se descarta. El
   * precio estimado y el proveedor sólo se precargan si la persona no puso el
   * suyo: un precio o un proveedor escritos a mano no se pisan.
   */
  const selectSparePart = useCallback((key: string, part: SparePartOption) => {
    invalidateStockWarning()
    setKnownSpareParts((prev) => [...prev.filter((known) => known.id !== part.id), part])
    setItems((prev) => prev.map((i) => {
      if (i._key !== key) return i
      const previousPart = i.productId ? knownSpareParts.find((p) => p.id === i.productId) : undefined
      const previousPrice = previousPart ? prefillPriceForPart(previousPart) : null
      const price = prefillPriceForPart(part)
      // «Sin tocar»: vacío, o el mismo que precargó el repuesto anterior.
      const priceUntouched = i.estimatedUnitPrice.trim() === "" || (previousPrice !== null && i.estimatedUnitPrice === previousPrice)
      const supplierUntouched = !i.supplierHint && (!i.suggestedSupplierId || i.suggestedSupplierId === previousPart?.preferredSupplierId)
      return {
        ...i,
        productId: part.id, productNameFree: "", productName: part.name,
        unitOfMeasure: part.unitOfMeasure, isEpp: false,
        partNumber: "",
        estimatedUnitPrice: priceUntouched ? (price ?? "") : i.estimatedUnitPrice,
        suggestedSupplierId: supplierUntouched ? (part.preferredSupplierId ?? "") : i.suggestedSupplierId,
        attributes: [], variantQuantities: {}, showAttrs: false,
      }
    }))
  }, [invalidateStockWarning, knownSpareParts])

  const selectProduct = useCallback((key: string, prodId: string) => {
    const part = knownSpareParts.find((p) => p.id === prodId)
    if (part) { selectSparePart(key, part); return }
    const prod = products.find((p) => p.id === prodId)
    if (!prod) return
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => {
      if (i._key !== key) return i
      const previousKind = i.productId ? products.find((p) => p.id === i.productId)?.equipmentKind ?? null : null
      const attrs = buildAttrsFromProduct(prod)
      // Cambiar de concepto no puede arrastrar datos del anterior: los atributos
      // se reconstruyen desde el producto nuevo (así el "Número de dosis" de una
      // vacuna desaparece) y el colaborador se descarta salvo que el nuevo
      // producto también lo pida (o sea EPP, donde es opcional).
      const keepsWorker = prod.requiresWorker || prod.isEpp
      // El equipo sólo sobrevive si el servicio nuevo atiende la misma familia;
      // si no, arrastrarlo dejaría un alcotest colgando de una mantención de
      // monogás (el servidor lo rechaza igual, pero acá no llega a pasar).
      const keepsEquipment = !!prod.equipmentKind && prod.equipmentKind === previousKind
      const keepsEmergencyResource = prod.serviceSubjectKind === "emergency_resource"
      return {
        ...i,
        productId: prod.id, productNameFree: "", productName: prod.name,
        unitOfMeasure: prod.unitOfMeasure, isEpp: prod.isEpp,
        suggestedSupplierId: prod.preferredSupplierId ?? "", supplierHint: "",
        attributes: attrs, variantQuantities: {}, showAttrs: attrs.length > 0,
        workerId: keepsWorker ? i.workerId : "",
        workerName: keepsWorker ? i.workerName : "",
        equipmentCode: keepsEquipment ? i.equipmentCode : "",
        equipmentLabel: keepsEquipment ? i.equipmentLabel : "",
        emergencyResourceId: keepsEmergencyResource ? i.emergencyResourceId : "",
        emergencyResourceLabel: keepsEmergencyResource ? i.emergencyResourceLabel : "",
      }
    }))
  }, [invalidateStockWarning, products, knownSpareParts, selectSparePart])

  const selectFreeProduct = useCallback((key: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    invalidateStockWarning()
    setItems((prev) => prev.map((i) =>
      // Un ítem fuera de catálogo no tiene reglas de producto: pierde también el
      // colaborador que hubiera quedado de la selección anterior.
      i._key !== key ? i : { ...i, productId: null, productNameFree: trimmed, productName: trimmed, isEpp: false, unitOfMeasure: i.unitOfMeasure || "unidad", suggestedSupplierId: "", supplierHint: "", attributes: [], showAttrs: false, workerId: "", workerName: "", equipmentCode: "", equipmentLabel: "", emergencyResourceId: "", emergencyResourceLabel: "" }
    ))
  }, [invalidateStockWarning])

  const clearProduct = useCallback((key: string) => {
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => {
      if (i._key !== key) return i
      const clearedPart = i.productId ? knownSpareParts.find((p) => p.id === i.productId) : undefined
      // «Cambiar» de repuesto suelta lo que el repuesto había precargado (precio y
      // proveedor), pero no lo que la persona escribió o eligió ella.
      const prefilledPrice = clearedPart ? prefillPriceForPart(clearedPart) : null
      const clearsPrice = prefilledPrice !== null && i.estimatedUnitPrice === prefilledPrice
      const clearsSupplier = !clearedPart
        || (!i.supplierHint && i.suggestedSupplierId === (clearedPart.preferredSupplierId ?? ""))
      return {
        ...i, productId: null, productNameFree: "", productName: "", isEpp: false,
        suggestedSupplierId: clearsSupplier ? "" : i.suggestedSupplierId, supplierHint: clearsSupplier ? "" : i.supplierHint,
        ...(clearsPrice ? { estimatedUnitPrice: "" } : {}),
        attributes: [], showAttrs: false, workerId: "", workerName: "", equipmentCode: "", equipmentLabel: "", emergencyResourceId: "", emergencyResourceLabel: "",
      }
    }))
  }, [invalidateStockWarning, knownSpareParts])

  /**
   * Elegir equipo de flota fija el equipo y suelta la OT: las OT abiertas son de
   * ese equipo, así que la anterior ya no corresponde. Con `""` («Otro equipo») el
   * ítem vuelve a los campos libres; lo que se había escrito en ellos se conserva.
   */
  const selectVehicle = useCallback((key: string, vehicleId: string) => {
    const vehicle = vehicleId ? vehicles.find((option) => option.id === vehicleId) : undefined
    if (vehicleId && !vehicle) return
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => i._key !== key ? i : {
      ...i,
      vehicleId: vehicle?.id ?? "", vehicleLabel: vehicle?.label ?? "",
      workOrderId: "", workOrderFolio: "", partsNoteItemId: "",
    }))
  }, [invalidateStockWarning, vehicles])

  const selectWorkOrder = useCallback((key: string, workOrderId: string) => {
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => {
      if (i._key !== key) return i
      const order = workOrderId
        ? vehicles.find((vehicle) => vehicle.id === i.vehicleId)?.openWorkOrders.find((candidate) => candidate.id === workOrderId)
        : undefined
      // La línea de la nota de pedido es de una OT: cambiar de OT la suelta.
      const noteLine = order && order.id === i.workOrderId ? i.partsNoteItemId ?? "" : ""
      return order
        ? { ...i, workOrderId: order.id, workOrderFolio: order.folio, partsNoteItemId: noteLine }
        : { ...i, workOrderId: "", workOrderFolio: "", partsNoteItemId: "" }
    }))
  }, [invalidateStockWarning, vehicles])

  const updateItemWorker = useCallback((key: string, workerId: string) => {
    // Limpiar la selección es un caso legítimo (el combobox manda ""), y antes
    // el early-return por "no encontré el trabajador" lo hacía imposible.
    if (!workerId) {
      invalidateStockWarning()
      setItems((prev) => prev.map((i) => i._key === key ? { ...i, workerId: "", workerName: "" } : i))
      return
    }
    if (!workers) return
    const worker = workers.find((w) => w.id === workerId)
    if (!worker) return
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => {
      if (i._key !== key) return i
      const selectedProduct = i.productId ? products.find((product) => product.id === i.productId) : null
      const variants = selectedProduct
        ? groupProductVariants(products).find((group) => group.variants.some((variant) => variant.id === selectedProduct.id))?.variants ?? []
        : []
      const inWorkerSize = variants.filter((variant) => variant.attributes.some((attribute) => {
        const suggestedSize = suggestSize(attribute.name, worker)
        const options = new Set(parseAttributeOptions(attribute.options).map(normalizeSizeLabel))
        return suggestedSize != null && options.has(suggestedSize)
      }))
      // La talla habitual cambia la talla, no el color ni el modelo ya elegidos.
      const matchingVariant = selectedProduct ? closestVariant(variants, selectedProduct.id, inWorkerSize) : null
      const product = matchingVariant ?? selectedProduct
      const attrs = (product ? buildAttrsFromProduct(product) : i.attributes).map((a) => {
        const size = suggestSize(a.attributeName, worker)
        // Se guarda la etiqueta del catálogo, no la normalizada: el valor de la
        // solicitud tiene que ser una de las opciones declaradas.
        const match = size ? a.options.find((option) => normalizeSizeLabel(option) === size) : undefined
        return match ? { ...a, value: match } : a
      })
      return {
        ...i,
        ...(product ? {
          productId: product.id,
          productName: product.name,
          unitOfMeasure: product.unitOfMeasure,
          isEpp: product.isEpp,
          suggestedSupplierId: product.preferredSupplierId ?? "",
        } : {}),
        workerId: worker.id,
        workerName: `${worker.firstName} ${worker.lastName}`,
        attributes: attrs,
      }
    }))
  }, [invalidateStockWarning, products, workers])

  const updateAttr = useCallback((itemKey: string, attrIdx: number, value: string) => {
    invalidateStockWarning()
    setItems((prev) => prev.map((i) => {
      if (i._key !== itemKey) return i
      const attrs = i.attributes.map((a, idx) => idx === attrIdx ? { ...a, value } : a)
      // Un atributo que gobierna la cantidad (nº de dosis) la escribe él: el
      // servidor la deriva igual, así que el formulario tiene que mostrar el
      // mismo número en vez de dejar dos campos que se contradicen.
      const driver = attrs.find((a) => a.drivesQuantity)
      const drivenQuantity = driver && /^\d+$/.test(driver.value.trim()) && Number(driver.value) >= 1
        ? driver.value.trim()
        : undefined
      return { ...i, attributes: attrs, ...(drivenQuantity ? { quantity: drivenQuantity } : {}) }
    }))
  }, [invalidateStockWarning])

  const itemsJson = useMemo(
    () => JSON.stringify(items.flatMap((item) => {
      const base = {
        id: item.id, productId: item.productId, productNameFree: item.productNameFree || null,
        unitOfMeasure: item.unitOfMeasure, urgency: item.urgency,
        requiredDate: requiredDate || null, suggestedSupplierId: item.suggestedSupplierId || null,
        supplierHint: item.supplierHint || null, notes: item.notes || null,
        workerId: item.workerId || null,
        equipmentCode: item.equipmentCode || null,
        emergencyResourceId: item.emergencyResourceId || null,
        // Con un equipo de flota elegido, Equipo/Patente/Marca/Modelo los dice el
        // registro del vehículo: no se mandan (el servidor tampoco los guarda).
        vehicleId: item.vehicleId || null,
        workOrderId: item.vehicleId ? (item.workOrderId || null) : null,
        // La línea que compra una nota de pedido SIN OT no lleva OT (y puede no llevar equipo de cargo): el vínculo viaja igual.
        // El servidor (`assertPartsNoteLineBuyable`) decide si la OT corresponde; cambiar de equipo, de OT o de faena ya lo suelta.
        partsNoteItemId: item.partsNoteItemId || null,
        estimatedUnitPrice: parseEstimatedPrice(item.estimatedUnitPrice),
        partNumber: item.partNumber || null, location: item.location || null,
        equipmentName: item.vehicleId ? null : (item.equipmentName || null),
        patent: item.vehicleId ? null : (item.patent || null),
        brand: item.vehicleId ? null : (item.brand || null),
        model: item.vehicleId ? null : (item.model || null),
        // Sólo los atributos con valor: un opcional en blanco no es un dato, y
        // enviarlo hacía que el esquema del servidor rechazara la solicitud
        // entera con "Valor requerido" mientras el panel decía "Listo para
        // crear". Lo destapó el primer producto del catálogo con atributos
        // realmente opcionales (Marca/Modelo de un monogás).
        attributes: item.attributes.flatMap((a) => a.value.trim()
          ? [{ attributeId: a.attributeId, attributeName: a.attributeName, value: a.value.trim() }]
          : []),
        replenishmentGapKey: item.replenishmentGapKey ?? null,
      }
      return [{
        ...base,
        // Sin fallback: un campo vacío daba NaN y el `|| 1` lo convertía en una
        // cantidad de 1 que nadie escribió. NaN se serializa como null y el
        // esquema lo rechaza con "Cantidad debe ser mayor a 0".
        quantity: Number(item.quantity),
      }]
    })),
    [items, requiredDate],
  )

  const hasRealContent = items.some((item) => item.productId || item.productNameFree.trim() !== "")

  const { buildDraftFormData } = useDraftPersistence({
    enabled: isQuotation, isDraft, dirty, hasRealContent,
    savedId, setSavedId, setDirty, setLastSavedAt,
    itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes,
    items, setItems,
    draftState, draftAction, draftPending,
  })

  /*
   * OFF-3 (M2/M27, D51): borrador local de la solicitud NUEVA. Lo tecleado sobrevive a una recarga o a una señal caída, en este
   * equipo y por apertura (tipo + lo precargado). NO se envía solo y no lleva archivos: las cotizaciones se adjuntan de nuevo.
   * Sólo sin `savedId`: una solicitud ya guardada en el servidor manda sobre la copia local.
   */
  const localDraftEnabled = !isEdit && !savedId && Boolean(userId)
  // Sin dueño (o en la ficha) se lee una clave sin uso: leer con otro `userId` borraría el borrador de verdad.
  const [localDraftKey] = useState(() => (isEdit || !userId ? "solicitud-sin-borrador-local" : requestDraftKey(requestType, prefillItems)))
  const localDraft = useLocalFormDraft({ formKey: localDraftKey, userId: userId ?? "" })
  const localDraftRef = useRef(localDraft)
  useEffect(() => { localDraftRef.current = localDraft })
  useEffect(() => { localDraftClearRef.current = () => localDraftRef.current.clear() }, [])

  const draftSnapshot = JSON.stringify(buildRequestDraftValues({
    worksiteId, requestType, urgency, deliveryMode, requiredDate, requiredDateTouched, notes, items, spareParts: knownSpareParts,
  }))
  // Cómo abrió el formulario: abrirlo no es «tener cambios», y «Descartar borrador» vuelve aquí.
  const [pristine] = useState(() => ({
    snapshot: draftSnapshot,
    worksiteId, requestType, urgency, deliveryMode, requiredDate, items, spareParts: knownSpareParts,
  }))
  const localDraftEdited = draftSnapshot !== pristine.snapshot
  const [lostQuotationFiles, setLostQuotationFiles] = useState(0)

  // Guarda al teclear. Declarado ANTES del efecto de restauración: en el primer render (formulario sin tocar) no borra un
  // borrador que el hook aún está leyendo.
  const localDraftArmed = useRef(false)
  useEffect(() => {
    if (!localDraftEnabled) return
    const draft = localDraftRef.current
    if (localDraftEdited) draft.save(JSON.parse(draftSnapshot) as Record<string, unknown>, submissionKey)
    else if (localDraftArmed.current) {
      // Quien deshace todo lo tecleado no quiere recuperarlo después.
      draft.clear()
      draft.rearm()
    }
  }, [localDraftEnabled, localDraftEdited, draftSnapshot, submissionKey])
  useEffect(() => { localDraftArmed.current = true }, [])

  // Restaura una sola vez, cuando el hook leyó el borrador (tras hidratar, para que el HTML coincida).
  const restoredLocalDraft = localDraft.restored
  const localDraftRestoredRef = useRef(false)
  useEffect(() => {
    if (!localDraftEnabled || !restoredLocalDraft || localDraftRestoredRef.current) return
    localDraftRestoredRef.current = true
    const restored = readRequestDraft(restoredLocalDraft.values, restoredLocalDraft.submissionId, {
      worksites, requestTypes: requestTypeOpts.map((option) => option.value), products, workers, vehicles, prefillItems, currentWorksiteId: worksiteId,
    })
    if (!restored) return
    // Cambiar el tipo en un formulario nuevo vacía los ítems (repuestos/servicios): lo restaurado ya es el tipo vigente.
    prevRequestTypeRef.current = restored.requestType
    setRequestTypeState(restored.requestType)
    if (restored.worksiteId) setWorksiteIdState(restored.worksiteId)
    setUrgencyState(restored.urgency)
    setDeliveryModeState(restored.deliveryMode)
    deliveryModeEditedRef.current = restored.deliveryMode !== (QUOTATION_TYPES.has(restored.requestType) ? "directo_faena" : "via_oficina")
    // La fecha elegida a mano cuenta como elegida (deja de seguir a la urgencia); la sugerida sigue sugerida.
    if (restored.requiredDate !== null) setRequiredDate(restored.requiredDate)
    else setRequiredDateState(suggestedRequiredDate(restored.urgency))
    setNotesState(restored.notes)
    setKnownSpareParts((prev) => [...prev, ...restored.spareParts.filter((part) => !prev.some((known) => known.id === part.id))])
    setItems(restored.items)
    setLostQuotationFiles(restored.lostQuotationFiles)
    // El mismo id de envío: si la señal se cayó justo después de crear la solicitud, el reintento no la duplica.
    if (restored.submissionId) setSubmissionKey(restored.submissionId)
  }, [localDraftEnabled, restoredLocalDraft, worksites, requestTypeOpts, products, workers, vehicles, prefillItems, worksiteId, setRequiredDate])

  const discardLocalDraft = useCallback(() => {
    clearLocalFormDraft(localDraftKey)
    localDraftRef.current.rearm()
    invalidateStockWarning()
    prevRequestTypeRef.current = pristine.requestType
    deliveryModeEditedRef.current = false
    setWorksiteIdState(pristine.worksiteId)
    setRequestTypeState(pristine.requestType)
    setUrgencyState(pristine.urgency)
    setDeliveryModeState(pristine.deliveryMode)
    setRequiredDateTouched(false)
    setRequiredDateState(pristine.requiredDate)
    setNotesState("")
    setKnownSpareParts(pristine.spareParts)
    setItems(pristine.items)
    setLostQuotationFiles(0)
    setIssuesShown(false)
    setSubmissionKey(nanoid())
  }, [localDraftKey, pristine, invalidateStockWarning])

  // La solicitud ya existe en el servidor (se guardó el borrador): la copia local sobra y no debe revivir.
  useEffect(() => {
    if (!isEdit && savedId && userId) localDraftRef.current.clear()
  }, [isEdit, savedId, userId])

  // All fields below form part of the server-side payload hash. Each editing
  // handler above invalidates the opaque confirmation before changing one of
  // these values, even if a later edit restores an earlier visible value.
  const directSubmissionSnapshot = useMemo(
    () => JSON.stringify([itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes]),
    [itemsJson, worksiteId, requestType, urgency, deliveryMode, requiredDate, notes],
  )

  useEffect(() => {
    const warning = isEppStockWarning(submitState.data) ? submitState.data : null
    if (!warning || submittedSnapshotRef.current !== directSubmissionSnapshot) return
    setStockWarning(warning)
  }, [submitState, directSubmissionSnapshot])

  const buildDirectSubmitFormData = useCallback((confirmationToken?: string, options?: { askWarehouseDelivery?: boolean }) => {
    const formData = buildDraftFormData()
    formData.set("submissionKey", submissionKey)
    if (confirmationToken) formData.set("eppStockConfirmation", confirmationToken)
    // SRE-4: sólo transporte (no entra en el hash del envío): avisa a bodega después de crear la solicitud.
    if (options?.askWarehouseDelivery) formData.set("askWarehouseDelivery", "1")
    return formData
  }, [buildDraftFormData, submissionKey])

  const submitDirectRequest = useCallback((confirmationToken?: string, options?: { askWarehouseDelivery?: boolean }) => {
    submittedSnapshotRef.current = directSubmissionSnapshot
    startSubmitTransition(() => submitAction(buildDirectSubmitFormData(confirmationToken, options)))
  }, [buildDirectSubmitFormData, directSubmissionSnapshot, submitAction, startSubmitTransition])

  const dismissStockWarning = invalidateStockWarning

  // ── Beforeunload guard (tab close / reload only) ──
  const beforeUnloadRef = useRef<((e: BeforeUnloadEvent) => void) | null>(null)
  useEffect(() => {
    if (!isDraft || !dirty || !hasRealContent) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    beforeUnloadRef.current = warn
    window.addEventListener("beforeunload", warn)
    return () => {
      window.removeEventListener("beforeunload", warn)
      beforeUnloadRef.current = null
    }
  }, [isDraft, dirty, hasRealContent])

  /**
   * Navigates back without triggering beforeunload (used after the user confirms
   * the leave-confirmation dialog). Removes the listener first, then navigates,
   * so the native browser dialog doesn't appear twice.
   */
  const silentNavBack = useCallback(() => {
    if (beforeUnloadRef.current) {
      window.removeEventListener("beforeunload", beforeUnloadRef.current)
      beforeUnloadRef.current = null
    }
    window.history.back()
  }, [])

  /**
   * Guard de navegación interna.
   *
   * `beforeunload` sólo cubre cerrar o recargar la pestaña, y el botón "Volver"
   * tiene su propio diálogo: un clic en el rail, el breadcrumb o el TopBar
   * descartaba una solicitud a medio llenar sin preguntar nada. El App Router no
   * expone un hook de "antes de cambiar de ruta", así que se intercepta el clic
   * en el enlace en fase de captura — que es por donde pasa toda la navegación
   * interna— y se difiere hasta que la persona confirme.
   */
  const [pendingHref, setPendingHref] = useState<string | null>(null)
  useEffect(() => {
    if (!isDraft || !dirty || !hasRealContent) return
    const onClick = (event: MouseEvent) => {
      // Respeta abrir en pestaña nueva, descargas y clics ya manejados.
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target as HTMLElement | null
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      // Un enlace a la misma ruta (anclas, filtros de la propia pantalla) no
      // desmonta el formulario, así que no hay nada que perder.
      if (url.pathname === window.location.pathname) return
      event.preventDefault()
      setPendingHref(url.pathname + url.search)
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [isDraft, dirty, hasRealContent])

  function confirmLeave() {
    const href = pendingHref
    setPendingHref(null)
    if (!href) return
    if (beforeUnloadRef.current) {
      window.removeEventListener("beforeunload", beforeUnloadRef.current)
      beforeUnloadRef.current = null
    }
    router.push(href)
  }

  const readOnly = !isDraft
  const itemsError = draftState.fieldErrors?.items?.[0] ?? submitState.fieldErrors?.items?.[0]
  const requiredDateError = draftState.fieldErrors?.requiredDate?.[0] ?? submitState.fieldErrors?.requiredDate?.[0]
    ?? (issuesShown && !requiredDate ? "Indica la fecha requerida." : undefined)
  const worksiteError = issuesShown && !worksiteId ? "Selecciona una faena." : undefined
  const requiredDateSuggested = !isEdit && !requiredDateTouched && Boolean(requiredDate)
  const requestTypeLabel = requestTypeOpts.find((o) => o.value === requestType)?.label ?? requestType
  const urgencyLabel = URGENCY_OPTS.find((o) => o.value === urgency)?.label ?? urgency
  const worksiteLabel = worksites.find((w) => w.id === worksiteId)?.name ?? "Sin faena"
  const missingItems = buildRequestSummaryIssues({
    worksiteId, requiredDate, items, requestType, notes, products, urgency, vehicles,
    quotationThresholdClp, servicesQuotationThresholdClp, quotationMinCount, attachedQuotationTotals,
  })
  // Con el envío bloqueado se muestran TODOS los problemas a la vez (y se marcan
  // sus campos), no sólo el primero en un aviso que desaparece. Desde el primer
  // intento la lista sigue viva: cada problema se va al corregirlo.
  const visibleIssues = issuesShown ? missingItems : []
  const revealIssues = useCallback(() => {
    setIssuesShown(true)
    setRevealTick((tick) => tick + 1)
  }, [setIssuesShown, setRevealTick])
  useEffect(() => {
    if (revealTick === 0) return
    const target = firstInvalidHeaderFieldId({ worksiteId, requiredDate }) ?? "request-issues"
    document.getElementById(target)?.focus()
    // Sólo al intentar enviar: el foco no debe volver a saltar mientras se corrige.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealTick])
  // La misma regla que el panel de pendientes, para avisar bajo las cotizaciones del ítem.
  const quotationState = evaluateRequestQuotations({
    items, requestType, notes, urgency, vehicles, quotationThresholdClp,
    servicesQuotationThresholdClp, quotationMinCount, attachedQuotationTotals,
  })
  const quotationRule = isQuotation
    ? quotationRuleHint(requestType, quotationState?.thresholdClp ?? null, quotationMinCount)
    : ""
  const quotationNotice = quotationState?.message ?? null
  const statusLabel = editRequest ? requestStatusLabel(editRequest.status) : "Borrador"
  const submitMessage = submitState.message
  const submitOk = submitState.ok

  return {
    worksiteId, setWorksiteId, requestType, setRequestType, urgency, setUrgency, deliveryMode, setDeliveryMode,
    requiredDate, setRequiredDate, notes, setNotes, items, requestTypeOpts,
    isEdit, isDraft, isQuotation, readOnly, savedId, dirty, lastSavedAt, hasRealContent,
    requestTypeLabel, urgencyLabel, worksiteLabel, missingItems, statusLabel,
    itemsError, requiredDateError, requiredDateSuggested, worksiteError, visibleIssues, revealIssues,
    submitMessage, submitOk,
    stockWarning, dismissStockWarning, submitDirectRequest, stockGlance: currentStockGlance,
    canDeleteRequest, canCancelRequest, showDeleteAction, deleteBesideCancel, deleteConfirmOpen, setDeleteConfirmOpen,
    isSaving, isSubmitting, isDeleting, draftPending,
    addItem, removeItem, updateItem, selectProduct, selectSparePart, selectFreeProduct, clearProduct,
    spareParts: knownSpareParts,
    updateItemWorker, updateAttr, selectVehicle, selectWorkOrder, quotationRule, quotationNotice,
    buildDraftFormData, draftAction, submitAction, cancelAction, deleteAction, cancelKept,
    startSaveTransition, startSubmitTransition, startDeleteTransition, silentNavBack,
    pendingHref, setPendingHref, confirmLeave,
    localDraft: {
      status: localDraftEnabled ? localDraft.status : ("idle" as const),
      savedAt: localDraft.savedAt, discard: discardLocalDraft, lostQuotationFiles,
    },
  }
}
