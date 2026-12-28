"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ChoiceCardGroup, type ChoiceCardOption } from "@/components/ui/choice-card-group"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import type { HrTransferSettings } from "@/lib/integrations/talana/hr/hr-settings"
import { toast } from "@/lib/toast"
import { saveTransferSettingsAction } from "./actions"

type Key = keyof HrTransferSettings

const FIELDS: Array<{ key: Key; label: string; options: Array<ChoiceCardOption<HrTransferSettings[Key]>> }> = [
  {
    key: "mode", label: "Cada mañana, a las 06:45",
    options: [
      { value: "off", title: "Apagado", description: "No lee Talana. Puedes simular cuando quieras." },
      { value: "simulate", title: "Simular", description: "Lee Talana y muestra qué cambiaría, sin guardar nada." },
      { value: "apply", title: "Aplicar", description: "Trae a Chome lo que cambió en Talana." },
    ],
  },
  {
    key: "sending", label: "Lo que se aprueba en Chome",
    options: [
      { value: "manual", title: "Avisar qué anotar en Talana", description: "Aparece la lista «Falta anotar en Talana»." },
      { value: "off", title: "No avisar", description: "Se sigue juntando, sin mostrarse." },
    ],
  },
  {
    key: "contacts", label: "Correos, teléfonos y direcciones",
    options: [
      { value: "masked", title: "Tapados", description: "Para probar: no sirven para invitar ni para escribirle a nadie." },
      { value: "real", title: "Reales", description: "Los que figuran en Talana." },
    ],
  },
]

export function SettingsDialog({ settings, open, onOpenChange }: {
  settings: HrTransferSettings
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configurar el traslado</DialogTitle>
          <DialogDescription>Chome sólo lee Talana: nunca cambia nada allá.</DialogDescription>
        </DialogHeader>
        {/* Se monta al abrir: así cada vez parte de lo guardado. */}
        {open && <SettingsForm settings={settings} onSaved={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function SettingsForm({ settings, onSaved }: { settings: HrTransferSettings; onSaved: () => void }) {
  const [draft, setDraft] = React.useState(settings)
  const [confirming, setConfirming] = React.useState(false)
  const op = useOperation()
  const changed = FIELDS.some(({ key }) => draft[key] !== settings[key])

  function save() {
    op.run(() => saveTransferSettingsAction(draft), (result) => {
      toast.success(result.message ?? "Configuración guardada.")
      onSaved()
    }, () => setConfirming(false))
  }

  return (
    <div className="space-y-5">
      {op.message && <Callout tone="danger" role="alert">{op.message}</Callout>}
      {FIELDS.map(({ key, label, options }) => (
        <Field key={key} label={label}>
          <div>
            <ChoiceCardGroup
              label={label}
              options={options}
              value={draft[key]}
              onChange={(value) => setDraft((previous) => ({ ...previous, [key]: value }))}
              disabled={op.pending}
              className="sm:grid-cols-1"
            />
          </div>
        </Field>
      ))}
      {settings.contacts === "real" && draft.contacts === "masked" && (
        <Callout tone="warning">El próximo traslado reemplaza los correos, teléfonos y direcciones de Talana por los tapados.</Callout>
      )}
      <DialogFooter>
        <Button
          type="button"
          loading={op.pending}
          disabled={!changed || op.pending}
          onClick={() => (draft.mode === "apply" && settings.mode !== "apply" ? setConfirming(true) : save())}
        >
          Guardar cambios
        </Button>
      </DialogFooter>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Aplicar cada mañana"
        description="Las fichas, los contratos, las ausencias y los saldos de Chome van a quedar como en Talana, todos los días. Mira antes qué cambiaría en la última simulación."
        confirmLabel="Aplicar cada mañana"
        variant="warning"
        loading={op.pending}
        onConfirm={save}
      />
    </div>
  )
}
