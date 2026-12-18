import Link from "next/link"
import { Warning } from "@phosphor-icons/react/dist/ssr"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { executorText, formatHours, formatNumber, formatReading, plural } from "@/lib/mantencion/format"
import { milestoneText } from "@/lib/mantencion/milestone-text"
import type { RecordDetail } from "@/lib/services/mantencion/records-detail"
import type { RecordWorkOrderLink } from "@/lib/services/mantencion/records-query"
import { chileDateParts, cn, formatDate, formatDateTime } from "@/lib/utils"
import { workshopDaysBetween } from "@/lib/services/mantencion/work-sources/workshop-days"
import { SectionCard } from "../shared/section-card"
import { ConfirmMilestone } from "./confirm-milestone"
import { recordAlertTags } from "./record-alerts"

const GRID = "grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3"

const ALERT_LINK = "inline-flex min-h-11 items-center font-medium underline underline-offset-2 sm:min-h-6"

/**
 * Alertas del registro: un solo aviso con una entrada por alerta, en tipo
 * oración. Cada una dice qué pasó y por qué importa, qué hacer y lleva al dato
 * (la foto, las lecturas) o al registro que la explica. Todo es texto visible:
 * nada vive sólo en un `title`.
 */
export function RecordAlerts({ detail, canConfirmMilestone = false, canVoid = true, canRequestVoid = false }: { detail: RecordDetail; canConfirmMilestone?: boolean; canVoid?: boolean; canRequestVoid?: boolean }) {
  // «Confirmar hito» va en el mismo aviso que lo pide (antes estaba dos tarjetas más abajo, en «Hito»). La regla de
  // quién puede es la de siempre: `mant:schedules:manage` y actuar sobre el registro, y el servidor la vuelve a pedir.
  const confirmHere = canConfirmMilestone && detail.status === "vigente" && detail.milestone?.basis === "por_confirmar" && detail.milestoneCandidates.length > 0
  // Las alertas que piden anular le hablan a quien puede: quien no puede (la supervisión) lee «pide al jefe…» (AR-10, D15).
  const tags = recordAlertTags(detail, { canConfirmMilestone: confirmHere, canVoid, canRequestVoid })
  if (tags.length === 0) return null
  return (
    <Callout
      tone="warning"
      icon={<Warning size={18} weight="fill" />}
      // Con una sola alerta, su propio titular ya dice todo: un encabezado encima lo repetiría.
      title={tags.length > 1 ? `Este registro tiene ${tags.length} alertas` : undefined}
      className="mb-4"
    >
      <ul aria-label="Alertas del registro" className="divide-y divide-[var(--color-warning-line)]">
        {tags.map((tag) => (
          <li key={tag.key} className="py-2.5 first:pt-1 last:pb-0">
            <p className="font-semibold">{tag.title}</p>
            <p className="mt-0.5">{tag.message}</p>
            {tag.key === "milestone" && confirmHere ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <ConfirmMilestone
                  recordId={detail.id}
                  unit={detail.unit}
                  candidates={detail.milestoneCandidates}
                  folio={detail.folio}
                  reading={detail.reading}
                  service={detail.schedule?.intervalValue ?? null}
                  equipmentCode={detail.equipment.code}
                />
                <span>{tag.action}</span>
              </div>
            ) : (
              <p className="mt-0.5">{tag.action}</p>
            )}
            {tag.anchor && <a href={tag.anchor.href} className={ALERT_LINK}>{tag.anchor.label}</a>}
            {tag.linkTo && (
              <Link href={`/mantencion/registros/${tag.linkTo.id}`} className={ALERT_LINK}>
                Ver {tag.linkTo.folio ?? "la preventiva anterior"}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Callout>
  )
}

/**
 * «Datos del registro» lleva también el equipo (SIM-REG-2): código, patente y faena ya están en el título y la
 * descripción de la página, así que aquí sólo queda lo que la ficha decía al firmar, en la bajada de la tarjeta.
 * La ficha del equipo (pestaña Mantención) se abre desde la acción de la tarjeta, sólo para quien puede abrirla.
 */
export function RecordDataSection({ detail, fichaHref = null }: {
  detail: RecordDetail
  /** Ficha del equipo (pestaña Mantención): sólo para quien puede abrirla; sin ella, no hay enlace. */
  fichaHref?: string | null
}) {
  const equipment = detail.equipment
  const snapshot = [equipment.type, [equipment.brand, equipment.model].filter(Boolean).join(" "), equipment.year ? String(equipment.year) : ""].filter(Boolean).join(" · ")
  // Sin tipo, marca ni año (equipo sin ficha completa) no hay bajada que dar.
  const description = snapshot ? `${snapshot}, como estaba en la ficha al firmar.` : undefined
  // Sin fila de hito (registro anterior a los hitos) vale la comparación de siempre; con ella, el hito lo dice mejor.
  const manual = !!detail.schedule && !detail.milestone && detail.schedule.intervalValue !== detail.schedule.suggestedIntervalValue
  const milestone = milestoneText(detail.milestone, detail.unit)
  const proxy = detail.executorKind !== "yo"
  return (
    <div id="datos-del-registro" className="scroll-mt-4">
      <SectionCard
        title="Datos del registro"
        description={description}
        action={fichaHref ? (
          <Link href={fichaHref} className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline sm:min-h-6">
            Ver ficha de {equipment.code}
          </Link>
        ) : undefined}
      >
        <dl className={GRID}>
          {/* La faena del equipo sólo se dice cuando difiere de la del registro: es lo que explica la alerta «Fuera de faena». */}
          {detail.outOfWorksite && <DetailItem layout="stacked" label="Faena del equipo" value={equipment.worksite} />}
          <DetailItem layout="stacked" label="Fecha del trabajo" value={formatDate(detail.workDate)} mono />
          <DetailItem layout="stacked" label="Hecho por" value={detail.executorName} />
          <DetailItem layout="stacked" label="Registrado por" value={detail.registeredByName} />
          <DetailItem layout="stacked" label="Lectura" value={formatReading(detail.reading, detail.unit)} mono />
          <DetailItem
            layout="stacked"
            label="Lectura anterior"
            value={detail.previousReading ? `${formatReading(detail.previousReading.value, detail.unit)} · ${formatDate(detail.previousReading.date)}` : null}
            mono
          />
          <DetailItem layout="stacked" label="Firmado el" value={formatDateTime(detail.signedAt)} mono />
          <DetailItem
            layout="stacked"
            label="Recibido en la plataforma"
            value={
              <>
                {formatDateTime(detail.receivedAt)}
                {detail.offlineSince && <span className="block text-xs font-normal text-[var(--color-text-muted)]">Sin señal desde {formatDateTime(detail.offlineSince)}</span>}
              </>
            }
            mono
          />
          {detail.schedule && (
            <DetailItem
              layout="stacked"
              label="Pauta usada"
              value={
                <>
                  {detail.schedule.name} · {formatReading(detail.schedule.intervalValue, detail.unit)}
                  <span className="block text-xs font-normal text-[var(--color-text-muted)]">
                    Versión {detail.schedule.version} de la pauta
                    {manual && ` · intervalo elegido a mano (el sugerido era el de ${formatReading(detail.schedule.suggestedIntervalValue, detail.unit)})`}
                  </span>
                </>
              }
            />
          )}
          {milestone && (
            <DetailItem
              layout="stacked"
              label="Hito"
              // El dato queda aquí; «Confirmar hito» vive en el aviso que lo pide (`RecordAlerts`, UI-PAN-6).
              value={milestone}
            />
          )}
        </dl>
        {proxy && (
          <p className="mt-4 rounded-lg bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
            {executorText({ executorKind: detail.executorKind, registeredByName: detail.registeredByName, executorName: detail.executorName })}
          </p>
        )}
      </SectionCard>
    </div>
  )
}

export function PreventiveSection({ detail }: { detail: RecordDetail }) {
  const all = detail.groups.flatMap((group) => group.items)
  const done = all.filter((item) => item.value === "R").length
  const notDone = all.filter((item) => item.value === "NR").length
  const notApplicable = all.filter((item) => item.value === "NA").length
  return (
    <>
      <SectionCard
        title="Resultado de la pauta"
        description={`${formatNumber(done)} realizados · ${formatNumber(notDone)} no realizados · ${formatNumber(notApplicable)} no aplica`}
      >
        {/* Sin marco propio dentro de la tarjeta (el borde ya es el de la tarjeta). */}
        <TableRoot aria-label="Resultado de la pauta por sistema" framed={false}>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Sistema</TableHead>
                <TableHead>Realizados</TableHead>
                <TableHead>Detalle</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.groups.map((group) => {
                const groupDone = group.items.filter((item) => item.value === "R").length
                const missing = group.items.filter((item) => item.value === "NR")
                const skipped = group.items.filter((item) => item.value === "NA")
                const warned = group.items.filter((item) => item.manufacturerWarning)
                // Lo aplicable: los «No aplica» no cuentan en el total (UI-REG-15). Sin nada aplicable, no hay cuenta que dar.
                const applicable = groupDone + missing.length
                return (
                  <TableRow key={group.name}>
                    <TableCell className="font-semibold">{group.name}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{applicable > 0 ? `${groupDone} de ${applicable}` : "—"}</TableCell>
                    <TableCell className="text-[var(--color-text-muted)]">
                      {missing.length === 0 && skipped.length === 0 && warned.length === 0 && "Sin novedad"}
                      {missing.length > 0 && (
                        <p className="text-[var(--color-text)]">
                          <strong className="font-semibold text-[var(--color-signal-ink)]">No realizado:</strong>{" "}
                          {missing.map((item) => `${item.name} (${item.reason ?? "sin motivo"})`).join("; ")}
                        </p>
                      )}
                      {missing.filter((item) => item.detail).map((item) => (
                        <p key={item.key} className="text-xs">{item.name + ": " + item.detail}</p>
                      ))}
                      {skipped.length > 0 && <p>No aplica: {skipped.map((item) => item.name).join(", ")}</p>}
                      {warned.length > 0 && <p>Confirmar con la pauta del fabricante: {warned.map((item) => item.name).join(", ")}</p>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      </SectionCard>
      {/* Sin notas no hay tarjeta: antes decía «—» (SIM-REG-2). */}
      {detail.notes?.trim() && (
        <SectionCard title="Notas del mecánico">
          <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{detail.notes}</p>
        </SectionCard>
      )}
    </>
  )
}

/** Fecha civil de Chile (`YYYY-MM-DD`) de un instante. */
function chileDate(instant: string): string {
  const { year, month, day } = chileDateParts(instant)
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function CorrectiveSections({ detail, workOrder }: { detail: RecordDetail; workOrder?: RecordWorkOrderLink | null }) {
  const corrective = detail.corrective
  if (!corrective) return null
  const workshop = corrective.workshop
  // El taller propio del registro manda; si no lo trae, el de la OT enlazada (la OT lleva el estado de taller).
  const entryViaOrder = !corrective.workshopEntryDate && workOrder?.workshopEntryAt ? workOrder : null
  // Con el taller de la OT, sus días van de la entrada a la salida en fechas civiles de Chile (como en la OT).
  const orderDays = entryViaOrder ? workshopDaysBetween(chileDate(entryViaOrder.workshopEntryAt!), entryViaOrder.workshopExitAt ? chileDate(entryViaOrder.workshopExitAt) : null) : null
  // «Taller» es una tarjeta sólo si hubo ingreso o novedades; si no, una línea en «Trabajo realizado» (SIM-REG-2).
  const wentToWorkshop = !!corrective.workshopEntryDate || !!entryViaOrder || !!workshop?.inWorkshop || corrective.updates.length > 0 || !!corrective.workshopReason
  return (
    <>
      <SectionCard title="Trabajo realizado">
        {/* Primero lo que se hizo; el aceite y la OT van después, como datos de apoyo. */}
        <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{corrective.description}</p>
        <dl className={cn(GRID, "mt-4")}>
          <DetailItem layout="stacked" label="Cambio de aceite" value={corrective.oils.length ? corrective.oils.join(", ") : "No se cambió aceite"} />
          {/* La OT se abre desde el registro cuando quien mira puede verla (UI-REG-19); si no, sólo el folio. */}
          {(workOrder || corrective.workOrder) && (
            <DetailItem
              layout="stacked"
              label="Orden de trabajo"
              value={workOrder?.canOpen
                ? <Link href={`/mantencion/ot/${workOrder.id}`} className="underline-offset-2 text-[var(--color-primary-ink)] hover:underline">{workOrder.folio}</Link>
                : (workOrder?.folio ?? corrective.workOrder)}
              mono
            />
          )}
          {/* El conductor dejó de pedirse el 2026-12-11: sólo los registros de antes lo traen. */}
          {corrective.drivers.length > 0 && <DetailItem layout="stacked" label="Conductores de las últimas 24 h" value={corrective.drivers.join(", ")} />}
          {!wentToWorkshop && <DetailItem layout="stacked" label="Taller" value="No pasó por taller" />}
        </dl>
      </SectionCard>

      <SectionCard title="Trabajos y repuestos">
        <ul className="divide-y divide-[var(--color-border)] text-sm">
          {corrective.jobs.map((job) => (
            <li key={job.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{job.workTypeName}</span>
                <span className="font-mono tabular-nums">{formatHours(job.hours)}</span>
              </div>
              {job.parts.length === 0 ? (
                <p className="mt-1 text-[var(--color-text-muted)]">No se usaron repuestos.</p>
              ) : (
                <ul className="mt-1">
                  {job.parts.map((part, index) => (
                    <li key={index} className="flex gap-3 py-0.5">
                      <span className="w-16 shrink-0 text-right font-mono tabular-nums">{formatNumber(part.quantity)} ×</span>
                      <span>{part.description}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 flex justify-between border-t border-[var(--color-border)] pt-2 text-sm font-medium">
          <span>Total de horas</span>
          <span className="font-mono tabular-nums">{formatHours(corrective.hours)}</span>
        </p>
      </SectionCard>

      {wentToWorkshop && (
        <SectionCard title="Taller">
          <dl className={GRID}>
            <DetailItem
              layout="stacked"
              label="Entró a taller"
              value={corrective.workshopEntryDate
                ? formatDate(corrective.workshopEntryDate)
                : entryViaOrder
                  ? `Por la ${entryViaOrder.folio}, el ${formatDate(entryViaOrder.workshopEntryAt!)}`
                  : null}
              // Sólo la fecha es dato: la frase con la OT va en sans para que no se parta en mono.
              mono={!entryViaOrder}
            />
            <DetailItem
              layout="stacked"
              label="Salida de taller"
              value={entryViaOrder
                ? (entryViaOrder.workshopExitAt ? formatDate(entryViaOrder.workshopExitAt) : <span className="text-[var(--color-signal-ink)]">Aún en taller</span>)
                : workshop ? (workshop.inWorkshop ? <span className="text-[var(--color-signal-ink)]">Aún en taller</span> : workshop.exitDate ? formatDate(workshop.exitDate) : null) : null}
              mono
            />
            <DetailItem
              layout="stacked"
              label="Días en taller"
              value={entryViaOrder
                ? (orderDays != null ? plural(orderDays, "día", "días") : null)
                : workshop?.daysStopped != null ? plural(workshop.daysStopped, "día", "días") : null}
              mono
            />
            {corrective.workshopReason && <DetailItem layout="stacked" label="Motivo de seguir en taller" value={corrective.workshopReason} />}
          </dl>
          {workshop?.inWorkshop && workshop.stale && (
            <p className="mt-3 text-sm font-medium text-[var(--color-signal-ink)]">Sin actualizar hace más de 2 días.</p>
          )}
          {corrective.updates.length > 0 && (
            <ul className="mt-4 divide-y divide-[var(--color-border)] text-sm">
              {corrective.updates.map((update) => (
                <li key={update.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <span>
                    {update.kind === "salio"
                      ? <><strong className="font-semibold">Salió de taller</strong> el {update.exitDate ? formatDate(update.exitDate) : "—"}</>
                      : <><strong className="font-semibold">Sigue en taller:</strong> {update.note}</>}
                    <span className="block text-[var(--color-text-muted)]">{update.userName}</span>
                  </span>
                  <time className="font-mono text-xs tabular-nums text-[var(--color-text-muted)]">{formatDateTime(update.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
    </>
  )
}
