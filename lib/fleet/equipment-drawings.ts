import type { EquipmentDrawing } from "./equipment-drawing"

/**
 * Qué dibujo le toca a cada equipo (ficha con el camión, 2026-12-31; maquinaria, 2027-01-01). El dibujo es del modelo real: cabina, ejes y
 * carrocería de un camión, o la máquina completa. Si no hay uno de ese modelo no se muestra otro parecido: la ficha se queda con los
 * botones de las partes.
 *
 * Agregar un modelo: sus imágenes en `public/equipos/<clave>/`, sus medidas en `drawings/<clave>.json`, su línea en `LOADERS` y su regla:
 * en `CABS` si es una cabina de camión nueva, en `MACHINES` si es una máquina.
 */

/** Las medidas de cada dibujo. Van en un archivo aparte para que el navegador baje sólo las del equipo que se mira. */
const LOADERS = {
  "case-821e": () => import("./drawings/case-821e.json"),
  "case-puma-155": () => import("./drawings/case-puma-155.json"),
  "cat-236d": () => import("./drawings/cat-236d.json"),
  "cat-246b": () => import("./drawings/cat-246b.json"),
  "cat-312c-balde": () => import("./drawings/cat-312c-balde.json"),
  "cat-312d-balde": () => import("./drawings/cat-312d-balde.json"),
  "cat-320c-garra": () => import("./drawings/cat-320c-garra.json"),
  "cat-320d-garra": () => import("./drawings/cat-320d-garra.json"),
  "cat-320gc-garra": () => import("./drawings/cat-320gc-garra.json"),
  "cat-416e": () => import("./drawings/cat-416e.json"),
  "cat-416f2": () => import("./drawings/cat-416f2.json"),
  "cat-930g": () => import("./drawings/cat-930g.json"),
  "cat-938g": () => import("./drawings/cat-938g.json"),
  "cat-938k": () => import("./drawings/cat-938k.json"),
  "cat-950g": () => import("./drawings/cat-950g.json"),
  "cat-950gc": () => import("./drawings/cat-950gc.json"),
  "cat-950h": () => import("./drawings/cat-950h.json"),
  "cat-d4e": () => import("./drawings/cat-d4e.json"),
  "cat-d4h": () => import("./drawings/cat-d4h.json"),
  "cat-d6h-ripper": () => import("./drawings/cat-d6h-ripper.json"),
  "cat-d6t": () => import("./drawings/cat-d6t.json"),
  "cat-m322d-garra": () => import("./drawings/cat-m322d-garra.json"),
  "chevrolet-npr-chasis": () => import("./drawings/chevrolet-npr-chasis.json"),
  "ford-cargo-2012-ampliroll": () => import("./drawings/ford-cargo-2012-ampliroll.json"),
  "ford-cargo-2012-chasis": () => import("./drawings/ford-cargo-2012-chasis.json"),
  "ford-cargo-4x2-ampliroll": () => import("./drawings/ford-cargo-4x2-ampliroll.json"),
  "ford-cargo-aljibe": () => import("./drawings/ford-cargo-aljibe.json"),
  "ford-cargo-ampliroll": () => import("./drawings/ford-cargo-ampliroll.json"),
  "ford-cargo-chasis": () => import("./drawings/ford-cargo-chasis.json"),
  "freightliner-columbia-tracto": () => import("./drawings/freightliner-columbia-tracto.json"),
  "freightliner-fl80-chasis": () => import("./drawings/freightliner-fl80-chasis.json"),
  "freightliner-m2-chasis": () => import("./drawings/freightliner-m2-chasis.json"),
  "freightliner-m2-tracto": () => import("./drawings/freightliner-m2-tracto.json"),
  "howo-tx-ampliroll": () => import("./drawings/howo-tx-ampliroll.json"),
  "howo-tx-chasis": () => import("./drawings/howo-tx-chasis.json"),
  "howo-tx-pluma": () => import("./drawings/howo-tx-pluma.json"),
  "iveco-eurocargo-ampliroll": () => import("./drawings/iveco-eurocargo-ampliroll.json"),
  "jd-6165j": () => import("./drawings/jd-6165j.json"),
  "man-tgs-2018-tracto": () => import("./drawings/man-tgs-2018-tracto.json"),
  "man-tgs-ampliroll": () => import("./drawings/man-tgs-ampliroll.json"),
  "man-tgs-tracto": () => import("./drawings/man-tgs-tracto.json"),
  "mercedes-actros-tracto": () => import("./drawings/mercedes-actros-tracto.json"),
  "mercedes-atego-pluma": () => import("./drawings/mercedes-atego-pluma.json"),
  "mercedes-k-4x2-ampliroll": () => import("./drawings/mercedes-k-4x2-ampliroll.json"),
  "mercedes-k-4x2-chasis": () => import("./drawings/mercedes-k-4x2-chasis.json"),
  "mercedes-k-aljibe": () => import("./drawings/mercedes-k-aljibe.json"),
  "mercedes-k-ampliroll": () => import("./drawings/mercedes-k-ampliroll.json"),
  "mercedes-k-chasis": () => import("./drawings/mercedes-k-chasis.json"),
  "mf-7618": () => import("./drawings/mf-7618.json"),
  "scania-p-ampliroll": () => import("./drawings/scania-p-ampliroll.json"),
  "sinotruk-t5g-ampliroll": () => import("./drawings/sinotruk-t5g-ampliroll.json"),
  "sinotruk-t5g-chasis": () => import("./drawings/sinotruk-t5g-chasis.json"),
  "volvo-l110h": () => import("./drawings/volvo-l110h.json"),
  "volvo-vm-ampliroll": () => import("./drawings/volvo-vm-ampliroll.json"),
  "volvo-vm-chasis": () => import("./drawings/volvo-vm-chasis.json"),
  "vw-constellation-ampliroll": () => import("./drawings/vw-constellation-ampliroll.json"),
} satisfies Record<string, () => Promise<{ default: unknown }>>

export type EquipmentDrawingKey = keyof typeof LOADERS
export const EQUIPMENT_DRAWING_KEYS = Object.keys(LOADERS) as EquipmentDrawingKey[]

export async function loadEquipmentDrawing(key: EquipmentDrawingKey): Promise<EquipmentDrawing> {
  return (await LOADERS[key]()).default as unknown as EquipmentDrawing
}

export interface DrawingSubject {
  /** Código interno. En una excavadora dice qué lleva en el brazo: las «GR» (grúas) son las de garra. */
  code?: string | null
  brand: string | null
  model: string | null
  year: number | null
  /** Slug del tipo de equipo (`fuel_equipment_types.slug`). */
  typeSlug: string
  /** `mant_equipment_profiles.features`; vacío si el equipo no está en Mantención. */
  features: readonly string[]
}

/** «Ford Cargo 2628», con la familia en la marca o en el modelo. La serie F («F-4000») es otra cabina. */
const FORD_CARGO = /\bford\b(?!.*\bf-?\d).*\b\d{4}e?\b/
/**
 * Cabinas, por marca y modelo como están escritos en la flota. Los años separan dos generaciones con el mismo nombre; `singleAxle`, los
 * modelos de esa cabina que tienen un solo eje motriz.
 */
const CABS: ReadonlyArray<{ cab: string; match: RegExp; from?: number; until?: number; singleAxle?: RegExp }> = [
  { cab: "scania-p", match: /\bscania\b.*\bp ?\d{3}\b/ },
  { cab: "man-tgs", match: /\bman\b.*\btgs\b/, from: 2020 },
  { cab: "man-tgs-2018", match: /\bman\b.*\btgs\b/, until: 2019 },
  { cab: "howo-tx", match: /\bhowo\b/ },
  { cab: "sinotruk-t5g", match: /\bt5g\b/ },
  { cab: "freightliner-m2", match: /\bfreightliner\b.*\bm2\b/ },
  { cab: "freightliner-fl80", match: /\bfreightliner\b.*\b(fl|mb)[- ]?80\b/ },
  { cab: "freightliner-columbia", match: /\bfreightliner\b.*\b(columbia|cl[- ]?120)\b/ },
  { cab: "iveco-eurocargo", match: /\biveco\b.*\bmlc?[- ]?160\b/, until: 2008 },
  // Actros y Atego antes que los números sueltos: «Atego 1720» no es un 1720.
  { cab: "mercedes-actros", match: /\bmercedes\b.*\bactros\b/ },
  { cab: "mercedes-atego", match: /\bmercedes\b.*\batego\b/ },
  { cab: "mercedes-k", match: /\bmercedes\b.*\b(17(14|20)|24(23|28)|27(26|29))k?\b/, singleAxle: /\b17(14|20)k?\b/ },
  { cab: "ford-cargo", match: FORD_CARGO, until: 2011, singleAxle: /\b5032\b/ },
  { cab: "ford-cargo-2012", match: FORD_CARGO, from: 2012 },
  { cab: "vw-constellation", match: /\bconstellation\b/ },
  { cab: "volvo-vm", match: /\bvolvo\b.*\bvm\b/ },
  { cab: "chevrolet-npr", match: /\bnpr\b/ },
]
const cat = (model: string) => new RegExp(`\\bcat(erpillar)?\\b.*\\b${model}\\b`)
/**
 * Máquinas, por marca y modelo como están escritos en la flota. El dibujo es el equipo completo, así que la clave no lleva carrocería;
 * sólo las excavadoras (`arm`) terminan en lo que llevan en el brazo. Dos modelos comparten dibujo cuando por fuera son la misma
 * máquina: 930K y 938K, 416D y 416E, 236 y 246B.
 */
const MACHINES: ReadonlyArray<{ key: string; match: RegExp; from?: number; arm?: true }> = [
  { key: "cat-950h", match: cat("950 ?h") },
  { key: "cat-950gc", match: cat("950 ?gc") },
  { key: "cat-950g", match: cat("950 ?g") },
  { key: "cat-938k", match: cat("9(?:30|38) ?k") },
  { key: "cat-938g", match: cat("938 ?g") },
  { key: "cat-930g", match: cat("930 ?g") },
  { key: "case-821e", match: /\bcase\b.*\b821 ?e\b/ },
  { key: "volvo-l110h", match: /\bvolvo\b.*\bl ?110 ?h?\b/, from: 2014 },
  // «320 CG» es como quedó escrita la 320 GC en el padrón.
  { key: "cat-320gc", match: cat("320 ?(?:gc|cg)"), arm: true },
  { key: "cat-320c", match: cat("320 ?c ?l?"), arm: true },
  { key: "cat-320d", match: cat("320 ?(?:d ?l?|fm)"), arm: true },
  { key: "cat-312c", match: cat("312 ?c ?l?"), arm: true },
  { key: "cat-312d", match: cat("312(?: ?d2? ?l?)?"), from: 2008, arm: true },
  { key: "cat-m322d", match: cat("m ?322 ?d"), arm: true },
  { key: "cat-d6t", match: cat("d6 ?t") },
  { key: "cat-d6h-ripper", match: cat("d6[- ]?h") },
  { key: "cat-d4h", match: cat("d4[- ]?h(?: ?xl)?") },
  { key: "cat-d4e", match: cat("d4[- ]?e") },
  { key: "cat-416f2", match: cat("416 ?f[- ]?2?") },
  { key: "cat-416e", match: cat("416 ?[de]") },
  { key: "cat-236d", match: cat("236 ?d") },
  { key: "cat-246b", match: cat("2[34]6 ?b?") },
  { key: "jd-6165j", match: /\bjohn deere\b.*\b6?165 ?j/ },
  { key: "mf-7618", match: /\bmassey\b.*\b7618\b/ },
  { key: "case-puma-155", match: /\bcase\b.*\bpuma 155\b/ },
]
/** Lo que va sobre el chasis, en el orden en que se busca. */
const BODIES = ["ampliroll", "pluma", "aljibe", "recolector", "tracto"] as const

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

/** La clave del dibujo de este equipo, o `null` si no hay uno de su modelo. `available` sólo cambia en las pruebas. */
export function equipmentDrawingKey(subject: DrawingSubject, available: readonly string[] = EQUIPMENT_DRAWING_KEYS): EquipmentDrawingKey | null {
  const name = plain(`${subject.brand ?? ""} ${subject.model ?? ""}`)
  const { year } = subject
  const has = (key: string) => (available.includes(key) ? key as EquipmentDrawingKey : null)
  const machine = MACHINES.find((rule) => rule.match.test(name) && (rule.from === undefined || (year !== null && year >= rule.from)))
  if (machine) return has(machine.arm ? `${machine.key}-${/^gr\b/i.test(subject.code?.trim() ?? "") ? "garra" : "balde"}` : machine.key)
  const found = CABS.find((rule) => rule.match.test(name)
    && (rule.from === undefined || (year !== null && year >= rule.from))
    && (rule.until === undefined || (year !== null && year <= rule.until)))
  if (!found) return null
  const cab = found.singleAxle?.test(name) ? `${found.cab}-4x2` : found.cab
  const body = BODIES.find((feature) => subject.features.includes(feature)) ?? (subject.typeSlug === "tracto" ? "tracto" : null)
  // Sin carrocería informada (o sin dibujo de la suya) se muestra el camión sin ella: lo que se ve sigue siendo cierto.
  const key = [`${cab}-${body}`, `${cab}-chasis`].find((candidate) => available.includes(candidate))
  return (key as EquipmentDrawingKey | undefined) ?? null
}

/** Excavadoras de ruedas: en Caterpillar, las que empiezan con M (M322D). Su tipo en el padrón es el mismo de las de oruga. */
const WHEELED_EXCAVATOR = /\bm ?3\d\d/

/** Usa orugas y no neumáticos. Lo dice su ficha de Mantención; sin ese dato, su modelo y lo usual de su tipo. */
export function isTrackedEquipment({ typeSlug, features, model }: Pick<DrawingSubject, "typeSlug" | "features" | "model">): boolean {
  if (features.includes("orugas")) return true
  if (features.includes("ruedas") || WHEELED_EXCAVATOR.test(plain(model ?? ""))) return false
  return typeSlug === "excavadora" || typeSlug === "bulldozer"
}
