"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Upload } from "@phosphor-icons/react"
import { parseFuelExcel } from "@/lib/combustibles/import"
import { toast } from "@/lib/toast"
import { isOfflineFailure } from "@/lib/hooks/use-operation"
import { UploadStep } from "./import-fuel-modal-upload"
import { PreviewStep } from "./import-fuel-modal-preview"
import { DoneStep } from "./import-fuel-modal-done"
import type { MissingInvoiceCatalogs } from "./importar/invoice-import-catalogs"
import { missingInvoiceImportCatalogsAction } from "./importar/invoice-import-catalogs-action"
import type { Worksite, Step } from "./import-fuel-modal.helpers"
import { autoMatchWorksite, countMissingCatalogs, describeMissingCatalogs, resetImportState, STEP_LABELS } from "./import-fuel-modal.helpers"
import type { ImportResult } from "./import-fuel-modal.helpers"
import type { ParsedFuelLoad, ImportError } from "@/lib/combustibles/import"

/**
 * Importador de cargas facturadas desde Excel (`POST /api/combustibles/import`).
 *
 * Se abre desde la opción «Tengo facturas en Excel» de «Agregar datos»
 * (`?agregar=facturas` en «Fuentes de datos», vía `fuentes/add-data-launcher.tsx`),
 * que controla `open`. Sin `open` conserva su propio botón, por compatibilidad.
 */
export function ImportFuelLoadsModal({
  worksites,
  open: openProp,
  onOpenChange,
}: {
  worksites: Worksite[]
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const router = useRouter()
  const [openState, setOpenState] = useState(false)
  const controlled = openProp !== undefined
  const open = openProp ?? openState
  const setOpen = (value: boolean) => {
    if (!controlled) setOpenState(value)
    onOpenChange?.(value)
  }
  const [step, setStep] = useState<Step>("upload")
  const [fileName, setFileName] = useState("")
  const [loads, setLoads] = useState<ParsedFuelLoad[]>([])
  const [errors, setErrors] = useState<ImportError[]>([])
  const [duplicates, setDuplicates] = useState<number[]>([])
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [createMissing, setCreateMissing] = useState(false)
  const [faenaMap, setFaenaMap] = useState<Record<string, string>>({})
  // Qué patentes y proveedores del archivo faltan en el catálogo: lo responde el
  // servidor sobre las del archivo, sin mandar al navegador el padrón de otras
  // faenas (revisión 2026-12-06). `pending` mientras pregunta, `failed` si no pudo.
  const [missing, setMissing] = useState<MissingInvoiceCatalogs | "pending" | "failed" | null>(null)
  const missingRequest = useRef(0)

  const catalogCounts = countMissingCatalogs({ loads, faenaMap, createMissing, missing: typeof missing === "object" ? missing : null })
  const catalogSummary = catalogCounts
    ? describeMissingCatalogs(catalogCounts)
    : missing === "pending"
      ? "Calculando cuántos vehículos y proveedores se crearán…"
      : "No se pudo calcular cuántos vehículos y proveedores se crearán: los que falten se crearán igual al confirmar."

  async function askMissingCatalogs(parsedLoads: ParsedFuelLoad[]) {
    const request = ++missingRequest.current
    setMissing("pending")
    const answer = await missingInvoiceImportCatalogsAction({
      plates: [...new Set(parsedLoads.map((load) => load.vehicle.trim().toUpperCase()).filter(Boolean))],
      suppliers: [...new Set(parsedLoads.map((load) => load.supplier.trim().toUpperCase()).filter(Boolean))],
    }).catch(() => null)
    // Otro archivo pudo reemplazar a éste mientras tanto: su respuesta ya no aplica.
    if (request !== missingRequest.current) return
    setMissing(answer?.ok ? answer.data : "failed")
  }

  const distinctFaenas = Array.from(
    loads.reduce((m, l) => m.set(l.worksite, (m.get(l.worksite) ?? 0) + 1), new Map<string, number>()),
  ).sort((a, b) => b[1] - a[1])
  const allFaenasMapped = distinctFaenas.every(([f]) => faenaMap[f])

  function handleOpen(value: boolean) {
    if (!value) {
      const s = resetImportState()
      setStep(s.step)
      setFileName(s.fileName)
      setLoads(s.loads)
      setErrors(s.errors)
      setDuplicates(s.duplicates)
      setImporting(s.importing)
      setResult(s.result)
      setCreateMissing(s.createMissing)
      setFaenaMap({})
      missingRequest.current += 1
      setMissing(null)
    }
    setOpen(value)
  }

  function processFile(file: File) {
    if (!/\.xlsx?$/i.test(file.name)) {
      toast.error("El archivo debe ser .xlsx o .xls")
      return
    }
    setFileName(file.name)

    const reader = new FileReader()
    reader.onload = async (ev) => {
      try {
        const buffer = ev.target?.result as ArrayBuffer
        const parsed = await parseFuelExcel(buffer)
        setLoads(parsed.loads)
        setErrors(parsed.errors)
        setDuplicates(parsed.duplicates)
        const distinct = Array.from(new Set(parsed.loads.map(l => l.worksite)))
        setFaenaMap(Object.fromEntries(distinct.map(f => [f, autoMatchWorksite(f, worksites)])))
        setStep("preview")
        void askMissingCatalogs(parsed.loads)
      } catch (err) {
        console.error("parseFuelExcel failed:", err)
        toast.error(`Error al leer el Excel: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    reader.onerror = () => {
      console.error("FileReader error:", reader.error)
      toast.error(`No se pudo leer el archivo: ${reader.error?.message ?? "error desconocido"}`)
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleConfirm() {
    if (loads.length === 0) {
      toast.error("No hay cargas válidas para importar")
      return
    }
    if (!allFaenasMapped) {
      toast.error("Asigna todas las faenas del Excel antes de importar")
      return
    }

    setImporting(true)
    try {
      const response = await fetch("/api/combustibles/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loads, createMissing, faenaMapping: faenaMap }),
      })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        toast.error(errData.message ?? "Error al importar")
        return
      }
      const data = await response.json()
      if (data.ok) {
        setResult({ imported: data.imported, errors: data.errors ?? [], created: data.created ?? [] })
        setStep("done")
        toast.success(`${data.imported} cargas importadas`)
      } else {
        toast.error(data.message ?? "Error al importar")
      }
    } catch (err) {
      // El fallo de red llega como «Failed to fetch»: en inglés y sin decir qué
      // hacer. El detalle queda en la consola; a la persona se le explica.
      console.error("import request failed:", err)
      toast.error(
        isOfflineFailure(err)
          ? "No se pudo enviar el archivo. Revisa la conexión e inténtalo de nuevo."
          : "No se pudo importar el archivo. Inténtalo de nuevo y, si persiste, avisa a quien administra la plataforma.",
      )
    } finally {
      setImporting(false)
    }
  }

  function handleClose() {
    if (step === "done") router.refresh()
    handleOpen(false)
  }

  return (
    <>
      {!controlled && (
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          <Upload className="h-4 w-4 mr-1.5" />
          Importar Excel
        </Button>
      )}

      <Dialog open={open} onOpenChange={handleOpen}>
        {/* Un solo alto y un solo ancho para los tres pasos: antes la vista
            previa pasaba de `max-w-xl` a `max-w-4xl` y el diálogo se movía dos
            veces por el mismo flujo. */}
        <DialogContent className="h-[min(90dvh,40rem)] w-[calc(100%-2rem)] max-w-4xl" stableHeight>
          <DialogHeader>
            <DialogTitle>Importar cargas desde Excel</DialogTitle>
            <DialogDescription>Sube el Excel de cargas facturadas: cada fila crea una carga registrada con su factura, IEC e IVA.</DialogDescription>
          </DialogHeader>

          {/* Step indicator */}
          <div className="flex items-center gap-2 mb-4">
            {(["upload", "preview", "done"] as const).map((s, i) => {
              const active = step === s
              const isLast = i === 2
              return (
                <div key={s} className="flex items-center gap-2">
                  <div className={`flex items-center gap-1.5 text-sm ${active ? `font-semibold ${isLast ? "text-[var(--color-success)]" : "text-[var(--color-primary)]"}` : "text-[var(--color-text-muted)]"}`}>
                    {/* `--color-surface-2`/`-3` son casi blancos: el círculo se perdía
                        contra el fondo. `--color-border` es el gris de referencia para
                        elementos inactivos junto a colores saturados (primary/success). */}
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${active ? (isLast ? "bg-[var(--color-success)] text-white" : "bg-[var(--color-primary)] text-white") : "bg-[var(--color-border)]"}`}>
                      {i + 1}
                    </span>
                    {STEP_LABELS[i]}
                  </div>
                  {i < 2 && <div className="w-8 h-px bg-[var(--color-border)]" />}
                </div>
              )
            })}
          </div>

          {step === "upload" && (
            <UploadStep onFile={processFile} />
          )}

          {step === "preview" && (
            <PreviewStep
              fileName={fileName}
              loads={loads}
              errors={errors}
              duplicates={duplicates}
              importing={importing}
              createMissing={createMissing}
              catalogSummary={catalogSummary}
              distinctFaenas={distinctFaenas}
              faenaMap={faenaMap}
              allFaenasMapped={allFaenasMapped}
              worksites={worksites}
              onBack={() => setStep("upload")}
              onConfirm={handleConfirm}
              onToggleCreateMissing={setCreateMissing}
              onFaenaMapChange={(faena, value) => setFaenaMap((m) => ({ ...m, [faena]: value }))}
            />
          )}

          {step === "done" && result && (
            <DoneStep
              result={result}
              onImportAnother={() => {
                const s = resetImportState()
                setStep(s.step)
                setFileName(s.fileName)
                setLoads(s.loads)
                setErrors(s.errors)
                setResult(s.result)
              }}
              onClose={handleClose}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
