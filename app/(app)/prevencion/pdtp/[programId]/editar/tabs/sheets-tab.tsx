"use client"

import * as React from "react"
import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/ui/field"
import { createPdtpSheetAction, deletePdtpSheetAction } from "../../../actions"
import { slugify, uniqueSlug } from "@/lib/combustibles/control/catalogs"

import type { pdtpSheets } from "@/db/schema"


export function SheetsTab({ programId, sheets, userId: _userId }: {
  programId: string
  sheets: Array<typeof pdtpSheets.$inferSelect>
  userId: string
}) {
  const programSheets = sheets.filter((s) => s.programId === programId)
  const templateSheets = sheets.filter((s) => s.programId === null)

  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-3 text-h3 text-[var(--color-text)]">Hojas de este programa ({programSheets.length})</h3>
        {programSheets.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">
            Este programa no tiene hojas propias. Las hojas comunes aparecen solas.
          </p>
        ) : (
          <ul className="space-y-1">
            {programSheets.map((sheet) => (
              <li key={sheet.id} className="flex items-center justify-between rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm">
                <span className="font-medium text-[var(--color-text)]">{sheet.label}</span>
                <DeleteSheetButton sheetId={sheet.id} label={sheet.label} programId={programId} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-3 text-h3 text-[var(--color-text)]">Hojas comunes ({templateSheets.length})</h3>
        <ul className="space-y-1">
          {templateSheets.map((sheet) => (
            <li key={sheet.id} className="flex items-center rounded border border-[var(--color-border)]/50 bg-[var(--color-surface)]/50 px-3 py-2 text-sm">
              <span className="font-medium text-[var(--color-text)]">{sheet.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="max-w-md border-t border-[var(--color-border)] pt-6">
        <h3 className="mb-3 text-h3 text-[var(--color-text)]">Crear una hoja propia</h3>
        <CreateSheetForm programId={programId} takenCodes={sheets.map((sheet) => sheet.code)} />
      </div>
    </div>
  )
}

/** El servidor exige un código (minúsculas, números y guion bajo): sale del nombre para no pedirlo. */
function sheetCode(label: string, takenCodes: string[]) {
  const base = /[a-z0-9]/i.test(label.normalize("NFD")) ? slugify(label).slice(0, 45) : "hoja"
  return uniqueSlug(base, takenCodes.map((code) => code.replace(/_/g, "-"))).replace(/-/g, "_")
}

function CreateSheetForm({ programId, takenCodes }: { programId: string; takenCodes: string[] }) {
  const [state, formAction, pending] = useActionState(createPdtpSheetAction, null)
  const [label, setLabel] = React.useState("")

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="programId" value={programId} />
      <input type="hidden" name="code" value={sheetCode(label, takenCodes)} />
      {/* El área no se muestra en ninguna pantalla: va con el valor de siempre. */}
      <input type="hidden" name="area" value="prevencion" />
      <Field label="Nombre de la hoja" htmlFor="sheet-label" required error={state?.message && !state.ok ? state.message : undefined}>
        <Input id="sheet-label" name="label" required maxLength={200} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Ej.: Turno de noche" />
      </Field>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Creando..." : "Crear hoja"}
      </Button>
    </form>
  )
}

function DeleteSheetButton({ sheetId, label, programId }: { sheetId: string; label: string; programId: string }) {
  const [state, formAction, pending] = useActionState(deletePdtpSheetAction, null)
  // Confirmación como el resto del editor (borrar programa, sección, ítem):
  // era el único destructivo de un solo clic.
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const formRef = React.useRef<HTMLFormElement>(null)

  return (
    <form ref={formRef} action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="sheetId" value={sheetId} />
      <input type="hidden" name="programId" value={programId} />
      <Button type="button" variant="ghost" size="sm" aria-label={`Eliminar la hoja ${label}`} disabled={pending} onClick={() => setConfirmOpen(true)}>
        Eliminar
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Eliminar hoja"
        description="Se elimina la hoja del programa. Las actividades no se borran; sólo dejan de estar en ella. Esta acción no se puede deshacer."
        confirmLabel="Eliminar hoja"
        variant="destructive"
        loading={pending}
        onConfirm={() => {
          setConfirmOpen(false)
          formRef.current?.requestSubmit()
        }}
      />
      {state?.message && !state.ok && (
        <p role="status" className="max-w-56 text-right text-xs text-[var(--color-danger)]">
          {state.message}
        </p>
      )}
    </form>
  )
}
