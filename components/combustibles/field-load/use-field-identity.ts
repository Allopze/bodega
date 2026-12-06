"use client"

import * as React from "react"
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

/** Verificación por RUT reutilizable offline (Fase 0: el conductor completa el formulario).
 *  La máquina de verificación vive en `useRutIdentity`; acá queda el backend
 *  de la carga en terreno: el `transport` dice a qué endpoint consultar (enlace
 *  QR o sesión autenticada) y el caché offline se guarda por `scopeKey`.
 *  Sin `transport` no hay consulta posible y el operador escribe el nombre.
 *
 *  `loadAlias` liga la verificación a la carga en curso: al empezar otra, la
 *  identidad guardada deja de valer y la persona vuelve a identificarse. */
export function useFieldIdentity(role: TaeIdentityRole, transport: IdentityTransport | null, scopeKey: string | null, loadAlias: string) {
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
      } catch {
        return { ok: false, message: "No se pudo verificar el RUT" }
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
  // Sólo vale la verificación hecha en esta misma carga: la de la anterior se ignora.
  const loadCached = React.useCallback(async () => {
    if (!scopeKey) return null
    const cached = await getTaeIdentity(scopeKey, role) as StoredIdentity | null
    if (!cached || cached.loadAlias !== loadAlias) return null
    return { id: cached.id, name: cached.name }
  }, [scopeKey, role, loadAlias])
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
      error: () => navigator.onLine
        ? "Error al verificar el RUT"
        : "Sin conexión. Completa el nombre manualmente; quedará observado para revisión.",
    },
  })
  const verify = React.useCallback(async () => {
    if (!transport) return
    await identity.verify()
    // identity.verify es estable (useCallback interno con deps propias);
    // se incluye en deps por completitud, no cambia entre renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport])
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
