"use client"

import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

/**
 * Monta el mapa de la ficha recién cuando su caja se acerca a la ventana
 * (`rootMargin` de 200 px): MapLibre pesa unos 300 kB comprimidos y quien no
 * baja hasta la tarjeta no los descarga. Si el mapa falla, devuelve `null` y
 * la tarjeta queda con su texto, como antes.
 */
const PositionMap = dynamic(() => import("./position-map").then((module) => module.PositionMap), { ssr: false })

export function LazyPositionMap({ className, ...props }: {
  className?: string
  latitude: number
  longitude: number
  ignition: boolean | null
  label: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const node = box.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      setVisible(true)
    }, { rootMargin: "200px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  if (failed) return null
  return (
    <div ref={box} className={cn("bg-[var(--color-surface-2)]", className)}>
      {visible ? <PositionMap {...props} onFail={() => setFailed(true)} /> : null}
    </div>
  )
}
