"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { baselineTemplate } from "@/lib/prevention/miper/chome-baseline"
import { normalizeMiperName } from "@/lib/prevention/miper/names"
import type { MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"
import { hrefToEntry } from "@/lib/prevention/miper/workspace-url"
import type { MiperWorkspace } from "@/lib/services/miper/queries"
import { toast } from "@/lib/toast"
import { saveMiperEntryAction } from "../actions"
import { beforeForwardNavigation } from "./workspace-memory"

/**
 * Lo que la cobertura de la MIPER precarga en «Nueva tarea»: una plantilla de
 * `chome-baseline` (código estable) y, si el faltante es un cargo de la nómina,
 * su nombre como puesto. Es un punto de partida editable: nunca se reaplica solo.
 */
export type NewTaskPrefill = { templateCode: string | null; position?: string }

/**
 * «Nueva tarea» (spec §2.3): en el RE-04 una tarea sin riesgos no existe, así
 * que esto crea el PRIMER riesgo de la tarea y abre su editor. Si la actividad
 * ya existe, el riesgo se inserta después de su último N° para que el RE-04
 * exportado conserve la actividad contigua.
 */
export function NewTaskDialog({ open, onOpenChange, matrixId, rows, dictionaries, prefill = null, factorIdByCode }: {
  open: boolean; onOpenChange: (open: boolean) => void; matrixId: string; rows: readonly MiperEntrySnapshot[]; dictionaries: MiperWorkspace["dictionaries"]
  /** Plantilla «Puestos de Chome» u otro punto de partida (cobertura de la MIPER). */
  prefill?: NewTaskPrefill | null
  /** Código del factor → id del catálogo, para que la plantilla traiga su factor. */
  factorIdByCode?: Readonly<Record<string, string>>
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [values, setValues] = useState({ activity: "", task: "", position: "", location: "", hazard: "" })
  const [busy, setBusy] = useState(false)
  const [allHazards, setAllHazards] = useState(true)
  // El punto de partida se aplica una vez por apertura, durante el render (no en un efecto): así el primer pintado ya lo trae.
  const [appliedPrefill, setAppliedPrefill] = useState<NewTaskPrefill | null>(null)
  const template = prefill?.templateCode ? baselineTemplate(prefill.templateCode) : undefined
  if (open && prefill && appliedPrefill !== prefill) {
    setAppliedPrefill(prefill)
    setAllHazards(true)
    setValues({ activity: template?.activity ?? "", task: template?.task ?? "", position: prefill.position ?? template?.position ?? "", location: "", hazard: template?.hazards[0] ?? "" })
  }
  if (!open && appliedPrefill !== null) setAppliedPrefill(null)
  const extraHazards = template && appliedPrefill === prefill ? template.hazards.slice(1) : []
  const factorId = template?.factorCode ? factorIdByCode?.[template.factorCode] : undefined
  const creatingRef = useRef(false)
  const set = (key: keyof typeof values) => (value: string) => setValues((current) => ({ ...current, [key]: value }))
  const ready = values.activity.trim() && values.task.trim() && values.position.trim()
  const field = (key: keyof typeof values, label: string, list: keyof MiperWorkspace["dictionaries"], required: boolean) => (
    <Field label={label} htmlFor={`miper-new-task-${key}`} required={required}>
      <Combobox id={`miper-new-task-${key}`} allowCustomValue options={dictionaries[list].map((value) => ({ value, label: value }))} value={values[key]} onChange={set(key)} placeholder="Escribe o elige…" />
    </Field>
  )
  const emptyValues = { activity: "", task: "", position: "", location: "", hazard: "" }
  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return
    if (!next) setValues(emptyValues)
    onOpenChange(next)
  }
  async function create() {
    if (creatingRef.current) return
    creatingRef.current = true
    setBusy(true)
    try {
      const activityKey = normalizeMiperName(values.activity)
      const lastOfActivity = rows.filter((row) => normalizeMiperName(row.activity ?? "") === activityKey).reduce<number | null>((max, row) => (max === null || row.rowNumber > max ? row.rowNumber : max), null)
      const state = await saveMiperEntryAction({
        matrixId, insertAfterRowNumber: lastOfActivity,
        values: { activity: values.activity.trim(), task: values.task.trim(), position: values.position.trim(), location: values.location.trim() || null, hazard: values.hazard.trim() || null, ...(factorId ? { riskFactorId: factorId } : {}) },
      })
      const id = (state.data as { id?: unknown } | undefined)?.id
      if (!state.ok || typeof id !== "string") { toast.error(state.message ?? "No se pudo crear la tarea."); return }
      /* Una fila por cada peligro esperable de la plantilla, cada una justo después de la anterior.
       * Si una falla, lo ya creado queda y se avisa: se completa a mano desde la tarea. */
      if (allHazards && extraHazards.length > 0) {
        let after = Number((state.data as { rowNumber?: unknown } | undefined)?.rowNumber)
        let created = 0
        for (const hazard of extraHazards) {
          const next = await saveMiperEntryAction({
            matrixId, insertAfterRowNumber: Number.isFinite(after) ? after : null,
            values: { activity: values.activity.trim(), task: values.task.trim(), position: values.position.trim(), location: values.location.trim() || null, hazard, ...(factorId ? { riskFactorId: factorId } : {}) },
          })
          if (!next.ok) break
          created += 1
          after = Number((next.data as { rowNumber?: unknown } | undefined)?.rowNumber)
        }
        if (created < extraHazards.length) toast.error(`Se crearon ${created + 1} de ${extraHazards.length + 1} filas. Agrega el resto desde la tarea.`)
      }
      onOpenChange(false)
      setValues({ activity: "", task: "", position: "", location: "", hazard: "" })
      const href = hrefToEntry(pathname, params, id, "identificacion")
      beforeForwardNavigation(href)
      router.push(href)
    } catch {
      toast.error("No se pudo crear la tarea.")
    } finally {
      creatingRef.current = false
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva tarea</DialogTitle>
          <DialogDescription>Indica dónde ocurre y, si quieres, el primer peligro. Después se completa su evaluación.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 md:grid-cols-2">
          {field("activity", "Actividad", "activities", true)}
          {field("task", "Tarea", "tasks", true)}
          {field("position", "Puesto de trabajo", "positions", true)}
          {field("location", "Lugar específico", "locations", false)}
          <div className="md:col-span-2">{field("hazard", "Primer peligro", "hazards", false)}</div>
        </div>
        {template && (
          <div className="space-y-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] p-3 text-sm">
            <p className="font-medium">Plantilla «{template.position}» (referencia de Chome)</p>
            <p className="text-xs text-[var(--color-text-muted)]">{template.reference}. Es un punto de partida: edita lo que no aplique a tu faena. Cada fila queda con sus datos por completar.</p>
            {extraHazards.length > 0 && (
              <>
                <Checkbox id="miper-new-task-all-hazards" checked={allHazards} onChange={(event) => setAllHazards(event.target.checked)}
                  label={`Crear también una fila por cada uno de los otros ${extraHazards.length} peligros esperables`} />
                {allHazards && <p className="text-xs text-[var(--color-text-muted)]">{extraHazards.join(" · ")}</p>}
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => handleOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={() => { void create() }} disabled={!ready} loading={busy}>Crear tarea</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
