"use client"

import * as React from "react"
import { ExportButton } from "@/components/ui/export-button"
import { PageHeader } from "@/components/ui/page-header"
import { RowActions } from "@/components/ui/row-actions"
import type { HrTransferSettings } from "@/lib/integrations/talana/hr/hr-settings"
import { exportTransferAction } from "./actions"
import { BREADCRUMB, TITLE } from "./labels"
import { SettingsDialog } from "./settings-dialog"
import { StartButton, useStartTransfer } from "./start-button"

const DESCRIPTIONS: Record<HrTransferSettings["mode"], string> = {
  off: "Apagado: no lee Talana por su cuenta.",
  simulate: "Cada mañana lee Talana y muestra qué cambiaría, sin guardar nada.",
  apply: "Cada mañana trae a Chome lo que cambió en Talana.",
}

export function TransferHeader({ settings, canStart, running, canExport }: {
  settings: HrTransferSettings
  /** Hay con qué leer Talana, y la página no lo ofrece más abajo. */
  canStart: boolean
  running: boolean
  canExport: boolean
}) {
  const [configuring, setConfiguring] = React.useState(false)
  const applies = settings.mode === "apply"
  const actions = React.useMemo(() => (
    <Actions
      applies={applies} canStart={canStart} running={running} canExport={canExport}
      onConfigure={() => setConfiguring(true)}
    />
  ), [applies, canStart, running, canExport])

  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTIONS[settings.mode]} breadcrumb={BREADCRUMB} actions={actions} />
      {/* Fuera de las acciones: ésas se pintan dos veces, en la barra y en el teléfono. */}
      <SettingsDialog settings={settings} open={configuring} onOpenChange={setConfiguring} />
    </>
  )
}

function Actions({ applies, canStart, running, canExport, onConfigure }: {
  applies: boolean
  canStart: boolean
  running: boolean
  canExport: boolean
  onConfigure: () => void
}) {
  const simulation = useStartTransfer()
  return (
    <>
      {canStart && <StartButton mode={applies ? "apply" : "simulate"} disabled={running} />}
      {canExport && <ExportButton action={exportTransferAction} />}
      <RowActions
        label="traslado"
        inlineLimit={1}
        actions={[
          { label: "Simular ahora", hidden: !canStart || !applies, disabled: running || simulation.pending, onSelect: () => simulation.start("simulate") },
          { label: "Configurar", onSelect: onConfigure },
        ]}
      />
    </>
  )
}
