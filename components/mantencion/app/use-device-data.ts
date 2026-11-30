"use client"

import { useEffect, useMemo, useState } from "react"
import { getAccount, listAccounts } from "@/lib/mantencion/client/accounts"
import { loadStoredCatalog } from "@/lib/mantencion/client/catalog-sync"
import { subscribe, type MantTopic } from "@/lib/mantencion/client/events"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { listQueue } from "@/lib/mantencion/client/queue"
import { isOnline } from "@/lib/mantencion/client/signal"
import type { DeviceAccount, QueueItem, StoredCatalog } from "@/lib/mantencion/client/types"
import type { AppData } from "./app-context"

/**
 * Los temas que cambian lo que la app muestra. «drafts» no está: los borradores no viven en `AppData`, y el autoguardado
 * (cada ~400 ms mientras se escribe) rehacía el catálogo entero y todas las filas de equipos (UI-APP-14).
 */
const TOPICS: MantTopic[] = ["queue", "accounts", "catalog", "signal"]

interface Loaded {
  userId: string
  account: DeviceAccount
  accounts: DeviceAccount[]
  stored: StoredCatalog | null
  queue: QueueItem[]
}

/**
 * Lee de IndexedDB lo que la app muestra y se vuelve a leer cuando algo avisa
 * (cola, cuentas, catálogo, señal). IndexedDB es la única fuente de verdad: una
 * pantalla nunca guarda una copia propia de la cola.
 */
export function useDeviceData(activeUserId: string | null, base: { deviceId: string; appVersion: string } | null): { data: AppData | null; readError: boolean } {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  /** IndexedDB no se pudo leer: la app dice que no abre y da «Reintentar», en vez de quedarse en «Preparando la app…» (UI-APP-4). */
  const [readError, setReadError] = useState(false)
  const [tick, setTick] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const offs = TOPICS.map((topic) => subscribe(topic, () => setTick((n) => n + 1)))
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => { offs.forEach((off) => off()); clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!activeUserId) return
    let cancelled = false
    void (async () => {
      const [account, accounts, stored, queue] = await Promise.all([getAccount(activeUserId), listAccounts(), loadStoredCatalog(activeUserId), listQueue()])
      if (cancelled) return
      setReadError(false)
      if (account) setLoaded({ userId: activeUserId, account, accounts, stored, queue })
    })().catch(() => { if (!cancelled) setReadError(true) })
    return () => { cancelled = true }
  }, [activeUserId, tick])

  // El catálogo y la cola son del equipo entero (lecturas pendientes de cualquier cuenta cuentan), pero lo que se muestra es de la cuenta activa.
  const rows = useMemo(() => (loaded ? buildRows(loaded.stored, loaded.queue) : []), [loaded])

  const data = useMemo(() => {
    if (!loaded || !base || loaded.userId !== activeUserId) return null
    return { deviceId: base.deviceId, appVersion: base.appVersion, account: loaded.account, accounts: loaded.accounts, stored: loaded.stored, rows, queue: loaded.queue, online: isOnline(), now }
  // `tick` fuerza releer `isOnline()` (es estado de módulo, no de React).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, base, rows, now, activeUserId, tick])
  return { data, readError }
}
