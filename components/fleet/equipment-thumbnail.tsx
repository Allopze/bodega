import { THUMBNAIL_SIZE, drawingBody, drawingThumbnail } from "@/lib/fleet/equipment-drawing"
import { cn } from "@/lib/utils"
import { EquipmentTypeIcon } from "./equipment-type-icon"

/**
 * La miniatura del dibujo del modelo en las listas. Si no hay dibujo de ese modelo no se pone el de otro parecido: queda el ícono
 * de su tipo, en una caja del mismo ancho para que los códigos de las filas queden alineados.
 *
 * El `alt` dice lo que la imagen agrega a la fila (qué lleva montado); con el chasis solo no agrega nada y va vacío.
 */
export function EquipmentThumbnail({ drawingKey, typeSlug, className }: {
  drawingKey: string | null | undefined
  typeSlug: string | null | undefined
  className?: string
}) {
  return (
    <span className={cn("inline-flex h-[38px] w-[88px] shrink-0 items-center justify-center", className)}>
      {drawingKey ? (
        // eslint-disable-next-line @next/next/no-img-element -- ya viene en WebP y a su tamaño (5 kB): el optimizador no agrega nada
        <img
          src={drawingThumbnail(drawingKey)}
          alt={drawingBody(drawingKey) ?? ""}
          width={THUMBNAIL_SIZE.width}
          height={THUMBNAIL_SIZE.height}
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      ) : (
        <EquipmentTypeIcon typeSlug={typeSlug} className="text-[var(--color-text-subtle)]" />
      )}
    </span>
  )
}
