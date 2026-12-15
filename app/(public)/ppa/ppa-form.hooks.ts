"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "@/lib/toast"
import { evaluatePpa } from "@/lib/ppa/evaluation"
import type { PpaAnswers, PpaStopReason } from "@/lib/ppa/types"
import { ppaSubmitSchema } from "@/lib/validation/ppa"
import { submitPpaAction } from "./actions"
import { PPA_ACCREDITED_KEY, PPA_NOT_ACCREDITED_RE, PPA_WORKSITE_KEY, usePpaOfflineQueue } from "@/lib/pwa/hooks"
import { useLocalStorageState } from "@/lib/hooks/use-local-storage-state"
import { useLocalFormDraft, type LocalDraftStatus } from "@/lib/hooks/use-local-form-draft"
import { createPpaSubmissionId } from "@/lib/pwa/offline-queue"
import { usePpaIdentity } from "./use-ppa-identity"
import type { PpaFormProps } from "./ppa-form.types"

// Un solo aviso de estado a la vez: con id fijo el nuevo reemplaza al anterior
// en vez de apilarse (F89).
const TOAST_ID = "ppa-form"

/** OFF-6 (D52): el avance vive en la pestaña, 8 h, sin userId ni enlace (el enlace nunca entra: ver `sanitizeDraftValues`). */
const DRAFT_KEY = "ppa"
const DRAFT_MAX_AGE_MS = 8 * 3_600_000
const COMP_PREFIX = "comp:"

interface RememberedAccess { worksiteId: string; token: string }
const parseRemembered = (stored: string): RememberedAccess | null => {
  const [worksiteId, token] = stored.split("|")
  return worksiteId && token ? { worksiteId, token } : null
}
const serializeRemembered = (next: RememberedAccess | null) => (next ? `${next.worksiteId}|${next.token}` : "")

interface UsePpaFormReturn {
  worksiteId: string
  setWorksiteId: (v: string) => void
  workPermitId: string
  setWorkPermitId: (v: string) => void
  rutSearch: string
  setRutSearch: (v: string) => void
  searchingWorker: boolean
  matchedWorker: { id: string; name: string; rut: string | null; position: string | null } | null
  manual: boolean
  workerName: string
  setWorkerName: (v: string) => void
  workerRut: string
  setWorkerRut: (v: string) => void
  workerCompany: string
  setWorkerCompany: (v: string) => void
  tipoTrabajo: string
  setTipoTrabajo: (v: string) => void
  cambioPlanificado: "" | "si" | "no"
  setCambioPlanificado: (v: "" | "si" | "no") => void
  cambioDescripcion: string
  setCambioDescripcion: (v: string) => void
  peligroNoControlado: "" | "si" | "no"
  setPeligroNoControlado: (v: "" | "si" | "no") => void
  peligroDescripcion: string
  setPeligroDescripcion: (v: string) => void
  controles: string[]
  toggleControl: (v: string) => void
  seguroComenzar: "" | "si" | "no"
  setSeguroComenzar: (v: "" | "si" | "no") => void
  comp: Record<string, string>
  setComp: React.Dispatch<React.SetStateAction<Record<string, string>>>
  errors: Record<string, string[]>
  confirmOpen: boolean
  setConfirmOpen: (v: boolean) => void
  stopReasons: PpaStopReason[]
  pending: boolean
  resolvedWorksiteName: string
  online: boolean
  savedOffline: boolean
  /** Clave del envío que quedó en la cola sin señal: la pantalla de «guardado» lee por ella si llegó (F24). */
  savedSubmissionId: string | null
  err: (k: string) => string | undefined
  handleVerifyRut: () => Promise<boolean>
  /** D19: el modo manual existe sólo si un enlace acreditó una faena (este abierto o recordado en el teléfono). */
  manualAllowed: boolean
  /** La faena del modo manual no se elige: la fija el enlace. */
  lockWorksite: boolean
  draftStatus: LocalDraftStatus
  draftSavedAt: string | null
  onSubmit: (ev: React.FormEvent) => void
  toggleManual: () => void
  resetIdentity: () => void
  doSubmit: () => void
}

export function usePpaForm({
  worksites, initialWorksiteId, hasFaenaParam, accessToken,
}: PpaFormProps): UsePpaFormReturn {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const { online, enqueue } = usePpaOfflineQueue()

  const [worksiteId, setWorksiteIdRaw] = React.useState(initialWorksiteId)
  const [workPermitId, setWorkPermitId] = React.useState("")

  // Un permiso pertenece a una faena: cambiar de faena vuelve a dejar el
  // permiso sin elegir, en vez de arrastrar el de la faena anterior.
  function setWorksiteId(next: string) {
    setWorksiteIdRaw(next)
    setWorkPermitId("")
  }

  // PPA-4: acreditación por enlace abierto, o la última que este teléfono recuerda.
  const [remembered, setRemembered] = useLocalStorageState<RememberedAccess | null>(
    PPA_ACCREDITED_KEY, null, parseRemembered, serializeRemembered,
  )
  const linkAccess = accessToken && initialWorksiteId ? { worksiteId: initialWorksiteId, token: accessToken } : null
  const rememberedAccess = remembered && worksites.some((w) => w.id === remembered.worksiteId) ? remembered : null
  const access = linkAccess ?? rememberedAccess
  const manualAllowed = !!access

  const identity = usePpaIdentity({
    hasFaenaParam,
    onWorksiteChange: setWorksiteId,
    access,
  })
  const manual = identity.manual && manualAllowed
  const lockWorksite = hasFaenaParam || !!rememberedAccess
  const linkWorksiteId = linkAccess?.worksiteId
  const linkToken = linkAccess?.token
  React.useEffect(() => {
    if (linkWorksiteId && linkToken) setRemembered({ worksiteId: linkWorksiteId, token: linkToken })
  }, [linkWorksiteId, linkToken, setRemembered])

  function toggleManual() {
    identity.toggleManual()
    // Entrar a mano fija la faena del enlace recordado; volver al RUT la deja a quien la derive de él.
    if (!hasFaenaParam && access) setWorksiteId(manual ? "" : access.worksiteId)
  }

  const draft = useLocalFormDraft({ formKey: DRAFT_KEY, userId: null, mode: "session", maxAgeMs: DRAFT_MAX_AGE_MS })
  const draftRef = React.useRef(draft)
  React.useEffect(() => { draftRef.current = draft })
  // «Faltan respuestas obligatorias.» queda en pantalla hasta que se resuelve: con el envío ya rechazado una vez, cada
  // cambio de respuesta revalida y retira el aviso (y los errores de campo) cuando lo que faltaba ya está (F89).
  const missingShownRef = React.useRef(false)
  const buildPayloadRef = React.useRef<(() => ReturnType<typeof buildPayload>) | null>(null)

  const [tipoTrabajo, setTipoTrabajo] = React.useState("")
  const [cambioPlanificado, setCambioPlanificado] = React.useState<"" | "si" | "no">("")
  const [cambioDescripcion, setCambioDescripcion] = React.useState("")
  const [peligroNoControlado, setPeligroNoControlado] = React.useState<"" | "si" | "no">("")
  const [peligroDescripcion, setPeligroDescripcion] = React.useState("")
  const [controles, setControles] = React.useState<string[]>([])
  const [seguroComenzar, setSeguroComenzar] = React.useState<"" | "si" | "no">("")
  const [comp, setComp] = React.useState<Record<string, string>>({})

  const [errors, setErrors] = React.useState<Record<string, string[]>>({})
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [stopReasons, setStopReasons] = React.useState<PpaStopReason[]>([])
  const [savedSubmissionId, setSavedSubmissionId] = React.useState<string | null>(null)

  // La acción pública de verificación por RUT no devuelve el nombre de la
  // faena (minimización de PII — ver findWorkerByRutAction), solo su id.
  // El nombre se resuelve acá contra `worksites` (ya público, es la misma
  // lista que alimenta el <Select> del modo manual) para poder mostrar
  // confirmación tanto si la faena vino de ?faena= como si se derivó del RUT.
  // OFF-6: guarda el avance en la pestaña. Vacío no se guarda: el primer render no debe pisar un borrador aún sin leer.
  const snapshot = JSON.stringify({
    manual: identity.manual, rutSearch: identity.rutSearch, workerId: identity.workerId,
    matchedName: identity.matchedWorker?.name ?? "", worksiteId, workPermitId,
    workerName: identity.workerName, workerRut: identity.workerRut, workerCompany: identity.workerCompany,
    tipoTrabajo, cambioPlanificado, cambioDescripcion, peligroNoControlado, peligroDescripcion,
    controles, seguroComenzar,
    ...Object.fromEntries(Object.entries(comp).map(([k, v]) => [COMP_PREFIX + k, v])),
  })
  React.useEffect(() => {
    const { manual: m, worksiteId: w, ...rest } = JSON.parse(snapshot) as Record<string, unknown>
    const hasContent = Object.values(rest).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
    if (hasContent) draftRef.current.save({ manual: m, worksiteId: w, ...rest })
  }, [snapshot])

  // Va antes de la revalidación: los efectos corren en orden y ésta debe leer el payload de ESTE render.
  React.useEffect(() => { buildPayloadRef.current = buildPayload })
  React.useEffect(() => {
    if (!missingShownRef.current || !buildPayloadRef.current) return
    const parsed = ppaSubmitSchema.safeParse(buildPayloadRef.current())
    if (parsed.success) {
      missingShownRef.current = false
      toast.dismiss(TOAST_ID)
      setErrors({})
    } else {
      setErrors(parsed.error.flatten().fieldErrors as Record<string, string[]>)
    }
  }, [snapshot])

  const restoredDraft = draft.restored
  const restoreOnce = React.useRef(false)
  const { restoreIdentity } = identity
  React.useEffect(() => {
    if (!restoredDraft || restoreOnce.current) return
    restoreOnce.current = true
    const v = restoredDraft.values
    const str = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "")
    const yn = (k: string) => (v[k] === "si" || v[k] === "no" ? (v[k] as "si" | "no") : "")
    // Con enlace abierto la faena es la del enlace; sin él, la que derivó el RUT.
    const savedWorksite = hasFaenaParam ? initialWorksiteId : str("worksiteId")
    if (!hasFaenaParam && savedWorksite && worksites.some((w) => w.id === savedWorksite)) setWorksiteIdRaw(savedWorksite)
    if (str("workPermitId")) setWorkPermitId(str("workPermitId"))
    restoreIdentity({
      manual: v.manual === true,
      rutSearch: str("rutSearch"),
      workerId: str("workerId"),
      matched: str("workerId") && str("matchedName")
        ? { id: str("workerId"), name: str("matchedName"), rut: null, position: null, worksiteId: savedWorksite }
        : null,
      workerName: str("workerName"),
      workerRut: str("workerRut"),
      workerCompany: str("workerCompany"),
    })
    setTipoTrabajo(str("tipoTrabajo"))
    setCambioPlanificado(yn("cambioPlanificado"))
    setCambioDescripcion(str("cambioDescripcion"))
    setPeligroNoControlado(yn("peligroNoControlado"))
    setPeligroDescripcion(str("peligroDescripcion"))
    setControles(Array.isArray(v.controles) ? (v.controles as string[]) : [])
    setSeguroComenzar(yn("seguroComenzar"))
    setComp(Object.fromEntries(
      Object.entries(v).filter(([k, x]) => k.startsWith(COMP_PREFIX) && typeof x === "string")
        .map(([k, x]) => [k.slice(COMP_PREFIX.length), x as string]),
    ))
  }, [restoredDraft, restoreIdentity, hasFaenaParam, initialWorksiteId, worksites])

  const resolvedWorksiteName = worksites.find((w) => w.id === worksiteId)?.name ?? ""

  function toggleControl(value: string) {
    setControles((prev) =>
      prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value],
    )
  }

  function buildAnswers(): PpaAnswers {
    return {
      tipoTrabajo,
      cambioPlanificado: cambioPlanificado as "si" | "no",
      cambioDescripcion: cambioDescripcion || undefined,
      peligroNoControlado: peligroNoControlado as "si" | "no",
      peligroDescripcion: peligroDescripcion || undefined,
      controles,
      seguroComenzar: seguroComenzar as "si" | "no",
      complementarias: comp,
    }
  }

  function buildPayload() {
    const name = manual ? identity.workerName.trim() : (identity.matchedWorker?.name ?? "")
    const rut = manual ? identity.workerRut.trim() : identity.rutSearch.trim()
    return {
      // Clave de idempotencia por intento de envío: la comparte el envío
      // directo y el respaldo en la cola offline, así un fallo de red tras el
      // commit del servidor reenvía el MISMO PPA en vez de duplicarlo.
      clientSubmissionId: createPpaSubmissionId(),
      worksiteId,
      // PPA-001: el token viaja con el envío (también cuando queda en la cola
      // offline) porque es lo único que acredita la faena del enlace. Sólo se
      // manda si la faena sigue siendo la que el enlace acreditó: si el
      // trabajador se identificó por RUT y su faena es otra, el token ya no
      // corresponde y la acredita el catálogo.
      // PPA-4: sin enlace abierto, el que este teléfono recuerda acredita su faena.
      accessToken: linkAccess && worksiteId === linkAccess.worksiteId ? linkAccess.token
        : rememberedAccess && worksiteId === rememberedAccess.worksiteId ? rememberedAccess.token
        : undefined,
      workPermitId: workPermitId || undefined,
      workerId: manual ? undefined : identity.workerId || undefined,
      workerName: name,
      workerRut: rut || undefined,
      workerCompany: identity.workerCompany || undefined,
      tipoTrabajo,
      cambioPlanificado: cambioPlanificado as "si" | "no",
      cambioDescripcion,
      peligroNoControlado: peligroNoControlado as "si" | "no",
      peligroDescripcion,
      controles,
      seguroComenzar: seguroComenzar as "si" | "no",
      complementarias: comp,
    }
  }

  // Muestra la confirmación de guardado offline sin navegar. router.push a
  // "/ppa?saved=offline" requiere un roundtrip RSC al servidor para el nuevo
  // searchParam — sin red ese roundtrip falla, cae a navegación de documento
  // completo, y el Service Worker (que solo cachea "/ppa" sin query) sirve su
  // fallback offline genérico en vez del formulario/confirmación real. Un
  // flag de estado local evita la navegación por completo (no se usa
  // history.pushState: escribir el historial fuera de next/navigation puede
  // desincronizar el estado interno del router de App Router).
  function showOfflineSaved(submissionId: string) {
    setSavedSubmissionId(submissionId)
  }

  function doSubmit() {
    setConfirmOpen(false)
    const payload = buildPayload()
    // Sólo la faena (nunca datos del trabajador): el aviso de estado de esta app
    // le dice a TI de qué faena es el teléfono. Se guarda aunque el envío falle o
    // quede en la cola, porque el teléfono está en esa faena igual.
    try {
      if (payload.worksiteId) localStorage.setItem(PPA_WORKSITE_KEY, payload.worksiteId)
    } catch { /* sin almacenamiento: el aviso sale sin faena */ }

    startTransition(async () => {
      if (!online) {
        try {
          await enqueue(payload)
        } catch {
          toast.error("No se pudo guardar offline. Verifica el almacenamiento del navegador.", { id: TOAST_ID })
          return
        }
        toast.success(
          "PPA guardado offline. Se enviará automáticamente cuando vuelva la conexión.",
          { duration: 6000, id: TOAST_ID },
        )
        draftRef.current.clear()
        showOfflineSaved(payload.clientSubmissionId)
        return
      }

      try {
        const res = await submitPpaAction(payload)
        if (res.ok && res.data?.token) {
          // El toaster vive fuera de la página: sin esto, un aviso anterior
          // quedaba encima del resultado «Puede iniciar el trabajo».
          toast.dismiss()
          draftRef.current.clear()
          router.push(`/ppa/result/${res.data.token}`)
        } else {
          if (res.message && PPA_NOT_ACCREDITED_RE.test(res.message)) setRemembered(null)
          if (res.fieldErrors) setErrors(res.fieldErrors)
          toast.error(res.message ?? "No se pudo enviar el PPA.", { id: TOAST_ID })
        }
      } catch (e) {
        const isNetworkError = e instanceof TypeError && /fetch|network/i.test(e.message)
        if (!isNetworkError) {
          toast.error(e instanceof Error ? e.message : "No se pudo enviar el PPA.", { id: TOAST_ID })
          return
        }
        try {
          await enqueue(payload)
        } catch {
          toast.error("Error de red y no se pudo guardar offline. Intenta más tarde.", { id: TOAST_ID })
          return
        }
        toast.warning(
          "Error de red. Tu PPA se ha guardado localmente y se enviará cuando vuelva la conexión.",
          { duration: 6000, id: TOAST_ID },
        )
        draftRef.current.clear()
        showOfflineSaved(payload.clientSubmissionId)
      }
    })
  }

  function onSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    const payload = buildPayload()
    const parsed = ppaSubmitSchema.safeParse(payload)
    if (!parsed.success) {
      setErrors(parsed.error.flatten().fieldErrors as Record<string, string[]>)
      missingShownRef.current = true
      toast.error("Faltan respuestas obligatorias.", { id: TOAST_ID })
      return
    }
    missingShownRef.current = false
    toast.dismiss(TOAST_ID)
    const evaluation = evaluatePpa(buildAnswers())
    if (evaluation.stop) {
      setStopReasons(evaluation.reasons)
      setConfirmOpen(true)
      return
    }
    doSubmit()
  }

  const err = (k: string) => errors[k]?.[0]

  return {
    worksiteId, setWorksiteId,
    workPermitId, setWorkPermitId,
    rutSearch: identity.rutSearch, setRutSearch: identity.setRutSearch,
    searchingWorker: identity.searchingWorker,
    matchedWorker: identity.matchedWorker,
    manual, manualAllowed, lockWorksite,
    draftStatus: draft.status, draftSavedAt: draft.savedAt,
    workerName: identity.workerName, setWorkerName: identity.setWorkerName,
    workerRut: identity.workerRut, setWorkerRut: identity.setWorkerRut,
    workerCompany: identity.workerCompany, setWorkerCompany: identity.setWorkerCompany,
    tipoTrabajo, setTipoTrabajo,
    cambioPlanificado, setCambioPlanificado,
    cambioDescripcion, setCambioDescripcion,
    peligroNoControlado, setPeligroNoControlado,
    peligroDescripcion, setPeligroDescripcion,
    controles, toggleControl,
    seguroComenzar, setSeguroComenzar,
    comp, setComp,
    errors, confirmOpen, setConfirmOpen,
    stopReasons, pending,
    resolvedWorksiteName, online,
    savedOffline: savedSubmissionId !== null,
    savedSubmissionId,
    err,
    handleVerifyRut: identity.handleVerifyRut,
    onSubmit,
    toggleManual,
    resetIdentity: identity.resetIdentity,
    doSubmit,
  }
}
