"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Card } from "@/components/ui/card"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MetaBadge, metaFor, type StateMetaInput } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { FileInput } from "@/components/ui/file-input"
import { Input } from "@/components/ui/input"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { describePdtpDue } from "@/lib/services/pdtp/schedule-definition"
import type { listPdtpDemandActivities } from "@/lib/services/prevention-pdtp"
import type { listPdtpObligationsPage, PdtpObligationListFilter, PdtpObligationStatusCounts } from "@/lib/services/pdtp/obligations"
import { cancelPdtpObligationAction, createPdtpObligationAction, reportPdtpObligationAction } from "./actions"

type DemandActivity = Awaited<ReturnType<typeof listPdtpDemandActivities>>[number]
type ObligationRow = Awaited<ReturnType<typeof listPdtpObligationsPage>>["rows"][number]
type Worksite = { id: string; name: string }

/** Label + variante en un solo mapa: el color lo decide el estado. */
const STATUS_META: Record<string, StateMetaInput> = {
  pending:   { label: "Pendiente",   variant: "warning" },
  overdue:   { label: "Vencida",     variant: "danger"  },
  reported:  { label: "Reportada",   variant: "info"    },
  completed: { label: "Completada",  variant: "success" },
  cancelled: { label: "Cancelada",   variant: "neutral" },
}

/** Formato de fecha canónico del design system; el nulo mantiene su "Sin plazo". */
function dateTime(value: string | null) {
  if (!value) return "Sin plazo"
  return formatDateTime(value)
}

function clientRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function PdtpObligationsWorkbench({
  worksites, activities, obligations, counts, total, pagination, filters, canExecute, canCancel, canApprove, reportableObligationIds, fileRequiredObligationIds, reporterByObligationId,
}: {
  worksites: Worksite[]
  activities: DemandActivity[]
  /** Sólo la página visible (PREV-M09): el servidor pagina y filtra. */
  obligations: ObligationRow[]
  /** Contadores de los tiles, calculados en la base con los filtros de faena y texto. */
  counts: PdtpObligationStatusCounts
  /** Casos que cumplen todos los filtros (todas las páginas). */
  total: number
  /** `ServerPagination` ya armado en el servidor (sus enlaces son funciones de la URL). */
  pagination?: React.ReactNode
  filters: { status: PdtpObligationListFilter; worksiteId: string; search: string }
  canExecute: boolean
  /** Cancelar es gestión, no trabajo de terreno: permiso propio. */
  canCancel: boolean
  /** Aprobaciones exige `prevention:pdtp:approve`: sin él no se ofrece el enlace. */
  canApprove: boolean
  /** Casos que el servidor sólo acepta con un archivo adjunto. */
  fileRequiredObligationIds: readonly string[]
  /** Quién reporta cada caso que esta persona no puede reportar. */
  reporterByObligationId: Readonly<Record<string, string>>
  /**
   * PREV-I03: casos de la página que esta persona puede reportar. Sin la lista
   * (Prevención) se ofrece en todos. El servidor rechaza igual.
   */
  reportableObligationIds?: readonly string[]
}) {
  useWorksiteFilterPresence()
  const router = useRouter()
  const { setFilter, clearFilters } = useUrlFilters()
  const [createOpen, setCreateOpen] = React.useState(false)
  const [reporting, setReporting] = React.useState<ObligationRow | null>(null)
  const [cancelling, setCancelling] = React.useState<ObligationRow | null>(null)
  const reportable = React.useMemo(() => reportableObligationIds ? new Set(reportableObligationIds) : null, [reportableObligationIds])
  const canReport = (row: ObligationRow) => canExecute && (reportable === null || reportable.has(row.obligation.id))
  const isFiltered = filters.status !== "open" || filters.worksiteId !== "all" || filters.search !== ""
  const hasAnyCase = counts.pending + counts.overdue + counts.reported > 0
  // Sin actividades operables la lista no se pinta, así que unos tiles con
  // cifras hablarían de casos que esta pantalla no puede mostrar.
  const showsList = activities.length > 0
  const createBlockedReason = activities.length === 0
    ? "Activa un programa y confirma sus actividades a demanda o por evento para registrar casos."
    : worksites.length === 0
      ? "No hay faenas visibles para registrar una necesidad o evento."
      : null

  function openCreate() {
    setCreateOpen(true)
  }

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Actividades a demanda y por evento"
        description="Casos reales, plazos y evidencias de las actividades no calendarizadas."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "A demanda y por evento" }]} />}
        actions={canExecute ? (
          <div className="flex flex-col items-end gap-1">
            <Button type="button" onClick={openCreate} disabled={createBlockedReason !== null} aria-describedby={createBlockedReason ? "registrar-bloqueado" : undefined}>Registrar necesidad o evento</Button>
            {createBlockedReason && <span id="registrar-bloqueado" className="max-w-[22rem] text-right text-xs text-[var(--color-text-subtle)]">{createBlockedReason}</span>}
          </div>
        ) : undefined}
      />

      {/* El caso "sin faenas" también lo dice la ayuda del botón; aquí sólo se
          explica el alcance, que es lo que el botón no puede decir. */}
      {canExecute && activities.length > 0 && worksites.length === 0 && (
        <Callout tone="info" className="mb-4">
          No hay faenas visibles para registrar una necesidad o evento. Verifica tu faena asignada o el alcance del programa.
        </Callout>
      )}

      {/* Los tiles se pintan con los mismos filtros que la lista: si la lista no
          se puede pintar (sin actividades operables), los tiles tampoco. */}
      {showsList && (
        <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)] sm:grid-cols-3">
          {([
            { key: "pending", label: "Pendientes", value: counts.pending, empty: "Sin pendientes", detail: "Dentro de plazo" },
            { key: "overdue", label: "Vencidas", value: counts.overdue, empty: "Sin vencidas", detail: "Requieren atención" },
            { key: "reported", label: "Por aprobar", value: counts.reported, empty: "Sin aprobaciones", detail: "Trabajo ya informado" },
          ] as const).map((metric) => (
            <button key={metric.key} type="button" onClick={() => setFilter("estado", filters.status === metric.key ? null : metric.key)} aria-pressed={filters.status === metric.key} className="border-r border-[var(--color-border)] px-4 py-3 text-left hover:bg-[var(--color-surface-2)] aria-pressed:bg-[var(--color-primary-tint)]">
              <span className="text-eyebrow">{metric.label}</span>
              {metric.value === 0
                ? <span className="mt-1 block text-base font-medium leading-snug text-[var(--color-text-muted)]">{metric.empty}</span>
                : <strong className="mt-1 block font-mono text-xl tabular-nums">{metric.value}</strong>}
              <span className="text-xs text-[var(--color-text-subtle)]">{metric.detail}</span>
            </button>
          ))}
        </div>
      )}

      {/* PREV-M09: la búsqueda es en la base (la ruta está en ROUTES_WITH_OWN_SEARCH). */}
      <ListingToolbar
        className="mt-4 mb-0"
        search={<FilterSearchInput param="q" placeholder="Buscar por actividad, faena o fuente..." ariaLabel="Buscar casos" />}
      >
        <Select value={filters.worksiteId} onValueChange={(value) => setFilter("faena", value === "all" ? null : value)}>
          <SelectTrigger className="w-56" aria-label="Faena"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todas las faenas visibles</SelectItem>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
      </ListingToolbar>

      {activities.length === 0 ? (
        <EmptyState
          title="No hay actividades operables por evento"
          description="Activa un programa y confirma en el constructor cuáles actividades ocurren a demanda o por un evento, con plazo y evidencia definidos."
          action={<Button asChild variant="secondary"><Link href="/prevencion/pdtp">Abrir programas</Link></Button>}
        />
      ) : total === 0 && !isFiltered && !hasAnyCase ? (
        <EmptyState
          title="Sin casos"
          description="Aún no ha ocurrido una necesidad o evento. Esto no equivale a 0 % ni a 100 % de cumplimiento."
          action={canExecute ? <Button type="button" onClick={openCreate}>Registrar el primer caso</Button> : undefined}
        />
      ) : obligations.length === 0 ? (
        <EmptyState compact title="No hay resultados con estos filtros" description="Cambia el estado, la faena o el texto de búsqueda." action={<Button type="button" variant="secondary" onClick={() => clearFilters()}>Limpiar filtros</Button>} />
      ) : (
        <Card className="mt-4 overflow-hidden">
          <div className="divide-y divide-[var(--color-border)]">
            {obligations.map((row) => (
              <article key={row.obligation.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_13rem_15rem] lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <MetaBadge meta={metaFor(STATUS_META, row.effectiveStatus)} dot />
                    <span className="font-mono text-xs text-[var(--color-text-subtle)]">Actividad {row.activityNumber}</span>
                    <span className="text-xs text-[var(--color-text-subtle)]">{row.worksiteName}</span>
                  </div>
                  <h2 className="mt-2 text-sm font-semibold text-[var(--color-text)]">{row.activityName}</h2>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    <ObligationOrigin obligation={row.obligation} />
                  </p>
                  {row.rejectionReason && (row.effectiveStatus === "pending" || row.effectiveStatus === "overdue") && (
                    <p className="mt-1 text-sm text-[var(--color-warning-ink)]">Se rechazó el reporte. Motivo: {row.rejectionReason}</p>
                  )}
                </div>
                <div>
                  <p className="text-eyebrow">Plazo</p>
                  <p className={row.effectiveStatus === "overdue" ? "mt-1 text-sm font-semibold text-[var(--color-danger)]" : "mt-1 text-sm text-[var(--color-text)]"}>{dateTime(row.obligation.dueAt)}</p>
                  <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Cantidad esperada: {row.obligation.plannedQuantity}</p>
                </div>
                {(canExecute || canCancel || canApprove) && (
                  <div className="flex flex-wrap justify-end gap-2">
                    {canReport(row) && (row.effectiveStatus === "pending" || row.effectiveStatus === "overdue") && <Button type="button" size="sm" onClick={() => setReporting(row)}>Reportar trabajo</Button>}
                    {canExecute && !canReport(row) && reporterByObligationId[row.obligation.id] && (row.effectiveStatus === "pending" || row.effectiveStatus === "overdue") && (
                      <span className="self-center text-xs text-[var(--color-text-muted)]">La reporta: {reporterByObligationId[row.obligation.id]}</span>
                    )}
                    {canCancel && (row.effectiveStatus === "pending" || row.effectiveStatus === "overdue") && (row.pendingCancellation
                      ? <span className="self-center text-xs text-[var(--color-text-muted)]">Cancelación en revisión</span>
                      : <Button type="button" size="sm" variant="ghost" onClick={() => setCancelling(row)}>Cancelar</Button>)}
                    {row.effectiveStatus === "reported" && (canApprove
                      ? <Button type="button" size="sm" variant="secondary" onClick={() => router.push("/prevencion/pdtp/aprobaciones")}>Ir a aprobación</Button>
                      : <span className="self-center text-xs text-[var(--color-text-muted)]">Esperando aprobación</span>)}
                  </div>
                )}
              </article>
            ))}
          </div>
          {pagination}
        </Card>
      )}


      <CreateObligationDialog open={createOpen} onOpenChange={setCreateOpen} activities={activities} worksites={worksites} onSaved={() => router.refresh()} />
      <ReportObligationDialog row={reporting} fileRequired={reporting !== null && fileRequiredObligationIds.includes(reporting.obligation.id)} onClose={() => setReporting(null)} onSaved={() => router.refresh()} />
      <CancelObligationDialog row={cancelling} onClose={() => setCancelling(null)} onSaved={() => router.refresh()} />
    </PageContainer>
  )
}



function CreateObligationDialog({ open, onOpenChange, activities, worksites, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; activities: DemandActivity[]; worksites: Worksite[]; onSaved: () => void }) {
  const [activityId, setActivityId] = React.useState(activities[0]?.id ?? "")
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [sourceType, setSourceType] = React.useState("")
  const [sourceId, setSourceId] = React.useState("")
  const [quantity, setQuantity] = React.useState("1")
  const [reason, setReason] = React.useState("")
  const [requestId, setRequestId] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const activity = activities.find((item) => item.id === activityId)
  const quantityError = quantityErrorFor(quantity)

  const [prevOpen, setPrevOpen] = React.useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) { setRequestId(clientRequestId()); setError(null) }
  }

  async function save() {
    setPending(true); setError(null)
    let result
    try {
      result = await createPdtpObligationAction({
        activityId, worksiteId, origin: "manual", clientRequestId: requestId,
        sourceType: sourceType || null, sourceId: sourceId || null,
        plannedQuantity: Number(quantity), manualReason: reason, sourceMetadata: {},
      })
    } finally {
      setPending(false)
    }
    if (!result.ok) { setError(result.message ?? "No se pudo registrar el caso."); return }
    toast.success("Caso registrado.")
    onOpenChange(false); setReason(""); setQuantity("1"); setSourceType(""); setSourceId(""); onSaved()
  }

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
    <DialogHeader><DialogTitle>Registrar una necesidad o evento</DialogTitle><DialogDescription>Esto abre una obligación real con plazo. No agrega una cuota ficticia al calendario.</DialogDescription></DialogHeader>
    <div className="space-y-4">
      <Field label="Actividad" required><Select value={activityId} onValueChange={setActivityId}><SelectTrigger><SelectValue placeholder="Selecciona una actividad" /></SelectTrigger><SelectContent>{activities.map((item) => <SelectItem key={item.id} value={item.id}>{item.programYear} · N°{item.n} · {item.activity}</SelectItem>)}</SelectContent></Select></Field>
      {activity && <p className="rounded-lg bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">{activity.mode === "triggered" ? `Por evento: ${activity.triggerDescription}` : "A demanda"} · {describePdtpDue(activity.dueDays, activity.dueHours) ? `plazo ${describePdtpDue(activity.dueDays, activity.dueHours)}` : "sin plazo configurado"} · evidencia: {activity.evidenceRequirement}</p>}
      <Field label="Faena" required><Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></Field>
      {activity?.mode === "triggered" && <div className="grid gap-3 sm:grid-cols-2"><Field label="Tipo de fuente" required><Input value={sourceType} onChange={(event) => setSourceType(event.target.value)} placeholder="Ej.: incidente" /></Field><Field label="Identificador de fuente" required><Input value={sourceId} onChange={(event) => setSourceId(event.target.value)} placeholder="Código o ID del caso" /></Field></div>}
      <Field label="Cantidad esperada" htmlFor="obligation-planned-quantity" required error={quantityError}><Input id="obligation-planned-quantity" className="max-w-32" type="number" min="0.01" step="0.25" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></Field>
      <Field label="Motivo del registro manual" required helper="Explica por qué el caso se abre manualmente y qué hecho lo originó."><Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} minLength={10} maxLength={3000} /></Field>
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
    </div>
    <DialogFooter><Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button><Button type="button" onClick={save} disabled={pending || Boolean(quantityError) || !activityId || !worksiteId || reason.trim().length < 10 || (activity?.mode === "triggered" && (!sourceType.trim() || !sourceId.trim()))}>{pending ? "Registrando..." : "Abrir obligación"}</Button></DialogFooter>
  </DialogContent></Dialog>
}

/** El campo puede quedar vacío mientras se escribe; el error lo dice junto a él. */
function quantityErrorFor(value: string) {
  return Number(value) > 0 ? undefined : "Escribe una cantidad mayor que cero."
}

/** Mismo tope que `POST /api/prevencion/pdtp/evidence`. */
const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024

function ReportObligationDialog({ row, fileRequired, onClose, onSaved }: { row: ObligationRow | null; fileRequired: boolean; onClose: () => void; onSaved: () => void }) {
  const [quantity, setQuantity] = React.useState("1")
  const [evidence, setEvidence] = React.useState("")
  const [file, setFile] = React.useState<File | null>(null)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [prevRow, setPrevRow] = React.useState(row)
  if (row !== prevRow) {
    setPrevRow(row)
    if (row) { setQuantity(String(row.obligation.plannedQuantity)); setEvidence(""); setFile(null); setError(null) }
  }
  const quantityError = quantityErrorFor(quantity)
  async function save() {
    if (!row) return
    setPending(true); setError(null)
    let result
    try {
      // PREV-B02: el caso manual se respalda con un archivo, salvo que la
      // actividad declare que basta la observación (lo valida el servidor).
      let evidenceUrl: string | undefined
      if (file) {
        if (file.size > MAX_EVIDENCE_BYTES) { setError("El archivo supera 25 MB. Comprímelo o divide el PDF antes de subirlo."); return }
        const body = new FormData()
        body.set("file", file)
        body.set("worksiteId", row.obligation.worksiteId)
        body.set("activityId", row.obligation.activityId)
        const response = await fetch("/api/prevencion/pdtp/evidence", { method: "POST", body })
        const json = await response.json().catch(() => ({}))
        if (!response.ok) { setError(json.error ?? "No se pudo subir la evidencia."); return }
        evidenceUrl = json.path as string
      }
      result = await reportPdtpObligationAction({ obligationId: row.obligation.id, executedQuantity: Number(quantity), evidenceText: evidence, evidenceUrl, evidencePhotos: [] })
    } finally {
      setPending(false)
    }
    if (!result.ok) { setError(result.message ?? "No se pudo reportar el trabajo."); return }
    toast.success("Trabajo reportado. Queda esperando aprobación.")
    onClose(); onSaved()
  }
  return <Dialog open={row !== null} onOpenChange={(value) => { if (!value) onClose() }}><DialogContent>
    <DialogHeader><DialogTitle>Reportar trabajo realizado</DialogTitle><DialogDescription>La obligación quedará reportada y pasará a aprobación; aún no contará como cumplimiento formal.</DialogDescription></DialogHeader>
    <div className="space-y-4">
      <p className="text-sm font-medium">{row?.activityName}</p>
      <Field label="Cantidad realizada" htmlFor="obligation-executed-quantity" required error={quantityError}><Input id="obligation-executed-quantity" className="max-w-32" type="number" min="0.01" step="0.25" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></Field>
      <Field label="Evidencia (foto o PDF)" htmlFor="obligation-evidence-file" required={fileRequired} helper={fileRequired
        ? "Esta actividad exige un archivo: adjunta una foto o un PDF."
        : "Puedes adjuntar una foto o un PDF, o describir abajo dónde está el respaldo."}>
        <FileInput id="obligation-evidence-file" accept="image/jpeg,image/png,application/pdf" onChange={(next: File | null) => setFile(next)} disabled={pending} />
      </Field>
      <Field label="Descripción" helper="Qué se hizo y dónde está el respaldo."><Textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} rows={4} maxLength={5000} /></Field>
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
    </div>
    <DialogFooter><Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Cancelar</Button><Button type="button" onClick={save} disabled={pending || Boolean(quantityError) || (fileRequired ? !file : evidence.trim().length === 0 && !file)}>{pending ? "Reportando..." : "Enviar a aprobación"}</Button></DialogFooter>
  </DialogContent></Dialog>
}

function CancelObligationDialog({ row, onClose, onSaved }: { row: ObligationRow | null; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [prevRow, setPrevRow] = React.useState(row)
  if (row !== prevRow) {
    setPrevRow(row)
    if (row) { setReason(""); setError(null) }
  }
  async function save() {
    if (!row) return
    setPending(true); setError(null)
    let result
    try {
      result = await cancelPdtpObligationAction({ obligationId: row.obligation.id, reason })
    } finally {
      setPending(false)
    }
    if (!result.ok) { setError(result.message ?? "No se pudo pedir la cancelación."); return }
    toast.success("Cancelación pedida: queda en revisión hasta que otra persona la apruebe.")
    onClose(); onSaved()
  }
  return <Dialog open={row !== null} onOpenChange={(value) => { if (!value) onClose() }}><DialogContent>
    <DialogHeader><DialogTitle>Pedir cancelación</DialogTitle><DialogDescription>La cancelación saca la obligación del indicador de plazos, así que la aprueba otra persona en Aprobaciones. Mientras tanto la obligación se sigue exigiendo.</DialogDescription></DialogHeader>
    <div><Field label="Motivo" required><Textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={3000} rows={3} /></Field>{error && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{error}</p>}</div>
    <DialogFooter><Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Volver</Button><Button type="button" variant="destructive" onClick={save} disabled={pending || reason.trim().length < 10}>{pending ? "Enviando..." : "Pedir cancelación"}</Button></DialogFooter>
  </DialogContent></Dialog>
}

/**
 * De dónde nació la obligación. Una entrega del RIOHS (N°18) enlaza al
 * documento, que es donde se asigna y se exime a la dotación; el resto muestra
 * su fuente como hasta ahora.
 */
function ObligationOrigin({ obligation }: { obligation: { sourceType: string | null; sourceId: string | null; sourceMetadataJson: unknown } }) {
  const metadata = (obligation.sourceMetadataJson ?? {}) as { rollout?: string; documentId?: string; version?: number }
  if (obligation.sourceType === "documento" && metadata.rollout === "riohs" && metadata.documentId) {
    return (
      <>
        Origen: nueva versión del Reglamento Interno{metadata.version ? ` (v${metadata.version})` : ""} ·{" "}
        <Link href={`/prevencion/documentacion/${metadata.documentId}`} className="underline underline-offset-2 hover:text-[var(--color-text)]">
          ver entrega a la dotación
        </Link>
      </>
    )
  }
  return <>{obligation.sourceType && obligation.sourceId ? `Origen: ${obligation.sourceType} · ${obligation.sourceId}` : "Necesidad registrada manualmente"}</>
}
