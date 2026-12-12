"use client"

/**
 * Lo elegido que jefatura desactivó después: no está en el catálogo, así que ya no se dibuja como chip normal, pero sigue
 * en el borrador y el servidor lo rechaza. Este chip lo deja a la vista y lo saca con un toque.
 */
export function StaleChip({ name, noun, onRemove }: { name: string | null; noun: string; onRemove: () => void }) {
  return (
    <button type="button" className="tag" style={{ borderStyle: "dashed" }} aria-label={`Quitar ${name ? `“${name}”` : noun}: ya no está disponible`} onClick={onRemove}>
      {name ? `${name} · ` : ""}Ya no disponible · quitar <span aria-hidden="true">×</span>
    </button>
  )
}
