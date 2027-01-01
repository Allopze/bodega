"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { CanonicalIndicatorResult } from "@/lib/prevention/safety-indicators-calc"
import type { CanonicalIndicatorYearView } from "@/lib/services/prevention-indicadores"
import { denominatorDialogLabel, IndicatorDenominatorDialog } from "./indicator-denominator-dialog"
import { DENOMINATOR_STATUS_LABELS, labelOrRaw, RECONCILIATION_LABELS } from "./denominator-labels"
import { IndicatorPeriodCloseButton } from "./indicator-period-close-button"
import { personSexLabel } from "@/lib/person-sex"
import { chileDateParts } from "@/lib/utils"

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]

const STATUS_LABELS: Record<string, string> = { reconciled: "Conciliado", provisional: "Provisional", non_calculable: "No calculable", error: "Error de conciliación" }

function rate(value: number | null) {
  return value === null ? "No calculable" : value.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * Variante para celdas de tabla. La leyenda "No calculable" se explica UNA vez
 * en el aviso sobre la tabla; repetirla en 36 celdas es tinta sin información
 * (Tufte) y no le dice al usuario qué hacer. En la celda basta un guión tenue.
 */
function rateCell(value: number | null) {
  return value === null
    ? <span className="text-[var(--color-text-subtle)]" title="No calculable: falta el denominador del período">—</span>
    : value.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function statusVariant(status: string): "success" | "warning" | "danger" | "default" {
  if (status === "reconciled" || status === "approved") return "success"
  if (status === "error" || status === "rejected") return "danger"
  if (["provisional", "pending_review", "difference", "exception", "reopened"].includes(status)) return "warning"
  return "default"
}

function metricValue(result: CanonicalIndicatorResult, key: "accidentabilityRate" | "frequencyRate" | "severityRate") {
  return result.status === "provisional" ? result.provisional[key] : result.confirmed[key]
}

export function CanonicalIndicatorsDashboard({ view, currentYear, canManage, canClose, currentUserId, approverNames }: {
  view: CanonicalIndicatorYearView
  currentYear: number
  canManage: boolean
  canClose: boolean
  currentUserId: string
  /** Quienes pueden aprobar (permiso de cierre), sin quien mira. */
  approverNames?: string[]
}) {
  useWorksiteFilterPresence()
  const router = useRouter()
  const [selectedWorksiteId, setSelectedWorksiteId] = useState(view.groups.find((item) => item.worksiteId === "total")?.worksiteId ?? view.groups[0]?.worksiteId ?? "")
  const [editingMonth, setEditingMonth] = useState<number | null>(null)
  const group = view.groups.find((item) => item.worksiteId === selectedWorksiteId) ?? view.groups[0]
  const denominatorByPeriod = useMemo(() => new Map(view.denominators.map((item) => [`${item.worksiteId}:${item.month}`, item])), [view.denominators])
  const closedKeys = useMemo(() => new Set(view.closedPeriods.map((item) => `${item.worksiteId}:${item.month}`)), [view.closedPeriods])
  const latestMonth = useMemo(() => {
    if (!group) return 1
    for (let month = 12; month >= 1; month--) if (group.monthly[month - 1]?.denominatorSlots) return month
    // Sin denominadores en ningún mes: el mes civil de Chile, no el de la zona de quien renderiza.
    return chileDateParts().month
  }, [group])
  if (!group) return <EmptyState title="Sin faenas visibles" description="Asigna una faena al usuario para calcular indicadores dentro de su alcance." action={<Button asChild variant="secondary" size="sm"><Link href="/admin/usuarios">Gestionar asignaciones</Link></Button>} />
  const currentMonth = group.monthly[latestMonth - 1]!
  const currentSemester = group.semesters[latestMonth <= 6 ? 0 : 1]!
  const selectedIsTotal = group.worksiteId === "total"
  const yearOptions = Array.from({ length: 6 }, (_, index) => currentYear - index)
  if (!yearOptions.includes(view.year)) yearOptions.push(view.year)
  const pendingCount = group.monthly.reduce((total, item) => total + item.pendingCaseCount, 0)
  const hasCriticalReconciliation = group.monthly.some((item) => item.status === "error")
  // Un indicador es no-calculable cuando falta el denominador (HH) del período.
  const monthsWithoutHours = group.monthly.filter((item) => !item.workedHours)
  const firstMonthWithoutHours = group.monthly.findIndex((item) => !item.workedHours) + 1

  function incidentHref(result: CanonicalIndicatorResult, indicator: string) {
    const params = new URLSearchParams({ year: String(view.year), monthFrom: String(result.startMonth), monthTo: String(result.endMonth), indicator })
    if (!selectedIsTotal) params.set("worksiteId", selectedWorksiteId)
    return `/prevencion/incidentes?${params}`
  }

  return (
    <div className="space-y-4">
      <div role="status" className={`rounded-lg border px-4 py-3 text-sm ${hasCriticalReconciliation ? "border-[var(--color-danger-line)] bg-[var(--color-danger-tint)]" : "border-[var(--color-info-line)] bg-[var(--color-info-tint)]"}`}>
        <p className="font-medium">Cálculo según art. 73 DS 44 · {group.worksiteName}</p>
        <p className="mt-1 text-[var(--color-text-subtle)]" title={`Versión de la fórmula: ${group.annual.formulaVersion}`}>Tasas de accidentabilidad, frecuencia y gravedad. Los accidentes sin clasificar se muestran como provisionales y no permiten cerrar el período.</p>
      </div>

      <ListingToolbar>
        <Select value={selectedWorksiteId} onValueChange={setSelectedWorksiteId}><SelectTrigger aria-label="Faena" className="w-64"><SelectValue /></SelectTrigger><SelectContent>{view.groups.map((item) => <SelectItem key={item.worksiteId} value={item.worksiteId}>{item.worksiteName}</SelectItem>)}</SelectContent></Select>
        <Select value={String(view.year)} onValueChange={(value) => router.replace(`/prevencion/indicadores?year=${value}`, { scroll: false })}><SelectTrigger aria-label="Año" className="w-32"><SelectValue /></SelectTrigger><SelectContent>{yearOptions.sort((a, b) => b - a).map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}</SelectContent></Select>
      </ListingToolbar>

      <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)] lg:grid-cols-4">
        <Link href={incidentHref(group.annual, "accidentability")} className="border-r border-[var(--color-border)] px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Accidentabilidad anual</span><span className="mt-1 block font-mono text-xl font-semibold">{rate(metricValue(group.annual, "accidentabilityRate"))}</span><span className="text-xs text-[var(--color-text-subtle)]">Accidentes × 100 / dotación promedio</span></Link>
        <Link href={incidentHref(currentMonth, "frequency")} className="border-r border-[var(--color-border)] px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Frecuencia · {MONTHS[latestMonth - 1]}</span><span className="mt-1 block font-mono text-xl font-semibold">{rate(metricValue(currentMonth, "frequencyRate"))}</span><span className="text-xs text-[var(--color-text-subtle)]">Lesionados × 1.000.000 / HH</span></Link>
        <Link href={incidentHref(currentSemester, "severity")} className="border-r border-[var(--color-border)] px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Gravedad · S{latestMonth <= 6 ? "1" : "2"}</span><span className="mt-1 block font-mono text-xl font-semibold">{rate(metricValue(currentSemester, "severityRate"))}</span><span className="text-xs text-[var(--color-text-subtle)]">Ausencia + cargo × 1.000.000 / HH</span></Link>
        <Link href={incidentHref(group.annual, "pending")} className="px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Accidentes sin clasificar</span><span className="mt-1 block font-mono text-xl font-semibold">{pendingCount}</span><span className="text-xs text-[var(--color-text-subtle)]">Hay que clasificarlos para poder cerrar el período</span></Link>
      </div>

      <Tabs defaultValue="monthly">
        <TabsList><TabsTrigger value="monthly">Cálculo mensual</TabsTrigger><TabsTrigger value="denominators">Denominadores</TabsTrigger><TabsTrigger value="reconciliation">Comparación con el sistema anterior</TabsTrigger></TabsList>
        <TabsContent value="monthly" className="space-y-4">
          {/* A-4: una sola explicación accionable en vez de repetir "No calculable"
              en 36 celdas. Dice QUÉ falta, CUÁNTO falta y ofrece el CTA que lo
              resuelve — el mismo diálogo que ya existía enterrado por fila. */}
          {monthsWithoutHours.length > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] px-4 py-3 text-sm"
            >
              <div>
                <p className="font-medium text-[var(--color-warning-ink)]">
                  {monthsWithoutHours.length === 12
                    ? `Sin denominadores cargados para ${view.year}`
                    : `Faltan denominadores en ${monthsWithoutHours.length} de 12 meses`}
                </p>
                <p className="mt-0.5 text-[var(--color-text-muted)]">
                  Las tasas de frecuencia, gravedad y accidentabilidad se calculan sobre las horas-hombre
                  del período. Sin ese dato el mes aparece como «—» y no puede cerrarse.
                </p>
              </div>
              {selectedIsTotal ? (
                <p className="text-xs text-[var(--color-text-muted)]">
                  Selecciona una faena para cargarlos.
                </p>
              ) : (
                canManage && (
                  <Button type="button" size="sm" onClick={() => setEditingMonth(firstMonthWithoutHours)}>
                    Cargar dotación y HH
                  </Button>
                )
              )}
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table><TableHeader><TableRow><TableHead>Mes / estado</TableHead><TableHead className="text-right">Lesionados</TableHead><TableHead className="text-right">HH</TableHead><TableHead className="text-right">Frecuencia</TableHead><TableHead className="text-right">Ausencia + cargo</TableHead><TableHead className="text-right">Accidentabilidad</TableHead>{!selectedIsTotal && (canManage || canClose) && <TableHead className="text-right">Acción</TableHead>}</TableRow></TableHeader>
              <TableBody>{group.monthly.map((item, index) => {
                const denominator = selectedIsTotal ? null : denominatorByPeriod.get(`${group.worksiteId}:${index + 1}`) ?? null
                const closed = !selectedIsTotal && closedKeys.has(`${group.worksiteId}:${index + 1}`)
                const metrics = item.status === "provisional" ? item.provisional : item.confirmed
                return <TableRow key={MONTHS[index]}><TableCell><p className="font-medium">{MONTHS[index]}</p><MetaBadge className="mt-1" meta={{ label: STATUS_LABELS[item.status] ?? item.status, variant: statusVariant(item.status) }} />{item.pendingCaseCount > 0 && <p className="mt-1 text-xs text-[var(--color-warning-ink)]">{item.pendingCaseCount} pendiente(s)</p>}</TableCell><TableCell className="text-right font-mono tabular-nums"><Link href={incidentHref(item, "frequency")} className="font-medium text-[var(--color-primary-ink)] hover:underline">{metrics.injuredPeople}</Link></TableCell><TableCell className="text-right font-mono tabular-nums">{item.workedHours ? item.workedHours.toLocaleString("es-CL") : <span className="text-[var(--color-text-subtle)]" title="Sin denominador cargado para este mes">—</span>}</TableCell><TableCell className="text-right font-mono tabular-nums font-medium">{rateCell(metricValue(item, "frequencyRate"))}</TableCell><TableCell className="text-right font-mono tabular-nums">{metrics.absenceDays} + {metrics.chargeDays}</TableCell><TableCell className="text-right font-mono tabular-nums">{rateCell(metricValue(item, "accidentabilityRate"))}</TableCell>{!selectedIsTotal && (canManage || canClose) && <TableCell className="text-right"><div className="flex justify-end gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => setEditingMonth(index + 1)}>{denominatorDialogLabel(denominator ?? null, { canManage, canApprove: canClose })}</Button>{closed ? <MetaBadge meta={{ label: "Cerrado", variant: "success" }} /> : canClose && item.status === "reconciled" && <IndicatorPeriodCloseButton worksiteId={String(group.worksiteId)} year={view.year} month={index + 1} />}</div></TableCell>}</TableRow>
              })}</TableBody></Table>
          </div>
          <div className="grid gap-3 md:grid-cols-2">{group.semesters.map((semester, index) => <div key={`semester-${index + 1}`} className="rounded-lg border border-[var(--color-border)] p-4"><div className="flex justify-between"><h3 className="font-medium">Semestre {index + 1}</h3><MetaBadge meta={{ label: STATUS_LABELS[semester.status] ?? semester.status, variant: statusVariant(semester.status) }} /></div><p className="mt-3 font-mono text-2xl font-semibold">{rate(metricValue(semester, "severityRate"))}</p><p className="text-xs text-[var(--color-text-subtle)]">Calculada desde los seis meses brutos, no desde un promedio de tasas.</p></div>)}</div>
          {group.annual.sexBreakdown.length > 0 && (() => {
            // GOB-06: «Sin sexo registrado» se muestra siempre que haya casos, aunque sea 0.
            const sexItems = group.annual.sexBreakdown.some((item) => item.sex === "unspecified")
              ? group.annual.sexBreakdown
              : [...group.annual.sexBreakdown, { sex: "unspecified", value: 0, suppressed: false }]
            const unregistered = sexItems.find((item) => item.sex === "unspecified")?.value ?? 0
            return (
              <div className="rounded-lg border border-[var(--color-border)] p-4">
                <h3 className="font-medium">Lesionados por sexo</h3>
                <div className="mt-3 flex flex-wrap gap-4 text-sm">{sexItems.map((item) => <p key={item.sex}><span className="text-[var(--color-text-subtle)]">{sexBreakdownLabel(item.sex)}:</span> {item.suppressed ? "Oculto por grupo pequeño (<5)" : item.value}</p>)}</div>
                <p className="mt-2 text-xs text-[var(--color-text-subtle)]">Las tasas por sexo están más abajo («Tasas por sexo») y salen de la dotación y las horas por sexo de cada denominador. El detalle de cada accidente por sexo está en la hoja «Registro art. 73» del Excel.</p>
                {Number(unregistered) > 0 && <p className="mt-2 text-sm"><Link href="/prevencion/incidentes?sinSexo=1" className="font-medium text-[var(--color-primary-ink)] hover:underline">Registrar el sexo de las personas sin dato</Link></p>}
              </div>
            )
          })()}
          <p className="text-sm text-[var(--color-text-subtle)]">
            Registro de los eventos: <Link href="/prevencion/incidentes" className="font-medium text-[var(--color-primary-ink)] hover:underline">Incidentes y accidentes</Link>
            {" · "}
            <Link href={`/prevencion/indicadores-material-ambiental?year=${view.year}`} className="font-medium text-[var(--color-primary-ink)] hover:underline">Daño material y ambiental</Link>
            {" "}(incidentes peligrosos).
          </p>
        </TabsContent>

        <TabsContent value="denominators">
          {selectedIsTotal ? <EmptyState title="Selecciona una faena" description="La fuente y aprobación se gestionan por faena y mes; la vista total sólo agrega resultados autorizados." /> : <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table><TableHeader><TableRow><TableHead>Mes</TableHead><TableHead className="text-right">Dotación</TableHead><TableHead className="text-right">HH</TableHead><TableHead>Fuente</TableHead><TableHead>Conciliación</TableHead><TableHead>Estado</TableHead>{(canManage || canClose) && <TableHead className="text-right">Acción</TableHead>}</TableRow></TableHeader><TableBody>{MONTHS.map((month, index) => { const item = denominatorByPeriod.get(`${group.worksiteId}:${index + 1}`) ?? null; return <TableRow key={month}><TableCell>{month}</TableCell><TableCell className="text-right font-mono tabular-nums">{item?.workerCount ?? "—"}</TableCell><TableCell className="text-right font-mono tabular-nums">{item?.workedHours?.toLocaleString("es-CL") ?? "—"}</TableCell><TableCell>{item?.sourceReference ?? "Sin fuente"}</TableCell><TableCell><MetaBadge meta={{ label: item ? labelOrRaw(RECONCILIATION_LABELS, item.reconciliationStatus) : "Pendiente", variant: statusVariant(item?.reconciliationStatus ?? "pending") }} /></TableCell><TableCell><MetaBadge meta={{ label: item ? labelOrRaw(DENOMINATOR_STATUS_LABELS, item.status) : "Sin registro", variant: statusVariant(item?.status ?? "draft") }} /></TableCell>{(canManage || canClose) && <TableCell className="text-right"><Button type="button" size="sm" variant="ghost" onClick={() => setEditingMonth(index + 1)}>{denominatorDialogLabel(item, { canManage, canApprove: canClose })}</Button></TableCell>}</TableRow> })}</TableBody></Table></div>}
        </TabsContent>

        <TabsContent value="reconciliation">
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table><TableHeader><TableRow><TableHead>Mes</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">HH anterior → actual</TableHead><TableHead className="text-right">Accidentes anterior → actual</TableHead><TableHead className="text-right">Días anterior → ausencia+cargo</TableHead></TableRow></TableHeader><TableBody>{group.monthly.map((item, index) => { const comparison = item.legacyComparison; return <TableRow key={MONTHS[index]}><TableCell>{MONTHS[index]}</TableCell><TableCell><MetaBadge meta={{ label: comparison.status === "match" ? "Cuadra" : comparison.status === "difference" ? "Diferencia" : "Sin datos anteriores", variant: comparison.status === "match" ? "success" : comparison.status === "difference" ? "warning" : "default" }} /></TableCell><TableCell className="text-right font-mono tabular-nums">{comparison.legacy?.horasHombre ?? "—"} → {comparison.derived.horasHombre}</TableCell><TableCell className="text-right font-mono tabular-nums">{comparison.legacy?.accConTiempoPerdido ?? "—"} → {comparison.derived.accConTiempoPerdido}</TableCell><TableCell className="text-right font-mono tabular-nums">{comparison.legacy?.diasPerdidos ?? "—"} → {comparison.derived.diasPerdidos}</TableCell></TableRow> })}</TableBody></Table></div>
        </TabsContent>
      </Tabs>
      {view.sexRates && view.sexRates.length > 0 && (
        <section id="por-sexo" aria-labelledby="por-sexo-title" className="space-y-2">
          <h2 id="por-sexo-title" className="text-base font-semibold">Tasas por sexo · {view.year}</h2>
          <p className="text-xs text-[var(--color-text-muted)]">
            Accidentes del trabajo incluidos en tasas, sobre la dotación y las horas por sexo de los meses con dato (todas las faenas visibles). Un grupo de menos de 5 personas no publica tasa: Verificar ese umbral con Prevención.
          </p>
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader><TableRow><TableHead>Sexo</TableHead><TableHead className="text-right">Accidentes</TableHead><TableHead className="text-right">Dotación promedio</TableHead><TableHead className="text-right">Horas</TableHead><TableHead className="text-right">Accidentabilidad</TableHead><TableHead className="text-right">Frecuencia</TableHead></TableRow></TableHeader>
              <TableBody>
                {view.sexRates.map((item) => (
                  <TableRow key={item.sex}>
                    <TableCell>{personSexLabel(item.sex)}</TableCell>
                    {item.workerAverage === null ? (
                      <TableCell colSpan={5} className="text-[var(--color-text-subtle)]">Sin dotación por sexo cargada: registra o precarga desde Talana en «Denominadores».</TableCell>
                    ) : item.smallGroup ? (
                      <>
                        <TableCell className="text-right text-[var(--color-text-subtle)]">—</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.workerAverage.toLocaleString("es-CL", { maximumFractionDigits: 1 })}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.workedHours.toLocaleString("es-CL")}</TableCell>
                        <TableCell colSpan={2} className="text-right"><MetaBadge meta={{ label: "Grupo pequeño · Verificar", variant: "warning" }} /></TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell className="text-right font-mono tabular-nums">{item.cases}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.workerAverage.toLocaleString("es-CL", { maximumFractionDigits: 1 })}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.workedHours.toLocaleString("es-CL")}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{rateCell(item.accidentabilityRate)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{rateCell(item.frequencyRate)}</TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
      {editingMonth !== null && !selectedIsTotal && (
        <IndicatorDenominatorDialog
          key={editingMonth}
          worksiteId={String(group.worksiteId)}
          year={view.year}
          month={editingMonth}
          denominator={denominatorByPeriod.get(`${group.worksiteId}:${editingMonth}`) ?? null}
          canManage={canManage}
          canApprove={canClose}
          currentUserId={currentUserId}
          approverNames={approverNames}
          onClose={() => setEditingMonth(null)}
          onNavigate={setEditingMonth}
        />
      )}
    </div>
  )
}

/**
 * El cálculo agrupa bajo la clave `unspecified` a quien nadie registró
 * (`safety-indicators-calc.ts`). Ya no es un valor del catálogo —«No informa»
 * se retiró en la migración 0349—, así que esta fila se rotula aparte.
 */
function sexBreakdownLabel(sex: string): string {
  return sex === "unspecified" ? "Sin sexo registrado" : personSexLabel(sex)
}
