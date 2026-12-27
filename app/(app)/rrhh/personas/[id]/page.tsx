import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { AbsenceStatusBadge } from "@/components/hr/absence-status-badge"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"
import { HR_CONTRACT_STATUS_LABELS, HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import { absenceLength, absencePeriod, daysText, formatDays } from "@/lib/hr/format"
import type { VacationBucketBalance } from "@/lib/hr/types"
import { listAbsences } from "@/lib/services/hr/absences"
import { HrError, hrCan, loadHrActor, selfBlock } from "@/lib/services/hr/actor"
import { listVacationEntries, type VacationEntryView } from "@/lib/services/hr/balances"
import { listWorkerContracts } from "@/lib/services/hr/contracts"
import { listVacationsWithoutReceipt, listWorkerDocuments } from "@/lib/services/hr/documents"
import { getPerson, OWN_PERSON_MESSAGE, listManagers, type HrPersonDetail } from "@/lib/services/hr/people"
import { formatDate, todayInChile } from "@/lib/utils"
import { AdjustBalance } from "../../_components/adjust-balance"
import { WorkerDocuments } from "../../_components/documents"
import { ACCOUNT_LABELS, accountNote, GAP_LABELS } from "../../_components/labels"
import { PersonEdit } from "../../_components/person-edit"
import { Section } from "../../_components/section"

export const metadata = { title: "Ficha" }

const ENTRY_LABELS: Record<VacationEntryView["kind"], string> = {
  apertura: "Saldo inicial",
  ajuste: "Ajuste",
  progresivo_anual: "Días progresivos del año",
}

export default async function HrPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("rrhh:people:manage").catch(() => redirect("/forbidden"))
  const { id } = await params
  const actor = await loadHrActor(session)
  const person = await getPerson(actor, id).catch((error: unknown) => {
    if (error instanceof HrError && error.code === "not_found") notFound()
    throw error
  })

  // La de quien ya no trabaja se consulta: contratos, ausencias y documentos. No se edita ni tiene saldo que mostrar.
  const { isActive } = person
  const manages = hrCan(actor, "rrhh:absences:manage")
  const canSeeAbsences = manages || hrCan(actor, "rrhh:absences:approve")
  // Nadie registra ni ajusta lo suyo con un permiso.
  const block = manages ? selfBlock(actor, id, "Tus ausencias y tu saldo los anota otra persona de Recursos Humanos.") : null
  const canChangeAbsences = isActive && manages && !block && person.source === "chome"
  const canSeeDocuments = hrCan(actor, "rrhh:documents:view")
  const note = accountNote(person)
  const [contracts, managers, entries, absences, documents, vacations] = await Promise.all([
    listWorkerContracts(id),
    isActive ? listManagers(actor) : [],
    isActive ? listVacationEntries(actor, id) : [],
    canSeeAbsences ? listAbsences(actor, { view: "todas", workerId: id, page: 1, pageSize: 10 }) : null,
    canSeeDocuments ? listWorkerDocuments(actor, id) : null,
    canSeeDocuments ? listVacationsWithoutReceipt(actor, id) : [],
  ])

  return (
    <PageContainer>
      <PageHeader
        title={person.name}
        description={[person.rut, person.positionName, person.worksiteName].filter(Boolean).join(" · ")}
        breadcrumb={<Breadcrumbs items={[{ label: "Personas", href: "/rrhh" }, { label: person.name }]} />}
        actions={isActive ? (
          <PersonEdit
            person={person}
            managers={managers.map((option) => ({ value: option.value, label: option.label, hint: option.hint ?? undefined }))}
            locked={selfBlock(actor, id, OWN_PERSON_MESSAGE)}
          />
        ) : undefined}
      />

      {!isActive && <Callout tone="info" className="mb-4">Ya no trabaja en la empresa. Su ficha queda para consulta.</Callout>}
      {person.gaps.length > 0 && (
        <Callout tone="warning" title="Por completar" className="mb-4">
          <ul className="space-y-0.5">{person.gaps.map((gap) => <li key={gap}>{GAP_LABELS[gap]}</li>)}</ul>
        </Callout>
      )}

      {/* Dos columnas que crecen por su cuenta: en filas, la tarjeta corta queda estirada hasta la alta. */}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Section title="Datos">
            <dl className="divide-y divide-[var(--color-border)]">
              {isActive && <DetailItem label="Jefatura directa" value={person.managerName ?? "Sin jefatura"} />}
              <DetailItem
                label="Cuenta en la plataforma"
                value={<>{ACCOUNT_LABELS[person.account]}{note && <span className="block font-normal break-words text-[var(--color-text-subtle)]">{note}</span>}</>}
              />
              <DetailItem label="Correo personal" value={person.personalEmail && <span className="break-all">{person.personalEmail}</span>} />
              <DetailItem label="Celular" value={person.mobile} />
              <DetailItem label="Teléfono" value={person.phone} />
              <DetailItem label="Dirección" value={[person.address, person.commune].filter(Boolean).join(", ") || null} />
              <DetailItem label="Fecha de nacimiento" value={person.birthDate && formatDate(person.birthDate)} />
              <DetailItem label="Nacionalidad" value={person.nationality} />
              <DetailItem label="Contratación" value={person.hiredOn && formatDate(person.hiredOn)} />
              <DetailItem label="Antigüedad desde" value={person.seniorityOn && formatDate(person.seniorityOn)} />
              <DetailItem label="Años con otros empleadores" value={person.priorYears ?? "No se sabe"} />
            </dl>
          </Section>

          <Section title="Contratos y anexos">
            {contracts.length === 0 ? (
              <p className="text-sm text-[var(--color-text-subtle)]">No hay contratos trasladados desde Talana.</p>
            ) : (
              <ul className="divide-y divide-[var(--color-border)]">
                {contracts.map((contract) => (
                  <li key={contract.id} className="space-y-1 py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-[var(--color-text)]">
                        {contract.kind === "anexo" ? "Anexo" : "Contrato"} · {HR_CONTRACT_TYPE_LABELS[contract.contractType]}
                      </p>
                      <MetaBadge meta={{ label: HR_CONTRACT_STATUS_LABELS[contract.status], variant: contract.status === "vigente" ? "success" : "neutral" }} />
                    </div>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {contract.startsOn ? `Desde el ${formatDate(contract.startsOn)}` : "Sin fecha de inicio"}
                      {contract.endsOn ? ` hasta el ${formatDate(contract.endsOn)}` : ""}
                    </p>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {[contract.positionLabel, contract.worksiteName, contract.scheduleLabel].filter(Boolean).join(" · ")}
                    </p>
                    {contract.warning && <p className="text-xs text-[var(--color-warning-ink)]">{contract.warning}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {documents && (
            <Section title="Documentos">
              <WorkerDocuments workerId={id} vacations={vacations} documents={documents} />
            </Section>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          {isActive && (
            <Section title="Vacaciones">
              <Vacations person={person} entries={entries} />
              <div className="mt-3">
                {person.source === "talana" ? (
                  <p className="text-sm text-[var(--color-text-subtle)]">Sus ausencias todavía se registran en Talana: el saldo se corrige allá.</p>
                ) : block ? (
                  <p className="text-sm text-[var(--color-text-subtle)]">{block}</p>
                ) : canChangeAbsences && <AdjustBalance workerId={id} today={todayInChile()} />}
              </div>
            </Section>
          )}

          {absences && (
            <Section title="Ausencias">
              {absences.rows.length === 0 ? (
                <p className="text-sm text-[var(--color-text-subtle)]">No tiene ausencias anotadas.</p>
              ) : (
                <ul className="divide-y divide-[var(--color-border)]">
                  {absences.rows.map((absence) => (
                    <li key={absence.id}>
                      <Link href={`/rrhh/ausencias/${absence.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-[var(--color-text)]">{absence.label}</span>
                          <span className="block text-xs text-[var(--color-text-subtle)]">{absencePeriod(absence)} · {absenceLength(absence)}</span>
                        </span>
                        <AbsenceStatusBadge status={absence.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {absences.total > absences.rows.length && (
                <Link
                  href={`/rrhh/ausencias?vista=todas&persona=${id}`}
                  className="mt-2 inline-flex min-h-8 items-center text-xs font-medium text-[var(--color-primary)] hover:underline"
                >
                  Ver las {absences.total}
                </Link>
              )}
              {canChangeAbsences && (
                <Button asChild variant="secondary" className="mt-3">
                  <Link href={`/rrhh/ausencias?registrar=${id}`}>Registrar ausencia</Link>
                </Button>
              )}
            </Section>
          )}
        </div>
      </div>
    </PageContainer>
  )
}

function Vacations({ person, entries }: { person: HrPersonDetail; entries: VacationEntryView[] }) {
  const { balance } = person
  if (!balance.known) {
    return <p className="text-sm text-[var(--color-warning-ink)]">Falta el saldo inicial: todavía no se puede decir cuántos días tiene.</p>
  }
  const { progressive } = balance
  const hasProgressive = progressive.available !== 0 || progressive.opening !== 0 || progressive.taken !== 0
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--color-text)]">
        Disponibles hoy: <span className="font-mono font-semibold tabular-nums">{daysText(balance.total)}</span>
      </p>
      <Bucket title="Vacaciones normales" bucket={balance.normal} />
      {hasProgressive && <Bucket title="Días progresivos" bucket={progressive} />}
      {balance.pending > 0 && (
        <p className="text-xs text-[var(--color-text-subtle)]">Pedidos sin resolver, todavía no descontados: {daysText(balance.pending)}.</p>
      )}
      {balance.overTwoPeriods && <Callout tone="warning">Tiene más de dos períodos de vacaciones sin tomar.</Callout>}
      {entries.length > 0 && (
        <div>
          <p className="text-eyebrow">Movimientos</p>
          <ul className="divide-y divide-[var(--color-border)]">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-start justify-between gap-3 py-2 text-xs">
                <span className="min-w-0 text-[var(--color-text-subtle)]">
                  {[
                    formatDate(entry.effectiveOn),
                    `${ENTRY_LABELS[entry.kind]}${entry.bucket === "progresivo" && entry.kind !== "progresivo_anual" ? " (progresivos)" : ""}`,
                    entry.reason,
                    entry.createdByName,
                  ].filter(Boolean).join(" · ")}
                </span>
                <span className="shrink-0 font-mono tabular-nums text-[var(--color-text)]">{formatDays(entry.days)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Bucket({ title, bucket }: { title: string; bucket: VacationBucketBalance }) {
  return (
    <div>
      <p className="text-eyebrow">{title}</p>
      <dl className="divide-y divide-[var(--color-border)]">
        <DetailItem mono label={bucket.openingOn ? `Saldo inicial al ${formatDate(bucket.openingOn)}` : "Saldo inicial"} value={formatDays(bucket.opening)} />
        <DetailItem mono label="Ganado desde entonces" value={formatDays(bucket.accrued)} />
        <DetailItem mono label="Ajustes" value={formatDays(bucket.adjustments)} />
        <DetailItem mono label="Tomado" value={formatDays(bucket.taken)} />
        <DetailItem mono label="Disponible" value={formatDays(bucket.available)} />
      </dl>
    </div>
  )
}
