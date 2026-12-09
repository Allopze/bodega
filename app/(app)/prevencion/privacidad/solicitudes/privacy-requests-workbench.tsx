"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ShieldWarning } from "@phosphor-icons/react"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Pagination } from "@/components/ui/pagination"
import { SegmentedControl } from "@/components/ui/segmented-control"
import type { PaginationState } from "@/lib/pagination"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { MetaBadge, metaFor } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PRIVACY_REQUEST_OPEN_STATUSES, PRIVACY_REQUEST_STATUS_META, PRIVACY_RIGHT_LABELS } from "@/lib/prevention/privacy-inventory"
import { formatDate, formatDateRelative, todayInChile } from "@/lib/utils"

interface PrivacyRequestRow {
  id: string
  subjectWorkerId: string
  subjectName: string
  subjectRut: string | null
  worksiteName: string
  rightType: string
  status: string
  requestScope: string
  receivedAt: string
  dueAt: string | null
  legalHold: boolean
  legalHoldReason: string | null
  identityVerifiedAt: string | null
}

interface Props {
  rows: PrivacyRequestRow[]
  canExport: boolean
  canExportClinical: boolean
  pagination: PaginationState
  /** Solicitudes abiertas en todo el alcance de la sesión (TB5), calculado en el servidor. */
  attentionCount: number
  /** `?atencion=1`: la consulta ya trae sólo las abiertas. */
  onlyAttention: boolean
}

// Catálogos compartidos con la ficha de la solicitud (server component), que no
// puede importar valores de este módulo cliente.
const STATUS = PRIVACY_REQUEST_STATUS_META
const RIGHTS = PRIVACY_RIGHT_LABELS

/** Estados en los que la solicitud sigue viva: alguien tiene que actuar y el plazo legal corre. */
const OPEN_STATUSES: readonly string[] = PRIVACY_REQUEST_OPEN_STATUSES

type PendingAction = {
  row: PrivacyRequestRow
  toStatus: string
  title: string
  description: string
  releaseLegalHold?: boolean
  reasonRequired?: boolean
}

/**
 * Plazo legal en palabras: el listado lo decía sólo con la fecha exacta, igual
 * para una solicitud vencida que para una recién recibida. `dueAt` es un
 * `timestamptz`, así que el día se resuelve en hora de Chile antes de comparar
 * con el hoy chileno (TB7: la fecha absoluta sigue a la vista).
 */
function dueLabel(dueAt: string, today: string): string {
  const dueDay = todayInChile(dueAt)
  const relative = formatDateRelative(dueDay, today)
  return dueDay < today ? `Vencida ${relative}` : `Vence ${relative}`
}

function quickAction(row: PrivacyRequestRow): PendingAction | null {
  if (row.status === "recibida") return {
    row, toStatus: "validando_identidad", title: "Iniciar validación de identidad",
    description: "La solicitud no podrá procesarse ni exportarse hasta confirmar la identidad.",
  }
  if (row.status === "validando_identidad") return {
    row, toStatus: "en_proceso", title: "Confirmar identidad",
    description: "Esta acción registra tu usuario y la fecha como evidencia de verificación.",
  }
  if (row.status === "suspendida_retencion") return {
    row, toStatus: "en_proceso", title: "Liberar retención legal",
    description: "Confirma que terminó la causal de retención antes de continuar.", releaseLegalHold: true, reasonRequired: true,
  }
  return null
}

export function PrivacyRequestsWorkbench({ rows, canExport, canExportClinical, pagination, attentionCount, onlyAttention }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  // Con la ruta delante: `router.replace("")` resuelve contra la URL actual y
  // conserva su `?page=2`, así que volver a la página 1 no limpiaba el parámetro.
  const replaceQuery = React.useCallback((edit: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString())
    edit(params)
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [router, pathname, searchParams])
  const navigatePage = React.useCallback((page: number) => replaceQuery((params) => {
    if (page > 1) params.set("page", String(page))
    else params.delete("page")
  }), [replaceQuery])
  // El filtro cambia la consulta: vuelve a la primera página porque la tercera
  // de «Todos» no existe necesariamente entre las abiertas.
  const setAttention = React.useCallback((next: boolean) => replaceQuery((params) => {
    params.delete("page")
    if (next) params.set("atencion", "1")
    else params.delete("atencion")
  }), [replaceQuery])
  const { searchQuery } = useSafeShellHeader()
  const [today] = React.useState(() => todayInChile())
  const [pendingAction, setPendingAction] = React.useState<PendingAction | null>(null)
  const [reason, setReason] = React.useState("")
  const [exportRow, setExportRow] = React.useState<PrivacyRequestRow | null>(null)
  const [exportPurpose, setExportPurpose] = React.useState("")
  const [includeClinical, setIncludeClinical] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // TB5: «Requiere tu atención» es la condición que dispara la acción de la
  // fila. En este listado toda solicitud abierta tiene una acción de etapa a la
  // vista (iniciar la validación, confirmarla, liberar la retención, completar) y
  // un plazo legal corriendo, así que el conjunto es el de las abiertas. El
  // contador y el filtro los resuelve el servidor sobre todo el alcance: antes
  // se contaban las filas de esta página y con más de 50 solicitudes la cifra
  // quedaba corta (M18). Es un filtro de la página, no búsqueda de texto.
  const filtered = React.useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("es")
    if (!query) return rows
    return rows.filter((row) => [row.id, row.subjectName, row.subjectRut, row.worksiteName, RIGHTS[row.rightType], STATUS[row.status]?.label ?? row.status]
      .filter(Boolean).some((value) => String(value).toLocaleLowerCase("es").includes(query)))
  }, [rows, searchQuery])

  async function transition() {
    if (!pendingAction) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/prevencion/privacidad/solicitudes/${pendingAction.row.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          toStatus: pendingAction.toStatus,
          reason: reason.trim() || undefined,
          releaseLegalHold: pendingAction.releaseLegalHold,
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(body.error ?? "No se pudo actualizar la solicitud.")
      }
      setPendingAction(null)
      setReason("")
      router.refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar la solicitud.")
    } finally {
      setBusy(false)
    }
  }

  function openTerminal(row: PrivacyRequestRow, toStatus: "completada" | "rechazada" | "suspendida_retencion") {
    const config: readonly [string, string] = toStatus === "completada"
      ? ["Completar solicitud", "Registra cómo se ejecutó el derecho y entregó la respuesta."]
      : toStatus === "rechazada"
        ? ["Rechazar solicitud", "Fundamenta el rechazo sin copiar datos sensibles al motivo."]
        : ["Aplicar retención legal", "Fundamenta por qué el tratamiento o eliminación debe suspenderse."]
    setReason("")
    setError(null)
    setPendingAction({ row, toStatus, title: config[0], description: config[1], reasonRequired: true })
  }

  function startExport() {
    if (!exportRow || exportPurpose.trim().length < 3) return
    const query = new URLSearchParams({ purpose: exportPurpose.trim() })
    if (includeClinical) query.set("includeClinical", "1")
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- es la descarga de un archivo desde una ruta de API, no una página
    window.location.assign(`/api/prevencion/privacidad/solicitudes/${exportRow.id}/export?${query}`)
    setExportRow(null)
    setExportPurpose("")
    setIncludeClinical(false)
  }

  /** Acción de la etapa y menú de la fila; las mismas en la tabla y en la tarjeta móvil. */
  function rowControls(row: PrivacyRequestRow, touch = false) {
    const next = quickAction(row)
    // TB3: a la vista va la acción de la etapa —la que hace avanzar la
    // solicitud—. «Completar» y «Rechazar» quedaban contiguos y del mismo
    // tamaño: un clic mal dirigido cierra el derecho del titular.
    const primary = next ?? (row.status === "en_proceso" ? {
      row, toStatus: "completada", title: "Completar",
      description: "Registra cómo se ejecutó el derecho y entregó la respuesta.", reasonRequired: true,
    } satisfies PendingAction : null)
    const open = OPEN_STATUSES.includes(row.status)
    const exportable = canExport && row.identityVerifiedAt && ["en_proceso", "completada"].includes(row.status)
      && ["access", "portability"].includes(row.rightType)
    return (
      <div className="flex items-center justify-end gap-2">
        {primary && <Button type="button" size="sm" className={touch ? "min-h-11" : undefined} onClick={() => { setReason(""); setError(null); setPendingAction(primary) }}>{primary.title}</Button>}
        <RowActions
          label={`la solicitud de ${row.subjectName}`}
          actions={[
            { label: "Ver la solicitud", onSelect: () => router.push(`/prevencion/privacidad/solicitudes/${row.id}`) },
            { label: "Aplicar retención legal", onSelect: () => openTerminal(row, "suspendida_retencion"), hidden: !(row.status === "en_proceso" && !row.legalHold) },
            { label: "Exportar los datos", onSelect: () => { setExportRow(row); setExportPurpose(""); setIncludeClinical(false) }, hidden: !exportable },
            { label: "Rechazar la solicitud", tone: "danger", onSelect: () => openTerminal(row, "rechazada"), hidden: !open },
          ]}
        />
      </div>
    )
  }

  if (rows.length === 0 && !onlyAttention) {
    return <EmptyState icon={<ShieldWarning size={24} />} title="No hay solicitudes registradas" description="Registra la primera solicitud desde la acción del encabezado; comenzará en validación pendiente." />
  }

  return (
    <>
      <SegmentedControl
        ariaLabel="Vista de las solicitudes"
        variant="segmented"
        className="mb-3 w-fit"
        items={[
          { key: "todos", label: "Todos", active: !onlyAttention, onClick: () => setAttention(false) },
          { key: "atencion", label: `Requiere tu atención (${attentionCount})`, active: onlyAttention, onClick: () => setAttention(true) },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={<ShieldWarning size={24} />}
          title="Nada requiere tu atención"
          description="No hay solicitudes abiertas en tus faenas: todas están completadas o rechazadas."
          tone="neutral"
        />
      ) : (<>
      <div className="space-y-3 md:hidden">
        {filtered.map((row) => {
          const open = OPEN_STATUSES.includes(row.status)
          return (
            <ResponsiveDataListCard
              key={row.id}
              title={<Link href={`/prevencion/privacidad/solicitudes/${row.id}`}>{row.subjectName}</Link>}
              description={row.worksiteName}
              status={<MetaBadge meta={metaFor(STATUS, row.status)} />}
              actions={rowControls(row, true)}
            >
              <ResponsiveDataListField label="Derecho">{RIGHTS[row.rightType] ?? row.rightType}</ResponsiveDataListField>
              <ResponsiveDataListField label="Recepción">
                {formatDate(row.receivedAt)}
                {row.dueAt && open && (
                  <MetaBadge
                    meta={{ label: dueLabel(row.dueAt, today), variant: todayInChile(row.dueAt) < today ? "danger" : "warning" }}
                    className="mt-1"
                  />
                )}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Alcance" className="col-span-2">{row.requestScope}</ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Titular</TableHead><TableHead>Derecho</TableHead><TableHead>Estado</TableHead>
            <TableHead>Recepción</TableHead><TableHead>Alcance</TableHead><TableHead className="text-right">Acciones</TableHead>
          </TableRow></TableHeader>
          <TableBody>{filtered.map((row) => {
            const open = OPEN_STATUSES.includes(row.status)
            return (
              <TableRow key={row.id}>
                <TableCell><Link href={`/prevencion/privacidad/solicitudes/${row.id}`} className="font-medium hover:underline">{row.subjectName}</Link><div className="text-xs text-[var(--color-text-subtle)]">{row.subjectRut ?? "Sin RUT"} · {row.worksiteName}</div></TableCell>
                <TableCell>{RIGHTS[row.rightType] ?? row.rightType}</TableCell>
                <TableCell><MetaBadge meta={metaFor(STATUS, row.status)} /></TableCell>
                <TableCell className="text-xs">
                  {formatDate(row.receivedAt)}
                  {row.dueAt && <div>Vence {formatDate(row.dueAt)}</div>}
                  {row.dueAt && open && (
                    <MetaBadge
                      meta={{ label: dueLabel(row.dueAt, today), variant: todayInChile(row.dueAt) < today ? "danger" : "warning" }}
                      className="mt-1"
                      title={`Plazo legal: ${formatDate(row.dueAt)}`}
                    />
                  )}
                </TableCell>
                <TableCell className="max-w-sm text-xs">{row.requestScope}</TableCell>
                <TableCell>{rowControls(row)}</TableCell>
              </TableRow>
            )
          })}</TableBody>
        </Table>
      </div>
      {pagination.totalPages > 1 && (
        <div className="flex justify-center pt-2">
          <Pagination page={pagination.page} total={pagination.totalItems} perPage={pagination.limit} onPage={navigatePage} />
        </div>
      )}
      </>)}

      <Dialog open={Boolean(pendingAction)} onOpenChange={(open) => !open && !busy && setPendingAction(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{pendingAction?.title}</DialogTitle><DialogDescription>{pendingAction?.description}</DialogDescription></DialogHeader>
          {pendingAction?.reasonRequired && <Field label="Motivo" htmlFor="privacy-transition-reason" required>
            <Textarea id="privacy-transition-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={2000} disabled={busy} />
          </Field>}
          {error && <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{error}</p>}
          <DialogFooter><Button type="button" onClick={transition} disabled={busy || Boolean(pendingAction?.reasonRequired && reason.trim().length < 5)}>{busy ? "Guardando…" : "Confirmar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(exportRow)} onOpenChange={(open) => !open && setExportRow(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Exportar datos del titular</DialogTitle><DialogDescription>La identidad ya fue validada. La entrega se registrará con checksum y quedará fuera de caché.</DialogDescription></DialogHeader>
          <Field label="Propósito de la entrega" htmlFor="privacy-export-purpose" required>
            <Textarea id="privacy-export-purpose" value={exportPurpose} onChange={(event) => setExportPurpose(event.target.value)} maxLength={300} />
          </Field>
          {canExportClinical && <Checkbox id="privacy-export-clinical" label="Incluir contenido clínico (requiere canal de entrega reforzado)" checked={includeClinical} onChange={(event) => setIncludeClinical(event.target.checked)} />}
          <DialogFooter><Button type="button" onClick={startExport} disabled={exportPurpose.trim().length < 3}>Generar Excel auditado</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
