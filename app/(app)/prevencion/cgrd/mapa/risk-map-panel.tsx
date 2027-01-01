"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { MapTrifold, Printer } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Combobox } from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { normalizeRiskLevel } from "@/lib/prevention/risk-levels"
import { computeMapCoverage, computeMapFreshness, sortMapEntries } from "@/lib/prevention/risk-map"
import { addRiskMapMarkerAction, confirmRiskMapUpToDateAction, removeRiskMapMarkerAction } from "./actions"
import { OperationMessage } from "@/components/prevention/operation-message"
import { mapLevelLabel, RiskMapFooter, RiskMapLegend, RiskMarkerGlyph } from "./risk-map-legend"

interface RiskMapMarker {
  id: string
  xPct: number
  yPct: number
  label: string | null
  riskEntryId: string
  hazard: string
  riskLevel: string
}

interface RiskMapLayout {
  worksiteId: string
  worksiteName: string
  layoutId: string
  imagePath: string
  title: string
  /** Versión sellada de la MIPER con la que se fechó el mapa (RIE-10); nula en mapas anteriores. */
  miperVersionId: string | null
  miperVersionNumber: number | null
  miperVersionApprovedAt: string | null
  createdAt: string
  updatedAt: string
  markers: RiskMapMarker[]
}

interface RiskEntryOption {
  id: string
  hazard: string
  riskLevel: string
  /** Actividad (proceso o tarea) del riesgo, para agrupar el selector. */
  group: string
}

interface MiperContext {
  hasPublished: boolean
  versionId: string | null
  versionNumber: number | null
  approvedAt: string | null
}

interface Props {
  worksites: { id: string; name: string }[]
  layouts: RiskMapLayout[]
  /** Entradas de riesgo publicadas por faena, para el picker al ubicar un marcador. */
  entriesByWorksite: Record<string, RiskEntryOption[]>
  /** MIPER vigente de cada faena: para el aviso previo y el desfase del mapa. */
  miperByWorksite: Record<string, MiperContext>
  canEdit: boolean
}

/**
 * Mapa de riesgos espacial (requisito Oro de la certificación Mutual): un
 * plano de planta por faena con marcadores sobre la imagen, cada uno enlazado
 * a un peligro de la MIPER publicada. No hay librería de mapas en el repo —
 * el overlay es CSS puro sobre una imagen responsiva.
 */
/** La faena del mapa sale de `?mapWorksite=`; la comparten el panel y el header. */
function resolveRiskMapWorksiteId(worksites: { id: string }[], requested: string | null) {
  return worksites.some((item) => item.id === requested) ? requested! : worksites[0]?.id ?? ""
}

/**
 * Layout 5 / A3: cargar o reemplazar el plano es la acción de la página, así
 * que va en el header y no en una fila sobre la imagen. Lee la faena de la URL
 * —el selector del panel la escribe ahí— para subir el
 * plano a la faena que se está mirando. El estado vacío conserva su CTA (A4).
 */
export function RiskMapHeaderActions({ worksites, layoutWorksiteIds, canEdit }: {
  worksites: { id: string }[]
  layoutWorksiteIds: string[]
  canEdit: boolean
}) {
  const searchParams = useSearchParams()
  if (!canEdit || worksites.length === 0) return null
  const worksiteId = resolveRiskMapWorksiteId(worksites, searchParams.get("mapWorksite"))
  // `key`: al cambiar de faena el diálogo parte de cero.
  return <UploadLayoutDialog key={worksiteId} worksiteId={worksiteId} replacing={layoutWorksiteIds.includes(worksiteId)} />
}

export function RiskMapPanel({ worksites, layouts, entriesByWorksite, miperByWorksite, canEdit }: Props) {
  useWorksiteFilterPresence(worksites.length > 0)
  const { searchParams, updateParams } = useUrlFilters()
  const [worksiteId, setWorksiteId] = React.useState(() => resolveRiskMapWorksiteId(worksites, searchParams.get("mapWorksite")))
  const layout = layouts.find((item) => item.worksiteId === worksiteId)
  const entries = entriesByWorksite[worksiteId] ?? []
  const miper = miperByWorksite[worksiteId] ?? { hasPublished: false, versionId: null, versionNumber: null, approvedAt: null }
  const worksiteName = worksites.find((item) => item.id === worksiteId)?.name ?? ""
  const navigateWorksite = React.useCallback((value: string) => {
    setWorksiteId(value)
    updateParams((params) => params.set("mapWorksite", value))
  }, [updateParams])
  if (worksites.length === 0) {
    return <EmptyState icon={<MapTrifold size={24} />} title="Sin faenas en tu alcance" description="Cuando tengas faenas asignadas podrás cargar su plano de riesgos." />
  }
  return (
    <div className="space-y-4">
      <ListingToolbar>
        <OptionSelect
          id="riskmap-worksite"
          aria-label="Faena"
          value={worksiteId}
          onValueChange={navigateWorksite}
          options={worksites.map((item) => ({ value: item.id, label: item.name }))}
          className="w-64"
        />
      </ListingToolbar>

      {!miper.hasPublished && (
        <Callout tone="warning" role="alert" title="No hay MIPER vigente: no se pueden ubicar riesgos">
          Los marcadores del mapa son peligros de la MIPER vigente de la faena. <Link href="/prevencion/miper" className="font-medium underline underline-offset-2">Ir a la MIPER</Link> y publicarla primero.
        </Callout>
      )}

      {!layout ? (
        <EmptyState
          icon={<MapTrifold size={24} />}
          title="Esta faena no tiene plano de riesgos"
          description="Carga una imagen del plano de planta para empezar a ubicar los peligros identificados en la MIPER."
          action={canEdit ? <UploadLayoutDialog worksiteId={worksiteId} /> : undefined}
        />
      ) : (
        <LayoutView layout={layout} worksiteName={worksiteName} entries={entries} miper={miper} canEdit={canEdit} />
      )}
    </div>
  )
}

function LayoutView({ layout, worksiteName, entries, miper, canEdit }: {
  layout: RiskMapLayout
  worksiteName: string
  entries: RiskEntryOption[]
  miper: MiperContext
  canEdit: boolean
}) {
  const operation = useOperation()
  const freshness = computeMapFreshness({
    hasPublishedMatrix: miper.hasPublished,
    current: miper.versionId && miper.versionNumber ? { id: miper.versionId, number: miper.versionNumber } : null,
    layout: { miperVersionId: layout.miperVersionId, number: layout.miperVersionNumber },
  })
  const coverage = computeMapCoverage(entries, layout.markers)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {/* El título es el del plano; la MIPER va aparte (RIE-32: no confundir el plano con el período de la matriz). */}
          <h2 className="text-sm font-semibold">{layout.title}</h2>
          <p className="text-xs text-[var(--color-text-subtle)]">
            Faena {worksiteName}
            {miper.versionNumber ? ` · MIPER v${miper.versionNumber} vigente` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {freshness.state === "outdated" && (
            <Badge variant="warning">Mapa anterior a la MIPER v{freshness.currentNumber}: actualízalo</Badge>
          )}
          {freshness.state === "unknown" && miper.hasPublished && (
            <Badge variant="neutral">El mapa no registra la MIPER en que se basa</Badge>
          )}
          <Button asChild variant="secondary" size="sm" className="min-h-11 sm:min-h-0">
            <a href={`/prevencion/cgrd/mapa/imprimir?faena=${encodeURIComponent(layout.worksiteId)}`} target="_blank" rel="noreferrer">
              <Printer size={14} aria-hidden="true" /> Imprimir a tamaño de exhibición
            </a>
          </Button>
        </div>
      </div>

      {freshness.state === "outdated" && canEdit && (
        <Callout tone="warning" title={`La MIPER vigente es la v${freshness.currentNumber}`}>
          <p>Revisa que los marcadores sigan siendo correctos y ubica los riesgos nuevos. Cuando termines, confirma que el mapa quedó al día.</p>
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11 sm:min-h-0"
              disabled={operation.pending}
              onClick={() => operation.run(() => confirmRiskMapUpToDateAction({ layoutId: layout.layoutId }))}
            >
              Confirmar que el mapa está al día
            </Button>
            <OperationMessage operation={operation} />
          </div>
        </Callout>
      )}

      <RiskMapImage layout={layout} entries={entries} canEdit={canEdit} noMiper={!miper.hasPublished} />

      <RiskMapLegend />

      <section aria-label="Cobertura del mapa" className="space-y-1.5">
        <p className="text-sm font-medium">
          {coverage.placed} de {coverage.total} riesgos Importantes e Intolerables ubicados
        </p>
        {coverage.missing.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-[var(--color-warning-ink)]">Faltan por ubicar ({coverage.missing.length})</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {sortMapEntries(coverage.missing).map((entry) => (
                <li key={entry.id}>{entry.group ? `${entry.group} › ` : ""}{entry.hazard} · {mapLevelLabel(entry.riskLevel)}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <RiskMapFooter
        data={{
          worksiteName,
          currentVersion: miper.versionNumber && miper.approvedAt ? { number: miper.versionNumber, approvedAt: miper.approvedAt } : null,
          layoutVersion: layout.miperVersionNumber && layout.miperVersionApprovedAt
            ? { number: layout.miperVersionNumber, approvedAt: layout.miperVersionApprovedAt }
            : null,
          createdAt: layout.createdAt,
          updatedAt: layout.updatedAt,
        }}
      />
    </div>
  )
}

function RiskMapImage({ layout, entries, canEdit, noMiper }: { layout: RiskMapLayout; entries: RiskEntryOption[]; canEdit: boolean; noMiper: boolean }) {
  const imgRef = React.useRef<HTMLImageElement>(null)
  const [pendingPoint, setPendingPoint] = React.useState<{ xPct: number; yPct: number } | null>(null)
  const [selectedMarker, setSelectedMarker] = React.useState<RiskMapMarker | null>(null)
  function handleClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!canEdit || !imgRef.current) return
    const rect = imgRef.current.getBoundingClientRect()
    const xPct = Math.round(((event.clientX - rect.left) / rect.width) * 10_000) / 100
    const yPct = Math.round(((event.clientY - rect.top) / rect.height) * 10_000) / 100
    setPendingPoint({ xPct, yPct })
  }
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!canEdit || event.target !== event.currentTarget) return
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    setPendingPoint({ xPct: 50, yPct: 50 })
  }
  return (
    <div className="space-y-2">
      <div
        className="relative overflow-hidden rounded-lg border border-[var(--color-border)]"
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role={canEdit ? "button" : undefined}
        tabIndex={canEdit ? 0 : undefined}
        aria-label={canEdit ? "Plano de riesgos: clic para ubicar un marcador o presiona Enter para ubicarlo al centro" : "Plano de riesgos"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- imagen servida por ruta autenticada, no un asset de build */}
        <img
          ref={imgRef}
          src={`/api/prevencion/cgrd/mapa/${layout.imagePath.split("/").pop()}`}
          alt={layout.title}
          className="block w-full select-none"
          draggable={false}
        />
        {layout.markers.map((marker) => {
          // El marcador es un punto de color sin texto: el `title` solo lo
          // nombraba al pasar el mouse, así que con lector de pantalla o con
          // teclado era un botón anónimo. `aria-label` lo nombra en serio.
          const nombre = `${marker.hazard} · ${mapLevelLabel(marker.riskLevel)}`
          return (
            <button
              key={marker.id}
              type="button"
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${marker.xPct}%`, top: `${marker.yPct}%` }}
              aria-label={`Marcador de riesgo: ${nombre}`}
              title={nombre}
              onClick={(event) => { event.stopPropagation(); setSelectedMarker(marker) }}
            >
              <RiskMarkerGlyph level={marker.riskLevel} size={20} />
            </button>
          )
        })}
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setPendingPoint({ xPct: 50, yPct: 50 })}>
            Ubicar un riesgo
          </Button>
          <p className="text-xs text-[var(--color-text-subtle)]">
            Toca o haz clic sobre el plano para ubicar un riesgo; con el botón puedes fijar la posición exacta. Toca un marcador para verlo o quitarlo.
          </p>
        </div>
      )}

      {pendingPoint && (
        <PlaceMarkerDialog
          layoutId={layout.layoutId}
          point={pendingPoint}
          entries={entries}
          noMiper={noMiper}
          onClose={() => setPendingPoint(null)}
        />
      )}
      {selectedMarker && (
        <MarkerDetailDialog marker={selectedMarker} canEdit={canEdit} onClose={() => setSelectedMarker(null)} />
      )}
    </div>
  )
}

function UploadLayoutDialog({ worksiteId, replacing }: { worksiteId: string; replacing?: boolean }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)
  const [error, setError] = React.useState("")
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    const form = new FormData(event.currentTarget)
    const file = form.get("file")
    const title = String(form.get("title") ?? "").trim()
    if (!(file instanceof File) || file.size === 0) { setError("Selecciona una imagen."); return }

    setUploading(true)
    try {
      const uploadForm = new FormData()
      uploadForm.set("file", file)
      uploadForm.set("worksiteId", worksiteId)
      uploadForm.set("title", title)
      const response = await fetch("/api/prevencion/cgrd/mapa", { method: "POST", body: uploadForm })
      const body = await response.json()
      if (!response.ok) { setError(body.error ?? "No se pudo subir la imagen."); return }
      setOpen(false)
      router.refresh()
    } catch {
      setError("No se pudo conectar con el servidor para cargar la imagen.")
    } finally {
      setUploading(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">{replacing ? "Reemplazar plano" : "Cargar plano"}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{replacing ? "Reemplazar plano de riesgos" : "Cargar plano de riesgos"}</DialogTitle>
            <DialogDescription>
              {replacing ? "El plano anterior queda archivado, con sus marcadores, como historial." : "Una imagen del plano de planta (JPEG o PNG)."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Título" htmlFor="riskmap-title" hint="Ej. Planta principal, nivel 1.">
            <Input id="riskmap-title" name="title" required minLength={3} maxLength={200} />
          </Field>
          <Field label="Imagen" htmlFor="riskmap-file">
            <Input id="riskmap-file" name="file" type="file" accept="image/jpeg,image/png" required />
          </Field>
          {error && <p role="status" className="text-sm">{error}</p>}
          <DialogFooter><Button type="submit" disabled={uploading}>Cargar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PlaceMarkerDialog({ layoutId, point, entries, noMiper, onClose }: {
  layoutId: string
  point: { xPct: number; yPct: number }
  entries: RiskEntryOption[]
  noMiper: boolean
  onClose: () => void
}) {
  const [riskEntryId, setRiskEntryId] = React.useState("")
  const [xPct, setXPct] = React.useState(String(point.xPct))
  const [yPct, setYPct] = React.useState(String(point.yPct))
  const operation = useOperation()
  const options = React.useMemo(
    () => sortMapEntries(entries).map((entry) => ({
      value: entry.id,
      label: `${entry.group} › ${entry.hazard}`,
      hint: mapLevelLabel(entry.riskLevel),
    })),
    [entries],
  )
  const disabledReason = noMiper
    ? "No hay MIPER vigente en esta faena: primero publícala."
    : entries.length === 0 ? "La MIPER vigente de esta faena no tiene peligros que ubicar." : null
  const x = Number(xPct)
  const y = Number(yPct)
  const validPoint = Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const label = String(form.get("label") ?? "").trim()
    operation.run(() => addRiskMapMarkerAction({
      layoutId, riskEntryId, xPct: x, yPct: y, label: label || null,
    }), onClose)
  }
  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Ubicar marcador</DialogTitle>
            <DialogDescription>Elige el peligro de la MIPER vigente que corresponde a este punto del plano.</DialogDescription>
          </DialogHeader>
          <Field label="Peligro" htmlFor="riskmap-entry" helper={disabledReason ?? "Escribe para buscar; se ordenan por actividad."}>
            <Combobox
              id="riskmap-entry"
              options={options}
              value={riskEntryId}
              onChange={setRiskEntryId}
              placeholder="Busca un peligro"
              disabled={disabledReason !== null}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {/* `step="any"` y no `0.5`: la posición del clic sobre el plano se
                calcula con dos decimales (`handleClick`), así que cualquier punto
                que no cayera en múltiplos de medio punto quedaba con
                `stepMismatch` y el navegador bloqueaba el envío del formulario
                sin decir nada útil —»ubica un riesgo» y el botón «Ubicar» no
                hacía nada—. El valor sigue acotado por `min`/`max` (0–100). */}
            <Field label="Posición horizontal (%)" htmlFor="riskmap-x" hint="0 es el borde izquierdo.">
              <Input id="riskmap-x" type="number" inputMode="decimal" min={0} max={100} step="any" value={xPct} onChange={(event) => setXPct(event.target.value)} />
            </Field>
            <Field label="Posición vertical (%)" htmlFor="riskmap-y" hint="0 es el borde superior.">
              <Input id="riskmap-y" type="number" inputMode="decimal" min={0} max={100} step="any" value={yPct} onChange={(event) => setYPct(event.target.value)} />
            </Field>
          </div>
          <Field label="Etiqueta" hint="Opcional. Ej. Bodega 3.">
            <Input name="label" maxLength={200} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !riskEntryId || !validPoint}>Ubicar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MarkerDetailDialog({ marker, canEdit, onClose }: { marker: RiskMapMarker; canEdit: boolean; onClose: () => void }) {
  const operation = useOperation()
  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{marker.hazard}</DialogTitle>
          <DialogDescription>{marker.label ?? "Sin etiqueta."}</DialogDescription>
        </DialogHeader>
        <MetaBadge meta={{ label: mapLevelLabel(marker.riskLevel), variant: ["high", "critical"].includes(normalizeRiskLevel(marker.riskLevel) ?? "") ? "danger" : "warning" }} />
        <OperationMessage operation={operation} />
        <DialogFooter>
          {canEdit && (
            <Button
              variant="destructive"
              disabled={operation.pending}
              onClick={() => operation.run(() => removeRiskMapMarkerAction({ markerId: marker.id }), onClose)}
            >
              Quitar marcador
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
