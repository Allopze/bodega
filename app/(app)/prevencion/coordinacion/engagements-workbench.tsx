"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { RowActions } from "@/components/ui/row-actions"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatDate } from "@/lib/utils"
import {
  assessArt20Reciprocity,
  buildCoordinationChecklist,
  complianceDeadlineState,
  CONTRACTOR_CHECKLIST_NOTICE,
  COORDINATION_CHECKLIST_GROUPS,
  COORDINATION_INFO_LABELS,
  COUNTERPARTY_TYPE_LABELS,
  ENGAGEMENT_DIRECTION_LABELS,
  ENGAGEMENT_KIND_LABELS,
  engagementKindBadgeVariant,
  measuresOriginLabel,
} from "@/lib/prevention/external-engagements"
import { addPrescribedMeasureAction, closeExternalEngagementAction, createExternalEngagementAction } from "./actions"
import { OperationMessage } from "@/components/prevention/operation-message"

interface EngagementRow {
  id: string
  code: string
  kind: string
  direction: string
  counterpartyType: string
  counterpartyName: string
  occurredOn: string
  subject: string
  officialReference: string | null
  infoTypes: string[] | null
  receivedInfoTypes: string[] | null
  inspectorName: string | null
  actDate: string | null
  actEvidencePath?: string | null
  complianceDueOn: string | null
  closedAt: string | null
  version: number
  worksiteId: string
  worksiteName: string
  openMeasures: number
  totalMeasures: number
}

interface Props {
  engagements: EngagementRow[]
  worksites: { id: string; name: string }[]
  responsibles: { id: string; name: string }[]
  canManage: boolean
  /** Día civil chileno, calculado en el servidor: el plazo vencido no depende del reloj del navegador. */
  today: string
}

export function EngagementsWorkbench({ engagements, worksites, responsibles, canManage, today }: Props) {
  useWorksiteFilterPresence()
  const [kind, setKind] = React.useState("all")
  const [worksiteId, setWorksiteId] = React.useState("all")
  const [createOpen, setCreateOpen] = React.useState(false)
  const [measuring, setMeasuring] = React.useState<EngagementRow | null>(null)
  const [closing, setClosing] = React.useState<EngagementRow | null>(null)
  const rows = engagements.filter((row) =>
    (kind === "all" || row.kind === kind) && (worksiteId === "all" || row.worksiteId === worksiteId))
  // La simetría del art. 20 se evalúa por faena: recibir información del
  // mandante sin haber entregado la propia es incumplimiento, y es el caso
  // habitual porque nadie registra lo que entregó.
  const reciprocityGaps = React.useMemo(() => {
    const byWorksite = new Map<string, { name: string; missing: string[] }>()
    for (const worksite of new Set(engagements.map((row) => row.worksiteId))) {
      const scoped = engagements.filter((row) => row.worksiteId === worksite)
      const assessment = assessArt20Reciprocity(scoped)
      if (!assessment.compliant) {
        byWorksite.set(worksite, {
          name: scoped[0]?.worksiteName ?? worksite,
          missing: assessment.missingDelivery.map((type) => COORDINATION_INFO_LABELS[type]),
        })
      }
    }
    return [...byWorksite.values()]
  }, [engagements])
  const checklist = React.useMemo(
    () => (worksiteId === "all" ? null : buildCoordinationChecklist(engagements.filter((row) => row.worksiteId === worksiteId))),
    [engagements, worksiteId],
  )
  return (
    <div className="space-y-4">
      {reciprocityGaps.length > 0 && (
        <Callout tone="warning" title="Coordinación del art. 20 incompleta">
          <p>El deber de informar es mutuo: estas faenas recibieron información que no consta haber entregado.</p>
          <ul className="mt-2 space-y-1">
            {reciprocityGaps.map((gap) => (
              <li key={gap.name}>{gap.name}: falta entregar {gap.missing.join(", ")}</li>
            ))}
          </ul>
        </Callout>
      )}

      <ListingToolbar
        actions={canManage ? (
          <Button type="button" onClick={() => setCreateOpen(true)} disabled={worksites.length === 0}>
            Registrar interacción
          </Button>
        ) : undefined}
      >
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="w-64" aria-label="Tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {Object.entries(ENGAGEMENT_KIND_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={worksiteId} onValueChange={setWorksiteId}>
          <SelectTrigger className="w-56" aria-label="Faena"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las faenas visibles</SelectItem>
            {[...new Map(engagements.map((row) => [row.worksiteId, row.worksiteName])).entries()].map(([id, name]) => (
              <SelectItem key={id} value={id}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ListingToolbar>

      {checklist ? (
        // INC-09: lo entregado y lo recibido, por faena, contra lo que el art. 20 (y, si Chome es contratista, el DS 76) manda intercambiar.
        <section aria-labelledby="coordination-checklist" className="rounded-lg border border-[var(--color-border)] p-4">
          <h2 id="coordination-checklist" className="text-sm font-semibold">Lista de verificación de la coordinación</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {checklist.map((group) => (
              <div key={group.key}>
                <h3 className="text-xs font-medium text-[var(--color-text-muted)]">{group.title}</h3>
                <table className="mt-1 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[var(--color-text-subtle)]">
                      <th scope="col" className="py-1 font-normal">Información</th>
                      <th scope="col" className="w-24 py-1 font-normal">Entregada</th>
                      <th scope="col" className="w-24 py-1 font-normal">Recibida</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.rows.map((row) => (
                      <tr key={row.type} className="border-t border-[var(--color-border)]">
                        <th scope="row" className="py-1.5 pr-2 text-left font-normal">{row.label}</th>
                        <td className="py-1.5">{row.delivered ? "Sí" : <span className="text-[var(--color-text-muted)]">Falta</span>}</td>
                        <td className="py-1.5">{row.received ? "Sí" : <span className="text-[var(--color-text-muted)]">Sin registro</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {group.key === "contratista" && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{CONTRACTOR_CHECKLIST_NOTICE}</p>}
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="text-xs text-[var(--color-text-muted)]">Elige una faena para ver su lista de verificación de lo entregado y recibido.</p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          title="Sin interacciones registradas"
          description="Registra la coordinación con el mandante, una fiscalización o una visita del organismo administrador."
          action={canManage ? <Button type="button" onClick={() => setCreateOpen(true)} disabled={worksites.length === 0}>Registrar interacción</Button> : undefined}
        />
      ) : (
        <TableRoot stickyHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="min-w-[16rem]">Contraparte</TableHead>
                <TableHead className="min-w-[18rem]">Asunto</TableHead>
                <TableHead>Faena</TableHead>
                <TableHead>Medidas</TableHead>
                <TableHead>Estado</TableHead>
                {canManage && <TableHead><span className="sr-only">Acciones</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const deadline = complianceDeadlineState({ complianceDueOn: row.complianceDueOn, closed: Boolean(row.closedAt), today })
                return (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">{formatDate(row.occurredOn)}</TableCell>
                    <TableCell>
                      <MetaBadge meta={{ label: `${ENGAGEMENT_KIND_LABELS[row.kind] ?? row.kind}`, variant: engagementKindBadgeVariant(row.kind) }} />
                      {row.kind === "coordinacion" && (
                        <span className="mt-1 block text-xs text-[var(--color-text-muted)]">
                          {ENGAGEMENT_DIRECTION_LABELS[row.direction] ?? row.direction}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div>{row.counterpartyName}</div>
                      <span className="text-xs text-[var(--color-text-muted)]">{COUNTERPARTY_TYPE_LABELS[row.counterpartyType] ?? row.counterpartyType}</span>
                      {row.inspectorName && <span className="block text-xs text-[var(--color-text-muted)]">Funcionario: {row.inspectorName}</span>}
                    </TableCell>
                    <TableCell>
                      <Link href={`/prevencion/coordinacion/${row.id}`} className="font-medium hover:underline">{row.subject}</Link>
                      {row.officialReference && (
                        <span className="block text-xs text-[var(--color-text-muted)]">
                          Acta {row.officialReference}{row.actDate ? ` del ${formatDate(row.actDate)}` : ""}
                          {row.actEvidencePath && (
                            <> · <a className="underline" href={`/api/prevencion/coordinacion/evidence/${encodeURIComponent(row.actEvidencePath.split("/").pop() ?? "")}`} target="_blank" rel="noreferrer">Ver archivo</a></>
                          )}
                        </span>
                      )}
                      {row.infoTypes?.length ? (
                        <span className="mt-1 block text-xs text-[var(--color-text-muted)]">
                          {row.kind === "coordinacion" && row.direction === "delivered" ? "Entregamos: " : row.kind === "coordinacion" ? "Recibimos: " : ""}
                          {row.infoTypes.map((type) => COORDINATION_INFO_LABELS[type as keyof typeof COORDINATION_INFO_LABELS] ?? type).join(" · ")}
                        </span>
                      ) : null}
                      {row.kind === "coordinacion" && row.direction === "delivered" && row.receivedInfoTypes?.length ? (
                        <span className="block text-xs text-[var(--color-text-muted)]">
                          Recibimos: {row.receivedInfoTypes.map((type) => COORDINATION_INFO_LABELS[type as keyof typeof COORDINATION_INFO_LABELS] ?? type).join(" · ")}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>{row.worksiteName}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.totalMeasures === 0
                        ? <span className="text-xs text-[var(--color-text-muted)]">Sin medidas</span>
                        : (
                          <>
                            <MetaBadge meta={{ label: `${row.openMeasures}/${row.totalMeasures} abiertas`, variant: row.openMeasures > 0 ? "warning" : "success" }} />
                            <span className="mt-1 block text-xs text-[var(--color-text-muted)]">{measuresOriginLabel(row.kind, row.counterpartyType)}</span>
                          </>
                        )}
                    </TableCell>
                    <TableCell>
                      <MetaBadge meta={{ label: `${row.closedAt ? "Cerrada" : "Abierta"}`, variant: row.closedAt ? "success" : "outline" }} />
                      {deadline && row.complianceDueOn && (
                        <span className={`mt-1 block text-xs ${deadline === "overdue" ? "font-medium text-[var(--color-danger-ink)]" : deadline === "soon" ? "text-[var(--color-warning-ink)]" : "text-[var(--color-text-muted)]"}`}>
                          {deadline === "overdue" ? `Plazo vencido el ${formatDate(row.complianceDueOn)}` : `Cumplir antes del ${formatDate(row.complianceDueOn)}`}
                        </span>
                      )}
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        {!row.closedAt && (
                          // TB4: «Agregar medida» y «Cerrar» son acciones poco frecuentes: van en el menú de la fila.
                          <RowActions
                            label={`interacción ${row.code}`}
                            actions={[
                              { label: "Agregar medida", onSelect: () => setMeasuring(row) },
                              { label: "Cerrar", onSelect: () => setClosing(row) },
                            ]}
                          />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      )}

      <CreateEngagementDialog open={createOpen} onOpenChange={setCreateOpen} worksites={worksites} />
      <AddMeasureDialog row={measuring} onClose={() => setMeasuring(null)} responsibles={responsibles} />
      <CloseEngagementDialog row={closing} onClose={() => setClosing(null)} />
    </div>
  )
}

/** Lista de verificación agrupada: art. 20 primero, lo del contratista después. */
function InfoChecklist({ legend, selected, onChange }: { legend: string; selected: string[]; onChange: (next: string[]) => void }) {
  return (
    <fieldset className="grid gap-1">
      <legend className="text-sm font-medium">{legend}</legend>
      {COORDINATION_CHECKLIST_GROUPS.map((group) => (
        <div key={group.key} className="grid gap-0.5">
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">{group.title}</p>
          {group.types.map((type) => (
            <Checkbox
              key={type}
              label={COORDINATION_INFO_LABELS[type]}
              checked={selected.includes(type)}
              onChange={(event) => onChange(event.target.checked ? [...selected, type] : selected.filter((item) => item !== type))}
            />
          ))}
        </div>
      ))}
    </fieldset>
  )
}

function CreateEngagementDialog({ open, onOpenChange, worksites }: {
  open: boolean
  onOpenChange: (value: boolean) => void
  worksites: { id: string; name: string }[]
}) {
  const router = useRouter()
  const operation = useOperation()
  const [kind, setKind] = React.useState("coordinacion")
  const [counterpartyType, setCounterpartyType] = React.useState("mandante")
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [occurredOn, setOccurredOn] = React.useState("")
  const [actDate, setActDate] = React.useState("")
  const [complianceDueOn, setComplianceDueOn] = React.useState("")
  const [actEvidencePath, setActEvidencePath] = React.useState("")
  const [delivered, setDelivered] = React.useState<string[]>([])
  const [received, setReceived] = React.useState<string[]>([])
  const isCoordination = kind === "coordinacion"
  const nothingExchanged = isCoordination && delivered.length === 0 && received.length === 0

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    // Un solo registro puede decir las dos cosas: lo entregado va en `infoTypes`
    // con dirección «entregada»; si sólo se recibió, es el registro de siempre.
    const direction = isCoordination && delivered.length > 0 ? "delivered" : "received"
    operation.run(() => createExternalEngagementAction({
      worksiteId,
      kind,
      // Una fiscalización nunca se "entrega": el servidor lo rechaza igual, pero
      // no vale la pena mandarlo mal.
      direction,
      counterpartyType,
      counterpartyName: form.get("counterpartyName"),
      counterpartyRut: form.get("counterpartyRut"),
      occurredOn,
      subject: form.get("subject"),
      summary: form.get("summary"),
      officialReference: form.get("officialReference"),
      infoTypes: isCoordination ? (delivered.length > 0 ? delivered : received) : undefined,
      receivedInfoTypes: isCoordination && received.length > 0 ? received : undefined,
      inspectorName: isCoordination ? undefined : form.get("inspectorName"),
      actDate: isCoordination ? undefined : actDate,
      complianceDueOn: isCoordination ? undefined : complianceDueOn,
      actEvidencePath: isCoordination ? undefined : actEvidencePath || undefined,
    }), () => {
      onOpenChange(false)
      // El diálogo no se desmonta al cerrarse: sin esto, la siguiente
      // interacción nacía con la fecha y los tipos de la anterior.
      setKind("coordinacion")
      setCounterpartyType("mandante")
      setOccurredOn("")
      setActDate("")
      setActEvidencePath("")
      setComplianceDueOn("")
      setDelivered([])
      setReceived([])
      router.refresh()
    })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Registrar interacción externa</DialogTitle>
            <DialogDescription>
              Coordinación del art. 20, fiscalización o visita del organismo administrador.
            </DialogDescription>
          </DialogHeader>

          <Field label="Faena">
            <Select value={worksiteId} onValueChange={setWorksiteId}>
              <SelectTrigger><SelectValue placeholder="Selecciona faena" /></SelectTrigger>
              <SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>

          <Field label="Tipo">
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(ENGAGEMENT_KIND_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          {isCoordination && (
            <>
              <InfoChecklist legend="Información que entregamos" selected={delivered} onChange={setDelivered} />
              <InfoChecklist legend="Información que recibimos" selected={received} onChange={setReceived} />
              <p className="text-xs text-[var(--color-text-muted)]">{CONTRACTOR_CHECKLIST_NOTICE}</p>
            </>
          )}

          <Field label="Tipo de contraparte">
            <Select value={counterpartyType} onValueChange={setCounterpartyType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(COUNTERPARTY_TYPE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Nombre de la contraparte"><Input name="counterpartyName" required minLength={2} /></Field>
          <Field label="RUT (opcional)"><Input name="counterpartyRut" /></Field>
          <Field label="Fecha"><DatePicker name="occurredOn" value={occurredOn} onChange={setOccurredOn} /></Field>
          <Field label="Asunto"><Input name="subject" required minLength={3} /></Field>
          <Field label={isCoordination ? "N° de acta o referencia (opcional)" : "N° de acta, resolución o comprobante"}>
            <Input name="officialReference" required={!isCoordination} minLength={isCoordination ? undefined : 3} />
          </Field>
          {!isCoordination && (
            <>
              <Field label="Funcionario que fiscaliza"><Input name="inspectorName" required minLength={3} /></Field>
              <Field label="Fecha del acta"><DatePicker name="actDate" value={actDate} onChange={setActDate} /></Field>
              <EvidenceField
                label="Archivo del acta (opcional)"
                helper="PDF o imagen del acta o resolución. Queda como evidencia legal de la fiscalización."
                uploadUrl="/api/prevencion/coordinacion/evidence"
                value={actEvidencePath}
                onChange={setActEvidencePath}
                disabled={!worksiteId}
              />
              <Field label="Plazo fijado para cumplir" hint="Si el acta prescribe medidas, la fecha límite para cumplirlas. Avisamos cuando se acerca.">
                <DatePicker name="complianceDueOn" value={complianceDueOn} onChange={setComplianceDueOn} />
              </Field>
            </>
          )}
          <Field label="Resumen (opcional)"><Textarea name="summary" /></Field>

          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !occurredOn || !worksiteId || nothingExchanged}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function AddMeasureDialog({ row, onClose, responsibles }: {
  row: EngagementRow | null
  onClose: () => void
  responsibles: { id: string; name: string }[]
}) {
  const router = useRouter()
  const operation = useOperation()
  const [responsibleUserId, setResponsibleUserId] = React.useState("")
  const [targetDate, setTargetDate] = React.useState("")
  const [priority, setPriority] = React.useState("high")
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!row) return
    const form = new FormData(event.currentTarget)
    operation.run(() => addPrescribedMeasureAction({
      engagementId: row.id,
      finding: form.get("finding"),
      actionDescription: form.get("actionDescription"),
      responsibleUserId,
      targetDate,
      priority,
      normativaLegal: form.get("normativaLegal"),
    }), () => {
      onClose()
      // Mismo diálogo para todas las filas: el responsable y el plazo de una
      // medida no deben aparecer precargados en la de otra interacción.
      setResponsibleUserId("")
      setTargetDate("")
      setPriority("high")
      router.refresh()
    })
  }
  return (
    <Dialog open={row !== null} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Medida prescrita</DialogTitle>
            <DialogDescription>
              Se registra como acción correctiva con responsable y plazo. Las medidas del organismo
              administrador son de cumplimiento obligatorio (DS 44 art. 70).
            </DialogDescription>
          </DialogHeader>
          <Field label="Hallazgo constatado"><Textarea name="finding" required minLength={10} /></Field>
          <Field label="Medida a implementar"><Textarea name="actionDescription" required minLength={10} /></Field>
          <Field label="Responsable">
            <Select value={responsibleUserId} onValueChange={setResponsibleUserId}>
              <SelectTrigger><SelectValue placeholder="Selecciona responsable" /></SelectTrigger>
              <SelectContent>{responsibles.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Plazo"><DatePicker name="targetDate" value={targetDate} onChange={setTargetDate} /></Field>
          <Field label="Prioridad">
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Baja</SelectItem>
                <SelectItem value="medium">Media</SelectItem>
                <SelectItem value="high">Alta</SelectItem>
                <SelectItem value="critical">Crítica</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Norma citada (opcional)"><Input name="normativaLegal" placeholder="Ej: DS 44 art. 13" /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !targetDate || !responsibleUserId}>Registrar medida</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CloseEngagementDialog({ row, onClose }: { row: EngagementRow | null; onClose: () => void }) {
  const router = useRouter()
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!row) return
    const form = new FormData(event.currentTarget)
    operation.run(() => closeExternalEngagementAction({
      engagementId: row.id,
      expectedVersion: row.version,
      outcome: form.get("outcome"),
    }), () => { onClose(); router.refresh() })
  }
  return (
    <Dialog open={row !== null} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Cerrar interacción</DialogTitle>
            <DialogDescription>
              {row && row.openMeasures > 0
                ? `Quedan ${row.openMeasures} medida(s) sin verificar: hay que cerrarlas antes.`
                : row
                  ? `Vas a cerrar «${row.subject}» (${row.code}). Deja constancia del resultado final.`
                  : "Deja constancia del resultado final de la visita o coordinación."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Resultado"><Textarea name="outcome" required minLength={10} /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="submit" disabled={operation.pending || (row?.openMeasures ?? 0) > 0}>Cerrar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
