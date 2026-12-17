"use server"

import { safeActionMessage } from "@/lib/action-error"

import { createPpaSubmission, findWorkerByRut, verifyPpaWorksiteAccessToken } from "@/lib/services/ppa"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { ppaSubmitSchema, type ActionState } from "@/lib/validation/ppa"
import { z } from "zod"
import { logger } from "@/lib/logger"
import { resolveTrustedClientIp } from "@/lib/security/login-rate-limit-ip"
import { headers } from "next/headers"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"
import {
  PUBLIC_IDENTITY_LOOKUP_QUOTA_MESSAGE,
  PUBLIC_IDENTITY_LOOKUP_UNIFORM_MESSAGE,
  consumePublicIdentityLookupQuota,
  settleUniformIdentityLookupLatency,
} from "@/lib/security/public-identity-lookup"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { cleanRut, validateRut } from "@/lib/rut"

/**
 * Cuotas del envío público (S-PPA-01). Hay que pasar todas las que corresponden:
 *
 * - Identidad (workerId / RUT normalizado): buena para la UX, porque aísla a
 *   cada trabajador de sus compañeros tras un NAT compartido. Pero es el propio
 *   cliente quien la declara — `workerId` es opcional y libre —, así que por sí
 *   sola no limita nada: rotarla da escrituras ilimitadas sin autenticación.
 *   Sin identidad (identificación manual sin RUT) no se aplica: antes caía a la
 *   IP con su tope de 5 cada 15 min y dejaba esperando al sexto trabajador de
 *   una faena que comparte teléfono o red, más estricta que la propia cuota de
 *   IP pensada para la faena entera (2026-12-17).
 * - IP: es la única que el cliente no puede rotar. Cuenta también los envíos
 *   exitosos (`consumeFixedWindowLimit`; `recordFailure` sólo servía cuando el
 *   "intento" era un fallo de login).
 *
 * La de IP tiene dos medidas (PPA-6, F23). Una faena entera sale a internet por
 * una sola IP y a la hora de entrada todos envían a la vez: 30 cada 5 minutos
 * dejaba afuera a los últimos. Pero subir el umbral para todos regalaría
 * escritura sin autenticar. Por eso sólo sube para quien trae un enlace de faena
 * que el SERVIDOR verificó (HMAC, sin tocar la base): es el único dato que el
 * cliente no puede inventar, y de paso permite un techo por faena que una IP
 * nueva no esquiva. Sin enlace (el trabajador acreditado por su RUT) rige la
 * cuota estrecha de siempre.
 *
 * El techo por faena sólo existe para el enlace verificado: sobre un `worksiteId`
 * sin verificar, cualquiera podría agotar el de otra faena.
 */
const SUBMIT_IDENTITY_QUOTA = { maxAttempts: 5, lockMs: 15 * 60 * 1000 }
const SUBMIT_IP_QUOTA = { maxAttempts: 30, lockMs: 5 * 60 * 1000 }
const SUBMIT_IP_LINK_QUOTA = { maxAttempts: 150, lockMs: 5 * 60 * 1000 }
const SUBMIT_WORKSITE_QUOTA = { maxAttempts: 300, lockMs: 5 * 60 * 1000 }

/** Consultas por RUT con enlace verificado: por IP y faena, y el techo de la faena entera (misma lógica, PPA-6). */
const LOOKUP_IP_LINK_QUOTA = { maxAttempts: 120, lockMs: 15 * 60 * 1000 }
const LOOKUP_WORKSITE_QUOTA = { maxAttempts: 600, lockMs: 15 * 60 * 1000 }

/*
 * Mensajes de cuota agotada (F23): cada uno dice cuánto esperar y qué hacer mientras. Un trabajador al que se le acaba el
 * margen justo al iniciar el turno no tiene a quién preguntar, y no debe quedar con «espera» como única salida.
 */
const MINUTES = (ms: number) => ms / 60_000
const SUBMIT_IP_MESSAGE =
  `Se alcanzó el límite de envíos desde esta conexión. Intenta de nuevo en ${MINUTES(SUBMIT_IP_QUOTA.lockMs)} minutos. `
  + "Si estás en faena, abre el PPA desde el enlace o el QR de tu faena (tiene un límite mayor) o avisa a tu supervisor."
const SUBMIT_IP_LINK_MESSAGE =
  `Se alcanzó el límite de envíos desde esta conexión. Intenta de nuevo en ${MINUTES(SUBMIT_IP_LINK_QUOTA.lockMs)} minutos; `
  + "si no puedes esperar, avisa a tu supervisor antes de iniciar el trabajo."
const SUBMIT_WORKSITE_MESSAGE =
  `Se alcanzó el límite de envíos de tu faena. Intenta de nuevo en ${MINUTES(SUBMIT_WORKSITE_QUOTA.lockMs)} minutos; `
  + "si no puedes esperar, avisa a tu supervisor antes de iniciar el trabajo."
const SUBMIT_IDENTITY_MESSAGE =
  `Has enviado demasiados formularios. Por favor, intenta de nuevo en ${MINUTES(SUBMIT_IDENTITY_QUOTA.lockMs)} minutos. `
  + "Si necesitas iniciar ya el trabajo, avisa a tu supervisor."
const LOOKUP_IP_MESSAGE =
  `${PUBLIC_IDENTITY_LOOKUP_QUOTA_MESSAGE} Si estás en faena, abre el PPA desde el enlace o el QR de tu faena, o pídele el enlace a tu supervisor.`
const LOOKUP_LINK_MESSAGE =
  `${PUBLIC_IDENTITY_LOOKUP_QUOTA_MESSAGE} Si necesitas iniciar ya el trabajo, avisa a tu supervisor.`

/** La faena que el enlace del cliente acredita ante ESTE servidor, o `null` (sin enlace, con basura o sin AUTH_SECRET). */
function verifiedWorksiteLink(worksiteId: unknown, accessToken: unknown): string | null {
  if (typeof worksiteId !== "string" || !worksiteId) return null
  try {
    return verifyPpaWorksiteAccessToken(worksiteId, accessToken) ? worksiteId : null
  } catch {
    return null
  }
}

/** Deja rastro de una cuota agotada: para medir cuántos envíos por IP y ventana hay en una faena grande (F23). */
function warnQuotaExhausted(surface: "submit" | "lookup", quota: string, ip: string, worksiteId?: string) {
  logger.warn("[ppa] cuota pública agotada", { surface, quota, ip, worksiteId })
}

/**
 * Acción PÚBLICA (sin login). El trabajador envía el PPA. No usa guardPermission:
 * la validación de datos (Zod) y la pertenencia a faena son la única barrera.
 */
export async function submitPpaAction(
  input: z.infer<typeof ppaSubmitSchema>,
): Promise<ActionState & { data?: { token: string; resultado: string }; retryable?: boolean }> {
  // Antes de la cuota y de cualquier escritura: una PWA cacheada puede seguir
  // enviando después de que el módulo se apagó (o incluso sin red hasta que
  // recupera conexión), y el layout no protege a la acción.
  if (!await isRouteOperational("/prevencion/ppa")) {
    return { ok: false, message: "PPA Digital está inactivo temporalmente." }
  }
  const h = await headers()
  const clientIp = resolveTrustedClientIp(h)

  // La cuota por IP se consume SIEMPRE y antes de validar: un payload basura
  // repetido también es escritura no autenticada contra la base. La medida
  // (estrecha o de enlace) se decide con lo que el servidor puede verificar de
  // un payload que aún no se validó: `input` es entrada del cliente sin forma
  // garantizada, por eso se lee con cuidado.
  const rawInput = (input ?? {}) as { worksiteId?: unknown; accessToken?: unknown }
  const linkedWorksiteId = verifiedWorksiteLink(rawInput.worksiteId, rawInput.accessToken)
  // `retryable`: agotar una cuota no dice nada del PPA, sólo hay que esperar; la cola sin señal no debe darlo por rechazado.
  if (linkedWorksiteId) {
    if (!(await consumeFixedWindowLimit(`ppa-ip-token:${clientIp}`, SUBMIT_IP_LINK_QUOTA)).allowed) {
      warnQuotaExhausted("submit", "ip-token", clientIp, linkedWorksiteId)
      return { ok: false, message: SUBMIT_IP_LINK_MESSAGE, retryable: true }
    }
    if (!(await consumeFixedWindowLimit(`ppa-worksite:${linkedWorksiteId}`, SUBMIT_WORKSITE_QUOTA)).allowed) {
      warnQuotaExhausted("submit", "worksite", clientIp, linkedWorksiteId)
      return { ok: false, message: SUBMIT_WORKSITE_MESSAGE, retryable: true }
    }
  } else if (!(await consumeFixedWindowLimit(`ppa-ip:${clientIp}`, SUBMIT_IP_QUOTA)).allowed) {
    warnQuotaExhausted("submit", "ip", clientIp)
    return { ok: false, message: SUBMIT_IP_MESSAGE, retryable: true }
  }

  const parsed = ppaSubmitSchema.safeParse(input)
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revisa los campos del formulario.",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  // Identidad estable (id de la lista controlada, luego RUT normalizado —ya
  // validado con dígito verificador por el schema—). Sin ninguna de las dos no
  // hay persona a la que cuidar: ese envío ya pasó por la cuota de IP (y la de
  // la faena, con enlace), que son las que el cliente no puede rotar.
  const identity = parsed.data.workerId
    || (parsed.data.workerRut ? cleanRut(parsed.data.workerRut) : "")
  if (identity) {
    const identityQuota = await consumeFixedWindowLimit(`ppa:${identity}`, SUBMIT_IDENTITY_QUOTA)
    if (!identityQuota.allowed) {
      warnQuotaExhausted("submit", "identity", clientIp, linkedWorksiteId ?? undefined)
      return { ok: false, message: SUBMIT_IDENTITY_MESSAGE, retryable: true }
    }
  }

  try {
    const { token, submission } = await createPpaSubmission(parsed.data)
    revalidateOperationalViews(["/prevencion/ppa"])
    return {
      ok: true,
      message: submission.resultado === "detenido"
        ? "Trabajo detenido. Comuníquese con su supervisor."
        : "Puede iniciar el trabajo de forma segura.",
      data: { token, resultado: submission.resultado },
    }
  } catch (e) {
    logger.error("[ppa] submit failed", e)
    return { ok: false, message: safeActionMessage(e, "No se pudo enviar el PPA.") }
  }
}

/**
 * Identifica al trabajador por RUT y deriva su faena (sin elegirla). `access` es el enlace de faena con que se abrió el
 * PPA (o el que el teléfono recuerda): sólo cambia la CUOTA, y sólo si el servidor lo verifica (PPA-6); la búsqueda y la
 * respuesta son las mismas con o sin él.
 */
export async function findWorkerByRutAction(
  rut: string,
  access?: { worksiteId: string; accessToken: string },
): Promise<{
  ok: boolean
  worker?: { id: string; name: string; rut: null; position: null; worksiteId: string }
  message?: string
}> {
  if (!rut) return { ok: false, message: "Ingresa tu RUT." }

  if (!validateRut(rut)) {
    return { ok: false, message: "RUT inválido. Debe tener formato 12345678-9 o similar." }
  }

  /*
   * PPA-002 (auditoría 2026-09-14): esta acción respondía distinto según el RUT
   * existiera o no en la faena —"No se encontró ningún trabajador activo con
   * este RUT" contra un nombre enmascarado— y, peor, sólo el fallo consumía
   * cuota (`recordFailure`, 10 por IP): los aciertos eran gratis e ilimitados.
   * Quien probaba una lista de RUT plausibles confirmaba sin techo quién
   * trabaja en la faena.
   *
   * Ahora la cuota se consume ANTES de buscar, así que acertar cuesta lo mismo
   * que fallar; el rechazo usa el cuerpo uniforme compartido con
   * `/api/tae/identity` (COM-003), y ambas ramas comparten piso de latencia.
   * Se retiró `recordSuccessForTelemetry` sobre esta clave: escribía en la
   * misma fila que la ventana fija y refrescaba su `updatedAt`, con lo que la
   * ventana no habría vencido nunca.
   */
  const h = await headers()
  const clientIp = resolveTrustedClientIp(h)
  // F23: con un enlace de faena verificado la cuota es por IP y faena (más ancha) y hay un techo para la faena entera;
  // sin él rige la estrecha de siempre, que es la que acota la enumeración de RUT.
  const linkedWorksiteId = verifiedWorksiteLink(access?.worksiteId, access?.accessToken)
  if (linkedWorksiteId) {
    if (!await consumePublicIdentityLookupQuota(`ppa-lookup-faena:${clientIp}:${linkedWorksiteId}`, LOOKUP_IP_LINK_QUOTA)) {
      warnQuotaExhausted("lookup", "ip-worksite", clientIp, linkedWorksiteId)
      return { ok: false, message: LOOKUP_LINK_MESSAGE }
    }
    if (!await consumePublicIdentityLookupQuota(`ppa-lookup-worksite:${linkedWorksiteId}`, LOOKUP_WORKSITE_QUOTA)) {
      warnQuotaExhausted("lookup", "worksite", clientIp, linkedWorksiteId)
      return { ok: false, message: LOOKUP_LINK_MESSAGE }
    }
  } else if (!await consumePublicIdentityLookupQuota(`ppa-lookup:${clientIp}`)) {
    warnQuotaExhausted("lookup", "ip", clientIp)
    return { ok: false, message: LOOKUP_IP_MESSAGE }
  }

  const startedAt = Date.now()
  try {
    const worker = await findWorkerByRut(rut)
    if (!worker) {
      await settleUniformIdentityLookupLatency(startedAt)
      return { ok: false, message: PUBLIC_IDENTITY_LOOKUP_UNIFORM_MESSAGE }
    }
    // ponytail: minimizar PII expuesto en acción pública - solo primer nombre + inicial
    // apellido para identificación básica. No devolver RUT (ya lo tiene quien busca),
    // cargo completo, ni nombre de faena (el cliente lo infiere de `worksites`,
    // la misma lista pública que alimenta el <Select> del modo manual, usando
    // el worksiteId de abajo — ver resolvedWorksiteName en ppa-form.hooks.ts).
    const maskedName = `${worker.firstName} ${worker.lastName?.[0]}.`

    await settleUniformIdentityLookupLatency(startedAt)
    return {
      ok: true,
      worker: {
        id: worker.id,
        name: maskedName,
        rut: null, // No devolver RUT en respuesta pública
        position: null, // No devolver cargo en respuesta pública
        worksiteId: worker.worksiteId,
      },
    }
  } catch (e) {
    logger.error("[ppa] findWorkerByRut failed", e)
    // PPA-002: un error interno tampoco puede ser una tercera respuesta
    // distinguible; se devuelve el mismo cuerpo que "no identificado".
    await settleUniformIdentityLookupLatency(startedAt)
    return { ok: false, message: PUBLIC_IDENTITY_LOOKUP_UNIFORM_MESSAGE }
  }
}
