import type { EquipmentDrawing } from "./equipment-drawing"

/**
 * Qué dibujo le toca a cada equipo (ficha con el camión, 2026-12-31). El dibujo es del modelo real: cabina, ejes y carrocería. Si no hay
 * uno de ese modelo no se muestra otro parecido: la ficha se queda con los botones de las partes.
 *
 * Agregar un modelo: sus imágenes en `public/equipos/<clave>/`, sus medidas en `drawings/<clave>.json`, su línea en `LOADERS` y, si la
 * cabina es nueva, su regla en `CABS`.
 */

/** Las medidas de cada dibujo. Van en un archivo aparte para que el navegador baje sólo las del equipo que se mira. */
const LOADERS = {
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
  "scania-p-ampliroll": () => import("./drawings/scania-p-ampliroll.json"),
  "sinotruk-t5g-ampliroll": () => import("./drawings/sinotruk-t5g-ampliroll.json"),
  "sinotruk-t5g-chasis": () => import("./drawings/sinotruk-t5g-chasis.json"),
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
/** Lo que va sobre el chasis, en el orden en que se busca. */
const BODIES = ["ampliroll", "pluma", "aljibe", "recolector", "tracto"] as const

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

/** La clave del dibujo de este equipo, o `null` si no hay uno de su modelo. `available` sólo cambia en las pruebas. */
export function equipmentDrawingKey(subject: DrawingSubject, available: readonly string[] = EQUIPMENT_DRAWING_KEYS): EquipmentDrawingKey | null {
  const name = plain(`${subject.brand ?? ""} ${subject.model ?? ""}`)
  const { year } = subject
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

/** Usa orugas y no neumáticos. Lo dice su ficha de Mantención; sin ese dato, lo usual de su tipo. */
export function isTrackedEquipment({ typeSlug, features }: Pick<DrawingSubject, "typeSlug" | "features">): boolean {
  if (features.includes("orugas")) return true
  return !features.includes("ruedas") && (typeSlug === "excavadora" || typeSlug === "bulldozer")
}
