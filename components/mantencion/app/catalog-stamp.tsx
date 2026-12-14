"use client"

import { catalogAge } from "@/lib/mantencion/client/catalog-age"
import { useAppData } from "./app-context"

/**
 * «Actualizado hoy 08:40»: de cuándo es lo que muestra esta pantalla (M14). Va en la cabecera de «Mis notas» y de la hoja de la
 * OT, donde se lee «En compra» o «Entrega estimada» sin saber si es de hoy o de hace tres días sin señal. Pasadas 24 h sin que la
 * plataforma lo confirme sale en ámbar y lo dice con palabras (el color solo no alcanza). Sin catálogo guardado no dice nada.
 */
export function CatalogStamp() {
  const { stored, now } = useAppData()
  const age = catalogAge(stored?.fetchedAt, now)
  if (!age) return null
  return (
    <p className={age.stale ? "hint stampline stale" : "hint stampline"} role={age.stale ? "status" : undefined}>
      {age.label}{age.stale ? " · puede estar desactualizado" : ""}
    </p>
  )
}
