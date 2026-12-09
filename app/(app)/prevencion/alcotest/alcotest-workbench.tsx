"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { FilterToolbar } from "@/components/ui/filter-toolbar"
import { Input } from "@/components/ui/input"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MONTH_LABELS } from "@/lib/services/pdtp/constants"
import { MONTH_NAMES, formatDateTime, toLocalInputValue } from "@/lib/utils"
import { isOfflineFailure, useOperation } from "@/lib/hooks/use-operation"
import { SignatureCapture, type SignatureCaptureValue } from "@/components/prevention/signature-capture"
import {
  ALCOTEST_CONSENTS,
  ALCOTEST_CONSENT_LABELS,
  ALCOTEST_LEGACY_LABEL,
  ALCOTEST_NO_RIOHS_MESSAGE,
  ALCOTEST_POSITIVE_NOT_KARIN_NOTE,
  ALCOTEST_POSITIVE_STEPS,
  ALCOTEST_REFUSAL_NOTE,
  ALCOTEST_RESULT_UNITS,
  ALCOTEST_RESULT_UNIT_LABELS,
  ALCOTEST_SELECTION_LABELS,
  ALCOTEST_SELECTION_METHODS,
  alcotestControlProblem,
  type AlcotestConsent,
  type AlcotestResultUnit,
  type AlcotestSelectionMethod,
} from "@/lib/prevention/alcotest-control"
import type { AlcotestRowView } from "./alcotest-rows"
import type {
  listAlcoholTestDispatches, listAlcotestEquipment, listAlcotestWorkers,
} from "@/lib/services/prevention-alcotest"
import { ProgramSlotList, type ProgramSlotRow } from "@/components/prevention/program-slot-list"
import type { PdtpPeriod } from "@/lib/services/pdtp/period"
import {
  openAlcoholInvestigationAction,
  recordAlcoholTestAction,
  recordAlcoholTestDispatchAction,
  recordAlcotestSlotStatusAction,
} from "./actions"
import {
  isEvidenceReady,
  NO_SLOT,
  resolvesToSlot,
  slotsAvailableForWorksite,
  uploadSlotEvidenceSequentially,
} from "./slot-selection"
import { Card } from "@/components/ui/card"

/** La casilla, con el tipo que decide en qué sección se muestra. */
export type AlcotestSlotRow = ProgramSlotRow & {
  kind: "control" | "envio"
  activeEvidenceCount: number
}

type Worksite = { id: string; name: string; code: string }
type AlcoholTest = AlcotestRowView
type AlcoholTestDispatch = Awaited<ReturnType<typeof listAlcoholTestDispatches>>[number]
type Worker = Awaited<ReturnType<typeof listAlcotestWorkers>>[number]
type Equipment = Awaited<ReturnType<typeof listAlcotestEquipment>>[number]

/** Valor centinela del selector de persona para el caso "no es de la dotación". */
const THIRD_PARTY = "__third_party__"
const NO_EQUIPMENT = "__none__"

const SHIFT_LABEL: Record<string, string> = { dia: "Día", noche: "Noche" }

const OFFLINE_SAVE_MESSAGE = "Sin conexión: no se pudo enviar. Revisa la señal e inténtalo de nuevo."
const GENERIC_SAVE_MESSAGE = "No se pudo completar la acción. Inténtalo de nuevo."

function saveFailureMessage(error: unknown): string {
  return isOfflineFailure(error) ? OFFLINE_SAVE_MESSAGE : GENERIC_SAVE_MESSAGE
}

function previousPeriod(): { year: number; month: number } {
  const now = new Date()
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()
  const month = now.getMonth() === 0 ? 12 : now.getMonth()
  return { year, month }
}

/** Sube un único archivo de evidencia para una casilla, vía el endpoint multipart. */
async function uploadAlcotestEvidence(slotId: string, file: File): Promise<{ ok: boolean; message?: string }> {
  const upload = new FormData()
  upload.set("slotId", slotId)
  upload.set("file", file)
  const response = await fetch("/api/prevencion/alcotest/evidence", { method: "POST", body: upload })
  if (response.ok) return { ok: true }
  const payload = await response.json().catch(() => ({})) as { error?: string }
  return { ok: false, message: payload.error }
}

export function AlcotestWorkbench({
  worksites, selectedWorksiteId, slotRows, slotYear, selectedMonth, activationPeriod,
  initialTests, initialDispatches, workers, equipment, canRegister, canDispatch, complianceCalendar, scheduledPanel, trend,
  riohsByWorksite = {}, canOpenInvestigation = false,
}: {
  worksites: Worksite[]
  selectedWorksiteId: string | null
  slotRows: AlcotestSlotRow[]
  slotYear: number
  /** El mes (1–12) que el calendario de cumplimiento filtra en las casillas, o `null` para ver el año. */
  selectedMonth: number | null
  activationPeriod: PdtpPeriod | null
  initialTests: AlcoholTest[]
  initialDispatches: AlcoholTestDispatch[]
  workers: Worker[]
  equipment: Equipment[]
  canRegister: boolean
  canDispatch: boolean
  /** PRG-09: versión del RIOHS vigente de cada faena (`null` si no hay ninguno publicado). */
  riohsByWorksite?: Record<string, number | null>
  /** Quien puede abrir una investigación reservada desde un control positivo. */
  canOpenInvestigation?: boolean
  /** El calendario faena × mes, ya armado por la página. Va justo encima del checklist que filtra. */
  complianceCalendar?: React.ReactNode
  scheduledPanel?: React.ReactNode
  /** Controles por mes (CHART-010), ya armado por la página. Va sobre «Controles recientes», que explica el vacío. */
  trend?: React.ReactNode
}) {
  const router = useRouter()
  const controlSlots = React.useMemo(() => slotRows.filter((row) => row.kind === "control"), [slotRows])
  const dispatchSlots = React.useMemo(() => slotRows.filter((row) => row.kind === "envio"), [slotRows])
  // Sólo lo que se MUESTRA se acota por mes. Los diálogos de registro siguen
  // recibiendo todas las casillas: registrar un control de otro mes sigue siendo válido.
  const visibleControlSlots = React.useMemo(
    () => (selectedMonth ? controlSlots.filter((row) => row.scheduledMonth === selectedMonth) : controlSlots),
    [controlSlots, selectedMonth],
  )
  const visibleDispatchSlots = React.useMemo(
    () => (selectedMonth ? dispatchSlots.filter((row) => row.scheduledMonth === selectedMonth) : dispatchSlots),
    [dispatchSlots, selectedMonth],
  )
  /* Faena y mes son estado de la vista: `replace` + `scroll: false` (patrón de
   * navegación de AGENTS.md), y se conservan entre sí y con el año. */
  const slotsHref = (worksiteId: string | null, month: number | null) => {
    const params = new URLSearchParams()
    if (worksiteId) params.set("faena", worksiteId)
    params.set("anio", String(slotYear))
    if (month) params.set("mes", String(month))
    return `/prevencion/alcotest?${params.toString()}`
  }
  const [registerOpen, setRegisterOpen] = React.useState(false)
  const [dispatchOpen, setDispatchOpen] = React.useState(false)
  const [detail, setDetail] = React.useState<AlcoholTest | null>(null)
  const worksiteName = React.useMemo(() => new Map(worksites.map((w) => [w.id, w.name])), [worksites])

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Alcotest"
        description="Controles de alcotest (DO-48) y el envío mensual de sus registros al organismo administrador."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "Alcotest" }]} />}
        actions={
          <div className="flex gap-2">
            {canDispatch && <Button type="button" variant="secondary" onClick={() => setDispatchOpen(true)}>Enviar registros del mes</Button>}
            {canRegister && <Button type="button" onClick={() => setRegisterOpen(true)} disabled={worksites.length === 0}>Registrar control</Button>}
          </div>
        }
      />

      {trend && <div className="mt-4">{trend}</div>}

      <section className="mt-4">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Controles recientes</h2>
        {initialTests.length === 0 ? (
          <EmptyState compact title="Sin controles registrados" description="Los controles de alcotest que se registren aparecerán aquí." />
        ) : (
          <Card className="mt-2 divide-y divide-[var(--color-border)] overflow-hidden">
            {initialTests.slice(0, 30).map((test) => {
              const device = equipment.find((item) => item.id === test.equipmentId)
              const refused = test.consent === "rechazado"
              return (
                <article key={test.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem] sm:items-center">
                  <div className="min-w-0">
                    {/* El nombre no va en la lista: iniciales e ID corto. El detalle (con el nombre, para quien registra) se abre desde aquí. */}
                    <button
                      type="button"
                      onClick={() => setDetail(test)}
                      className="min-h-11 text-left text-sm font-medium text-[var(--color-text)] hover:underline sm:min-h-0"
                      aria-label={`Ver el detalle del control de ${test.subjectLabel}`}
                    >
                      {test.subjectLabel}
                      {test.isThirdParty ? <span className="ml-1 text-xs font-normal text-[var(--color-text-subtle)]">(tercero)</span> : null}
                    </button>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {worksiteName.get(test.worksiteId) ?? test.worksiteId} · {formatDateTime(test.performedAt)} · turno {SHIFT_LABEL[test.shift] ?? test.shift}
                    </p>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {test.legacy
                        ? ALCOTEST_LEGACY_LABEL
                        : `${ALCOTEST_SELECTION_LABELS[test.selectionMethod as AlcotestSelectionMethod] ?? "Selección no registrada"} · consentimiento ${ALCOTEST_CONSENT_LABELS[test.consent as AlcotestConsent]?.toLowerCase() ?? "no registrado"}`}
                    </p>
                  </div>
                  {refused
                    ? <MetaBadge meta={{ label: "Rechazó el control", variant: "warning" }} dot />
                    : <MetaBadge meta={{ label: `${test.result === "positivo" ? "Positivo" : "Negativo"}`, variant: test.result === "positivo" ? "danger" : "success" }} dot />}
                  <span className="text-xs text-[var(--color-text-subtle)]">
                    {test.procedureCode}{device ? ` · ${device.code}` : " · sin equipo"}
                  </span>
                </article>
              )
            })}
          </Card>
        )}
      </section>

      <section className="mt-6">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Envíos de registros</h2>
        {initialDispatches.length === 0 ? (
          <EmptyState compact title="Sin envíos registrados" description="El envío mensual de registros que se registre aparecerá aquí." />
        ) : (
          <Card className="mt-2 divide-y divide-[var(--color-border)] overflow-hidden">
            {initialDispatches.map((dispatch) => (
              <article key={dispatch.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_8rem] sm:items-center">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-text)]">{worksiteName.get(dispatch.worksiteId) ?? dispatch.worksiteId}</p>
                  <p className="text-xs text-[var(--color-text-subtle)]">{MONTH_LABELS[dispatch.month - 1]} {dispatch.year} · a {dispatch.recipient}</p>
                </div>
                <span className="text-xs text-[var(--color-text-subtle)]">{formatDateTime(dispatch.sentAt)}</span>
                <span className="font-mono text-xs tabular-nums text-[var(--color-text-subtle)]">{dispatch.testCount} control(es)</span>
              </article>
            ))}
          </Card>
        )}
      </section>

      {/* El checklist del programa: qué esperaba el PDTP este año en esta faena.
        * Va antes del panel de actividades programadas porque es lo que el
        * operador viene a resolver; el panel es contexto. */}
      {complianceCalendar}

      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">Casillas del programa {slotYear}</h2>
          {worksites.length > 1 && (
            <Select
              value={selectedWorksiteId ?? undefined}
              onValueChange={(value) => router.replace(slotsHref(value, selectedMonth), { scroll: false })}
            >
              <SelectTrigger aria-label="Filtrar por faena" className="w-64"><SelectValue placeholder="Elige una faena" /></SelectTrigger>
              <SelectContent>
                {worksites.map((worksite) => (
                  <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {selectedMonth !== null && (
          <FilterToolbar
            className="mb-0 mt-2"
            activeChips={[{
              key: "mes",
              label: "Mes",
              value: String(selectedMonth),
              displayValue: `${MONTH_NAMES[selectedMonth - 1]} ${slotYear}`,
            }]}
            onRemoveChip={() => router.replace(slotsHref(selectedWorksiteId, null), { scroll: false })}
          />
        )}

        <h3 className="text-eyebrow mt-3">Controles</h3>
        <div className="mt-2">
          <ProgramSlotList
            rows={visibleControlSlots}
            year={slotYear}
            canRecord={canRegister}
            emptyHint={selectedMonth !== null && controlSlots.length > 0
              ? `Esta faena no tiene casillas de control en ${MONTH_NAMES[selectedMonth - 1]}.`
              : "Esta faena todavía no tiene casillas del programa; se generan al activarla."}
            activationPeriod={activationPeriod}
            onRecord={(input) => recordAlcotestSlotStatusAction(input)}
          />
        </div>

        <h3 className="text-eyebrow mt-5">Envíos de registros (DO-48)</h3>
        <div className="mt-2">
          <ProgramSlotList
            rows={visibleDispatchSlots}
            year={slotYear}
            canRecord={canDispatch}
            emptyHint={selectedMonth !== null && dispatchSlots.length > 0
              ? `Esta faena no tiene casillas de envío en ${MONTH_NAMES[selectedMonth - 1]}.`
              : "Esta faena todavía no tiene casillas de envío; se generan al activarla."}
            activationPeriod={activationPeriod}
            onRecord={(input) => recordAlcotestSlotStatusAction(input)}
          />
        </div>
      </section>

      {scheduledPanel}

      <RegisterTestDialog
        open={registerOpen} onOpenChange={setRegisterOpen}
        worksites={worksites} workers={workers} equipment={equipment}
        selectedWorksiteId={selectedWorksiteId} controlSlots={controlSlots}
        riohsByWorksite={riohsByWorksite}
        onSaved={() => router.refresh()}
      />
      <AlcotestDetailDialog
        test={detail}
        worksiteName={detail ? (worksiteName.get(detail.worksiteId) ?? detail.worksiteId) : ""}
        equipmentLabel={detail ? (equipment.find((item) => item.id === detail.equipmentId)?.code ?? null) : null}
        canOpenInvestigation={canOpenInvestigation}
        onClose={() => setDetail(null)}
      />
      <DispatchDialog
        open={dispatchOpen} onOpenChange={setDispatchOpen}
        worksites={worksites}
        selectedWorksiteId={selectedWorksiteId} dispatchSlots={dispatchSlots}
        onSaved={() => router.refresh()}
      />
    </PageContainer>
  )
}

function RegisterTestDialog({
  open, onOpenChange, worksites, workers, equipment, selectedWorksiteId, controlSlots, riohsByWorksite, onSaved,
}: {
  open: boolean; onOpenChange: (open: boolean) => void
  worksites: Worksite[]; workers: Worker[]; equipment: Equipment[]
  /** Versión del RIOHS vigente por faena; `null` o ausente = ninguno publicado. */
  riohsByWorksite: Record<string, number | null>
  /** La faena que la página tiene filtrada — de ahí salen las casillas de `controlSlots`. */
  selectedWorksiteId: string | null
  /** Casillas de control del programa para `selectedWorksiteId`, ya calculadas en la página. */
  controlSlots: AlcotestSlotRow[]
  onSaved: () => void
}) {
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [shift, setShift] = React.useState("dia")
  const [performedAt, setPerformedAt] = React.useState("")
  const [result, setResult] = React.useState<"negativo" | "positivo">("negativo")
  const [subject, setSubject] = React.useState("")
  const [personName, setPersonName] = React.useState("")
  const [equipmentId, setEquipmentId] = React.useState(NO_EQUIPMENT)
  const [slotId, setSlotId] = React.useState(NO_SLOT)
  const [files, setFiles] = React.useState<File[]>([])
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // PRG-09: cómo se eligió a la persona, su consentimiento (con firma) y el valor medido.
  const [selectionMethod, setSelectionMethod] = React.useState("")
  const [consent, setConsent] = React.useState("")
  const [signature, setSignature] = React.useState<SignatureCaptureValue | null>(null)
  const [numericText, setNumericText] = React.useState("")
  const [resultUnit, setResultUnit] = React.useState("")

  // Persona y equipo pertenecen a la faena: cambiar de faena invalida lo elegido.
  const worksiteWorkers = workers.filter((worker) => worker.worksiteId === worksiteId)
  const worksiteEquipment = equipment.filter((item) => item.worksiteId === worksiteId)
  const slotsAvailable = slotsAvailableForWorksite(worksiteId, selectedWorksiteId)
  const openControlSlots = slotsAvailable ? controlSlots.filter((slot) => slot.status !== "completed") : []
  const selectedSlot = openControlSlots.find((slot) => slot.id === slotId) ?? null
  const hasSlot = resolvesToSlot(slotId, slotsAvailable)
  const evidenceReady = isEvidenceReady({
    hasSlot, activeEvidenceCount: selectedSlot?.activeEvidenceCount ?? 0, newFileCount: files.length,
  })
  const riohsVersion = riohsByWorksite[worksiteId] ?? null
  const refused = consent === "rechazado"
  const numericResult = numericText.trim() === "" ? null : Number(numericText.replace(",", "."))
  const numericInvalid = numericResult !== null && !Number.isFinite(numericResult)
  const controlProblem = !selectionMethod || !consent || numericInvalid ? "incompleto" : alcotestControlProblem({
    result: refused ? "negativo" : result,
    consent: consent as AlcotestConsent,
    numericResult: refused ? null : numericResult,
    resultUnit: refused || numericResult === null ? null : (resultUnit as AlcotestResultUnit) || null,
    signature: refused ? null : signature,
  })

  const [prevOpen, setPrevOpen] = React.useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setError(null)
      setSelectionMethod(""); setConsent(""); setSignature(null); setNumericText(""); setResultUnit("")
      setResult("negativo")
      setSubject("")
      setPersonName("")
      setEquipmentId(NO_EQUIPMENT)
      setWorksiteId(selectedWorksiteId ?? worksites[0]?.id ?? "")
      setSlotId(NO_SLOT)
      setFiles([])
      setPerformedAt(toLocalInputValue(new Date()))
    }
  }

  function changeWorksite(value: string) {
    setWorksiteId(value)
    setSubject("")
    setEquipmentId(NO_EQUIPMENT)
    setSlotId(NO_SLOT)
    setFiles([])
  }

  const isThirdParty = subject === THIRD_PARTY
  const subjectReady = isThirdParty ? personName.trim().length >= 3 : subject.length > 0
  const subjectWorker = isThirdParty ? null : worksiteWorkers.find((worker) => worker.id === subject) ?? null
  const signerDefault = isThirdParty ? personName.trim() : subjectWorker ? `${subjectWorker.firstName} ${subjectWorker.lastName}` : ""

  async function save() {
    setPending(true); setError(null)
    try {
      // La evidencia se sube antes de registrar: el servicio exige al menos una
      // activa para cumplir la casilla, y subirla después dejaría el control
      // registrado sin casilla cumplida.
      if (hasSlot) {
        const uploaded = await uploadSlotEvidenceSequentially(files, (file) => uploadAlcotestEvidence(slotId, file))
        if (!uploaded.ok) { setError(uploaded.message); return }
      }
      const res = await recordAlcoholTestAction({
        worksiteId, shift, performedAt: new Date(performedAt).toISOString(), result: refused ? "negativo" : result,
        selectionMethod, consent,
        signature: refused ? null : signature,
        numericResult: refused ? null : numericResult,
        resultUnit: refused || numericResult === null ? null : resultUnit || null,
        testedWorkerId: isThirdParty ? null : subject,
        testedPersonName: isThirdParty ? personName.trim() : null,
        equipmentId: equipmentId === NO_EQUIPMENT ? null : equipmentId,
        slotId: hasSlot ? slotId : null,
      })
      if (!res.ok) { setError(res.message ?? "No se pudo registrar el control."); return }
      onOpenChange(false); onSaved()
    } catch (error) {
      setError(saveFailureMessage(error))
    } finally {
      setPending(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
    <DialogHeader><DialogTitle>Registrar control de alcotest</DialogTitle><DialogDescription>Cierra la N°30 (PRF) o la N°31 (Supervisor/Jefe de terreno) según tu rol. El resultado es reservado: sólo lo ve quien registra.</DialogDescription></DialogHeader>
    <div className="space-y-4">
      <Field label="Faena" required><Select value={worksiteId} onValueChange={changeWorksite}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></Field>
      <Field label="Persona evaluada" required helper="Un control que no dice a quién se le tomó no sirve como evidencia.">
        <Select value={subject} onValueChange={setSubject}>
          <SelectTrigger><SelectValue placeholder="Selecciona a la persona" /></SelectTrigger>
          <SelectContent>
            {worksiteWorkers.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.lastName}, {worker.firstName}{worker.position ? ` · ${worker.position}` : ""}</SelectItem>)}
            <SelectItem value={THIRD_PARTY}>Otra persona (no es de la dotación)</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {isThirdParty && (
        <Field label="Nombre del tercero" required helper="Chofer de proveedor, contratista o visita.">
          <Input value={personName} onChange={(event) => setPersonName(event.target.value)} maxLength={200} />
        </Field>
      )}
      <Field label="Alcotómetro" helper={worksiteEquipment.length === 0 ? "Esta faena no tiene alcotómetros dados de alta en equipos de servicio." : "Su calibración se controla en el registro de equipos de servicio."}>
        <Select value={equipmentId} onValueChange={setEquipmentId}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_EQUIPMENT}>Sin registrar</SelectItem>
            {worksiteEquipment.map((item) => <SelectItem key={item.id} value={item.id}>{item.code} · {item.name}{item.model ? ` (${item.model})` : ""}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      {riohsVersion !== null
        ? <p className="text-sm text-[var(--color-text-muted)]">Regulado en el RIOHS versión {riohsVersion}.</p>
        : <Callout tone="warning" role="alert">{ALCOTEST_NO_RIOHS_MESSAGE}</Callout>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Forma de selección" required helper="El control es una medida general e impersonal: por sorteo, o por sospecha fundada.">
          <Select value={selectionMethod} onValueChange={setSelectionMethod}>
            <SelectTrigger><SelectValue placeholder="Cómo se eligió a la persona" /></SelectTrigger>
            <SelectContent>{ALCOTEST_SELECTION_METHODS.map((value) => <SelectItem key={value} value={value}>{ALCOTEST_SELECTION_LABELS[value]}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Consentimiento" required>
          <Select value={consent} onValueChange={(value) => { setConsent(value); setSignature(null) }}>
            <SelectTrigger><SelectValue placeholder="¿Aceptó el control?" /></SelectTrigger>
            <SelectContent>{ALCOTEST_CONSENTS.map((value) => <SelectItem key={value} value={value}>{ALCOTEST_CONSENT_LABELS[value]}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
      {consent === "otorgado" && (
        <SignatureCapture
          key={`${subject}:${signerDefault}`}
          name="firmaConsentimiento"
          title="Firma de consentimiento de la persona controlada"
          defaultSignerName={signerDefault}
          signerNameEditable={isThirdParty}
          allowUnable={false}
          onChange={setSignature}
        />
      )}
      {refused && <Callout tone="info">Se registra sin resultado. {ALCOTEST_REFUSAL_NOTE}</Callout>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Turno" required><Select value={shift} onValueChange={setShift}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="dia">Día</SelectItem><SelectItem value="noche">Noche</SelectItem></SelectContent></Select></Field>
        {!refused && (
          <Field label="Resultado" required><Select value={result} onValueChange={(value) => setResult(value as "negativo" | "positivo")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="negativo">Negativo</SelectItem><SelectItem value="positivo">Positivo</SelectItem></SelectContent></Select></Field>
        )}
      </div>
      {!refused && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Resultado medido"
            required={result === "positivo"}
            helper={result === "positivo" ? "Obligatorio en un positivo: sin la cifra no se sostiene." : "Opcional en un negativo: anótalo si el equipo lo muestra."}
          >
            <Input inputMode="decimal" value={numericText} onChange={(event) => setNumericText(event.target.value)} placeholder="0,000" maxLength={8} />
          </Field>
          <Field label="Unidad" required={numericResult !== null}>
            <Select value={resultUnit} onValueChange={setResultUnit}>
              <SelectTrigger><SelectValue placeholder="mg/L o g/L" /></SelectTrigger>
              <SelectContent>{ALCOTEST_RESULT_UNITS.map((value) => <SelectItem key={value} value={value}>{ALCOTEST_RESULT_UNIT_LABELS[value]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        </div>
      )}
      <Field label="Fecha y hora" htmlFor="alcotest-performed-at-date" required><DateTimePicker id="alcotest-performed-at" value={performedAt} onChange={setPerformedAt} /></Field>

      {/* Sin casilla el control se registra igual: uno extraordinario —una
          fiscalización sorpresa, un ingreso fuera de turno— no llena ninguna y
          no cuenta en el denominador del programa. */}
      <Field
        label="Casilla del programa"
        hint={slotsAvailable ? "Opcional: deja «Ninguna» si es un control extraordinario." : "Cambia el filtro de faena de la página para ligar este control a una de sus casillas."}
      >
        <Select value={slotsAvailable ? slotId : NO_SLOT} onValueChange={setSlotId} disabled={!slotsAvailable}>
          <SelectTrigger><SelectValue placeholder="Ninguna" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_SLOT}>Ninguna (control extraordinario)</SelectItem>
            {openControlSlots.map((slot) => (
              <SelectItem key={slot.id} value={slot.id}>{MONTH_LABELS[slot.scheduledMonth - 1]} · semana {slot.scheduledWeek}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {hasSlot && (
        <Field
          label="Evidencia"
          required={!evidenceReady}
          hint="Planilla de control, foto o registro firmado. Máximo 25 MB por archivo."
        >
          <FileInput
            multiple
            accept=".pdf,.docx,.xls,.xlsx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png"
            onFilesChange={setFiles}
            disabled={pending}
          />
        </Field>
      )}
      {hasSlot && !!selectedSlot?.activeEvidenceCount && (
        <p className="text-xs text-[var(--color-text-subtle)]">Esta casilla ya tiene {selectedSlot.activeEvidenceCount} evidencia(s) adjunta(s).</p>
      )}
      {hasSlot && !evidenceReady && (
        <p className="text-sm text-[var(--color-warning-ink)]">Adjunta al menos una evidencia para poder cumplir esta casilla.</p>
      )}

      {controlProblem && controlProblem !== "incompleto" && <p role="alert" className="text-sm text-[var(--color-warning-ink)]">{controlProblem}</p>}
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
    </div>
    <DialogFooter><Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button><Button type="button" onClick={save} disabled={pending || !worksiteId || !performedAt || !subjectReady || !evidenceReady || riohsVersion === null || controlProblem !== null}>{pending ? "Registrando..." : "Registrar"}</Button></DialogFooter>
  </DialogContent></Dialog>
}

function DispatchDialog({
  open, onOpenChange, worksites, selectedWorksiteId, dispatchSlots, onSaved,
}: {
  open: boolean; onOpenChange: (open: boolean) => void; worksites: Worksite[]
  /** La faena que la página tiene filtrada — de ahí salen las casillas de `dispatchSlots`. */
  selectedWorksiteId: string | null
  /** Casillas de envío del programa para `selectedWorksiteId`, ya calculadas en la página. */
  dispatchSlots: AlcotestSlotRow[]
  onSaved: () => void
}) {
  const period = previousPeriod()
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [year, setYear] = React.useState(period.year)
  const [month, setMonth] = React.useState(period.month)
  const [recipient, setRecipient] = React.useState("")
  const [slotId, setSlotId] = React.useState(NO_SLOT)
  const [files, setFiles] = React.useState<File[]>([])
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const slotsAvailable = slotsAvailableForWorksite(worksiteId, selectedWorksiteId)
  const openDispatchSlots = slotsAvailable ? dispatchSlots.filter((slot) => slot.status !== "completed") : []
  const selectedSlot = openDispatchSlots.find((slot) => slot.id === slotId) ?? null
  const hasSlot = resolvesToSlot(slotId, slotsAvailable)
  const evidenceReady = isEvidenceReady({
    hasSlot, activeEvidenceCount: selectedSlot?.activeEvidenceCount ?? 0, newFileCount: files.length,
  })

  const [prevOpen, setPrevOpen] = React.useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setError(null); setRecipient(""); setYear(period.year); setMonth(period.month)
      setWorksiteId(selectedWorksiteId ?? worksites[0]?.id ?? "")
      setSlotId(NO_SLOT); setFiles([])
    }
  }

  function changeWorksite(value: string) {
    setWorksiteId(value)
    setSlotId(NO_SLOT)
    setFiles([])
  }

  async function save() {
    setPending(true); setError(null)
    try {
      // Misma razón que en RegisterTestDialog: la evidencia se sube antes de
      // registrar, porque el servicio exige al menos una activa para cumplir
      // la casilla.
      if (hasSlot) {
        const uploaded = await uploadSlotEvidenceSequentially(files, (file) => uploadAlcotestEvidence(slotId, file))
        if (!uploaded.ok) { setError(uploaded.message); return }
      }
      const res = await recordAlcoholTestDispatchAction({ worksiteId, year, month, recipient, slotId: hasSlot ? slotId : null })
      if (!res.ok) { setError(res.message ?? "No se pudo registrar el envío."); return }
      onOpenChange(false); onSaved()
    } catch (error) {
      setError(saveFailureMessage(error))
    } finally {
      setPending(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
    <DialogHeader><DialogTitle>Enviar registros del mes</DialogTitle><DialogDescription>Cierra la N°32: el envío según DO-48 de los controles del período elegido. Un envío por faena y mes.</DialogDescription></DialogHeader>
    <div className="space-y-4">
      <Field label="Faena" required><Select value={worksiteId} onValueChange={changeWorksite}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mes" required><Select value={String(month)} onValueChange={(value) => setMonth(Number(value))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{MONTH_LABELS.map((label, index) => <SelectItem key={label} value={String(index + 1)}>{label}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Año" required><Input type="number" value={year} onChange={(event) => setYear(Number(event.target.value))} /></Field>
      </div>
      <Field label="Destinatario" required helper="Organismo administrador o mutual que recibe el envío."><Input value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={200} /></Field>

      {/* Sin casilla el envío se registra igual: uno extraordinario no llena
          ninguna y no cuenta en el denominador del programa. */}
      <Field
        label="Casilla del programa"
        hint={slotsAvailable ? "Opcional: deja «Ninguna» si es un envío extraordinario." : "Cambia el filtro de faena de la página para ligar este envío a una de sus casillas."}
      >
        <Select value={slotsAvailable ? slotId : NO_SLOT} onValueChange={setSlotId} disabled={!slotsAvailable}>
          <SelectTrigger><SelectValue placeholder="Ninguna" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_SLOT}>Ninguna (envío extraordinario)</SelectItem>
            {openDispatchSlots.map((slot) => (
              <SelectItem key={slot.id} value={slot.id}>{MONTH_LABELS[slot.scheduledMonth - 1]} · semana {slot.scheduledWeek}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {hasSlot && (
        <Field
          label="Evidencia"
          required={!evidenceReady}
          hint="Comprobante o correo del envío a la mutual. Máximo 25 MB por archivo."
        >
          <FileInput
            multiple
            accept=".pdf,.docx,.xls,.xlsx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png"
            onFilesChange={setFiles}
            disabled={pending}
          />
        </Field>
      )}
      {hasSlot && !!selectedSlot?.activeEvidenceCount && (
        <p className="text-xs text-[var(--color-text-subtle)]">Esta casilla ya tiene {selectedSlot.activeEvidenceCount} evidencia(s) adjunta(s).</p>
      )}
      {hasSlot && !evidenceReady && (
        <p className="text-sm text-[var(--color-warning-ink)]">Adjunta al menos una evidencia para poder cumplir esta casilla.</p>
      )}

      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
    </div>
    <DialogFooter><Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button><Button type="button" onClick={save} disabled={pending || !worksiteId || recipient.trim().length < 3 || !evidenceReady}>{pending ? "Registrando..." : "Registrar envío"}</Button></DialogFooter>
  </DialogContent></Dialog>
}

/**
 * Detalle de un control. Aquí —y sólo aquí— aparece el nombre completo y el valor
 * medido, y sólo si el servidor los mandó (quien registra controles). Un positivo
 * muestra los pasos del procedimiento y, a quien investiga, el acceso a abrir la
 * investigación reservada. No se notifica a nadie.
 */
function AlcotestDetailDialog({
  test, worksiteName, equipmentLabel, canOpenInvestigation, onClose,
}: {
  test: AlcoholTest | null
  worksiteName: string
  equipmentLabel: string | null
  canOpenInvestigation: boolean
  onClose: () => void
}) {
  const operation = useOperation()
  const [openedCase, setOpenedCase] = React.useState<{ testId: string; caseId: string; code: string } | null>(null)
  // Sólo vale para el control con que se abrió: otro control no hereda el aviso.
  const opened = test && openedCase?.testId === test.id ? openedCase : null

  function openInvestigation() {
    if (!test) return
    const testId = test.id
    operation.run(
      () => openAlcoholInvestigationAction(testId),
      (res) => setOpenedCase({ testId, caseId: String(res.data?.caseId ?? ""), code: String(res.data?.code ?? "") }),
    )
  }

  const rows: Array<[string, React.ReactNode]> = test ? [
    ["Persona", test.subjectFullName ?? test.subjectLabel],
    ["Faena", worksiteName],
    ["Fecha y hora", formatDateTime(test.performedAt)],
    ["Turno", SHIFT_LABEL[test.shift] ?? test.shift],
    ["Alcotómetro", equipmentLabel ?? "Sin registrar"],
    ["Forma de selección", test.legacy ? ALCOTEST_LEGACY_LABEL : (ALCOTEST_SELECTION_LABELS[test.selectionMethod as AlcotestSelectionMethod] ?? "No registrada")],
    ["Consentimiento", test.legacy ? ALCOTEST_LEGACY_LABEL : (ALCOTEST_CONSENT_LABELS[test.consent as AlcotestConsent] ?? "No registrado")],
    ["Reglamento (RIOHS)", test.riohsVersion !== null ? `Versión ${test.riohsVersion}` : "No registrado (control anterior)"],
    ...(test.numericResult !== null && test.resultUnit
      ? [["Resultado medido", `${String(test.numericResult).replace(".", ",")} ${ALCOTEST_RESULT_UNIT_LABELS[test.resultUnit as AlcotestResultUnit] ?? test.resultUnit}`] as [string, React.ReactNode]]
      : []),
  ] : []

  return (
    <Dialog open={test !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        {test && (
          <>
            <DialogHeader>
              <DialogTitle>Control de alcotest</DialogTitle>
              <DialogDescription>El resultado es reservado: no lo comentes ni lo reenvíes.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {test.consent === "rechazado"
                  ? <MetaBadge meta={{ label: "Rechazó el control", variant: "warning" }} dot />
                  : <MetaBadge meta={{ label: test.result === "positivo" ? "Positivo" : "Negativo", variant: test.result === "positivo" ? "danger" : "success" }} dot />}
              </div>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex gap-2">
                    <dt className="text-[var(--color-text-muted)]">{label}:</dt>
                    <dd className="font-medium text-[var(--color-text)]">{value}</dd>
                  </div>
                ))}
              </dl>
              {test.consent === "rechazado" && <Callout tone="info">Se registró sin resultado. {ALCOTEST_REFUSAL_NOTE}</Callout>}
              {test.consent !== "rechazado" && test.result === "positivo" && (
                <Callout tone="danger" title="Qué hacer con un resultado positivo">
                  <ol className="list-decimal space-y-1 pl-5">
                    {ALCOTEST_POSITIVE_STEPS.map((step) => <li key={step}>{step}</li>)}
                  </ol>
                  <p className="mt-2">{ALCOTEST_POSITIVE_NOT_KARIN_NOTE}</p>
                </Callout>
              )}
              {test.consent !== "rechazado" && test.result === "positivo" && canOpenInvestigation && (
                opened ? (
                  <Callout tone="success">
                    Investigación reservada abierta con el N° <strong className="font-mono">{opened.code}</strong>.{" "}
                    <Link href={`/prevencion/casos-reservados/${opened.caseId}`} className="underline">Ir al caso</Link>
                  </Callout>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" variant="secondary" className="min-h-11 sm:min-h-0" loading={operation.pending} onClick={openInvestigation}>Abrir investigación reservada</Button>
                    {operation.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{operation.message}</p>}
                  </div>
                )
              )}
            </div>
            <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cerrar</Button></DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
