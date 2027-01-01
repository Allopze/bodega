"use client"

import * as React from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cardSurface } from "@/components/ui/card"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { TableCell, TableRow } from "@/components/ui/table"
import { canEnter, type PortalStep, type ViewedPortalStep } from "@/lib/client-portal/next-step"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { ClientOverview } from "@/lib/services/client-portal/overview"
import { cn, countOf, formatDate } from "@/lib/utils"
import { InviteSheet } from "./invite-person"
import { PublishSheet } from "./publish-report"
import { useInvitation, type Invited } from "./use-invitation"
import { useRowFocus } from "./use-row-focus"

/** Un mandante con lo que le falta y a quién le toca. Lo calcula el servidor, que además lo exige en cada acción. */
export type OverviewClient = ClientOverview & { steps: ViewedPortalStep[] }

/** `worksites` se lee bajo el nombre y también sirve para buscar. */
type Row = OverviewClient & { worksites: string }

interface CellProps {
  client: Row
  /** Quien mira ve sólo lo de sus faenas: un «ninguno» vale para ellas, no para todo el mandante. */
  scoped: boolean
  onInvite: (client: Row, trigger: HTMLElement) => void
  onUpload: (client: Row, trigger: HTMLElement) => void
  onResend: (client: Row, person: Invited, trigger: HTMLElement) => void
  /** Persona a la que se le está reenviando la invitación. */
  sendingTo: string | null
}

const COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Mandante", sortable: true, width: "w-[24%]" },
  { key: "equipment", label: "Qué ve en su portal", sortable: true, sortValue: (row) => row.equipment.todos, width: "w-[25%]" },
  { key: "people", label: "Quién tiene acceso", sortable: true, sortValue: (row) => row.people[0]?.lastVisitAt, width: "w-[25%]" },
  { key: "lastReport", label: "Último informe", sortable: true, sortValue: (row) => row.lastReport?.publishedAt, width: "w-[26%]" },
]

function worksitesText(contracts: ClientOverview["contracts"]): string {
  const names = [...new Set(contracts.flatMap((contract) => contract.worksiteName ?? []))]
  if (names.length === 0) return contracts.map((contract) => contract.name).join(", ")
  // Hay faenas que ya se llaman «Faena …».
  if (names.some((name) => /^faena/i.test(name))) return names.join(", ")
  return `${names.length === 1 ? "Faena" : "Faenas"} ${names.join(", ")}`
}

const isMine = (client: OverviewClient) => client.steps.some((step) => step.turn === "tuyo")

/** Primero lo que resuelve quien mira, después lo que resuelve otro; al final, quien ya no tiene un portal que completar. */
function rank(client: OverviewClient): number {
  if (isMine(client)) return 0
  if (client.steps.length > 0) return 1
  return client.isActive && client.contracts.length > 0 ? 2 : 3
}

const stepOf = <K extends PortalStep["kind"]>(client: Row, kind: K) =>
  client.steps.find((step): step is Extract<ViewedPortalStep, { kind: K }> => step.kind === kind)

/* ── Celdas ──────────────────────────────────────────────────────────────── */

/** El ámbar queda para lo que se resuelve en esta pantalla. */
const Note = ({ children, warning = false }: { children: React.ReactNode; warning?: boolean }) => (
  <p className={cn("text-xs", warning ? "text-[var(--color-warning-ink)]" : "text-[var(--color-text-muted)]")}>{children}</p>
)
/** El dato y, debajo, lo que hay que saber de él. `none` lo reemplaza cuando no hay. */
const Cell = ({ value, none, children }: { value: React.ReactNode; none: string; children?: React.ReactNode }) => (
  <div className="space-y-0.5">
    <p className={cn("text-sm", value ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]")}>{value || none}</p>
    {children}
  </div>
)
/** Lo que falta se resuelve en la misma celda donde falta. A quien no le toca, le dice quién lo hace. */
const Step = ({ step, otherwise, children }: { step: ViewedPortalStep; otherwise: string; children: React.ReactNode }) => (
  step.turn === "tuyo" ? <div className="pt-1.5">{children}</div> : step.turn === "ajeno" ? <Note>{otherwise}</Note> : null
)
/** `of` nombra la fila para quien no la ve. */
function StepButton({ label, of, onPress, ...state }: { label: string; of: string; loading?: boolean; disabled?: boolean; onPress: (trigger: HTMLElement) => void }) {
  return (
    <Button variant="secondary" size="sm" aria-label={`${label}: ${of}`} onClick={(event) => onPress(event.currentTarget)} {...state}>{label}</Button>
  )
}
const StepLink = ({ label, of, href }: { label: string; of: string; href: string }) => (
  <Button asChild variant="secondary" size="sm"><Link href={href} aria-label={`${label}: ${of}`}>{label}</Link></Button>
)

function Identity({ client }: { client: Row }) {
  return (
    <div className="space-y-0.5">
      <p className="flex flex-wrap items-center gap-2">
        <Link href={`/mandantes/${client.id}`} className="text-sm font-medium text-[var(--color-primary-ink)] hover:underline">{client.name}</Link>
        {!client.isActive && <Badge variant="outline" size="sm">Portal cerrado</Badge>}
      </p>
      {client.worksites && <Note>{client.worksites}</Note>}
      {!client.isActive && <Note>Figura como cliente inactivo en Facturación</Note>}
    </div>
  )
}

function EquipmentCell({ client, scoped }: CellProps) {
  const { equipment, contracts } = client
  const assign = stepOf(client, "equipos")
  const worksite = stepOf(client, "faena")
  const notes = [
    equipment.documentos > 0 ? `${equipment.documentos} con documentos vencidos` : null,
    equipment.taller > 0 ? `${equipment.taller} en taller` : null,
    equipment.preventiva > 0 ? `${equipment.preventiva} con la mantención vencida` : null,
  ].filter(Boolean)
  return (
    <Cell value={equipment.todos > 0 && countOf(equipment.todos, "equipo")} none={scoped ? "Ningún equipo en tus faenas" : "Ningún equipo"}>
      {notes.length > 0 && <Note>{notes.join(", ")}</Note>}
      {contracts.length === 0 && <Note>No tiene un contrato vigente</Note>}
      {assign && (
        <Step step={assign} otherwise="Los asigna un administrador de la plataforma">
          <StepLink label="Asignar equipos" of={client.name} href={`/admin/faenas/${assign.worksiteId}`} />
        </Step>
      )}
      {worksite && (
        <>
          <Note warning={worksite.turn === "tuyo"}>Su contrato no tiene faena donde asignarlos</Note>
          <Step step={worksite} otherwise="Lo corrige un administrador de la plataforma">
            <StepLink label="Crear contrato en la faena" of={client.name} href="/admin/faenas" />
          </Step>
        </>
      )}
    </Cell>
  )
}

/** Sólo quien ya creó su contraseña puede entrar; a los demás se los nombra por lo que les falta. */
function PeopleCell({ client, onInvite, onResend, sendingTo }: CellProps) {
  const { people } = client
  const nobody = stepOf(client, "personas")
  const expired = stepOf(client, "reenviar")
  const entering = people.filter(canEnter).map((person) => person.name)
  const waiting = people.filter((person) => person.status === "invitada")
  const lastVisitAt = people[0]?.lastVisitAt
  return (
    <Cell value={entering.length > 2 ? `${entering.slice(0, 2).join(", ")} y ${entering.length - 2} más` : entering.join(" y ")} none="Nadie todavía">
      {lastVisitAt && <Note>Última visita el {formatDate(lastVisitAt)}</Note>}
      {waiting.length > 0 && <Note>{waiting.length === 1 ? `${waiting[0]!.name} todavía no crea` : `${waiting.length} personas todavía no crean`} su contraseña</Note>}
      {expired && (
        <>
          <Note warning={expired.turn === "tuyo"}>La invitación de {expired.name} venció</Note>
          <Step step={expired} otherwise="La reenvía la jefatura">
            <StepButton
              label="Reenviar invitación" of={expired.name} loading={sendingTo === expired.userId} disabled={sendingTo !== null}
              onPress={(trigger) => onResend(client, expired, trigger)}
            />
          </Step>
        </>
      )}
      {nobody && (
        <Step step={nobody} otherwise="Los invita la jefatura">
          <StepButton label="Invitar al portal" of={client.name} onPress={(trigger) => onInvite(client, trigger)} />
        </Step>
      )}
    </Cell>
  )
}

function ReportCell({ client, scoped, onUpload }: CellProps) {
  const { lastReport } = client
  const missing = stepOf(client, "informe")
  const openings = lastReport?.openings ?? []
  const opened = openings.length === 0 ? "nadie lo ha abierto" : openings.length === 1 ? `lo abrió ${openings[0]!.name}` : `lo abrieron ${openings.length} personas`
  return (
    <Cell
      value={lastReport && <a href={`/api/mandantes/informes/${lastReport.id}`} target="_blank" rel="noopener noreferrer" className="hover:underline">{lastReport.title}</a>}
      none={scoped ? "Ninguno en tus faenas" : "Ninguno todavía"}
    >
      {lastReport && <Note>{formatDate(lastReport.publishedAt)}, {opened}</Note>}
      {missing && (
        <Step step={missing} otherwise="Lo sube el administrador de contrato">
          <StepButton label="Subir informe" of={client.name} onPress={(trigger) => onUpload(client, trigger)} />
        </Step>
      )}
    </Cell>
  )
}

/* ── Tabla ───────────────────────────────────────────────────────────────── */

/**
 * Cada mandante con las tres cosas de las que trata el módulo: qué ve, quién tiene acceso y qué informe recibió. Lo que le
 * falta se resuelve en la misma celda. `actionable` = quien mira puede resolver algo; a quien sólo consulta el filtro no le
 * sirve.
 */
export function OverviewTable({ clients, scoped, actionable }: { clients: OverviewClient[]; scoped: boolean; actionable: boolean }) {
  const { searchParams } = useUrlFilters()
  const { root, remember, recover } = useRowFocus(clients)
  const { invite, sendingTo, linkDialog } = useInvitation(recover)
  // El formulario que se abre desde una fila vive aquí: al resolverse, la fila cambia y se lo llevaría, con el enlace de la
  // invitación adentro. Por lo mismo guarda al mandante como estaba al abrirlo.
  const [form, setForm] = React.useState<{ kind: "invitar" | "subir"; client: Row; open: boolean } | null>(null)
  const sheet = { open: form?.open ?? false, onClose: () => setForm((current) => current && { ...current, open: false }), onCloseAutoFocus: recover }
  const from = (client: Row, trigger: HTMLElement) => remember(trigger, `a[href="/mandantes/${client.id}"]`)
  const cell: Omit<CellProps, "client"> = {
    scoped,
    onInvite: (client, trigger) => { from(client, trigger); setForm({ kind: "invitar", client, open: true }) },
    onUpload: (client, trigger) => { from(client, trigger); setForm({ kind: "subir", client, open: true }) },
    onResend: (client, person, trigger) => { from(client, trigger); invite(person) },
    sendingTo,
  }
  const onlyMine = actionable && searchParams.get("atencion") === "1"
  const rows: Row[] = clients.filter((client) => !onlyMine || isMine(client))
    .map((client) => ({ ...client, worksites: worksitesText(client.contracts) }))
    .sort((a, b) => rank(a) - rank(b))
  return (
    <div ref={root}>
      <DataTable
        toolbar={actionable && (
          <ListingToolbar
            views={
              <ListingViews
                ariaLabel="Ver mandantes"
                historyMode="replace"
                views={[
                  { key: "todos", label: "Todos", count: clients.length, active: !onlyMine, params: { atencion: null } },
                  { key: "atencion", label: "Requiere tu atención", count: clients.filter(isMine).length, active: onlyMine, params: { atencion: "1" } },
                ]}
              />
            }
          />
        )}
        caption="Mandantes"
        columns={COLUMNS}
        rows={rows}
        searchKeys={["name", "rut", "worksites"]}
        explainEmptySearch
        hideDensityToggle
        emptyTitle="Nada requiere tu atención"
        renderRow={(client) => (
          <TableRow key={client.id}>
            <TableCell className="align-top"><Identity client={client} /></TableCell>
            <TableCell className="align-top"><EquipmentCell client={client} {...cell} /></TableCell>
            <TableCell className="align-top"><PeopleCell client={client} {...cell} /></TableCell>
            <TableCell className="align-top"><ReportCell client={client} {...cell} /></TableCell>
          </TableRow>
        )}
        renderMobileCard={(client) => (
          <div key={client.id} className={cn(cardSurface(), "space-y-3 p-4")}>
            <Identity client={client} />
            <dl className="space-y-3">
              {([["Qué ve en su portal", EquipmentCell], ["Quién tiene acceso", PeopleCell], ["Último informe", ReportCell]] as const).map(([label, Value]) => (
                <div key={label}>
                  <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
                  <dd><Value client={client} {...cell} /></dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      />
      {form?.kind === "invitar" && <InviteSheet key={form.client.id} clients={[form.client]} {...sheet} />}
      {form?.kind === "subir" && (
        <PublishSheet
          key={form.client.id} {...sheet}
          clients={[{ id: form.client.id, name: form.client.name, targets: form.client.reportTargets, readers: form.client.people.filter(canEnter).length }]}
        />
      )}
      {linkDialog}
    </div>
  )
}
