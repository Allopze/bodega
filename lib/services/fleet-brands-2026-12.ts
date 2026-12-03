/**
 * Normalización de marcas y modelos de la flota (2026-12). Una sola vez, por script
 * (`scripts/normalize-fleet-brands-2026-12.ts`).
 *
 * Qué cambia:
 * - `fuel_vehicles.brand`: una sola grafía por marca. «M BENZ», «Mercedes» y «MERCEDES BENZ» pasan a «Mercedes-Benz»;
 *   «CAT» a «Caterpillar»; las marcas en mayúsculas pasan a la grafía del fabricante. MAN, TCM y RAM se quedan así: es su nombre.
 * - `fuel_vehicles.model`: sólo palabras escritas en mayúsculas («ATEGO» → «Atego») y variantes del mismo modelo («Hi-Lux» y
 *   «Hilux», «950 G» y «950G»). Los códigos de modelo (TX, MEC, DCAB, 4X4) no se tocan. Los Ford son «Cargo NNNN».
 * - `mant_brands`: el catálogo de Mantención usa los mismos nombres. «Mercedes-Benz», que estaba duplicada de «Mercedes», se funde
 *   en ella (sus perfiles y reglas pasan a la que queda y la fila duplicada se borra), y «Mercedes» se renombra.
 *
 * Todo va en una transacción; la simulación corre lo mismo y se deshace. Cada cambio deja su fila de auditoría y una fila resumen
 * con la lista completa de antes y después.
 */

import { and, eq, sql } from "drizzle-orm"
import { type DB, type Tx } from "@/db"
import { fuelVehicles, mantBrands, mantEquipmentProfiles, mantScheduleBrandRules, users } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nameKey } from "@/lib/mantencion/normalize"

export const NORMALIZACION_ENTITY = "fleet_brand_normalization"
const MOTIVO = "Normalización de marcas y modelos de la flota (2026-12)"

/** Grafía de cada marca, por el texto exacto que hay hoy. Lo que no está aquí queda como está. */
export const MARCAS: Readonly<Record<string, string>> = {
  "M BENZ": "Mercedes-Benz", "MERCEDES BENZ": "Mercedes-Benz", "MERCEDES": "Mercedes-Benz", "Mercedes": "Mercedes-Benz", "Mercedes Benz": "Mercedes-Benz",
  "CAT": "Caterpillar",
  "FORD": "Ford", "Ford Cargo": "Ford", "FORD CARGO": "Ford",
  "FREIGHTLINER": "Freightliner",
  "SINOTRUCK": "Sinotruk", "SINOTRUK": "Sinotruk", "Sinotruck": "Sinotruk",
  "VOLKSWAGEN": "Volkswagen", "VOLVO": "Volvo", "HYSTER": "Hyster", "MAHINDRA": "Mahindra", "MITSUBISHI": "Mitsubishi",
  "SSANGYONG": "SsangYong", "FOTON": "Foton", "JOHN DEERE": "John Deere", "MASEY": "Massey Ferguson", "CASE": "Case",
  "INCONEC": "Inconec", "LIBERATO": "Liberato", "MACHILE": "Machile", "MUSSRE": "Mussre", "RANDON": "Randon", "CABURGA": "Caburga",
}

/** Modelos de remolque escritos en mayúsculas o con la marca repetida, por texto exacto. */
const MODELOS: Readonly<Record<string, string | null>> = {
  "PLANO 2 EJES": "Plano 2 ejes",
  "PLANO 2 EJES 6 MTS": "Plano 2 ejes 6 m",
  "PLANO DE 2 EJES GENÉRICO": "Plano 2 ejes",
  "BASE CONTENEDOR": "Base contenedor",
  "Semiremolque Randon": "Semirremolque",
  "Semiremolque MELO": "Semirremolque Melo",
  "Acoplado Liberato": "Acoplado",
}

/** Palabras de modelo en mayúsculas que son palabras, no códigos. */
const PALABRAS: Readonly<Record<string, string>> = { ATEGO: "Atego", MUSSO: "Musso", AUTOMATIC: "Automatic", PUMA: "Puma", "HI-LUX": "Hilux", "Hi-Lux": "Hilux", Howo: "HOWO" }

export interface Identidad { brand: string | null; model: string | null; year: number | null }

/** Marca y modelo normalizados. Devuelve el mismo objeto (por valor) si no hay nada que cambiar. */
export function normalizarIdentidad(actual: Identidad): Identidad {
  const marcaOriginal = actual.brand?.trim() ?? null
  const brand = marcaOriginal ? MARCAS[marcaOriginal] ?? marcaOriginal : actual.brand
  let model = actual.model?.trim() || null
  let year = actual.year
  if (model && model in MODELOS) model = MODELOS[model] ?? null
  if (model) model = model.split(" ").map((w) => PALABRAS[w] ?? w).join(" ")
  if (model && brand === "Inconec" && model.toUpperCase() === "INCONEC") model = null
  if (model && brand === "Ford") {
    const anio = /,?\s*A[ñn]o\s*(\d{4})\s*$/i.exec(model)
    if (anio) { model = model.slice(0, anio.index).trim(); if (year == null) year = Number(anio[1]) }
    const base = model.replace(/^ford\s+/i, "").replace(/^cargo\s+/i, "")
    if (/^\d{4}/.test(base)) model = `Cargo ${base}`
  }
  if (model && brand === "Caterpillar") {
    // «950 G» → «950G», «D6 H» → «D6H», «950 GC» → «950GC»: la grafía de Caterpillar. «320 DL» y «320 CG» no se tocan.
    model = model.replace(/^((?:\d{3})|(?:D\d)) ([A-Z]|GC)$/, "$1$2")
  }
  return { brand, model, year }
}

const igual = (a: Identidad, b: Identidad) => a.brand === b.brand && (a.model ?? null) === (b.model ?? null) && a.year === b.year

export interface CambioVehiculo { id: string; code: string; antes: Identidad; despues: Identidad }
export interface CambioCatalogo { id: string; antes: string; despues: string; equipos: number; reglas: number }
export interface FusionCatalogo { desdeId: string; desde: string; haciaId: string; haciaAntes: string; hacia: string; equipos: number; reglas: number }
export interface InformeMarcas {
  modo: "simulacion" | "aplicacion"
  actor: string
  vehiculos: CambioVehiculo[]
  catalogo: CambioCatalogo[]
  fusiones: FusionCatalogo[]
  /** Equipos con perfil cuya marca de la flota no calza con la del catálogo, después de normalizar. */
  descalces: Array<{ code: string; flota: string | null; catalogo: string }>
  marcasQueQuedan: Array<{ marca: string; equipos: number }>
}

class Deshacer extends Error { constructor(readonly informe: InformeMarcas) { super("deshacer") } }

/** Corre la normalización. `dryRun`: hace todo y lo deshace; el informe es el mismo que daría la aplicación. */
export async function normalizarMarcas(client: DB, options: { actorEmail: string; dryRun: boolean }): Promise<InformeMarcas> {
  try {
    return await client.transaction(async (tx) => {
      await tx.execute(sql`LOCK TABLE fuel_vehicles, mant_brands, mant_equipment_profiles, mant_schedule_brand_rules IN SHARE ROW EXCLUSIVE MODE`)
      const informe = await trabajo(tx, options)
      if (options.dryRun) throw new Deshacer(informe)
      return informe
    })
  } catch (error) {
    if (error instanceof Deshacer) return error.informe
    throw error
  }
}

async function trabajo(tx: Tx, options: { actorEmail: string; dryRun: boolean }): Promise<InformeMarcas> {
  const [actor] = await tx.select({ id: users.id, email: users.email }).from(users)
    .where(and(eq(users.email, options.actorEmail.trim()), eq(users.isActive, true))).limit(1)
  if (!actor) throw new Error(`No hay un usuario activo con el correo ${options.actorEmail}.`)
  const now = new Date().toISOString()
  const audit = (entityType: string, entityId: string, entityCode: string, oldState: Record<string, unknown>, newState: Record<string, unknown>) =>
    recordAudit({ userId: actor.id, userEmail: actor.email, action: "update", entityType, entityId, entityCode, oldState, newState, reason: MOTIVO }, tx)

  // 1. Catálogo de Mantención: fusión de duplicadas (misma marca normalizada) y renombre.
  const catalogo = await tx.select({ id: mantBrands.id, name: mantBrands.name }).from(mantBrands)
  const usos = async (brandId: string) => {
    const [p] = await tx.select({ n: sql<number>`count(*)::int` }).from(mantEquipmentProfiles).where(eq(mantEquipmentProfiles.brandId, brandId))
    const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(mantScheduleBrandRules).where(eq(mantScheduleBrandRules.brandId, brandId))
    return { equipos: p?.n ?? 0, reglas: r?.n ?? 0 }
  }
  const porDestino = new Map<string, typeof catalogo>()
  for (const b of catalogo) {
    const destino = MARCAS[b.name] ?? b.name
    porDestino.set(nameKey(destino), [...(porDestino.get(nameKey(destino)) ?? []), b])
  }
  const fusiones: FusionCatalogo[] = []
  const renombres: CambioCatalogo[] = []
  for (const grupo of porDestino.values()) {
    const primera = grupo[0]
    if (!primera) continue
    const destino = MARCAS[primera.name] ?? primera.name
    // Queda la de más uso (sus reglas de pauta no se mueven); las demás se funden en ella.
    const conUso = await Promise.all(grupo.map(async (b) => ({ ...b, ...(await usos(b.id)) })))
    conUso.sort((a, b) => b.reglas - a.reglas || b.equipos - a.equipos || a.name.localeCompare(b.name))
    const [queda, ...sobran] = conUso
    if (!queda) continue
    for (const s of sobran) {
      const reglas = await tx.select().from(mantScheduleBrandRules).where(eq(mantScheduleBrandRules.brandId, s.id))
      for (const regla of reglas) {
        const [choque] = await tx.select({ id: mantScheduleBrandRules.id }).from(mantScheduleBrandRules).where(and(
          eq(mantScheduleBrandRules.scheduleId, regla.scheduleId), eq(mantScheduleBrandRules.sheetActivity, regla.sheetActivity), eq(mantScheduleBrandRules.brandId, queda.id))).limit(1)
        if (choque) throw new Error(`No se puede fundir «${s.name}» en «${queda.name}»: las dos tienen regla en «${regla.sheetActivity}». Nada se escribió.`)
      }
      await tx.update(mantEquipmentProfiles).set({ brandId: queda.id, updatedAt: now, updatedBy: actor.id }).where(eq(mantEquipmentProfiles.brandId, s.id))
      await tx.update(mantScheduleBrandRules).set({ brandId: queda.id }).where(eq(mantScheduleBrandRules.brandId, s.id))
      await tx.delete(mantBrands).where(eq(mantBrands.id, s.id))
      await audit("mant_brand", s.id, s.name, { name: s.name }, { fusionadaEn: queda.id, nombre: destino, equipos: s.equipos, reglas: s.reglas })
      fusiones.push({ desdeId: s.id, desde: s.name, haciaId: queda.id, haciaAntes: queda.name, hacia: destino, equipos: s.equipos, reglas: s.reglas })
    }
    if (queda.name !== destino) {
      await tx.update(mantBrands).set({ name: destino, nameKey: nameKey(destino), updatedAt: now, updatedBy: actor.id }).where(eq(mantBrands.id, queda.id))
      await audit("mant_brand", queda.id, destino, { name: queda.name }, { name: destino })
      const u = await usos(queda.id)
      renombres.push({ id: queda.id, antes: queda.name, despues: destino, ...u })
    }
  }

  // 2. Flota: marca y modelo de cada vehículo.
  const flota = await tx.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, brand: fuelVehicles.brand, model: fuelVehicles.model, year: fuelVehicles.year })
    .from(fuelVehicles).orderBy(fuelVehicles.code)
  const vehiculos: CambioVehiculo[] = []
  for (const v of flota) {
    const antes: Identidad = { brand: v.brand, model: v.model, year: v.year }
    const despues = normalizarIdentidad(antes)
    if (igual(antes, despues)) continue
    await tx.update(fuelVehicles).set({ brand: despues.brand, model: despues.model, year: despues.year, updatedAt: now }).where(eq(fuelVehicles.id, v.id))
    await audit("fuel_vehicle", v.id, v.code ?? v.plate, { ...antes }, { ...despues })
    vehiculos.push({ id: v.id, code: v.code ?? v.plate, antes, despues })
  }

  // 3. Comprobación: la marca de la flota y la del perfil de Mantención dicen lo mismo.
  const perfiles = await tx.select({ code: fuelVehicles.code, plate: fuelVehicles.plate, flota: fuelVehicles.brand, catalogo: mantBrands.name })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .innerJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
  const descalces = perfiles.filter((p) => nameKey(p.flota ?? "") !== nameKey(p.catalogo)).map((p) => ({ code: p.code ?? p.plate, flota: p.flota, catalogo: p.catalogo }))

  const quedan = await tx.select({ marca: sql<string>`coalesce(${fuelVehicles.brand}, '(sin marca)')`, equipos: sql<number>`count(*)::int` })
    .from(fuelVehicles).groupBy(sql`1`).orderBy(sql`1`)

  const informe: InformeMarcas = { modo: options.dryRun ? "simulacion" : "aplicacion", actor: actor.email, vehiculos, catalogo: renombres, fusiones, descalces, marcasQueQuedan: quedan }
  await recordAudit({ userId: actor.id, userEmail: actor.email, action: "update", entityType: NORMALIZACION_ENTITY, entityId: NORMALIZACION_ENTITY, entityCode: "2026-12",
    newState: { vehiculos, catalogo: renombres, fusiones }, reason: MOTIVO }, tx)
  return informe
}

const fmt = (i: Identidad) => [i.brand ?? "—", i.model ?? "—", i.year ?? ""].filter((x) => x !== "").join(" · ")

export function formatInformeMarcas(informe: InformeMarcas): string {
  const l: string[] = []
  l.push(`Normalización de marcas (${informe.modo === "simulacion" ? "SIMULACIÓN: nada quedó escrito" : "APLICADA"}) · actor ${informe.actor}`)
  l.push("", `Catálogo de Mantención: ${informe.fusiones.length} fusión(es), ${informe.catalogo.length} renombre(s).`)
  for (const f of informe.fusiones) l.push(`  «${f.desde}» (duplicada) se funde en «${f.haciaAntes}», que queda como «${f.hacia}»: pasan ${f.equipos} equipo(s) y ${f.reglas} regla(s)`)
  for (const c of informe.catalogo) l.push(`  «${c.antes}» → «${c.despues}» (${c.equipos} equipo(s), ${c.reglas} regla(s) de pauta)`)
  l.push("", `Flota: ${informe.vehiculos.length} vehículo(s) cambian.`)
  for (const v of informe.vehiculos) l.push(`  ${v.code.padEnd(9)} ${fmt(v.antes)}  →  ${fmt(v.despues)}`)
  l.push("", `Marca de la flota distinta de la del catálogo de Mantención: ${informe.descalces.length}.`)
  for (const d of informe.descalces) l.push(`  ${d.code}: flota «${d.flota ?? "—"}», Mantención «${d.catalogo}»`)
  l.push("", "Marcas de la flota después:", "  " + informe.marcasQueQuedan.map((m) => `${m.marca} (${m.equipos})`).join(", "))
  return l.join("\n")
}
