"use client"

import * as React from "react"
import Link from "next/link"
import { Plus, Trash, Warning } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { useEnterAdvancesFields } from "@/lib/hooks/use-enter-advances-fields"
import { useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { useClientSubmissionId } from "@/lib/hooks/use-client-submission-id"
import { useLocalFormDraft } from "@/lib/hooks/use-local-form-draft"
import { clearLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { INITIAL_STATE } from "@/lib/form-state"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { LocalDraftNotice } from "@/components/pwa/local-draft-notice"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { addDaysToPlainDate, cn, formatQty, quantityStep } from "@/lib/utils"
import { MIN_SIGNER_NAME_LENGTH } from "@/lib/prevention/signatures"
import { buildWorkerSearchText } from "./worker-search"
import { buildDeliveryStockGroups, requiresSizeChoice } from "./delivery-size-options"
import { earliestDeliveryDate, MAX_DELIVERY_BACKDATING_DAYS } from "@/lib/validation/operations"
import { deliveryAdvisoriesAction, registerWorkerDeliveryAction } from "./actions"
import {
  RETURN_REASONS, buildDeliveryDraftValues, deliveryDraftKey, readDeliveryDraft, type DeliveryLine,
} from "./delivery-local-draft"
import type {
  DeliveryStockProductOption,
  DeliveryAdvisoriesResult,
  DeliveryWorkerOption,
  DeliveryWorksiteOption,
  StockCoverableRequestItem,
} from "./delivery-form.types"

export type {
  DeliveryStockProductOption,
  DeliveryWorkerOption,
  DeliveryWorksiteOption,
} from "./delivery-form.types"

/** El valor que viaja al servidor es el de la columna; la etiqueta es para la persona. */
const RETURN_REASON_LABELS: Record<(typeof RETURN_REASONS)[number], string> = {
  desgastado: "Desgastado",
  dañado: "Dañado",
  vencido: "Vencido",
  otro: "Otro",
}

/** Valor centinela del selector: el EPP retirado no está en el catálogo. */
const FREE_RETURN_PRODUCT = "__free"

/** Valor centinela del selector de solicitud: entrega libre, sin cerrar ninguna solicitud. */
const NO_COVER_REQUEST = "__none"

/** Dónde está hoy la solicitud que se ofrece cerrar, en el vocabulario de quien entrega. */
const COVER_STATUS_LABEL: Record<StockCoverableRequestItem["status"], string> = {
  requested: "por aprobar",
  approved: "aprobada",
  pending_purchase: "por comprar",
}

export function DeliveryForm({
  worksites,
  workers,
  stockProducts,
  today,
  backdatingDays = MAX_DELIVERY_BACKDATING_DAYS,
  initialSourceWorksiteId,
  initialProductId,
  initialRequestItemId,
  initialQuantity,
  initialWorkerId,
  coverableItems = [],
  userId = null,
  onSuccess,
}: {
  worksites: DeliveryWorksiteOption[]
  workers: DeliveryWorkerOption[]
  stockProducts: DeliveryStockProductOption[]
  /** Hoy en hora de Chile, calculado en el servidor: no depende del reloj del navegador. */
  today: string
  /**
   * Días de retroactividad admitidos (`warehouse.delivery_backdating_days`),
   * leídos en el servidor. El default es el documentado, para los llamadores
   * que no consultan el ajuste.
   */
  backdatingDays?: number
  initialSourceWorksiteId?: string
  initialProductId?: string
  /** "Entregar" desde EPP por entregar: la línea que se agregue lleva este vínculo. */
  initialRequestItemId?: string
  /** Saldo sugerido para la línea precargada (ya acotado al stock). */
  initialQuantity?: number
  /** Trabajador de la solicitud que se entrega desde «Pedidos que el stock cubre»: sólo a él se le entrega contra ella. */
  initialWorkerId?: string
  /**
   * SRE-3: solicitudes de EPP u otro que el stock cubre enteras. Entregar contra una cierra la solicitud
   * (no se compra lo que ya hay). La lista sólo ofrece: el servidor vuelve a validar al registrar.
   */
  coverableItems?: StockCoverableRequestItem[]
  /** Dueño del borrador local (OFF-4). Sin él no se guarda nada en el equipo. */
  userId?: string | null
  onSuccess?: () => void
}) {
  const highlight = useHighlightSaved()
  // Sin intención explícita, se abre en la primera bodega (ordenadas por nombre)
  // que tenga stock **y** dotación activa. Elegir sólo por stock caía en la
  // bodega de oficina, que casi nunca tiene trabajadores de faena, y dejaba el
  // selector de trabajador vacío como si el padrón no existiera.
  const defaultSourceWorksiteId = initialSourceWorksiteId
    ?? worksites.find((worksite) => (
      stockProducts.some((product) => product.sourceWorksiteId === worksite.id)
      && workers.some((worker) => worker.worksiteId === worksite.id)
    ))?.id
    ?? stockProducts[0]?.sourceWorksiteId
    ?? worksites[0]?.id
    ?? ""
  const [sourceWorksiteId, setSourceWorksiteId] = React.useState(defaultSourceWorksiteId)
  const [workerId, setWorkerId] = React.useState(initialWorkerId ?? "")
  const [deliveredAt, setDeliveredAt] = React.useState(today)
  const [pendingProductId, setPendingProductId] = React.useState(initialProductId ?? "")
  const [pendingQuantity, setPendingQuantity] = React.useState(
    initialProductId && initialQuantity && initialQuantity > 0 ? String(initialQuantity) : "",
  )
  // La familia del producto que se está agregando. La línea sigue guardando el
  // `productId` de la variante: esto es sólo el primer paso de la elección.
  const [pendingGroupKey, setPendingGroupKey] = React.useState(() => {
    if (!initialProductId) return ""
    const preselected = stockProducts.find((product) => product.productId === initialProductId)
    return preselected
      ? buildDeliveryStockGroups([preselected])[0]?.key ?? ""
      : ""
  })
  // La solicitud que esta línea cierra, si el bodeguero la eligió («» = entrega libre). Una línea de
  // «EPP por entregar» (ya recibido en faena) sigue entrando por `initialRequestItemId`.
  const initialCoverId = initialRequestItemId
    && initialProductId
    && coverableItems.some((candidate) => candidate.requestItemId === initialRequestItemId)
    ? initialRequestItemId
    : ""
  const [pendingCoverId, setPendingCoverId] = React.useState(initialCoverId)
  const [lines, setLines] = React.useState<DeliveryLine[]>([])
  // OFF-4: «Recibido por» y «Notas» son controlados para que viajen al borrador local (y se reponen tras un rechazo).
  const [receiverName, setReceiverName] = React.useState("")
  const [notes, setNotes] = React.useState("")
  // PER-09: la firma de la persona que recibe es obligatoria, salvo en la carga inicial.
  const [signatureReady, setSignatureReady] = React.useState(false)
  // F92: el nombre que el captador tiene escrito (`null` mientras no lo informa). Sin él el pie diría «falta la firma» aun con
  // la firma guardada, cuando lo que falta es el nombre de quien firma.
  const [signerName, setSignerName] = React.useState<string | null>(null)
  const [signatureKey, setSignatureKey] = React.useState(0)
  // FR-14: «Carga inicial» sólo la ofrece el servidor a quien tiene el permiso.
  const [initialLoad, setInitialLoad] = React.useState(false)
  const [advisories, setAdvisories] = React.useState<DeliveryAdvisoriesResult | null>(null)
  const formRef = React.useRef<HTMLFormElement>(null)
  useEnterAdvancesFields(formRef)
  // El éxito se atiende aquí y no en un efecto: el padre pasa `onSuccess` en
  // línea, y un efecto que dependiera de él se re-disparaba (toast y refresh
  // duplicados) mientras el sheet anima su cierre.
  // El mismo id en cada reintento hasta que el servidor responde OK: si la señal se cayó después de guardar, el
  // reintento devuelve la entrega ya registrada en vez de descontar el stock otra vez.
  const submission = useClientSubmissionId()

  // OFF-4 (M2/M27, D51): lo tecleado sobrevive a una recarga o a una señal caída, en este equipo. NO se envía solo y NO guarda
  // la firma ni el comprobante (ni la «Carga inicial»): ver `delivery-local-draft.ts`.
  const draftKey = React.useMemo(
    () => (userId
      ? deliveryDraftKey({ sourceWorksiteId: initialSourceWorksiteId, productId: initialProductId, requestItemId: initialRequestItemId, workerId: initialWorkerId })
      // Sin dueño no se lee ni se guarda: leer con otro `userId` borraría el borrador de verdad.
      : "entrega-sin-borrador-local"),
    [userId, initialSourceWorksiteId, initialProductId, initialRequestItemId, initialWorkerId],
  )
  const draft = useLocalFormDraft({ formKey: draftKey, userId: userId ?? "" })
  const draftRef = React.useRef(draft)
  const draftValuesRef = React.useRef<Record<string, string> | null>(null)
  React.useEffect(() => { draftRef.current = draft })

  const [state, action] = useFormAction<FormActionState>(async (prev, formData) => {
    submission.stamp(formData)
    // El id de envío ya estampado se guarda con el borrador: si la señal cae justo después de guardar, el reintento tras
    // recargar lleva el mismo id y el servidor devuelve la entrega ya registrada en vez de descontar el stock otra vez.
    if (userId && draftValuesRef.current) draftRef.current.save(draftValuesRef.current, submission.peek())
    const result = await registerWorkerDeliveryAction(prev, formData)
    if (result.ok && result.message) {
      // Guardada: el formulario queda abierto para otra entrega, que es otro envío.
      submission.rotate()
      // Confirmada: ya no hay nada que recuperar, y la próxima entrega vuelve a guardar desde cero.
      draftValuesRef.current = null
      draftRef.current.clear()
      draftRef.current.rearm()
      toast.success(result.message)
      formRef.current?.reset()
      setReceiverName("")
      setNotes("")
      setWorkerId("")
      // `reset()` no alcanza al estado controlado del selector de fecha.
      setDeliveredAt(today)
      setLines([])
      setPendingGroupKey("")
      setPendingProductId("")
      setPendingQuantity("")
      setPendingCoverId("")
      // Cada entrega es una firma nueva, y la carga inicial se vuelve a marcar a propósito.
      setSignatureKey((current) => current + 1)
      setSignatureReady(false)
      setInitialLoad(false)
      onSuccess?.()
      // «Aquí quedó»: la acción ya revalidó `/entregas`, así que la navegación trae el historial con la
      // entrega nueva y `DataTable` la resalta. Sin `router.refresh()`: dos refrescos seguidos recargan la página.
      highlight(result.data?.id)
    } else if (result.ok === false && result.message && result !== INITIAL_STATE) {
      toast.error(result.message)
    }
    return result
  }, { initialState: INITIAL_STATE })

  const availableStock = React.useMemo(
    () => stockProducts.filter((product) => product.sourceWorksiteId === sourceWorksiteId && product.stockQuantity > 0),
    [sourceWorksiteId, stockProducts],
  )
  // PER-09: la firma respalda la entrega de EPP; sin EPP en la entrega no se pide.
  const linesIncludeEpp = lines.some((line) => availableStock.find((candidate) => candidate.productId === line.productId)?.isEpp)
  // Si se quita el último EPP, el captador se desmonta: su «lista» no debe
  // sobrevivir a la próxima vez que aparezca vacío.
  if (!linesIncludeEpp && signatureReady) setSignatureReady(false)
  // F68: el botón de registrar se apaga mientras falta la firma, y el captador queda bajo el pliegue en el teléfono: se
  // dice junto al botón qué falta (la firma se guarda sola al dejar de trazar; no hace falta un toque extra).
  const signatureMissing = !initialLoad && linesIncludeEpp && !signatureReady
  const signerNameMissing = signerName !== null && signerName.trim().length < MIN_SIGNER_NAME_LENGTH
  // Primero va "¿a quién le entrego?": se busca en todo el padrón visible, con
  // los de la bodega abierta arriba. Elegir al trabajador decide la bodega.
  const orderedWorkers = React.useMemo(
    () => [
      ...workers.filter((worker) => worker.worksiteId === sourceWorksiteId),
      ...workers.filter((worker) => worker.worksiteId !== sourceWorksiteId),
    ],
    [sourceWorksiteId, workers],
  )
  const selectedWorker = React.useMemo(
    () => workers.find((worker) => worker.id === workerId),
    [workers, workerId],
  )
  // Familia → talla: el bodeguero elige primero qué entrega y después cuál de
  // las tallas que hay en la bodega. Sin este paso el selector repetía el mismo
  // nombre una vez por talla y la talla era, en la práctica, inelegible.
  const stockGroups = React.useMemo(
    () => buildDeliveryStockGroups(availableStock, selectedWorker),
    [availableStock, selectedWorker],
  )
  const addedProductIds = React.useMemo(() => new Set(lines.map((line) => line.productId)), [lines])
  // PER-09 / PER-10: avisos de certificación y de capacitación, y si se puede marcar la carga inicial.
  const lineProductKey = lines.map((line) => line.productId).join("|")
  React.useEffect(() => {
    let cancelled = false
    deliveryAdvisoriesAction({ workerId: workerId || null, productIds: lineProductKey ? lineProductKey.split("|") : [] })
      .then((result) => { if (!cancelled) setAdvisories(result) })
      .catch(() => { /* Sólo informa: sin conexión se sigue sin avisos. */ })
    return () => { cancelled = true }
  }, [workerId, lineProductKey])
  /*
   * ENT-002: el EPP retirado se elige del catálogo de EPP de la bodega, no del
   * stock disponible. Lo que vuelve usado normalmente ya no tiene existencias
   * (por eso se está reponiendo), así que filtrar por `stockQuantity > 0` lo
   * dejaría fuera justo en el caso normal.
   */
  const returnProductOptions = React.useMemo(
    () => stockProducts.filter((product) => product.sourceWorksiteId === sourceWorksiteId && product.isEpp),
    [sourceWorksiteId, stockProducts],
  )
  const selectedGroup = stockGroups.find((group) => group.key === pendingGroupKey)
  const needsSize = requiresSizeChoice(selectedGroup)
  const selectedPendingProduct = availableStock.find((product) => product.productId === pendingProductId)
  const pendingStep = quantityStep(selectedPendingProduct?.unitOfMeasure)
  // SRE-3: las solicitudes abiertas de este producto, en esta bodega, que lo que hay en stock cubre
  // enteras y que se pueden entregar a este trabajador (la pedida para otro no se ofrece). Una ya
  // agregada a esta entrega no se ofrece otra vez.
  const coverCandidates = React.useMemo(
    () => coverableItems.filter((candidate) => (
      candidate.worksiteId === sourceWorksiteId
      && candidate.productId === pendingProductId
      && (!candidate.workerId || candidate.workerId === workerId)
      && !lines.some((line) => line.requestItemId === candidate.requestItemId)
    )),
    [coverableItems, sourceWorksiteId, pendingProductId, workerId, lines],
  )
  const selectedCover = coverCandidates.find((candidate) => candidate.requestItemId === pendingCoverId)
  const coverByRequestItemId = React.useMemo(
    () => new Map(coverableItems.map((candidate) => [candidate.requestItemId, candidate])),
    [coverableItems],
  )

  // Qué hay teclado distinto de cómo se abrió el formulario. Abrirlo (aunque venga precargado) no es «tener cambios»: sin
  // esto cada visita guardaría un borrador idéntico al formulario recién abierto.
  const draftSnapshot = JSON.stringify(buildDeliveryDraftValues({ sourceWorksiteId, workerId, deliveredAt, lines, receiverName, notes }))
  const [pristineSnapshot] = React.useState(draftSnapshot)
  const draftEdited = draftSnapshot !== pristineSnapshot
    && (lines.length > 0 || workerId !== "" || receiverName.trim() !== "" || notes.trim() !== "")
  React.useEffect(() => { draftValuesRef.current = userId && draftEdited ? (JSON.parse(draftSnapshot) as Record<string, string>) : null })

  // Guarda al teclear. Declarado ANTES del efecto de restauración: en el primer render (formulario sin tocar) no borra un
  // borrador que el hook aún está leyendo.
  const draftArmed = React.useRef(false)
  React.useEffect(() => {
    if (!userId) return
    const current = draftRef.current
    if (draftEdited) current.save(JSON.parse(draftSnapshot) as Record<string, string>, submission.peek())
    else if (draftArmed.current) {
      // Quien deshace todo lo tecleado no quiere recuperarlo después.
      current.clear()
      current.rearm()
      // El id adoptado de un borrador (o uno ya estampado) era de la entrega que se abandonó: lo que venga es otra.
      submission.rotate()
    }
  }, [userId, draftEdited, draftSnapshot, submission])
  React.useEffect(() => { draftArmed.current = true }, [])

  // Restaura una sola vez, cuando el hook leyó el borrador (tras hidratar, para que el HTML coincida).
  const restoredDraft = draft.restored
  const restoreOnce = React.useRef(false)
  const [restoreNotes, setRestoreNotes] = React.useState<string[]>([])
  React.useEffect(() => {
    if (!userId || !restoredDraft || restoreOnce.current) return
    restoreOnce.current = true
    const restored = readDeliveryDraft(restoredDraft.values, restoredDraft.submissionId, {
      worksites, workers, stockProducts, coverableItems, today, backdatingDays, initialRequestItemId, initialProductId,
    })
    if (!restored) return
    setSourceWorksiteId(restored.sourceWorksiteId)
    setWorkerId(restored.workerId)
    if (restored.deliveredAt) setDeliveredAt(restored.deliveredAt)
    setLines(restored.lines)
    setReceiverName(restored.receiverName)
    setNotes(restored.notes)
    // Lo que se está agregando es de otra bodega o de otro trabajador: no se arrastra.
    setPendingGroupKey("")
    setPendingProductId("")
    setPendingQuantity("")
    setPendingCoverId("")
    submission.adopt(restored.submissionId)
    const plural = (count: number, one: string, many: string) => (count === 1 ? one : `${count} ${many}`)
    const messages: string[] = []
    if (restored.lines.length > 0) messages.push("La firma de quien recibe y el comprobante no se guardan en este teléfono: se piden de nuevo.")
    if (restored.unlinkedLines > 0) {
      messages.push(`${plural(restored.unlinkedLines, "Una línea ya no cierra", "líneas ya no cierran")} la solicitud que cubría (el stock ya no la cubre o es de otro trabajador): se registrará como entrega libre.`)
    }
    if (restored.droppedLines > 0) {
      messages.push(`${plural(restored.droppedLines, "Un producto ya no tiene", "productos ya no tienen")} stock en esta bodega y se quitó.`)
    }
    setRestoreNotes(messages)
  }, [userId, restoredDraft, worksites, workers, stockProducts, coverableItems, today, backdatingDays, initialRequestItemId, initialProductId, submission])

  function discardDraft() {
    clearLocalFormDraft(draftKey)
    draftRef.current.rearm()
    // El id de envío que adoptó la restauración era de la entrega descartada: reutilizarlo haría que el servidor
    // devolviera aquella como «ya registrada» y la nueva no se registraría.
    submission.rotate()
    setRestoreNotes([])
    formRef.current?.reset()
    setSourceWorksiteId(defaultSourceWorksiteId)
    setWorkerId(initialWorkerId ?? "")
    setDeliveredAt(today)
    setLines([])
    setReceiverName("")
    setNotes("")
    setPendingGroupKey("")
    setPendingProductId("")
    setPendingQuantity("")
    setPendingCoverId("")
    setSignatureKey((current) => current + 1)
    setSignatureReady(false)
    setInitialLoad(false)
  }

  function resetSelection() {
    setLines([])
    setPendingGroupKey("")
    setPendingProductId("")
    setPendingQuantity("")
    setPendingCoverId("")
  }

  function changeSource(nextSourceWorksiteId: string) {
    if (nextSourceWorksiteId === sourceWorksiteId) return
    setSourceWorksiteId(nextSourceWorksiteId)
    // Sólo se entrega desde el stock de la faena del propio trabajador: si la
    // bodega elegida no es la suya, el trabajador deja de ser válido.
    if (selectedWorker && selectedWorker.worksiteId !== nextSourceWorksiteId) setWorkerId("")
    resetSelection()
  }

  /**
   * Cambiar de producto nunca conserva la talla anterior: una talla pertenece a
   * una variante concreta, y arrastrar la «M» de un guante a un zapato pondría
   * a descontar stock de otro producto.
   */
  function changeGroup(nextGroupKey: string) {
    setPendingGroupKey(nextGroupKey)
    setPendingQuantity("")
    setPendingCoverId("")
    const group = stockGroups.find((candidate) => candidate.key === nextGroupKey)
    setPendingProductId(
      group && !requiresSizeChoice(group) ? group.choices[0]?.productId ?? "" : "",
    )
  }

  /** Cambiar de variante (talla) cambia de producto: la solicitud elegida era de otro. */
  function changePendingProduct(nextProductId: string) {
    setPendingProductId(nextProductId)
    setPendingQuantity("")
    setPendingCoverId("")
  }

  /** Elegir la solicitud que se cierra fija la cantidad: la entrega tiene que ser exactamente lo pedido. */
  function changeCover(value: string) {
    if (value === NO_COVER_REQUEST) {
      setPendingCoverId("")
      return
    }
    const candidate = coverCandidates.find((option) => option.requestItemId === value)
    if (!candidate) return
    setPendingCoverId(candidate.requestItemId)
    setPendingQuantity(String(candidate.quantity))
  }

  function changeWorker(nextWorkerId: string) {
    setWorkerId(nextWorkerId)
    const worker = workers.find((candidate) => candidate.id === nextWorkerId)
    // La bodega se deduce de la faena del trabajador; sigue siendo editable.
    if (worker && worker.worksiteId !== sourceWorksiteId) {
      setSourceWorksiteId(worker.worksiteId)
      resetSelection()
      return
    }
    // Una solicitud pedida para otro trabajador no se puede cerrar con esta entrega: la línea se
    // quita a la vista (y se dice), en vez de soltarle el vínculo en silencio o dejar que el
    // servidor la rechace al final.
    const wrongWorker = lines.filter((line) => {
      const cover = line.requestItemId ? coverByRequestItemId.get(line.requestItemId) : undefined
      return cover?.workerId && cover.workerId !== nextWorkerId
    })
    if (wrongWorker.length > 0) {
      setLines((current) => current.filter((line) => !wrongWorker.includes(line)))
      toast.error(
        `Se quitó ${wrongWorker.length === 1 ? "una línea" : `${wrongWorker.length} líneas`}: la solicitud que cubría es de otro trabajador.`,
      )
    }
  }

  function addLine() {
    const quantity = Number(pendingQuantity)
    if (!selectedPendingProduct || !Number.isFinite(quantity) || quantity <= 0) return
    if (selectedPendingProduct.isEpp && !Number.isInteger(quantity)) {
      toast.error("Los EPP se entregan en cantidades enteras")
      return
    }
    if (quantity > selectedPendingProduct.stockQuantity) {
      toast.error(`Stock disponible: ${formatQty(selectedPendingProduct.stockQuantity, selectedPendingProduct.unitOfMeasure)}`)
      return
    }
    // La solicitud elegida manda: cierra con lo pedido, ni más ni menos. Si no hay, el vínculo de
    // «EPP por entregar» (recibido en faena) sigue como antes.
    if (selectedCover && quantity !== selectedCover.quantity) {
      toast.error(`Para cerrar ${selectedCover.requestCode} entrega exactamente ${formatQty(selectedCover.quantity, selectedCover.unitOfMeasure)}`)
      return
    }
    const linkedRequestItemId = selectedCover
      ? selectedCover.requestItemId
      : initialRequestItemId
        && !initialCoverId
        && selectedPendingProduct.productId === initialProductId
        && !lines.some((line) => line.requestItemId === initialRequestItemId)
        ? initialRequestItemId
        : null
    setLines((current) => [
      ...current,
      {
        productId: selectedPendingProduct.productId,
        requestItemId: linkedRequestItemId,
        quantity,
        notes: null,
        returnProductId: null,
        returnProductNameFree: null,
        returnQuantity: null,
        returnReason: null,
        returnNotes: null,
      },
    ])
    setPendingGroupKey("")
    setPendingProductId("")
    setPendingQuantity("")
    setPendingCoverId("")
  }

  function updateLine(productId: string, patch: Partial<DeliveryLine>) {
    setLines((current) => current.map((line) => (
      line.productId === productId ? { ...line, ...patch } : line
    )))
  }

  /**
   * Abrir el canje precarga lo habitual —misma cantidad, mismo producto— porque
   * el caso normal es uno a uno: se entrega un par de guantes nuevos y se retira
   * el par usado. Cerrarlo borra los cinco campos: una devolución a medias no
   * debe quedar escrita.
   */
  function toggleReturn(line: DeliveryLine, enabled: boolean) {
    updateLine(line.productId, enabled
      ? {
        returnQuantity: line.quantity || 1,
        returnProductId: line.productId,
        returnProductNameFree: null,
        returnReason: line.returnReason ?? "desgastado",
        returnNotes: null,
      }
      : {
        returnQuantity: null,
        returnProductId: null,
        returnProductNameFree: null,
        returnReason: null,
        returnNotes: null,
      })
  }

  function updateLineQuantity(productId: string, value: string) {
    const quantity = Number(value)
    const product = availableStock.find((candidate) => candidate.productId === productId)
    setLines((current) => current.map((line) => {
      if (line.productId !== productId) return line
      // Una línea que cierra una solicitud lleva exactamente lo pedido (el campo no se edita; esto es la red).
      if (line.requestItemId && coverByRequestItemId.has(line.requestItemId)) return line
      const maxQuantity = product?.stockQuantity ?? line.quantity
      const nextQuantity = Number.isFinite(quantity) ? Math.min(Math.max(quantity, 0), maxQuantity) : 0
      return { ...line, quantity: nextQuantity }
    }))
  }

  // F92: lo que impide registrar, nombrado con exactitud y en el orden en que se resuelve (trabajador, productos, firma). El botón
  // apagado siempre remite a este texto con `aria-describedby`: sin él, quien entrega no sabe si le falta el trabajador, un
  // producto, la firma o el nombre de quien firma. `signature`: es lo que F68 quería a la vista junto al botón.
  const submitBlocker = ((): { text: string; signature: boolean } | null => {
    if (!sourceWorksiteId) return { text: "Falta elegir la bodega de origen", signature: false }
    if (!workerId) return { text: "Falta elegir al trabajador", signature: false }
    if (lines.length === 0) return { text: "Falta agregar un producto", signature: false }
    for (const line of lines) {
      const product = availableStock.find((candidate) => candidate.productId === line.productId)
      const label = product?.displayName ?? product?.productName ?? line.productId
      if (line.quantity <= 0) return { text: `Falta la cantidad de ${label}`, signature: false }
      if (product?.isEpp && !Number.isInteger(line.quantity)) return { text: `${label}: los EPP se entregan en cantidades enteras`, signature: false }
      // ENT-002: una devolución declarada a medias —cantidad sin producto o sin motivo— la rechaza el servidor; no dejar
      // enviarla evita el viaje de ida y vuelta.
      const returnIncomplete = line.returnQuantity !== null && (
        line.returnQuantity <= 0
        || !(line.returnProductId || line.returnProductNameFree?.trim())
        || !line.returnReason
      )
      if (returnIncomplete) return { text: `Completa el EPP usado que se retira de ${label}: producto, cantidad y motivo`, signature: false }
    }
    if (signatureMissing) return { text: signerNameMissing ? "Falta el nombre de quien firma" : "Falta la firma", signature: true }
    return null
  })()

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5">
      <input type="hidden" name="sourceWorksiteId" value={sourceWorksiteId} />
      <input type="hidden" name="workerId" value={workerId} />
      <input type="hidden" name="itemsJson" value={JSON.stringify(lines)} />

      {/* F107: bajo `sm` la grilla no fijaba columna y la implícita (`auto`) crecía al ancho del texto del trabajador elegido (~437 px
          con una etiqueta «nombre · RUT · faena · cargo»): Trabajador, Bodega y Fecha se salían de la pantalla. `grid-cols-1` es
          `minmax(0, 1fr)`: la columna no puede pasar del ancho disponible y el `SelectValue` trunca con elipsis. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Trabajador" htmlFor="deliveryWorker" required error={state.fieldErrors?.workerId?.[0]}>
          <Select searchable value={workerId} onValueChange={changeWorker}>
            <SelectTrigger id="deliveryWorker" error={!!state.fieldErrors?.workerId}>
              <SelectValue placeholder="Busca por nombre, RUT, cargo o faena" />
            </SelectTrigger>
            <SelectContent>
              {orderedWorkers.map((worker) => (
                <SelectItem
                  key={worker.id}
                  value={worker.id}
                  textValue={buildWorkerSearchText(worker)}
                >
                  {worker.name}{worker.rut ? ` · ${worker.rut}` : ""} · {worker.worksiteName}{worker.position ? ` · ${worker.position}` : ""}
                </SelectItem>
              ))}
              {orderedWorkers.length === 0 && (
                <SelectItem value="__no-active-workers" disabled>No hay trabajadores activos</SelectItem>
              )}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
            Se busca por nombre o RUT, con o sin puntos y guion.
          </p>
        </Field>

        <Field
          label="Bodega de origen"
          htmlFor="deliverySourceWorksite"
          required
          error={state.fieldErrors?.sourceWorksiteId?.[0]}
          helper={selectedWorker
            ? `Sugerida por la faena del trabajador. Sólo se entrega desde el stock de su propia faena.`
            : "Se sugiere según la faena del trabajador que elijas."}
        >
          <Select value={sourceWorksiteId} onValueChange={changeSource}>
            <SelectTrigger id="deliverySourceWorksite" error={!!state.fieldErrors?.sourceWorksiteId}>
              <SelectValue placeholder="Selecciona bodega" />
            </SelectTrigger>
            <SelectContent>
              {worksites.map((worksite) => (
                <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field
          label="Fecha de entrega"
          htmlFor="deliveryDate"
          required
          // ENT-003 (auditoría 2026-09-14): decía "cualquier fecha pasada", y
          // era literal: una entrega podía fecharse en un período ya informado.
          helper={initialLoad
            ? `Carga inicial: la fecha real del papel, anterior al ${earliestDeliveryDate(today, backdatingDays)}.`
            : `Por defecto hoy. Se admite hasta ${backdatingDays} ${backdatingDays === 1 ? "día" : "días"} de retroactividad (desde el ${earliestDeliveryDate(today, backdatingDays)}).`}
          error={state.fieldErrors?.deliveredAt?.[0]}
        >
          <DatePicker
            id="deliveryDate"
            name="deliveredAt"
            // El `<label for>` de `Field` no nombra un `<button>`: sin esto el
            // lector de pantalla sólo anuncia la fecha, no de qué campo es.
            ariaLabel="Fecha de entrega"
            value={deliveredAt}
            onChange={setDeliveredAt}
            min={initialLoad ? undefined : earliestDeliveryDate(today, backdatingDays)}
            max={initialLoad ? addDaysToPlainDate(earliestDeliveryDate(today, backdatingDays), -1) : today}
            error={Boolean(state.fieldErrors?.deliveredAt?.[0])}
          />
        </Field>
      </div>

      <section className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4" aria-labelledby="delivery-products-title">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="delivery-products-title" className="text-base font-semibold text-[var(--color-text)]">Productos a entregar</h2>
            <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">Cada línea descuenta el stock físico de la bodega seleccionada.</p>
          </div>
          <span className="rounded-[var(--radius-full)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-muted)]">
            {lines.length} {lines.length === 1 ? "producto" : "productos"}
          </span>
        </div>

        <div className={`mt-4 grid grid-cols-1 gap-3 ${needsSize ? "sm:grid-cols-[minmax(0,1fr)_11rem_9rem_auto]" : "sm:grid-cols-[minmax(0,1fr)_9rem_auto]"}`}>
          <Field label="Producto con stock" htmlFor="deliveryProduct">
            <Select searchable value={pendingGroupKey} onValueChange={changeGroup} disabled={!sourceWorksiteId || stockGroups.length === 0}>
              <SelectTrigger id="deliveryProduct">
                <SelectValue placeholder={sourceWorksiteId ? "Busca producto o SKU" : "Elige una bodega"} />
              </SelectTrigger>
              <SelectContent>
                {stockGroups.map((group) => {
                  const searchText = group.choices.map((choice) => `${choice.productName} ${choice.productSku ?? ""}`).join(" ")
                  const remaining = group.choices.filter((choice) => !addedProductIds.has(choice.productId))
                  return (
                    <SelectItem
                      key={group.key}
                      value={group.key}
                      textValue={`${group.label} ${searchText}`}
                      disabled={remaining.length === 0}
                    >
                      {group.label}
                      {group.sizeAttributeName
                        ? ` · ${group.choices.length} ${group.choices.length === 1 ? "talla" : "tallas"}`
                        : group.choices[0]?.productSku ? ` · ${group.choices[0].productSku}` : ""}
                      {" · "}{formatQty(group.totalStock, group.unitOfMeasure)}
                    </SelectItem>
                  )
                })}
                {stockGroups.length === 0 && (
                  <SelectItem value="__no-stock-products" disabled>Sin productos físicos disponibles</SelectItem>
                )}
              </SelectContent>
            </Select>
          </Field>

          {/* El selector de talla sólo existe para los productos que la usan:
              un casco o unos lentes no deben pedir una talla vacía. */}
          {needsSize && selectedGroup && (
            <Field
              label={selectedGroup.sizeAttributeName ?? "Variante"}
              htmlFor="deliveryProductSize"
              required
              helper={selectedGroup.habitualSizeMissing
                ? `Talla habitual ${selectedGroup.habitualSize}: sin stock en esta bodega.`
                : undefined}
            >
              <Select value={pendingProductId} onValueChange={changePendingProduct}>
                <SelectTrigger id="deliveryProductSize">
                  <SelectValue placeholder="Selecciona la variante" />
                </SelectTrigger>
                <SelectContent>
                  {selectedGroup.choices.map((choice) => (
                    <SelectItem
                      key={choice.productId}
                      value={choice.productId}
                      disabled={addedProductIds.has(choice.productId)}
                      textValue={`${choice.variantLabel ?? choice.sizeLabel ?? choice.productName} ${choice.productSku ?? ""}`}
                    >
                      {choice.variantLabel || choice.sizeLabel || choice.productName}{choice.productSku ? ` · ${choice.productSku}` : ""}
                      {" · "}{formatQty(choice.stockQuantity, choice.unitOfMeasure)}
                      {addedProductIds.has(choice.productId)
                        ? " · ya agregada"
                        : choice.isHabitual ? " · talla habitual" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field label={selectedPendingProduct ? `Cantidad (máx. ${formatQty(selectedPendingProduct.stockQuantity, selectedPendingProduct.unitOfMeasure)})` : "Cantidad"} htmlFor="deliveryPendingQuantity">
            <Input
              id="deliveryPendingQuantity"
              type="number"
              // `min`/`step` salen de la unidad: con 0,01 sobre una unidad
              // contable la primera flecha arriba aterriza en 0,01 en vez de 1.
              min={selectedPendingProduct?.isEpp ? 1 : pendingStep}
              step={selectedPendingProduct?.isEpp ? 1 : pendingStep}
              max={selectedPendingProduct?.stockQuantity}
              value={pendingQuantity}
              onChange={(event) => setPendingQuantity(event.target.value)}
              // Cerrar una solicitud exige entregar exactamente lo pedido: la cantidad ya viene fija.
              disabled={!selectedPendingProduct || Boolean(selectedCover)}
              className="tabular-nums"
            />
          </Field>

          <Button type="button" variant="secondary" onClick={addLine} disabled={!selectedPendingProduct || !pendingQuantity} className="self-end">
            <Plus size={16} weight="bold" /> Agregar
          </Button>
        </div>

        {/* SRE-3: lo que hay en bodega puede cerrar un pedido abierto. Sólo se ofrece cuando este
            producto, en esta bodega y para este trabajador, cubre entera alguna solicitud. */}
        {coverCandidates.length > 0 && (
          <div className="mt-3">
            <Field
              label="Solicitud que cierra esta entrega"
              htmlFor="deliveryCoverRequest"
              helper={selectedCover
                ? `Entrega exactamente ${formatQty(selectedCover.quantity, selectedCover.unitOfMeasure)} y deja ${selectedCover.requestCode} cubierta: Compras ya no la compra.`
                : "Hay pedidos abiertos de este producto que el stock cubre completos. Elige uno para cerrarlo con esta entrega, o sigue sin solicitud."}
            >
              <Select value={selectedCover?.requestItemId ?? NO_COVER_REQUEST} onValueChange={changeCover}>
                <SelectTrigger id="deliveryCoverRequest">
                  <SelectValue placeholder="Entrega libre (sin solicitud)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_COVER_REQUEST}>Entrega libre (sin solicitud)</SelectItem>
                  {coverCandidates.map((candidate) => (
                    <SelectItem key={candidate.requestItemId} value={candidate.requestItemId}>
                      {candidate.requestCode} · {formatQty(candidate.quantity, candidate.unitOfMeasure)}
                      {candidate.requesterName ? ` · pedida por ${candidate.requesterName}` : ""}
                      {candidate.workerName ? ` · para ${candidate.workerName}` : ""}
                      {` · ${COVER_STATUS_LABEL[candidate.status]}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        )}

        {lines.length === 0 ? (
          <p className="mt-4 rounded-[var(--radius-lg)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-3 text-sm text-[var(--color-text-muted)]">
            Agrega uno o más productos con stock para continuar.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--color-border)] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
            {lines.map((line) => {
              const product = availableStock.find((candidate) => candidate.productId === line.productId)
              const coveredRequest = line.requestItemId ? coverByRequestItemId.get(line.requestItemId) : undefined
              return (
                <li key={line.productId} className="px-3 py-3">
                  <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--color-text)]">
                      <span className="truncate">{product?.displayName ?? product?.productName ?? line.productId}</span>
                      {/* La talla queda visible en la línea: es parte de lo
                          que el trabajador acusa recibo de haber recibido. */}
                      {product?.sizeLabel && !product.displayName && (
                        <MetaBadge meta={{ label: `${product.sizeAttributeName ?? "Talla"} ${product.sizeLabel}`, variant: "outline" }} className="shrink-0 font-normal" />
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
                      {product?.productSku ? `${product.productSku} · ` : ""}Disponible: {formatQty(product?.stockQuantity ?? 0, product?.unitOfMeasure ?? "unidad")}
                    </p>
                    {coveredRequest && (
                      <p className="mt-0.5 text-xs font-medium text-[var(--color-success-ink)]">
                        Cierra la solicitud {coveredRequest.requestCode}: Compras ya no la compra.
                      </p>
                    )}
                  </div>
                  <Input
                    aria-label={`Cantidad de ${product?.displayName ?? product?.productName ?? line.productId}${product?.sizeLabel ? ` talla ${product.sizeLabel}` : ""}`}
                    type="number"
                    min={product?.isEpp ? 1 : quantityStep(product?.unitOfMeasure)}
                    step={product?.isEpp ? 1 : quantityStep(product?.unitOfMeasure)}
                    max={product?.stockQuantity}
                    value={line.quantity || ""}
                    onChange={(event) => updateLineQuantity(line.productId, event.target.value)}
                    // Una línea que cierra una solicitud lleva exactamente lo pedido.
                    disabled={Boolean(coveredRequest)}
                    className="w-24 tabular-nums"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-mobile-sm"
                    aria-label={`Quitar ${product?.productName ?? "producto"}${product?.sizeLabel ? ` talla ${product.sizeLabel}` : ""}`}
                    onClick={() => setLines((current) => current.filter((candidate) => candidate.productId !== line.productId))}
                    className="text-[var(--color-danger)] hover:text-[var(--color-danger)]"
                  >
                    <Trash size={16} weight="bold" />
                  </Button>
                  </div>

                  {/* ENT-002: el canje del EPP usado. Cerrado por omisión: la
                      mayoría de las entregas no lo tienen, y abrirlo siempre
                      convertiría el formulario en un cuestionario. */}
                  <div className="mt-2 border-t border-dashed border-[var(--color-border)] pt-2">
                    {/* Objetivo táctil de 44 px en móvil: la casilla sola mide 16. */}
                    <div className="[&_label]:w-full max-sm:[&_label]:min-h-11 [&_input]:h-5 [&_input]:w-5 [&_span]:text-sm">
                      <Checkbox
                        checked={line.returnQuantity !== null}
                        onChange={(event) => toggleReturn(line, event.target.checked)}
                        label="Retiro EPP usado a cambio"
                        aria-label={`Retirar EPP usado al entregar ${product?.displayName ?? product?.productName ?? line.productId}`}
                      />
                    </div>

                    {line.returnQuantity !== null && (
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_10rem]">
                        <Field label="EPP retirado" htmlFor={`return-product-${line.productId}`}>
                          <Select
                            value={line.returnProductId ?? (line.returnProductNameFree !== null ? FREE_RETURN_PRODUCT : "")}
                            onValueChange={(value) => updateLine(line.productId, value === FREE_RETURN_PRODUCT
                              ? { returnProductId: null, returnProductNameFree: "" }
                              : { returnProductId: value, returnProductNameFree: null })}
                          >
                            <SelectTrigger id={`return-product-${line.productId}`}>
                              <SelectValue placeholder="Selecciona el EPP retirado" />
                            </SelectTrigger>
                            <SelectContent>
                              {returnProductOptions.map((option) => (
                                <SelectItem key={option.productId} value={option.productId}>
                                  {option.displayName ?? option.productName}
                                </SelectItem>
                              ))}
                              {/* Un modelo descontinuado no tiene ficha, y
                                  obligar a inventarla ensuciaría el catálogo. */}
                              <SelectItem value={FREE_RETURN_PRODUCT}>Otro (escribir)</SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>

                        <Field label="Cantidad" htmlFor={`return-quantity-${line.productId}`}>
                          <Input
                            id={`return-quantity-${line.productId}`}
                            type="number"
                            min={1}
                            step={1}
                            value={line.returnQuantity || ""}
                            onChange={(event) => updateLine(line.productId, { returnQuantity: Number(event.target.value) || null })}
                            className="tabular-nums"
                          />
                        </Field>

                        <Field label="Motivo" htmlFor={`return-reason-${line.productId}`}>
                          <Select
                            value={line.returnReason ?? ""}
                            onValueChange={(value) => updateLine(line.productId, { returnReason: value })}
                          >
                            <SelectTrigger id={`return-reason-${line.productId}`}>
                              <SelectValue placeholder="Motivo" />
                            </SelectTrigger>
                            <SelectContent>
                              {RETURN_REASONS.map((reason) => (
                                <SelectItem key={reason} value={reason}>{RETURN_REASON_LABELS[reason]}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>

                        {line.returnProductNameFree !== null && (
                          <div className="sm:col-span-3">
                            <Field label="Nombre del EPP retirado" htmlFor={`return-free-${line.productId}`}>
                              <Input
                                id={`return-free-${line.productId}`}
                                value={line.returnProductNameFree}
                                onChange={(event) => updateLine(line.productId, { returnProductNameFree: event.target.value })}
                                placeholder="Ej: buzo antiguo sin código"
                              />
                            </Field>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {advisories && advisories.messages.length > 0 && lines.length > 0 && (
        <Callout tone="warning" title="Avisos de esta entrega (no impiden registrarla)">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {advisories.messages.map((message) => <li key={message}>{message}</li>)}
          </ul>
          {advisories.trainingPending && (
            <Link href="/prevencion/capacitacion" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
              Registrar la sesión de capacitación de EPP
            </Link>
          )}
        </Callout>
      )}

      {advisories?.canInitialLoad && (
        <div className="[&_label]:w-full max-sm:[&_label]:min-h-11 [&_input]:h-5 [&_input]:w-5 [&_span]:text-sm">
          <Checkbox
            checked={initialLoad}
            onChange={(event) => setInitialLoad(event.target.checked)}
            label={`Carga inicial: entrega anterior al ${earliestDeliveryDate(today, backdatingDays)}, no descuenta stock`}
          />
          <input type="hidden" name="initialLoad" value={initialLoad ? "on" : ""} />
        </div>
      )}

      {initialLoad ? (
        <Callout tone="info">
          No descuenta stock: es sólo para entregas anteriores a la plataforma, con el papel histórico firmado como comprobante. Si la entrega es reciente y el trabajador no está para firmar, desmarca esta casilla y elige «Firma en papel» o «No pudo firmar».
        </Callout>
      ) : linesIncludeEpp && (
        <div>
          <SignatureCapture
            key={`${signatureKey}-${workerId}`}
            name="firmaTrabajador"
            title="Firma de la persona que recibe"
            defaultSignerName={selectedWorker?.name ?? ""}
            onChange={(value) => setSignatureReady(value !== null)}
            onSignerNameChange={setSignerName}
          />
          {state.fieldErrors?.firmaTrabajador?.[0] && (
            <p role="alert" className="mt-1 text-sm text-[var(--color-danger-ink)]">{state.fieldErrors.firmaTrabajador[0]}</p>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Comprobante" htmlFor="deliveryProofFile" helper="PDF, JPG o PNG. Opcional.">
          <FileInput id="deliveryProofFile" name="proofFile" accept="application/pdf,image/jpeg,image/png" disabled={lines.length === 0} />
        </Field>
        <Field label="Recibido por" htmlFor="deliveryReceiverName" helper="Si se omite, se registra el nombre del trabajador.">
          <Input id="deliveryReceiverName" name="receiverName" value={receiverName} onChange={(event) => setReceiverName(event.target.value)} placeholder="Ej: supervisor de terreno" disabled={lines.length === 0} />
        </Field>
      </div>

      <Field label="Notas" htmlFor="deliveryNotes" error={state.fieldErrors?.notes?.[0]}>
        <Textarea id="deliveryNotes" name="notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Observaciones de la entrega…" disabled={lines.length === 0} error={!!state.fieldErrors?.notes} />
      </Field>

      {state.ok === false && state.message && state !== INITIAL_STATE && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-[var(--color-danger)]">
          <Warning size={15} /> {state.message}
          {state.offline && " Si alcanzó a guardarse, volver a registrarla desde aquí no descuenta el stock dos veces."}
        </p>
      )}

      {/* Barra pegada al pie del panel: en móvil el formulario mide más de una
          pantalla y el envío quedaba al final del scroll. Sangra el padding de
          `SheetBody` (px-6 py-5) para llegar de borde a borde. */}
      {/* D51: «guardado en este teléfono» no es «registrado». */}
      {userId && (draft.status === "saved" || draft.status === "unavailable") && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <LocalDraftNotice status={draft.status} savedAt={draft.savedAt} />
            {draft.status === "saved" && (
              <Button type="button" variant="ghost" size="sm" onClick={discardDraft}>Descartar borrador</Button>
            )}
          </div>
          {restoreNotes.map((message) => (
            <p key={message} role="status" className="text-xs text-[var(--color-warning-ink)]">{message}</p>
          ))}
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-6 -mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {submitBlocker && (
          <p
            id="deliverySubmitHint"
            className={cn(
              "basis-full text-sm",
              submitBlocker.signature ? "font-medium text-[var(--color-warning-ink)]" : "text-[var(--color-text-muted)]",
            )}
          >
            {submitBlocker.text}
          </p>
        )}
        <p className="text-sm text-[var(--color-text-muted)] tabular-nums" aria-live="polite">
          {lines.length} {lines.length === 1 ? "producto" : "productos"}
        </p>
        <SubmitButton
          label="Registrar entrega"
          loadingLabel="Guardando…"
          variant="primary"
          className="max-sm:min-h-11 max-sm:flex-1"
          aria-describedby={submitBlocker ? "deliverySubmitHint" : undefined}
          disabled={submitBlocker !== null}
        />
      </div>
    </form>
  )
}
