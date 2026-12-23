"use client"

import * as React from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Archive, PencilSimple, ToggleLeft, ToggleRight, UploadSimple, ArrowSquareOut } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { TableRow, TableCell } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { keptValues } from "@/lib/validation/action-values"
import { pdtpProgramStatusLabel, pdtpProgramStatusVariant, pdtpResponsibleKindLabel } from "@/lib/prevention/pdtp"
import {
  publishPdtpCatalogActivityAction,
  retirePdtpCatalogActivityAction,
  togglePdtpResponsibleActiveAction,
  togglePdtpSheetActiveAction,
} from "./actions"
import { ActivityForm, type CatalogActivityRow } from "./activity-form"
import { roleLabel, type RoleLabels } from "./role-labels"
import { ResponsibleForm, type ResponsibleRow } from "./responsible-form"
import { SheetForm, type SheetRow } from "./sheet-form"

const RESP_COLUMNS = [
  { key: "displayName", label: "Nombre", sortable: true },
  { key: "roleLabel", label: "Rol", sortable: true, width: "w-44" },
  { key: "kindLabel", label: "Tipo", sortable: true, width: "w-28" },
  { key: "notes", label: "Notas", sortable: true },
  { key: "isActive", label: "Estado", sortable: true, width: "w-28" },
  { key: "", label: "", sortable: false, width: "w-14" },
]

const SHEET_COLUMNS = [
  { key: "code", label: "Código", sortable: true, width: "w-36" },
  { key: "label", label: "Etiqueta", sortable: true },
  { key: "area", label: "Área", sortable: true, width: "w-32" },
  { key: "programLabel", label: "Programa", sortable: true, width: "w-56" },
  { key: "scopeChips", label: "Alcance", sortable: false },
  { key: "isActive", label: "Estado", sortable: true, width: "w-28" },
  { key: "", label: "", sortable: false, width: "w-14" },
]

const ACTIVITY_COLUMNS = [
  { key: "code", label: "Código", sortable: true, width: "w-44" },
  { key: "title", label: "Actividad", sortable: true },
  { key: "currentRevision", label: "Revisión", sortable: true, numeric: true, width: "w-24" },
  { key: "status", label: "Estado", sortable: true, width: "w-28" },
  { key: "", label: "", sortable: false, width: "w-14" },
]

export interface ProgramSummary {
  id: string
  year: number
  version: number
  status: string
  title: string
  href: string
  /** Falso cuando el programa ya no admite cambios en su contenido. */
  editable?: boolean
}

/** Lo que el listado agrega a la hoja para saber si se puede tocar. */
type CatalogSheet = SheetRow & { locked?: boolean }

interface CatalogTabsProps {
  /** Pestaña abierta: la maneja la vista para que el botón de alta de la página siga a la pestaña. */
  tab: PdtpTab
  onTabChange: (tab: PdtpTab) => void
  activities: CatalogActivityRow[]
  roleOptions: string[]
  /** Etiqueta de cada rol por su identificador; el rol que no esté ahí se muestra con su identificador. */
  roleLabels?: RoleLabels
  responsibles: ResponsibleRow[]
  sheets: CatalogSheet[]
  programs: ProgramSummary[]
  draftPrograms: ProgramSummary[]
  canManagePrograms: boolean
}

// «Programas», no «Programas activos»: la lista trae todos los estados (borrador, en revisión, activo…).
const TABS = [
  { key: "activities", label: "Actividades" },
  { key: "responsibles", label: "Responsables" },
  { key: "sheets", label: "Hojas del programa" },
  { key: "programs", label: "Programas" },
] as const

export type PdtpTab = (typeof TABS)[number]["key"]

/**
 * Despacha una acción de formulario sin `<form>`: las acciones de fila viven en
 * un menú, que no cabe dentro de un formulario por fila. `startTransition` es lo
 * que React exige para despachar una acción fuera de un `<form action>`.
 */
function dispatchForm(dispatch: (formData: FormData) => void, fields: Record<string, string>) {
  const formData = new FormData()
  for (const [name, value] of Object.entries(fields)) formData.set(name, value)
  React.startTransition(() => dispatch(formData))
}

/** «Programa de Trabajo Preventivo SG-SST 2026 · v2»: el programa por su título, nunca por su identificador interno.
 *  El año se agrega sólo si el título no lo dice. */
function programLabel(program: Pick<ProgramSummary, "title" | "year" | "version">): string {
  const year = program.title.includes(String(program.year)) ? "" : ` · ${program.year}`
  return `${program.title}${year} · v${program.version}`
}

export function CatalogTabs({ tab, onTabChange, activities, roleOptions, roleLabels, responsibles, sheets, programs, draftPrograms, canManagePrograms }: CatalogTabsProps) {
  const [activitySheetOpen, setActivitySheetOpen] = useState(false)
  const [editActivity, setEditActivity] = useState<CatalogActivityRow | null>(null)
  const [retireActivity, setRetireActivity] = useState<CatalogActivityRow | null>(null)
  const [respSheetOpen, setRespSheetOpen] = useState(false)
  const [editResp, setEditResp] = useState<ResponsibleRow | null>(null)
  const [sheetSheetOpen, setSheetSheetOpen] = useState(false)
  const [editSheet, setEditSheet] = useState<SheetRow | null>(null)

  const [respToggleState, respToggleAction] = useFormAction(togglePdtpResponsibleActiveAction, { initialState: INITIAL_STATE })
  const [sheetToggleState, sheetToggleAction] = useFormAction(togglePdtpSheetActiveAction, { initialState: INITIAL_STATE })
  const [publishState, publishAction] = useFormAction(publishPdtpCatalogActivityAction, { initialState: INITIAL_STATE })

  useEffect(() => {
    if (respToggleState.message) {
      (respToggleState.ok ? toast.success : toast.error).call(null, respToggleState.message)
    }
  }, [respToggleState])
  useEffect(() => {
    if (sheetToggleState.message) {
      (sheetToggleState.ok ? toast.success : toast.error).call(null, sheetToggleState.message)
    }
  }, [sheetToggleState])
  useEffect(() => {
    if (publishState.message) (publishState.ok ? toast.success : toast.error)(publishState.message)
  }, [publishState])

  const closeRetire = React.useCallback(() => setRetireActivity(null), [])
  // El rol se muestra, se busca y se ordena por su etiqueta, no por el identificador interno.
  const respRows = React.useMemo(
    () => responsibles.map((responsible) => ({
      ...responsible,
      roleLabel: responsible.roleName ? roleLabel(roleLabels, responsible.roleName) : "",
      kindLabel: pdtpResponsibleKindLabel(responsible.kind),
    })) as (ResponsibleRow & { roleLabel: string } & Record<string, unknown>)[],
    [responsibles, roleLabels],
  )
  const programById = React.useMemo(() => new Map(programs.map((program) => [program.id, program])), [programs])
  const sheetRows = React.useMemo(
    () => sheets.map((sheet) => {
      const program = sheet.programId ? programById.get(sheet.programId) : undefined
      // Una hoja sin programa es una plantilla global; si el programa ya no existe se dice, no se muestra su identificador.
      const programText = !sheet.programId ? "Plantilla global" : program ? programLabel(program) : "Programa no disponible"
      // Varias hojas se llaman igual, una por programa: el botón dice de cuál es.
      const actionsLabel = `hoja ${sheet.label}, ${!sheet.programId ? "plantilla global" : program ? `programa ${program.year} v${program.version}` : "programa no disponible"}`
      return { ...sheet, programLabel: programText, actionsLabel }
    }) as (CatalogSheet & { programLabel: string; actionsLabel: string } & Record<string, unknown>)[],
    [sheets, programById],
  )
  const activityRows = activities as (CatalogActivityRow & Record<string, unknown>)[]

  function responsibleActions(r: ResponsibleRow): RowAction[] {
    return [
      { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => { setEditResp(r); setRespSheetOpen(true) } },
      {
        label: r.isActive ? "Desactivar" : "Activar",
        icon: r.isActive ? <ToggleRight size={15} /> : <ToggleLeft size={15} />,
        onSelect: () => dispatchForm(respToggleAction, { slug: r.slug, activate: String(!r.isActive) }),
      },
    ]
  }

  function sheetActions(s: CatalogSheet): RowAction[] {
    if (s.locked) return []
    return [
      { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => { setEditSheet(s); setSheetSheetOpen(true) } },
      {
        label: s.isActive ? "Desactivar" : "Activar",
        icon: s.isActive ? <ToggleRight size={15} /> : <ToggleLeft size={15} />,
        onSelect: () => dispatchForm(sheetToggleAction, { id: s.id, activate: String(!s.isActive) }),
      },
    ]
  }

  return (
    <Tabs value={tab} onValueChange={(value) => onTabChange(value as PdtpTab)} className="mb-4">
      <TabsList>
        {TABS.map((t) => (
          <TabsTrigger key={t.key} value={t.key}>
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>

      {/* `TabsContent` real por sección: el trigger activo emitía `aria-controls`
          hacia un panel que nunca existía (axe `aria-valid-attr-value`). Mismo
          contenido, mismo gating por `tab`, ahora con el id que Radix genera. */}
      <TabsContent value="activities">
        <section aria-labelledby="pdtp-activities-heading">
          {/* El rótulo de la pestaña ya titula la sección: el encabezado queda sólo para lectores de pantalla. */}
          <h2 id="pdtp-activities-heading" className="sr-only">Actividades preventivas</h2>
          <p className="mb-3 text-xs text-[var(--color-text-muted)]">El código identifica la actividad; las revisiones conservan el contenido histórico.</p>
          <DataTable
            caption="Catálogo corporativo de actividades preventivas"
            columns={ACTIVITY_COLUMNS}
            rows={activityRows}
            searchKeys={["code", "title", "description", "executionGuidance", "status"]}
            pageSize={20}
            explainEmptySearch
            emptyTitle="Sin actividades"
            emptyDescription="Crea una actividad y publícala para incorporarla a programas preventivos."
            renderMobileCard={(row) => {
              const activity = row as CatalogActivityRow
              return (
                <ResponsiveDataListCard
                  title={activity.title}
                  description={activity.description}
                  status={<CatalogStatus status={activity.status} />}
                  actions={<ActivityActions activity={activity} onRevise={() => { setEditActivity(activity); setActivitySheetOpen(true) }} onRetire={() => setRetireActivity(activity)} publishAction={publishAction} draftPrograms={draftPrograms} canManagePrograms={canManagePrograms} />}
                >
                  <ResponsiveDataListField label="Código"><span className="font-mono">{activity.code}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Revisión">{activity.currentRevision}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Detalle" className="col-span-2"><ActivityHistory activity={activity} /></ResponsiveDataListField>
                </ResponsiveDataListCard>
              )
            }}
            renderRow={(row) => {
              const activity = row as CatalogActivityRow
              return (
                <TableRow>
                  <TableCell className="font-mono text-xs">{activity.code}</TableCell>
                  <TableCell>
                    <p className="font-medium">{activity.title}</p>
                    <p className="mt-1 max-w-3xl text-xs text-[var(--color-text-muted)]">{activity.description}</p>
                    <ActivityHistory activity={activity} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{activity.currentRevision}</TableCell>
                  <TableCell><CatalogStatus status={activity.status} /></TableCell>
                  <TableCell><ActivityActions activity={activity} onRevise={() => { setEditActivity(activity); setActivitySheetOpen(true) }} onRetire={() => setRetireActivity(activity)} publishAction={publishAction} draftPrograms={draftPrograms} canManagePrograms={canManagePrograms} /></TableCell>
                </TableRow>
              )
            }}
          />
          <ActivityForm
            key={editActivity?.id ?? "revision"}
            open={activitySheetOpen}
            onClose={() => { setActivitySheetOpen(false); setEditActivity(null) }}
            activity={editActivity}
          />
          {retireActivity && (
            <RetireActivityDialog activity={retireActivity} onClose={closeRetire} />
          )}
        </section>
      </TabsContent>

      <TabsContent value="responsibles">
        <section aria-labelledby="pdtp-responsibles-heading">
          <h2 id="pdtp-responsibles-heading" className="sr-only">Responsables</h2>
          <DataTable
            caption="Responsables del programa preventivo"
            columns={RESP_COLUMNS}
            rows={respRows}
            searchKeys={["displayName", "roleLabel", "kindLabel", "notes"]}
            pageSize={20}
            explainEmptySearch
            emptyTitle="Sin responsables"
            emptyDescription="Crea el primer responsable del programa preventivo."
            renderMobileCard={(row) => {
              const r = row as ResponsibleRow & { roleLabel: string }
              return (
                <ResponsiveDataListCard
                  title={r.displayName}
                  status={r.isActive ? <MetaBadge meta={{ label: "Activo", variant: "success" }} /> : <MetaBadge meta={{ label: "Inactivo", variant: "default" }} />}
                  actions={<RowActions label={`responsable ${r.displayName}`} actions={responsibleActions(r)} />}
                >
                  <ResponsiveDataListField label="Rol">{r.roleLabel || "Sin rol"}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Tipo"><MetaBadge meta={{ label: pdtpResponsibleKindLabel(r.kind), variant: "default" }} /></ResponsiveDataListField>
                  <ResponsiveDataListField label="Notas" className="col-span-2">{r.notes || "Sin notas"}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              )
            }}
            renderRow={(row) => {
              const r = row as ResponsibleRow & { roleLabel: string }
              return (
                <React.Fragment key={r.slug}>
                  <TableRow>
                    <TableCell className="font-medium">{r.displayName}</TableCell>
                    <TableCell className="text-xs text-[var(--color-text-muted)]">
                      {r.roleLabel || "—"}
                    </TableCell>
                    <TableCell>{<MetaBadge meta={{ label: pdtpResponsibleKindLabel(r.kind), variant: "default" }} />}</TableCell>
                    <TableCell className="text-xs text-[var(--color-text-muted)]">{r.notes || "—"}</TableCell>
                    <TableCell>
                      {r.isActive
                        ? <MetaBadge meta={{ label: "Activo", variant: "success" }} />
                        : <MetaBadge meta={{ label: "Inactivo", variant: "default" }} />}
                    </TableCell>
                    <TableCell>
                      <RowActions label={`responsable ${r.displayName}`} actions={responsibleActions(r)} />
                    </TableCell>
                  </TableRow>
                </React.Fragment>
              )
            }}
          />
          <ResponsibleForm
            key={editResp?.slug ?? "editar"}
            open={respSheetOpen}
            onClose={() => setRespSheetOpen(false)}
            editResponsible={editResp}
            roleOptions={roleOptions}
            roleLabels={roleLabels}
          />
        </section>
      </TabsContent>

      <TabsContent value="sheets">
        <section aria-labelledby="pdtp-sheets-heading">
          <h2 id="pdtp-sheets-heading" className="sr-only">Hojas del programa</h2>
          {sheets.some((sheet) => sheet.locked) && (
            <p className="mb-3 text-xs text-[var(--color-text-muted)]">
              Sólo se cambian las plantillas y las hojas de programas en borrador: las demás ya están en un programa enviado a revisión o firmado.
            </p>
          )}
          <DataTable
            caption="Hojas del programa preventivo"
            columns={SHEET_COLUMNS}
            rows={sheetRows}
            searchKeys={["code", "label", "area", "programLabel"]}
            pageSize={20}
            explainEmptySearch
            emptyTitle="Sin hojas"
            emptyDescription="Crea la primera hoja del programa preventivo."
            renderMobileCard={(row) => {
              const s = row as CatalogSheet & { programLabel: string; actionsLabel: string }
              return (
                <ResponsiveDataListCard
                  title={s.label}
                  description={<span className="font-mono">{s.code}</span>}
                  status={s.isActive ? <MetaBadge meta={{ label: "Activa", variant: "success" }} /> : <MetaBadge meta={{ label: "Inactiva", variant: "default" }} />}
                  actions={<RowActions label={s.actionsLabel} actions={sheetActions(s)} />}
                >
                  <ResponsiveDataListField label="Área">{s.area}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Programa">{s.programLabel}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Alcance" className="col-span-2">
                    {s.defaultScopeRoles.length === 0 ? "Sin roles predeterminados" : <span className="flex flex-wrap gap-1">{s.defaultScopeRoles.map((role) => <MetaBadge key={role} meta={{ label: roleLabel(roleLabels, role), variant: "default" }} />)}</span>}
                  </ResponsiveDataListField>
                </ResponsiveDataListCard>
              )
            }}
            renderRow={(row) => {
              const s = row as CatalogSheet & { programLabel: string; actionsLabel: string }
              return (
                <React.Fragment key={s.id}>
                  <TableRow>
                    <TableCell className="font-mono text-xs">{s.code}</TableCell>
                    <TableCell>{s.label}</TableCell>
                    <TableCell className="text-[var(--color-text-muted)]">{s.area}</TableCell>
                    <TableCell className="text-[var(--color-text-muted)]">
                      {s.programLabel}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {s.defaultScopeRoles.length === 0 ? (
                          <span className="text-xs text-[var(--color-text-muted)]">—</span>
                        ) : (
                          s.defaultScopeRoles.map((r) => (
                            <MetaBadge key={r} meta={{ label: roleLabel(roleLabels, r), variant: "default" }} />
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {s.isActive
                        ? <MetaBadge meta={{ label: "Activa", variant: "success" }} />
                        : <MetaBadge meta={{ label: "Inactiva", variant: "default" }} />}
                    </TableCell>
                    <TableCell>
                      <RowActions label={s.actionsLabel} actions={sheetActions(s)} />
                    </TableCell>
                  </TableRow>
                </React.Fragment>
              )
            }}
          />
          <SheetForm
            key={editSheet?.id ?? "editar"}
            open={sheetSheetOpen}
            onClose={() => setSheetSheetOpen(false)}
            editSheet={editSheet}
            programs={programs}
            roleOptions={roleOptions}
            roleLabels={roleLabels}
          />
        </section>
      </TabsContent>

      <TabsContent value="programs">
        <section aria-labelledby="pdtp-programs-heading">
          <h2 id="pdtp-programs-heading" className="sr-only">Programas</h2>
          <p className="mb-3 text-xs text-[var(--color-text-muted)]">
            Solo lectura. Para editar un programa, abre su título: se abre en Prevención.
          </p>
          <ProgramTable programs={programs} />
        </section>
      </TabsContent>
    </Tabs>
  )
}

function CatalogStatus({ status }: { status: CatalogActivityRow["status"] }) {
  const meta = status === "active"
    ? { label: "Activa", variant: "success" as const }
    : status === "draft"
      ? { label: "Borrador", variant: "warning" as const }
      : { label: "Retirada", variant: "default" as const }
  return <MetaBadge meta={meta} />
}

function ActivityHistory({ activity }: { activity: CatalogActivityRow }) {
  return (
    <details className="mt-2 text-xs text-[var(--color-text-muted)]">
      <summary data-activity-summary={activity.id} className="cursor-pointer py-1 pointer-coarse:py-3.5 font-medium text-[var(--color-primary)]">Ver guía e historial</summary>
      <div className="mt-2 space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
        <div><span className="font-semibold text-[var(--color-text)]">Guía vigente:</span> {activity.executionGuidance}</div>
        {activity.retiredReason && <div><span className="font-semibold text-[var(--color-text)]">Motivo de retiro:</span> {activity.retiredReason}</div>}
        <ol className="space-y-2">
          {[...activity.revisions].reverse().map((revision) => (
            <li key={revision.revision}>
              <span className="font-semibold text-[var(--color-text)]">Revisión {revision.revision}: {revision.title}</span>
              <span className="block">{revision.changeNote || "Sin nota de cambio"}</span>
            </li>
          ))}
        </ol>
      </div>
    </details>
  )
}

function ActivityActions({
  activity,
  onRevise,
  onRetire,
  publishAction,
  draftPrograms,
  canManagePrograms,
}: {
  activity: CatalogActivityRow
  onRevise: () => void
  onRetire: () => void
  publishAction: (payload: FormData) => void
  draftPrograms: ProgramSummary[]
  canManagePrograms: boolean
}) {
  const router = useRouter()
  if (activity.status === "retired") return null
  const canConfigure = activity.status === "active" && canManagePrograms && draftPrograms.length > 0
  const configureHref = (program: ProgramSummary) => `${program.href}?catalogActivityId=${encodeURIComponent(activity.id)}`
  // Revisar, publicar, configurar y retirar viven en el menú de la fila (TB4): eran hasta tres
  // botones apilados por actividad. Retirar va al final, en rojo, como toda acción que quita algo.
  const actions: RowAction[] = [
    { label: "Revisar", icon: <PencilSimple size={15} />, onSelect: onRevise },
    {
      label: "Publicar",
      icon: <UploadSimple size={15} />,
      hidden: activity.status !== "draft",
      onSelect: () => dispatchForm(publishAction, { id: activity.id }),
    },
    // Con varios programas en borrador hay una opción por programa, rotulada con su título.
    ...(canConfigure
      ? draftPrograms.map((program): RowAction => ({
        label: draftPrograms.length === 1 ? "Configurar en programa" : `Configurar en ${program.title} · v${program.version}`,
        icon: <ArrowSquareOut size={15} />,
        onSelect: () => router.push(configureHref(program)),
      }))
      : []),
    { label: "Retirar", tone: "danger", icon: <Archive size={15} />, hidden: activity.status !== "active", onSelect: onRetire },
  ]
  return <RowActions label={`actividad ${activity.title}`} actions={actions} />
}

/**
 * Diálogo de retiro con su propio estado de envío: se monta sólo mientras está abierto, así un error
 * de una vez anterior no reaparece al abrirlo para otra actividad. El motivo es obligatorio y mínimo
 * de 10 caracteres; el servidor responde en el campo, no con un globo del navegador.
 */
function RetireActivityDialog({ activity, onClose }: { activity: CatalogActivityRow; onClose: () => void }) {
  const [state, action, , fieldError] = useFormAction(retirePdtpCatalogActivityAction, {
    initialState: INITIAL_STATE,
    keep: ["reason"],
  })
  const retiredRef = React.useRef(false)
  useEffect(() => {
    if (!state.message) return
    ;(state.ok ? toast.success : toast.error)(state.message)
    if (state.ok) {
      retiredRef.current = true
      onClose()
    }
  }, [state, onClose])
  // El menú de la actividad retirada desaparece y el foco caería en la página: va a «Ver guía e
  // historial» de la misma fila. La tabla y la tarjeta móvil existen a la vez; sólo la visible lo toma.
  function focusRetiredRow(event: Event) {
    if (!retiredRef.current) return
    event.preventDefault()
    for (const summary of document.querySelectorAll<HTMLElement>("[data-activity-summary]")) {
      if (summary.dataset.activitySummary !== activity.id) continue
      summary.focus()
      if (document.activeElement === summary) return
    }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onCloseAutoFocus={focusRetiredRow}>
        <form action={action} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Retirar {activity.title}</DialogTitle>
            {/* Retirar no desconecta lo ya cableado: las fuentes que la
                declaran siguen acreditándola contra los programas que la
                incorporaron. Decirlo acá evita creer que el retiro apaga
                la acreditación. */}
            <DialogDescription>
              No podrá seleccionarse para trabajo nuevo. Los programas que ya la incorporaron
              y las fuentes que hoy la declaran siguen acreditándola: para cortar eso, quítala
              en cada fuente.
            </DialogDescription>
          </DialogHeader>
          <input type="hidden" name="id" value={activity.id} />
          <Field label="Motivo del retiro" htmlFor="retire-reason" required error={fieldError("reason")} helper="Mínimo 10 caracteres. Queda en el historial de la actividad.">
            <Textarea
              id="retire-reason"
              name="reason"
              defaultValue={keptValues(state)("reason")}
              error={!!fieldError("reason")}
              aria-required
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="destructive"><Archive size={16} />Retirar actividad</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ProgramTable({ programs }: { programs: ProgramSummary[] }) {
  // El estado se busca y se ordena por su rótulo en español, no por el valor interno.
  const rows = React.useMemo(
    () => programs.map((program) => ({ ...program, statusLabel: pdtpProgramStatusLabel(program.status) })),
    [programs],
  )
  return (
    <DataTable
      caption="Programas de trabajo preventivo"
      columns={[
        { key: "title", label: "Título", sortable: true },
        { key: "year", label: "Año", sortable: true, numeric: true, width: "w-20" },
        { key: "version", label: "Versión", sortable: true, numeric: true, width: "w-24" },
        { key: "statusLabel", label: "Estado", sortable: true, width: "w-32" },
      ]}
      rows={rows as (ProgramSummary & { statusLabel: string } & Record<string, unknown>)[]}
      searchKeys={["title", "statusLabel"]}
      pageSize={20}
      explainEmptySearch
      emptyTitle="Sin programas"
      emptyDescription="Los programas PDTP aparecerán aquí una vez creados."
      renderMobileCard={(row) => {
        const p = row as ProgramSummary
        return (
          <ResponsiveDataListCard
            title={<Link href={p.href} className="hover:underline">{p.title}</Link>}
            status={<MetaBadge meta={{ label: pdtpProgramStatusLabel(p.status), variant: pdtpProgramStatusVariant(p.status) }} />}
            actions={<Button asChild type="button" variant="ghost" size="sm"><Link href={p.href}>Ver programa</Link></Button>}
          >
            <ResponsiveDataListField label="Año"><span className="font-mono tabular-nums text-[var(--color-text)]">{p.year}</span></ResponsiveDataListField>
            <ResponsiveDataListField label="Versión"><span className="font-mono tabular-nums text-[var(--color-text)]">{p.version}</span></ResponsiveDataListField>
          </ResponsiveDataListCard>
        )
      }}
      renderRow={(row) => {
        const p = row as ProgramSummary
        return (
          <TableRow>
            <TableCell>
              <Link href={p.href} className="font-medium text-[var(--color-primary)] hover:underline">
                {p.title}
              </Link>
            </TableCell>
            <TableCell className="text-right">{p.year}</TableCell>
            <TableCell className="text-right">{p.version}</TableCell>
            <TableCell>
              <MetaBadge meta={{ label: pdtpProgramStatusLabel(p.status), variant: pdtpProgramStatusVariant(p.status) }} />
            </TableCell>
          </TableRow>
        )
      }}
    />
  )
}
