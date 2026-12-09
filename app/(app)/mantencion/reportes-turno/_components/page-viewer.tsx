"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import type { PaperBox } from "@/lib/services/inspection-forms/paper-read"

type Regions = { header: PaperBox; table: PaperBox; observaciones: PaperBox; firmas: PaperBox }

const JUMPS: { key: keyof Regions; label: string }[] = [
  { key: "header", label: "Encabezado" },
  { key: "table", label: "Tabla" },
  { key: "observaciones", label: "Observaciones" },
  { key: "firmas", label: "Firmas" },
]

const MIN_ZOOM = 0.5
const MAX_ZOOM = 4

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100))
}

/**
 * La foto de la página, fija a la izquierda de la revisión (a la altura de la ventana en escritorio),
 * con zoom y saltos a las zonas que ubicó el lector: Encabezado, Tabla, Observaciones y Firmas.
 * Sin zonas (tabla no reconocida) los saltos no se ofrecen: queda el zoom manual.
 *
 * Un salto acerca la foto hasta que la zona ocupe el ancho visible y la deja en la esquina
 * superior izquierda del visor. Las cajas vienen en fracciones [0,1] de la imagen.
 */
export function PageViewer({ imageUrl, regions, alt }: { imageUrl: string; regions: Regions | null; alt: string }) {
  const [zoom, setZoom] = React.useState(1)
  const [target, setTarget] = React.useState<{ box: PaperBox; token: number } | null>(null)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const imageRef = React.useRef<HTMLImageElement>(null)

  function jump(box: PaperBox) {
    const width = Math.max(0.1, box.x1 - box.x0)
    setZoom(clampZoom(0.96 / width))
    setTarget((current) => ({ box, token: (current?.token ?? 0) + 1 }))
  }

  // Tras aplicar el zoom, la imagen ya mide lo nuevo: se lleva la esquina de la zona a la esquina del visor.
  React.useLayoutEffect(() => {
    const container = scrollRef.current
    const image = imageRef.current
    if (!target || !container || !image) return
    container.scrollTo({
      left: Math.max(0, target.box.x0 * image.clientWidth - 8),
      top: Math.max(0, target.box.y0 * image.clientHeight - 8),
    })
  }, [target, zoom])

  return (
    <section aria-label="Foto de la página" className="space-y-2 lg:sticky lg:top-3 lg:self-start">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {regions ? (
          <div role="group" aria-label="Ir a una zona de la foto" className="flex flex-wrap gap-1">
            {JUMPS.map((item) => (
              <Button key={item.key} type="button" size="sm" variant="secondary" onClick={() => jump(regions[item.key])}>
                {item.label}
              </Button>
            ))}
          </div>
        ) : <span />}
        <div className="flex items-center gap-1">
          <Button type="button" size="sm" variant="ghost" aria-label="Reducir la foto" onClick={() => setZoom((value) => clampZoom(value - 0.25))}>−</Button>
          <span className="min-w-12 text-center text-xs tabular-nums text-[var(--color-text-subtle)]">{Math.round(zoom * 100)}%</span>
          <Button type="button" size="sm" variant="ghost" aria-label="Ampliar la foto" onClick={() => setZoom((value) => clampZoom(value + 0.25))}>+</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setZoom(1); setTarget(null); scrollRef.current?.scrollTo({ left: 0, top: 0 }) }}>Ajustar</Button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="max-h-[70dvh] overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] lg:max-h-[calc(100dvh-9rem)]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- la ruta es dinámica y autorizada por sesión; no pasa por el optimizador */}
        <img
          ref={imageRef}
          src={imageUrl}
          alt={alt}
          className="block origin-top-left"
          style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
        />
      </div>
    </section>
  )
}
