import { Bulldozer, CarProfile, Tractor, Truck } from "@phosphor-icons/react/dist/ssr"

/** Los tipos que se dibujan como maquinaria de orugas o neumáticos grandes. */
const EARTH_MOVING = new Set(["bulldozer", "excavadora", "cargador", "minicargador", "retroexcavadora"])

/** Ícono del tipo de equipo, para cuando no hay dibujo de su modelo. */
export function EquipmentTypeIcon({ typeSlug, size = 28, className }: { typeSlug: string | null | undefined; size?: number; className?: string }) {
  const Icon = typeSlug === "camioneta" ? CarProfile
    : typeSlug === "tractor" ? Tractor
      : typeSlug && EARTH_MOVING.has(typeSlug) ? Bulldozer
        : Truck
  return <Icon size={size} weight="light" aria-hidden className={className} />
}
