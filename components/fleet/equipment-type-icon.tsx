import { Bulldozer, Tractor, Truck } from "@phosphor-icons/react/dist/ssr"

/**
 * Las que Phosphor no trae, con su mismo trazo «light» (12 sobre 256, puntas redondas). Poner en su lugar la más parecida —un bulldozer
 * por una excavadora, un sedán por una camioneta— se lee como un error de la fila.
 */
const OWN = {
  excavadora: [
    "M126 176H218a18 18 0 0 1 0 36H126a18 18 0 0 1 0-36Z", "M172 156v20",
    "M116 156V98a10 10 0 0 1 10-10h34a10 10 0 0 1 10 10v26h46a14 14 0 0 1 14 14v18Z", "M116 124h54",
    "M116 142 86 48 38 86v40", "M56 126H20v8a32 32 0 0 0 32 32h4Z",
  ],
  cargador: [
    "M118 184a28 28 0 1 1-56 0 28 28 0 0 1 56 0Z", "M222 184a28 28 0 1 1-56 0 28 28 0 0 1 56 0Z", "M118 184h48",
    "M222 180h14a6 6 0 0 0 6-6v-32a12 12 0 0 0-12-12h-54", "M176 156V74a10 10 0 0 0-10-10h-30a10 10 0 0 0-9.6 7.1L112 126v30", "M115 114h61",
    "M112 130 72 138 44 166", "M44 142v36a24 24 0 0 1-24 24H10Z",
  ],
  retroexcavadora: [
    "M98 192a20 20 0 1 1-40 0 20 20 0 0 1 40 0Z", "M196 180a32 32 0 1 1-64 0 32 32 0 0 1 64 0Z", "M98 192h36",
    "M58 184V138a10 10 0 0 1 10-10h34", "M102 166V74a10 10 0 0 1 10-10h50a10 10 0 0 1 10 10v74", "M102 112h70",
    "M58 156 38 174", "M38 152v32a20 20 0 0 1-20 20H8Z",
    "M195 166l13-6 10-98 26 44-8 24", "M246 132l-26 2 1 18a22 22 0 0 0 25-20Z",
  ],
  minicargador: [
    "M118 196a22 22 0 1 1-44 0 22 22 0 0 1 44 0Z", "M200 196a22 22 0 1 1-44 0 22 22 0 0 1 44 0Z", "M118 196h38",
    "M84 150 97 76a10 10 0 0 1 10-8h59a10 10 0 0 1 10 10v28", "M90 116h58",
    "M206 176h8a8 8 0 0 0 8-8v-52a10 10 0 0 0-10-10h-34L44 172", "M42 148v36a22 22 0 0 1-22 22H10Z",
  ],
  camioneta: [
    "M94 180a22 22 0 1 1-44 0 22 22 0 0 1 44 0Z", "M212 180a22 22 0 1 1-44 0 22 22 0 0 1 44 0Z", "M94 180h74",
    "M50 180H24a8 8 0 0 1-8-8v-26a12 12 0 0 1 9.4-11.7L66 126l26-36a10 10 0 0 1 8-4h44a10 10 0 0 1 10 10v30h78a8 8 0 0 1 8 8v38a8 8 0 0 1-8 8h-20",
    "M66 126h88", "M116 86v40",
  ],
} satisfies Record<string, readonly string[]>

const PHOSPHOR = { camion: Truck, camion_3_4: Truck, tracto: Truck, bulldozer: Bulldozer, tractor: Tractor }

/** Ícono del tipo de equipo, para cuando no hay dibujo de su modelo. Mira a la izquierda, como los dibujos. Nada si el tipo no tiene uno. */
export function EquipmentTypeIcon({ typeSlug, size = 34, className }: { typeSlug: string | null | undefined; size?: number; className?: string }) {
  const Icon = typeSlug && typeSlug in PHOSPHOR ? PHOSPHOR[typeSlug as keyof typeof PHOSPHOR] : null
  if (Icon) return <Icon size={size} weight="light" mirrored aria-hidden className={className} />
  const paths = typeSlug && typeSlug in OWN ? OWN[typeSlug as keyof typeof OWN] : null
  if (!paths) return null
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
