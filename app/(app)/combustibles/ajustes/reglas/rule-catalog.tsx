"use client"

import * as React from "react"
import { PencilSimple } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { describeRuleTrigger } from "@/lib/combustibles/control/catalogs"
import { ANOMALY_RULE_SEVERITY_LABELS } from "@/lib/combustibles/validation"
import { formatQty } from "@/lib/utils"
import { setAnomalyRuleStatusAction } from "./actions"
import { AnomalyRuleForm, type AnomalyRuleRow } from "./rule-form"

const SEVERITY_VARIANT: Record<string, "danger" | "warning" | "success" | "info"> = {
  low: "info", medium: "warning", high: "danger", critical: "danger",
}

export function AnomalyRuleCatalog({ rows, caseCounts, caseCountsFailed, emptyAction }: {
  rows: AnomalyRuleRow[]
  /** Casos abiertos este mes por código de regla. */
  caseCounts: Record<string, number>
  /** La lectura de casos falló: se muestra «—» en vez de un cero que sería falso. */
  caseCountsFailed: boolean
  emptyAction?: React.ReactNode
}) {
  const [editRow, setEditRow] = React.useState<AnomalyRuleRow | null>(null)
  const [pendingId, setPendingId] = React.useState<string | null>(null)
  // Estado mostrado de cada interruptor mientras la acción responde; si falla, vuelve al real.
  const [shown, setShown] = React.useState<Record<string, boolean>>({})
  // Desactivar una regla deja de abrir casos: se confirma diciendo la consecuencia.
  const [confirming, setConfirming] = React.useState<AnomalyRuleRow | null>(null)
  /*
  * El interruptor es optimista y con rollback (UIUX-89). Antes la función hacía
   * `await` sin `try/finally`: si la Server Action no llegaba al servidor —mala
   * señal en faena— ni se soltaba el `pendingId` ni se deshacía el estado
   * mostrado, y la regla quedaba pintada como «inactiva» sin haberse guardado.
   * `useOperation` existe justo para capturar ese rechazo y avisarlo.
   */
  const toggle = useOperation({ feedback: "toast" })
  function apply(row: AnomalyRuleRow, next: boolean) {
    setPendingId(row.id)
    setShown((current) => ({ ...current, [row.id]: next }))
    toggle.run(
      () => setAnomalyRuleStatusAction(row.id, next),
      () => { setPendingId(null) },
      () => {
        setPendingId(null)
        setShown((current) => { const { [row.id]: _failed, ...rest } = current; return rest })
      },
    )
  }
  function requestChange(row: AnomalyRuleRow, next: boolean) {
    if (next) { apply(row, true); return }
    setConfirming(row)
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        compact
        align="start"
        title="Aún no hay reglas de detección"
        description="Las reglas abren un caso cuando una carga o un equipo cumple su condición. Las del catálogo se crean solas con la primera revisión diaria; también puedes crear una a mano."
        action={emptyAction}
      />
    )
  }
  const activeOf = (row: AnomalyRuleRow) => (row.id in shown ? shown[row.id]! : row.isActive)
  const casesOf = (row: AnomalyRuleRow) => (caseCountsFailed ? "—" : formatQty(caseCounts[row.code] ?? 0))
  return (
    <>
      <div className="hidden md:block">
        <TableRoot aria-label="Reglas de detección">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead>Regla</TableHead>
                <TableHead>Gravedad</TableHead>
                <TableHead>Cuándo se activa</TableHead>
                <TableHead className="text-right">Casos este mes</TableHead>
                <TableHead>Activa</TableHead>
                <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const active = activeOf(row)
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-sm">
                      <span className="font-medium">{row.name}</span>
                      {row.description ? <span className="block text-xs text-[var(--color-text-muted)]">{row.description}</span> : null}
                    </TableCell>
                    <TableCell><MetaBadge meta={{ label: ANOMALY_RULE_SEVERITY_LABELS[row.severity as keyof typeof ANOMALY_RULE_SEVERITY_LABELS] ?? row.severity, variant: SEVERITY_VARIANT[row.severity] ?? "info" }} /></TableCell>
                    <TableCell className="max-w-xs text-[var(--color-text-muted)]">{describeRuleTrigger(row.code, row.config)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{casesOf(row)}</TableCell>
                    <TableCell>
                      <Switch checked={active} disabled={pendingId === row.id} label={`Regla «${row.name}» activa`} onCheckedChange={(next) => requestChange(row, next)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditRow(row)} aria-label={`Editar ${row.name}`}><PencilSimple size={15} aria-hidden />Editar</Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      </div>

      {/* TB6: en el teléfono la fila es una tarjeta con identidad, la señal y dos datos. */}
      <div className="grid grid-cols-1 gap-2 md:hidden">
        {rows.map((row) => {
          const active = activeOf(row)
          return (
            <ResponsiveDataListCard
              key={row.id}
              title={row.name}
              description={row.description}
              status={<MetaBadge meta={{ label: ANOMALY_RULE_SEVERITY_LABELS[row.severity as keyof typeof ANOMALY_RULE_SEVERITY_LABELS] ?? row.severity, variant: SEVERITY_VARIANT[row.severity] ?? "info" }} />}
              actions={
                <>
                  <Switch checked={active} disabled={pendingId === row.id} label={`Regla «${row.name}» activa`} onCheckedChange={(next) => requestChange(row, next)} />
                  <Button size="sm" variant="ghost" onClick={() => setEditRow(row)} aria-label={`Editar ${row.name}`}><PencilSimple size={15} aria-hidden />Editar</Button>
                </>
              }
            >
              <ResponsiveDataListField label="Casos este mes">{casesOf(row)}</ResponsiveDataListField>
              <ResponsiveDataListField label="Estado">{active ? "Activa" : "Inactiva"}</ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        })}
      </div>

      <details className="mt-4 rounded-xl border border-[var(--color-border)] p-4 [&_summary]:cursor-pointer">
        <summary className="text-sm font-semibold text-[var(--color-text)]">Avanzado: código de cada regla y configuración en JSON</summary>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Sólo para administración del sistema. El código de una regla del catálogo no se puede cambiar.</p>
        <TableRoot framed={false} aria-label="Código y configuración de cada regla" className="mt-3">
          <Table className="min-w-[680px]">
            <TableHeader><TableRow><TableHead>Regla</TableHead><TableHead>Código</TableHead><TableHead>Configuración</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell className="font-mono text-xs text-[var(--color-text-muted)]">{row.code}</TableCell>
                  <TableCell className="max-w-[320px] truncate font-mono text-xs text-[var(--color-text-muted)]" title={row.config ?? "{}"}>{row.config ?? "{}"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
      </details>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => { if (!open) setConfirming(null) }}
        title="¿Desactivar la regla?"
        description={confirming
          ? `«${confirming.name}» deja de abrir casos nuevos desde este momento. Los casos que ya abrió siguen abiertos y se revisan igual; si la reactivas, vuelve a detectar desde el próximo barrido.`
          : ""}
        confirmLabel="Desactivar regla"
        variant="warning"
        onConfirm={() => {
          if (!confirming) return
          const target = confirming
          setConfirming(null)
          apply(target, false)
        }}
      />

      {editRow ? (
        <AnomalyRuleForm key={editRow.id} open onClose={() => setEditRow(null)} editRow={editRow} existingCodes={rows.map((row) => row.code)} />
      ) : null}
    </>
  )
}
