"use client"

import { HEADCOUNT_NOT_LOADED_MESSAGE, isHeadcountLoaded } from "@/lib/prevention/department"
import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { resolvePreventiveOrganization } from "@/lib/prevention/cphs-organization"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { RowActions } from "@/components/ui/row-actions"
import { Check, SlidersHorizontal, X } from "@phosphor-icons/react"
import { useOperation } from "@/lib/hooks/use-operation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { pdtpIndicatorModeLabel, pdtpScheduleModeLabel } from "@/lib/prevention/pdtp"
import { setPdtpActivityWorksiteAdjustmentAction } from "../actions"

export type AplicabilidadActivity = {
  id: string
  n: number
  activity: string
  scheduleMode: string
  indicatorMode: string
}

export type AplicabilidadWorksite = {
  id: string
  name: string
  code: string
  workerCount: number
}

export type ExclusionsMap = Record<string, { reason: string; createdBy?: string }> // key: `${activityId}:${worksiteId}`
export type ParamsMap = Record<string, { expectedSubjectCount: number | null; targetCoveragePercent: number | null }> // key: `${activityId}:${worksiteId}`
/** Fase 5: nombres de los asignados nominales vigentes. key: `${activityId}:${worksiteId}` */
export type AssigneesMap = Record<string, string[]>

type Props = {
  activities: AplicabilidadActivity[]
  worksites: AplicabilidadWorksite[]
  exclusions: ExclusionsMap
  params: ParamsMap
  assignees?: AssigneesMap
  canManage: boolean
  /** El servidor ya no admite cambiar el contenido del programa: sólo se ajustan los sujetos esperados. */
  contentLocked?: boolean
  /** Actividades que la regla de Comité Paritario excluye; la lista la manda el servidor. */
  cphsActivityNumbers: readonly number[]
  programHref: string
}

const EMPTY_ASSIGNEES: AssigneesMap = {}

export function PdtpAplicabilidadClient({ activities, worksites, exclusions, params, assignees = EMPTY_ASSIGNEES, canManage, contentLocked = false, cphsActivityNumbers, programHref }: Props) {
  const router = useRouter()
  const [selectedWorksiteId, setSelectedWorksiteId] = useState<string>(worksites[0]?.id ?? "")
  const { pending, message, messageTone, setMessage, run } = useOperation()

  // Diálogo para excluir/incluir actividad
  const [editingActivity, setEditingActivity] = useState<AplicabilidadActivity | null>(null)
  const [subjectCountInput, setSubjectCountInput] = useState<string>("")
  const [coveragePercentInput, setCoveragePercentInput] = useState<string>("")
  const [reasonInput, setReasonInput] = useState<string>("")
  const [dialogOpen, setDialogOpen] = useState(false)
  // Actividad que se va a excluir. El motivo se pedía con `prompt()`; ahora con
  // un diálogo que muestra el mínimo y no deja confirmar un motivo corto.
  const [excluding, setExcluding] = useState<AplicabilidadActivity | null>(null)

  const currentWorksite = worksites.find((w) => w.id === selectedWorksiteId)
  const headcount = currentWorksite?.workerCount
  // Mismo corte que el servidor: el comité se exige con MÁS de 25 personas.
  const cphsApplies = isHeadcountLoaded(headcount) && resolvePreventiveOrganization(headcount) === "cphs"

  const handleOpenDialog = (act: AplicabilidadActivity) => {
    setEditingActivity(act)
    const key = `${act.id}:${selectedWorksiteId}`
    setSubjectCountInput(params[key]?.expectedSubjectCount ? String(params[key].expectedSubjectCount) : "")
    setCoveragePercentInput(params[key]?.targetCoveragePercent ? String(params[key].targetCoveragePercent) : "")
    setReasonInput("")
    setMessage("")
    setDialogOpen(true)
  }

  const handleToggleExclusion = (act: AplicabilidadActivity, isExcluded: boolean) => {
    if (!canManage || !selectedWorksiteId) return
    // Reincluir no pide motivo: vuelve al estado por defecto del programa.
    if (isExcluded) {
      applyExclusion(act, false, "Inclusión manual autorizada por Jefatura")
      return
    }
    setMessage("")
    setExcluding(act)
  }

  const applyExclusion = (act: AplicabilidadActivity, excluded: boolean, reason: string, onDone?: () => void) => {
    run(
      () => setPdtpActivityWorksiteAdjustmentAction({
        activityId: act.id,
        worksiteId: selectedWorksiteId,
        excluded,
        reason: reason.trim(),
      }),
      () => {
        onDone?.()
        router.refresh()
      },
    )
  }

  const handleSaveParams = () => {
    if (!editingActivity || !selectedWorksiteId) return
    if (reasonInput.trim().length < 10) {
      setMessage("Indica un motivo de ajuste de al menos 10 caracteres.", "error")
      return
    }
    const subjectCount = subjectCountInput ? parseInt(subjectCountInput, 10) : null
    const coveragePercent = coveragePercentInput ? parseFloat(coveragePercentInput) : null
    const key = `${editingActivity.id}:${selectedWorksiteId}`
    run(
      () => setPdtpActivityWorksiteAdjustmentAction({
        activityId: editingActivity.id,
        worksiteId: selectedWorksiteId,
        excluded: Boolean(exclusions[key]),
        reason: reasonInput.trim(),
        expectedSubjectCount: Number.isNaN(subjectCount) ? null : subjectCount,
        // Sin enviar la meta, el servidor conserva la que había.
        targetCoveragePercent: contentLocked ? undefined : Number.isNaN(coveragePercent) ? null : coveragePercent,
      }),
      () => {
        setDialogOpen(false)
        router.refresh()
      },
    )
  }

  const rows = activities.map((act) => {
    const key = `${act.id}:${selectedWorksiteId}`
    const exclusion = exclusions[key]
    const param = params[key]
    const isExcluded = Boolean(exclusion)
    const isCphsAct = cphsActivityNumbers.includes(act.n)
    const headcountMissing = isCphsAct && !isHeadcountLoaded(headcount)
    // Por dotación no se exige, pero sólo deja de contar cuando alguien la
    // excluye: decir «No aplica» sin exclusión contradecía al cumplimiento.
    const cphsNotRequired = isCphsAct && !headcountMissing && !cphsApplies

    const notice = isExcluded ? (
      <MetaBadge meta={{ label: "Excluida", variant: "danger" }} title={exclusion?.reason} />
    ) : headcountMissing ? (
      <MetaBadge className="whitespace-normal" meta={{ label: "Dotación no cargada", variant: "warning" }} title={`${HEADCOUNT_NOT_LOADED_MESSAGE}. Confirma la dotación antes de excluir esta actividad.`} />
    ) : cphsNotRequired ? (
      <MetaBadge className="whitespace-normal" meta={{ label: "No se exige con 25 trabajadores o menos, pero sigue contando", variant: "warning" }} title="El Comité Paritario se exige con más de 25 trabajadores (art. 23 DS 44). La actividad deja de contar en esta faena cuando la excluyes." />
    ) : null

    const parameters = (
      <>
        {param?.expectedSubjectCount != null && (
          <div>Sujetos esperados: {param.expectedSubjectCount}</div>
        )}
        {param?.targetCoveragePercent != null && (
          <div>Meta de cobertura: {param.targetCoveragePercent}%</div>
        )}
        {/* Una actividad de cobertura sin padrón no se puede medir "X de Y":
            el cálculo cae a la cantidad planificada del mes, que responde
            otra pregunta. Antes esto se veía igual que una actividad que no
            necesita padrón —un guion— y no había forma de notarlo. */}
        {act.indicatorMode === "coverage" && param?.expectedSubjectCount == null && (
          <MetaBadge meta={{ label: "Sin padrón", variant: "warning" }} title="Mide por cobertura pero nadie cargó su padrón. Mientras falte, se mide por la cantidad planificada del mes en vez de contra el total de sujetos." size="sm" className="w-fit" />
        )}
        {act.indicatorMode !== "coverage" && !param?.expectedSubjectCount && !param?.targetCoveragePercent && (
          <span className="text-[var(--color-text-muted)]">—</span>
        )}
      </>
    )

    // Quién la tiene a su nombre en esta faena. Sin nadie, la ven todos los
    // del cargo responsable: es el comportamiento por defecto, no un dato faltante.
    const assigned = (assignees[key] ?? []).length > 0 ? (
      <span className="text-[var(--color-text)]">{(assignees[key] ?? []).join(", ")}</span>
    ) : (
      <span className="text-[var(--color-text-muted)]">Todo el cargo responsable</span>
    )

    // Con el contenido bloqueado el servidor rechaza excluir, readmitir y
    // cualquier guardado sobre una excluida: no se ofrece nada de eso.
    const menu = canManage && !(contentLocked && isExcluded) ? (
      <RowActions
        label={`la actividad N° ${act.n}`}
        actions={[
          {
            label: contentLocked ? "Ajustar sujetos esperados" : "Configurar los parámetros por faena",
            icon: <SlidersHorizontal size={15} />,
            onSelect: () => handleOpenDialog(act),
            disabled: pending,
          },
          ...(contentLocked ? [] : [{
            label: isExcluded ? "Incluir en esta faena" : "Excluir de esta faena",
            tone: isExcluded ? "default" as const : "danger" as const,
            icon: isExcluded ? <Check size={15} /> : <X size={15} />,
            onSelect: () => handleToggleExclusion(act, isExcluded),
            disabled: pending || (isExcluded && cphsNotRequired),
          }]),
        ]}
      />
    ) : null

    const hasParameters = act.indicatorMode === "coverage" || param?.expectedSubjectCount != null || param?.targetCoveragePercent != null
    const hasAssignees = (assignees[key] ?? []).length > 0
    return { act, exclusion, dimmed: isExcluded, notice, parameters, hasParameters, assigned, hasAssignees, menu }
  })

  return (
    <div className="space-y-4">
      {contentLocked && canManage && (
        <Callout tone="info">
          El programa está vigente: aquí sólo puedes ajustar los sujetos esperados. Para excluir una actividad, crea una revisión.{" "}
          <Link href={programHref} className="inline-flex min-h-6 items-center font-medium underline pointer-coarse:min-h-11">Ir al programa</Link>
        </Callout>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <div>
          <label htmlFor="pdtp-applicability-worksite" className="text-eyebrow">Faena a gestionar</label>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <Select value={selectedWorksiteId} onValueChange={setSelectedWorksiteId}>
              <SelectTrigger
                id="pdtp-applicability-worksite"
                className="w-full sm:w-[360px]"
                title={currentWorksite && `${currentWorksite.name} (${currentWorksite.code})`}
              >
                <SelectValue placeholder="Seleccionar faena..." />
              </SelectTrigger>
              <SelectContent>
                {worksites.map((ws) => (
                  <SelectItem key={ws.id} value={ws.id}>
                    {ws.name} ({ws.code}) · {isHeadcountLoaded(ws.workerCount) ? `${ws.workerCount} trabajadores` : "dotación sin cargar"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {currentWorksite && (isHeadcountLoaded(currentWorksite.workerCount) ? (
              <MetaBadge className="whitespace-normal" meta={{ label: `${currentWorksite.workerCount} trabajadores (CPHS: ${cphsApplies ? "aplica" : "no aplica con 25 o menos"})`, variant: cphsApplies ? "primary" : "outline" }} />
            ) : (
              /* PRG-25: 0 no es «cero personas», es dotación no cargada. */
              <MetaBadge className="whitespace-normal" meta={{ label: HEADCOUNT_NOT_LOADED_MESSAGE, variant: "warning" }} />
            ))}
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={excluding !== null}
        onOpenChange={(open) => { if (!open) setExcluding(null) }}
        title={excluding ? `Excluir N° ${excluding.n} en ${currentWorksite?.name ?? "la faena"}` : "Excluir actividad"}
        description="La actividad deja de exigirse en esta faena y sale del denominador del programa. El motivo queda registrado."
        variant="warning"
        confirmLabel="Excluir"
        reasonLabel="Motivo de exclusión"
        loading={pending}
        onConfirm={(reason) => {
          if (!excluding) return
          // Se cierra antes de enviar: el resultado —éxito o rechazo— se
          // anuncia en la línea de estado de la página, que el modal taparía.
          const act = excluding
          setExcluding(null)
          applyExclusion(act, true, reason)
        }}
      />
      {/* El rechazo de una exclusión se anuncia aquí; antes salía en gris y como
          `status`, igual que un aviso (UIUX-26). */}
      {!dialogOpen && <OperationMessage operation={{ message, messageTone }} />}

      <ul className="space-y-3 md:hidden">
        {rows.map(({ act, exclusion, dimmed, notice, parameters, hasParameters, assigned, hasAssignees, menu }) => (
          <li key={act.id}>
            <ResponsiveDataListCard
              headingLevel={2}
              className={dimmed ? "bg-[var(--color-surface-muted)]/50" : undefined}
              // El nombre de la actividad se lee entero: la tarjeta lo recorta por defecto.
              title={<span className="block whitespace-normal">N° {act.n} · {act.activity}</span>}
              description={notice && (
                <>
                  {notice}
                  {exclusion && <span className="mt-1 block">{exclusion.reason}</span>}
                </>
              )}
              status={menu}
            >
              {/* Sólo lo que esta faena tiene distinto: «—» y «Todo el cargo responsable» se repetían en cada tarjeta. */}
              {(hasParameters || hasAssignees) && (
                <>
                  {hasParameters && <ResponsiveDataListField label="Parámetros por faena">{parameters}</ResponsiveDataListField>}
                  {hasAssignees && <ResponsiveDataListField label="Asignada a">{assigned}</ResponsiveDataListField>}
                </>
              )}
            </ResponsiveDataListCard>
          </li>
        ))}
      </ul>

      <TableRoot className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[60px]">N°</TableHead>
              <TableHead>Actividad</TableHead>
              <TableHead className="w-[140px]">Modo / indicador</TableHead>
              <TableHead className="w-[140px]">Aviso</TableHead>
              <TableHead className="w-[180px]">Parámetros por faena</TableHead>
              <TableHead className="w-[160px]">Asignada a</TableHead>
              {canManage && <TableHead className="w-[120px] text-right">Acciones</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ act, dimmed, notice, parameters, assigned, menu }) => (
              <TableRow key={act.id} className={dimmed ? "bg-[var(--color-surface-muted)]/50 opacity-75" : ""}>
                <TableCell className="font-mono font-semibold text-sm">{act.n}</TableCell>
                <TableCell>
                  <div className="font-medium text-[var(--color-text)]">{act.activity}</div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <MetaBadge meta={{ label: pdtpScheduleModeLabel(act.scheduleMode), variant: "outline" }} size="sm" className="w-fit" />
                    <span className="text-xs text-[var(--color-text-muted)]">{pdtpIndicatorModeLabel(act.indicatorMode)}</span>
                  </div>
                </TableCell>
                <TableCell>{notice}</TableCell>
                <TableCell className="text-xs font-mono">{parameters}</TableCell>
                <TableCell className="text-xs">{assigned}</TableCell>
                {canManage && <TableCell className="text-right">{menu}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>

      {/* Diálogo de edición de parámetros R1 / R2 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Parámetros por Faena: Actividad N° {editingActivity?.n}</DialogTitle>
            <DialogDescription>
              {contentLocked
                ? `Ajusta los sujetos esperados de ${currentWorksite?.name}.`
                : `Configura los sujetos esperados (todo o nada) o la meta de cobertura para ${currentWorksite?.name}.`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <Field
              label="Sujetos esperados en la faena (todo o nada)"
              htmlFor="subjectCount"
              helper="Si la inspección no alcanza este total de sujetos en la faena, la actividad cuenta 0."
            >
              <Input
                id="subjectCount"
                type="number"
                min={0}
                placeholder="Ej. 10 extintores o equipos..."
                value={subjectCountInput}
                onChange={(e) => setSubjectCountInput(e.target.value)}
              />
            </Field>

            {!contentLocked && (
              <Field
                label="Meta de cobertura de personas %"
                htmlFor="coveragePercent"
                helper="Porcentaje objetivo de personas alcanzadas sobre el padrón de la faena."
              >
                <Input
                  id="coveragePercent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  placeholder="Ej. 90.0"
                  value={coveragePercentInput}
                  onChange={(e) => setCoveragePercentInput(e.target.value)}
                />
              </Field>
            )}

            <Field
              label="Motivo del ajuste"
              htmlFor="adjustmentReason"
              required
              helper={contentLocked
                ? "Quedará en la bitácora del programa. Mínimo 10 caracteres."
                : "Quedará incorporado en la bitácora y en la revisión firmada."}
              error={message && !message.startsWith("Guardado") ? message : undefined}
            >
              <Input
                id="adjustmentReason"
                value={reasonInput}
                onChange={(event) => setReasonInput(event.target.value)}
                placeholder="Explica por qué se ajustan estos parámetros..."
              />
            </Field>
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveParams} disabled={pending}>
              Guardar parámetros
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
