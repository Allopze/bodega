"use client"

import { useEffect } from "react"

/**
 * Al cambiar de pestaña con una sección en la URL, el primer intento de desplazamiento
 * puede coincidir con loading.tsx. Reanuda el salto cuando ya está montado el detalle.
 */
export function FichaAnchor() {
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (!["documentos", "historial-estado", "rendimiento", "pendiente-title", "cargas"].includes(id)) return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id)
      if (!target || window.location.hash !== `#${id}`) return
      target.scrollIntoView({ block: "start" })
      target.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return null
}
