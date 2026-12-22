import { createHash } from "node:crypto"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { systemSettings } from "@/db/schema"
import { operators, tariffUrl } from "./catalog"
import hashes from "./rate-hashes.json"

export const rateWatchKey = "fleet.tolls.rateWatch"
const landing = "https://concesiones.mop.gob.cl/peajes-y-porticos/"
async function download(url: string) {
  const r = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw new Error("MOP no disponible")
  return r
}
// Only fetch the fixed MOP URLs. A discrepancy never publishes a new price.
export async function checkRateSources() {
  const [last] = await db.select().from(systemSettings).where(eq(systemSettings.key, rateWatchKey))
  if (last && Date.now() - Date.parse(last.updatedAt) < 7 * 86400000) return
  const index = await download(landing)
    .then((r) => r.text())
    .catch(() => "")
  const alerts: string[] = []
  if (!index) alerts.push("No se pudo consultar el índice del MOP.")
  for (const [account, [name]] of Object.entries(operators)) {
    const url = tariffUrl(account)
    const file = url.split("/").pop() as keyof typeof hashes
    try {
      if (index && !index.includes(url)) {
        alerts.push(name + " cambió de publicación.")
        continue
      }
      const data = await (await download(url)).arrayBuffer()
      if (createHash("sha256").update(new Uint8Array(data)).digest("hex") !== hashes[file])
        alerts.push(name + " cambió de documento.")
    } catch {
      alerts.push("Revisar la fuente de " + name + ".")
    }
  }
  const value = alerts.join(" "),
    updatedAt = new Date().toISOString()
  await db
    .insert(systemSettings)
    .values({ key: rateWatchKey, value, updatedAt })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt } })
}
