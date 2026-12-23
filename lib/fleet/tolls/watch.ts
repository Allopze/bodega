/**
 * Tarifas al día sin que nadie las cargue. Una vez al día el cron `fleet-tolls` abre la página de tarifarios del MOP,
 * lee los documentos nuevos o reemplazados y publica un catálogo con sus precios (`tariffs.ts`).
 *
 * Lo que no se puede leer con seguridad no se publica: queda anotado como problema, se avisa y se reintenta cada día
 * hasta que se lea o hasta que alguien cargue a mano las tarifas de esa concesionaria.
 */
import { createHash } from "node:crypto"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { systemSettings, tollCatalogs } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import { catalogSchema, type Catalog } from "./catalog"
import { operators } from "./options"
import { currentCatalog } from "./sync"
import { applyTariff, LAYOUTS, pdfItems, readTariff, TariffError } from "./tariffs"

/** Autor de los catálogos que publica el cron. */
export const TARIFF_AUTHOR = "mop"
export const tariffKey = "fleet.tolls.tariffs"
const landing = "https://concesiones.mop.gob.cl/peajes-y-porticos/"
// Sólo se bajan documentos de la carpeta de publicaciones del MOP; el orden alfabético es el de publicación.
const DOCUMENT = /https:\/\/concesiones\.mop\.gob\.cl\/uploads\/sites\/4\/20\d\d\/\d\d\/[\w-]+\.pdf/g
const MAX_BYTES = 10 * 1024 * 1024

export type TariffEntry = {
  url?: string
  /** Huella del último documento cuyos precios están en el catálogo, y cuándo se leyó. */
  sha?: string
  at?: string
  /** Por qué el documento publicado hoy no se pudo pasar al catálogo, y su huella. */
  problem?: string
  problemSha?: string
}
/** `failedSince`: desde cuándo el sitio no responde, entero o en alguno de sus documentos. */
export type TariffState = { checkedAt?: string; failedSince?: string; accounts: Record<string, TariffEntry> }

export async function tariffState(): Promise<TariffState> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, tariffKey))
  return row ? (JSON.parse(row.value) as TariffState) : { accounts: {} }
}

async function saveState(state: TariffState) {
  const value = JSON.stringify(state)
  await db
    .insert(systemSettings)
    .values({ key: tariffKey, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date().toISOString() } })
}

/** Lo que impide tener las tarifas al día, en frases para mostrar. */
export const tariffProblems = (state: TariffState) =>
  Object.entries(state.accounts).flatMap(([account, { problem }]) => (problem ? [`${operators[account]![0]}: ${problem}.`] : []))

async function download(url: string) {
  const response = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`El MOP respondió ${response.status}`)
  const data = new Uint8Array(await response.arrayBuffer())
  if (data.byteLength > MAX_BYTES) throw new Error("El documento es demasiado grande")
  return data
}

/** Revisa el MOP una vez al día, o en el acto con `force`. Devuelve las concesionarias cuyas tarifas cambiaron. */
export async function checkTariffs(now = new Date(), force = false): Promise<{ state: TariffState; loaded: string[] }> {
  const state = await tariffState()
  const today = todayInChile(now)
  if (!force && state.checkedAt && todayInChile(state.checkedAt) === today) return { state, loaded: [] }

  const at = now.toISOString()
  const page = await download(landing).then((data) => new TextDecoder().decode(data), () => null)
  const links = page?.match(DOCUMENT) ?? []
  if (!links.length) {
    const next = { ...state, checkedAt: at, failedSince: state.failedSince ?? at }
    await saveState(next)
    return { state: next, loaded: [] }
  }

  const { id, catalog: current } = await currentCatalog()
  let catalog = current
  let failed = false
  const loaded: string[] = []
  const accounts: TariffState["accounts"] = {}
  for (const [account, { file }] of Object.entries(LAYOUTS)) {
    const { problem: _, problemSha: __, ...entry } = state.accounts[account] ?? {}
    const url = links.filter((link) => file.test(link)).sort().at(-1)
    const data = url && (await download(url).catch(() => null))
    if (data === null) {
      // Una falla de red no dice nada del documento: queda lo que había.
      failed = true
      accounts[account] = state.accounts[account] ?? {}
      continue
    }
    const sha = data && createHash("sha256").update(data).digest("hex")
    try {
      if (!url || !data) throw new TariffError("su tarifario no aparece en la página del MOP")
      if (sha !== entry.sha) {
        const tariff = readTariff(account, await pdfItems(data))
        // En enero el MOP puede seguir mostrando el año anterior: no hay nada que cargar todavía.
        if (tariff.year >= Number(today.slice(0, 4))) {
          const result = applyTariff(catalog, account, tariff, { source: url, today, replace: entry.sha !== undefined })
          catalog = result.catalog
          if (result.changed) loaded.push(account)
        }
      }
      accounts[account] = sha === entry.sha ? { ...entry, url } : { url, sha: sha as string, at }
    } catch (error) {
      if (!(error instanceof TariffError)) logger.warn("[peajes/tarifas] no se pudo abrir el tarifario", { account, url, error })
      accounts[account] = {
        ...entry,
        ...(url && { url }),
        problem: error instanceof TariffError ? error.message : "no se pudo abrir su tarifario",
        ...(sha && { problemSha: sha }),
      }
    }
  }

  if (loaded.length) {
    // Alguien publicó un catálogo mientras se leía: se deja para la próxima corrida, sobre el suyo.
    if ((await currentCatalog()).id !== id) return { state, loaded: [] }
    await db.insert(tollCatalogs).values({ id: nanoid(), author: TARIFF_AUTHOR, catalog: catalogSchema.parse(catalog) })
    logger.info("[peajes/tarifas] tarifas nuevas del MOP", { accounts: loaded })
  }
  const next = { checkedAt: at, ...(failed && { failedSince: state.failedSince ?? at }), accounts }
  await saveState(next)
  return { state: next, loaded }
}

/** Una persona publicó tarifas de estas concesionarias: el documento que no se pudo leer queda resuelto. */
export async function settleTariffs(before: Catalog, after: Catalog) {
  const state = await tariffState()
  const rates = (catalog: Catalog, account: string) => JSON.stringify(catalog.points.filter((p) => p.account === account).map((p) => [p.id, p.rates]))
  const settled = Object.entries(state.accounts).filter(([account, entry]) => entry.problem && rates(before, account) !== rates(after, account))
  if (!settled.length) return
  for (const [account, { problem: _, problemSha, ...entry }] of settled)
    state.accounts[account] = problemSha ? { ...entry, sha: problemSha, at: new Date().toISOString() } : entry
  await saveState(state)
}
