"use client"

import * as React from "react"
import { isOfflineFailure } from "@/lib/hooks/use-operation"
import { useRutIdentity, type RutIdentityResult } from "@/lib/hooks/use-rut-identity"
import { getTaeIdentity, saveTaeIdentity, type CachedTaeIdentity, type TaeIdentityRole } from "@/lib/pwa/tae-offline-queue"
import { FIELD_REQUEST_TIMEOUT_MS } from "./request-timeout"
import type { IdentityTransport } from "./types"

export interface TaeMatchedWorker {
  id: string
  name: string
}

/**
 * La verificación guardada lleva el alias de la carga en la que se hizo
 * (UIUX-95). El caché de IndexedDB vive por faena y punto de carga, así que sin
 * este sello la carga siguiente —al reabrir la PWA— nacía con el conductor y el
 * supervisor de la anterior ya «Verificado», viajaba con su `workerId` y sin
 * `manualIdentity`, y nadie veía el aviso de revisión que sí genera escribir el
 * nombre a mano.
 */
type StoredIdentity = CachedTaeIdentity & { loadAlias?: string }

const OFFLINE_IDENTITY_MESSAGE = "Sin conexión. Completa el nombre manualmente; quedará observado para revisión."
const TIMEOUT_IDENTITY_MESSAGE = "La conexión no respondió. Completa el nombre manualmente; quedará observado para revisión."

/**
 * Qué decirle al operador cuando la consulta del RUT ni siquiera obtuvo respuesta.
 * Antes todo fallo de red decía «No se pudo verificar el RUT», que suena a RUT
 * inexistente: sin señal la persona reintentaba en vez de escribir el nombre
 * (revisión 2026-12-08, baja). El corte por tiempo es la señal «colgada»: hay
 * barras, pero no pasa tráfico.
 */
function connectionFailureMessage(error: unknown): string {
  if (isOfflineFailure(error)) return OFFLINE_IDENTITY_MESSAGE
  const name = typeof error === "object" && error !== null && "name" in error ? (error as { name: unknown }).name : null
  if (name === "TimeoutError" || name === "AbortError") return TIMEOUT_IDENTITY_MESSAGE
  return "No se pudo verificar el RUT"
}

/** Verificación por RUT reutilizable offline (Fase 0: el conductor completa el formulario).
 *  La máquina de verificación vive en `useRutIdentity`; acá queda el backend
 *  de la carga en terreno: el `transport` dice a qué endpoint consultar (enlace
 *  QR o sesión autenticada) y el caché offline se guarda por `scopeKey`.
 *  Sin `transport` no hay consulta posible y el operador escribe el nombre.
 *
 *  `loadAlias` liga la verificación a la carga en curso: al empezar otra, la
 *  identidad guardada deja de valer y la persona vuelve a identificarse.
 *
 *  `restoredWorkerId` es el trabajador que el borrador recuperado dice tener
 *  verificado en esta carga (revisión 2026-12-08, M4): sin él, recargar la
 *  página perdía la verificación y, sin red, la carga salía «observada». Sólo
 *  se acepta si el caché —que únicamente escribe una respuesta del servidor—
 *  tiene esa misma persona sellada con el mismo alias; el borrador no puede
 *  verificar a nadie por su cuenta. */
export function useFieldIdentity(
  role: TaeIdentityRole,
  transport: IdentityTransport | null,
  scopeKey: string | null,
  loadAlias: string,
  restoredWorkerId: string | null = null,
) {
  const url = transport?.url
  const buildBody = transport?.body
  const verifyByRut = React.useCallback(
    async (rut: string): Promise<RutIdentityResult<TaeMatchedWorker>> => {
      if (!url || !buildBody) return { ok: false, message: "No se pudo verificar el RUT" }
      let response: Response
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildBody(rut)),
          signal: AbortSignal.timeout(FIELD_REQUEST_TIMEOUT_MS),
        })
      } catch (error) {
        return { ok: false, message: connectionFailureMessage(error) }
      }
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({})) as { message?: string }
        return { ok: false, message: errBody.message ?? "No se pudo verificar el RUT" }
      }
      const body = await response.json() as { ok: boolean; data?: TaeMatchedWorker; message?: string }
      if (body.ok && body.data) return { ok: true, matched: body.data }
      return { ok: false, message: body.message ?? "No se pudo verificar el RUT" }
    },
    [url, buildBody],
  )
  // Sólo vale la verificación hecha en esta misma carga y que el borrador sigue
  // dando por buena: la de la carga anterior, o la que se descartó con «Cambiar»
  // antes de recargar, se ignoran.
  const loadCached = React.useCallback(async () => {
    if (!scopeKey || !restoredWorkerId) return null
    const cached = await getTaeIdentity(scopeKey, role).catch(() => null) as StoredIdentity | null
    if (!cached || cached.loadAlias !== loadAlias || cached.id !== restoredWorkerId) return null
    return { id: cached.id, name: cached.name }
  }, [scopeKey, role, loadAlias, restoredWorkerId])
  const identity = useRutIdentity<TaeMatchedWorker>({
    verify: verifyByRut,
    loadMatched: loadCached,
    clearMatchedOnEdit: true,
    onMatched: React.useCallback(async (matched: TaeMatchedWorker) => {
      if (!scopeKey) return
      const record: StoredIdentity = { id: matched.id, name: matched.name, loadAlias }
      await saveTaeIdentity(scopeKey, role, record)
    }, [scopeKey, role, loadAlias]),
    messages: {
      success: "Identidad verificada",
      notFound: "No se pudo verificar el RUT",
      error: () => navigator.onLine ? "Error al verificar el RUT" : OFFLINE_IDENTITY_MESSAGE,
    },
  })
  // `identity.verify` NO es estable: cambia con cada RUT escrito. Memorizar el
  // envoltorio sólo con `transport` dejaba congelada la versión del primer
  // pintado, con el RUT vacío, y «Verificar» no consultaba nada (revisión
  // 2026-12-08).
  const runVerify = identity.verify
  const verify = React.useCallback(async () => {
    if (!transport) return
    await runVerify()
  }, [transport, runVerify])
  return {
    rut: identity.rut,
    setRut: identity.setRut,
    verifying: identity.verifying,
    matched: identity.matched,
    verify,
    clear: identity.clear,
  }
}

export type FieldIdentity = ReturnType<typeof useFieldIdentity>
