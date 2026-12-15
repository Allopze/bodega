// @vitest-environment jsdom

/**
 * El diálogo de revisión es la vista del candado que aplica el servidor
 * (`assessRunReview`), así que tiene que evaluar lo mismo que él.
 *
 * #47: con una plantilla `declared_in_form` el servidor deja firmar a quien
 * transcribió —la persona que ejecutó está nombrada en el formulario—, pero la
 * vista no conocía `executorOfRecord` y le mostraba el bloqueo de independencia.
 * #17: un hallazgo alto ya cerrado tampoco debe contar como bloqueo.
 *
 * P1-3: derivar un hallazgo a CAPA desde este diálogo también enviaba la
 * revisión. El `CapaDialog` vive en un portal, pero React propaga el `submit` por
 * el árbol de componentes y no por el DOM: al estar anidado dentro del `<form>`
 * de la revisión, el formulario de CAPA lo disparaba también.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import * as React from "react"
import type { FormEvent } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FindingInfo, RunInfo } from "./types"

const reviewInspectionRunAction = vi.fn()
const createFindingCapaAction = vi.fn()
const toastSuccess = vi.fn()

vi.mock("../../actions", () => ({
  reviewInspectionRunAction,
  createFindingCapaAction,
}))

vi.mock("@/lib/toast", () => ({
  toast: { success: toastSuccess, error: vi.fn() },
}))

const { ReviewDialog, assessReviewForRun, reviewActionLabel } = await import("./review-dialog")
const { CapaDialog } = await import("./finding-dialogs")

beforeEach(() => {
  reviewInspectionRunAction.mockReset()
  createFindingCapaAction.mockReset()
  toastSuccess.mockReset()
})

afterEach(cleanup)

const TRANSCRIPTOR = "user-transcriptor"

function run(overrides: Partial<RunInfo> = {}): RunInfo {
  return {
    id: "run-1", code: "INS-1", status: "completed", origin: "prevencion",
    subjectType: null, subjectLabel: null, subjectResourceId: null, subjectVehicleId: null,
    scheduledFor: null, executedAt: "2026-09-20T12:00:00.000Z", reviewedAt: null, reviewComment: null,
    conformingCount: 0, partialCount: 0, nonConformingCount: 0, notApplicableCount: 0,
    compliancePercent: null, officialComplianceBasisPoints: null, normalizedComplianceBasisPoints: null,
    executedByUserId: TRANSCRIPTOR, executorOfRecord: "platform_user",
    closingResult: null, closingRestrictions: null, closingSignatures: null,
    locationLatitude: null, locationLongitude: null, version: 3,
    ...overrides,
  }
}

function finding(overrides: Partial<FindingInfo> = {}): FindingInfo {
  return {
    id: "f-1", description: "Frenos con falla", criticality: "high", status: "open",
    capaActionId: null, origin: "derived", potentialDamageDescription: null,
    immediateMeasure: null, applicableLaw: null, evidence: [],
    ...overrides,
  }
}

/**
 * El diálogo es controlado: lo abre un botón que vive afuera (en la pantalla real,
 * el de la cabecera o el de la barra del teléfono). Este arnés hace de esa
 * pantalla: un botón con el rótulo que calcula `reviewActionLabel` y UN diálogo.
 */
function ReviewHarness({ run: current, findings, currentUserId, assignees, canExecute }: {
  run: RunInfo
  findings: FindingInfo[]
  currentUserId: string
  assignees: { id: string; name: string }[]
  canExecute: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const review = assessReviewForRun({ run: current, findings, currentUserId })
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>{reviewActionLabel(review)}</button>
      <ReviewDialog
        run={current}
        findings={findings}
        currentUserId={currentUserId}
        version={current.version}
        assignees={assignees}
        canExecute={canExecute}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

function renderDialog(props: { run: RunInfo; findings?: FindingInfo[] }) {
  render(
    <ReviewHarness
      run={props.run}
      findings={props.findings ?? []}
      currentUserId={TRANSCRIPTOR}
      assignees={[]}
      canExecute={false}
    />,
  )
}

describe("ReviewDialog — bloqueos alineados con el servidor", () => {
  it("quien transcribió un formulario declared_in_form no ve el bloqueo de independencia", () => {
    renderDialog({ run: run({ executorOfRecord: "declared_in_form" }) })
    expect(screen.getByRole("button", { name: "Revisar y cerrar" })).toBeInTheDocument()
  })

  it("quien ejecutó en la plataforma sí lo ve", () => {
    renderDialog({ run: run({ executorOfRecord: "platform_user" }) })
    expect(screen.getByRole("button", { name: /Revisar y cerrar · 1 bloqueo/ })).toBeInTheDocument()
  })

  it("un hallazgo alto ya cerrado no cuenta como bloqueo", () => {
    renderDialog({
      run: run({ executorOfRecord: "declared_in_form" }),
      findings: [finding({ status: "closed" })],
    })
    expect(screen.getByRole("button", { name: "Revisar y cerrar" })).toBeInTheDocument()
  })
})

/**
 * Un revisor distinto de quien ejecutó: el único bloqueo posible es el hallazgo
 * alto sin CAPA, que es justo el que ofrece «Derivar a CAPA» dentro del diálogo.
 */
const REVIEWER = "user-revisor"

function renderAsReviewer(findings: FindingInfo[]) {
  render(
    <ReviewHarness
      run={run()}
      findings={findings}
      currentUserId={REVIEWER}
      assignees={[{ id: "user-ana", name: "Ana Pérez" }]}
      canExecute
    />,
  )
}

async function openReview() {
  fireEvent.click(screen.getByRole("button", { name: /Revisar y cerrar/ }))
  return screen.findByRole("dialog", { name: "Revisar y cerrar INS-1" })
}

describe("ReviewDialog — controlado", () => {
  it("cerrado no pinta nada y se abre y cierra desde afuera", async () => {
    renderAsReviewer([])
    expect(screen.queryByRole("dialog")).toBeNull()

    const review = await openReview()
    expect(review).toBeInTheDocument()

    fireEvent.keyDown(review, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("el rótulo del botón cuenta los bloqueos con la misma regla que el diálogo", () => {
    expect(reviewActionLabel({ allowed: true, blockers: [] })).toBe("Revisar y cerrar")
    expect(reviewActionLabel({ allowed: false, blockers: [{}] })).toBe("Revisar y cerrar · 1 bloqueo")
    expect(reviewActionLabel({ allowed: false, blockers: [{}, {}] })).toBe("Revisar y cerrar · 2 bloqueos")
  })

  it("el diálogo lista el mismo bloqueo que anuncia el botón", async () => {
    renderAsReviewer([finding()])
    expect(screen.getByRole("button", { name: "Revisar y cerrar · 1 bloqueo" })).toBeInTheDocument()
    const review = await openReview()
    expect(within(review).getByText("No se puede cerrar:")).toBeInTheDocument()
    expect(within(review).getAllByRole("listitem")).toHaveLength(1)
  })
})

describe("ReviewDialog — derivar a CAPA (P1-3)", () => {
  it("el submit del formulario de CAPA crea la CAPA y no envía la revisión", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    renderAsReviewer([finding()])

    const review = await openReview()
    fireEvent.change(within(review).getByLabelText("Comentario de revisión"), { target: { value: "Revisado en terreno con el jefe." } })
    fireEvent.click(within(review).getByRole("button", { name: "Derivar a CAPA" }))

    const capa = await screen.findByRole("dialog", { name: "Derivar hallazgo a CAPA" })
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    const form = capa.querySelector("form")
    expect(form).not.toBeNull()
    fireEvent.submit(form!)

    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledOnce())
    expect(createFindingCapaAction).toHaveBeenCalledWith(expect.objectContaining({
      findingId: "f-1",
      actionDescription: "Reparar los frenos antes de volver a operar.",
    }))
    expect(reviewInspectionRunAction).not.toHaveBeenCalled()
  })

  it("al derivar, el diálogo de revisión sigue abierto con el comentario ya escrito", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    renderAsReviewer([finding()])

    const review = await openReview()
    fireEvent.change(within(review).getByLabelText("Comentario de revisión"), { target: { value: "Revisado en terreno con el jefe." } })
    fireEvent.click(within(review).getByRole("button", { name: "Derivar a CAPA" }))
    const capa = await screen.findByRole("dialog", { name: "Derivar hallazgo a CAPA" })
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Derivar hallazgo a CAPA" })).toBeNull())
    expect(toastSuccess).toHaveBeenCalledWith("Hallazgo derivado a CAPA.")
    expect(screen.getByLabelText("Comentario de revisión")).toHaveValue("Revisado en terreno con el jefe.")
  })

  it("un rechazo de la CAPA se dice como alerta dentro de su diálogo", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: false, message: "El hallazgo ya tiene una CAPA." })
    renderAsReviewer([finding()])

    const review = await openReview()
    fireEvent.click(within(review).getByRole("button", { name: "Derivar a CAPA" }))
    const capa = await screen.findByRole("dialog", { name: "Derivar hallazgo a CAPA" })
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)

    expect(await within(capa).findByRole("alert")).toHaveTextContent("El hallazgo ya tiene una CAPA.")
  })
})

describe("ReviewDialog — envío de la revisión", () => {
  it("envía el comentario con la versión vigente y avisa por toast", async () => {
    reviewInspectionRunAction.mockResolvedValue({ ok: true })
    renderAsReviewer([])

    const review = await openReview()
    fireEvent.change(within(review).getByLabelText("Comentario de revisión"), { target: { value: "Todo conforme, se cierra." } })
    fireEvent.submit(review.querySelector("form")!)

    await waitFor(() => expect(reviewInspectionRunAction).toHaveBeenCalledWith({
      runId: "run-1",
      expectedVersion: 3,
      reviewComment: "Todo conforme, se cierra.",
    }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Inspección revisada y cerrada."))
  })

  it("un rechazo se dice como alerta y el error de un campo queda en su campo", async () => {
    reviewInspectionRunAction.mockResolvedValue({
      ok: false,
      message: "Revisa los campos marcados",
      fieldErrors: { reviewComment: ["El comentario es demasiado corto."] },
    })
    renderAsReviewer([])

    const review = await openReview()
    fireEvent.change(within(review).getByLabelText("Comentario de revisión"), { target: { value: "Todo conforme, se cierra." } })
    fireEvent.submit(review.querySelector("form")!)

    await waitFor(() => expect(within(review).getAllByRole("alert").length).toBeGreaterThan(0))
    expect(within(review).getByLabelText("Comentario de revisión")).toHaveAttribute("aria-invalid", "true")
    expect(within(review).getByText("El comentario es demasiado corto.")).toBeInTheDocument()
    expect(toastSuccess).not.toHaveBeenCalled()
  })
})

/**
 * Además de sacar el `CapaDialog` del formulario de revisión, el propio diálogo
 * corta la propagación: cualquier otro formulario que algún día lo contenga
 * tendría el mismo problema.
 */
describe("CapaDialog — el submit no sube al formulario que lo contiene", () => {
  it("CapaDialog", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    const outerSubmit = vi.fn((event: FormEvent) => event.preventDefault())
    render(
      <form onSubmit={outerSubmit}>
        {/* Un solo candidato posible: el responsable llega propuesto (IC-5) y la derivación sigue su camino. */}
        <CapaDialog finding={finding()} assignees={[{ id: "user-ana", name: "Ana Pérez" }]} />
      </form>,
    )

    fireEvent.click(screen.getByRole("button", { name: "Derivar a CAPA" }))
    const capa = await screen.findByRole("dialog", { name: "Derivar hallazgo a CAPA" })
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)

    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledOnce())
    expect(outerSubmit).not.toHaveBeenCalled()
  })
})

/**
 * IC-5 (D43, M17): «Derivar con responsable» nunca queda apagado. El responsable llega propuesto (quien ejecutó la
 * inspección si puede cumplir la acción y no es quien deriva; si no, el único candidato; si no, ninguno) y la medida
 * inmediata llega con la que el hallazgo ya traía.
 */
describe("CapaDialog — IC-5: responsable sugerido, botón siempre activo y medida precargada", () => {
  const ANA = { id: "user-ana", name: "Ana Pérez", canAct: true }
  const BETO = { id: "user-beto", name: "Beto Soto", canAct: true }
  const CARO = { id: "user-caro", name: "Caro Díaz", canAct: false, reason: "no puede completar acciones CAPA en esta faena" }

  function renderCapa(props: { assignees: Parameters<typeof CapaDialog>[0]["assignees"]; executorUserId?: string | null; currentUserId?: string; finding?: FindingInfo }) {
    render(<CapaDialog finding={props.finding ?? finding()} assignees={props.assignees} currentUserId={props.currentUserId ?? REVIEWER} executorUserId={props.executorUserId} open onOpenChange={() => {}} trigger={null} />)
    return screen.getByRole("dialog", { name: "Derivar hallazgo a CAPA" })
  }
  const derivar = (capa: HTMLElement) => within(capa).getByRole("button", { name: "Derivar con responsable" })

  it("propone a quien ejecutó la inspección y lo dice", () => {
    const capa = renderCapa({ assignees: [ANA, BETO, CARO], executorUserId: BETO.id })
    expect(within(capa).getByRole("combobox", { name: "Responsable de la CAPA" })).toHaveTextContent("Beto Soto")
    expect(within(capa).getByText("Sugerido: Beto Soto, quien ejecutó la inspección. Puedes elegir a otra persona.")).toBeInTheDocument()
    expect(within(capa).queryByText(/Falta: elegir un responsable/)).toBeNull()
  })

  it("si quien ejecutó es quien deriva, propone al único candidato; con varios, no propone a nadie", () => {
    const solo = renderCapa({ assignees: [ANA, CARO], executorUserId: REVIEWER, currentUserId: REVIEWER })
    expect(within(solo).getByRole("combobox", { name: "Responsable de la CAPA" })).toHaveTextContent("Ana Pérez")
    expect(within(solo).getByText(/la única persona de la faena que puede completar la acción/)).toBeInTheDocument()
    cleanup()
    const varios = renderCapa({ assignees: [ANA, BETO, CARO] })
    expect(within(varios).getByRole("combobox", { name: "Responsable de la CAPA" })).toHaveTextContent("Selecciona responsable")
  })

  it("sin responsable el botón sigue activo, dice qué falta y, al pulsarlo, lo marca en su campo sin enviar", async () => {
    const capa = renderCapa({ assignees: [ANA, BETO] })
    expect(derivar(capa)).toBeEnabled()
    expect(within(capa).getByText("Falta: elegir un responsable.")).toBeInTheDocument()
    expect(derivar(capa)).toHaveAccessibleDescription("Falta: elegir un responsable.")
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)
    expect(await within(capa).findByText("Elige un responsable.")).toBeInTheDocument()
    expect(createFindingCapaAction).not.toHaveBeenCalled()
  })

  it("con el responsable propuesto, derivar envía a esa persona", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    const capa = renderCapa({ assignees: [ANA, BETO], executorUserId: BETO.id })
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)
    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledWith(expect.objectContaining({ findingId: "f-1", responsibleUserId: BETO.id })))
  })

  it("la medida inmediata llega con la del hallazgo y se envía tal cual", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    const capa = renderCapa({
      assignees: [ANA], finding: finding({ immediateMeasure: "Barrera provisoria y señalización." }),
    })
    expect(within(capa).getByLabelText("Medida inmediata")).toHaveValue("Barrera provisoria y señalización.")
    // Las dos (la medida inmediata y la acción correctiva, M17) lo dicen: vienen del hallazgo.
    expect(within(capa).getAllByText("Viene del hallazgo. Puedes cambiarla.")).toHaveLength(2)
    fireEvent.change(within(capa).getByLabelText("Acción correctiva"), { target: { value: "Reparar los frenos antes de volver a operar." } })
    fireEvent.submit(capa.querySelector("form")!)
    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledWith(expect.objectContaining({ immediateMeasure: "Barrera provisoria y señalización." })))
  })

  it("la acción correctiva llega con la medida del hallazgo, marcada, y se puede cambiar (M17)", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    const capa = renderCapa({
      assignees: [ANA], executorUserId: ANA.id, finding: finding({ immediateMeasure: "Barrera provisoria y señalización." }),
    })
    const action = within(capa).getByLabelText("Acción correctiva")
    expect(action).toHaveValue("Barrera provisoria y señalización.")
    // Sin tocar nada, se deriva con ese texto.
    fireEvent.submit(capa.querySelector("form")!)
    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledWith(expect.objectContaining({ actionDescription: "Barrera provisoria y señalización." })))
    // Y la persona lo puede reemplazar.
    fireEvent.change(action, { target: { value: "Reparar los frenos antes de volver a operar." } })
    expect(action).toHaveValue("Reparar los frenos antes de volver a operar.")
  })

  it("sin medida inmediata, la acción correctiva parte con «Corregir: <ítem> — <observación>», marcada, y se puede cambiar (M17)", async () => {
    createFindingCapaAction.mockResolvedValue({ ok: true })
    // Un hallazgo de checklist: su descripción es «<ítem> — <observación>» y no trae medida inmediata.
    const capa = renderCapa({ assignees: [ANA], executorUserId: ANA.id, finding: finding({ description: "Frenos con falla — pedal esponjoso" }) })
    const action = within(capa).getByLabelText("Acción correctiva")
    expect(action).toHaveValue("Corregir: Frenos con falla — pedal esponjoso")
    expect(within(capa).getByText("Viene del hallazgo. Puedes cambiarla.")).toBeInTheDocument()
    expect(within(capa).queryByText("Mínimo 10 caracteres.")).toBeNull()
    // La medida inmediata sigue siendo opcional y vacía: la acción derivada no la rellena.
    expect(within(capa).getByLabelText("Medida inmediata")).toHaveValue("")
    fireEvent.submit(capa.querySelector("form")!)
    await waitFor(() => expect(createFindingCapaAction).toHaveBeenCalledWith(expect.objectContaining({
      actionDescription: "Corregir: Frenos con falla — pedal esponjoso", immediateMeasure: null,
    })))
    fireEvent.change(action, { target: { value: "Reparar los frenos antes de volver a operar." } })
    expect(action).toHaveValue("Reparar los frenos antes de volver a operar.")
  })

  it("si el hallazgo no trae texto útil, la acción correctiva queda vacía y pide al menos 10 caracteres (M17)", () => {
    const sinTexto = renderCapa({ assignees: [ANA], finding: finding({ description: "Frenos" }) })
    expect(within(sinTexto).getByLabelText("Acción correctiva")).toHaveValue("")
    expect(within(sinTexto).getByText("Mínimo 10 caracteres.")).toBeInTheDocument()
    cleanup()
    const corta = renderCapa({ assignees: [ANA], finding: finding({ description: "Frenos", immediateMeasure: "Detener" }) })
    expect(within(corta).getByLabelText("Acción correctiva")).toHaveValue("")
    expect(within(corta).getByText("Mínimo 10 caracteres.")).toBeInTheDocument()
  })

  it("sin medida en el hallazgo el campo sigue opcional y vacío", () => {
    const capa = renderCapa({ assignees: [ANA] })
    expect(within(capa).getByLabelText("Medida inmediata")).toHaveValue("")
    expect(within(capa).getByText("Opcional.")).toBeInTheDocument()
  })

  it("si nadie puede cumplirla lo dice con el motivo, en vez de dejar una lista sin explicar", () => {
    const capa = renderCapa({ assignees: [CARO] })
    expect(within(capa).getByText(/Nadie de esta faena puede completar acciones CAPA todavía/)).toBeInTheDocument()
    expect(derivar(capa)).toBeEnabled()
  })
})

/**
 * IC-5 (S1): con una plantilla `declared_in_form`, `executedByUserId` es quien transcribió y no quien ejecutó la
 * inspección. Proponerlo como «quien ejecutó la inspección» sería falso: no se propone como ejecutor.
 */
describe("ReviewDialog → CapaDialog — IC-5 (S1): ejecutor según la plantilla", () => {
  const DIGITADOR = { id: TRANSCRIPTOR, name: "Dora Digitadora", canAct: true }
  const BETO = { id: "user-beto", name: "Beto Soto", canAct: true }

  async function abrirDerivar(executorOfRecord: string) {
    render(
      <ReviewHarness
        run={run({ executorOfRecord })}
        findings={[finding()]}
        currentUserId={REVIEWER}
        assignees={[DIGITADOR, BETO]}
        canExecute
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /Revisar y cerrar/ }))
    const review = await screen.findByRole("dialog", { name: "Revisar y cerrar INS-1" })
    fireEvent.click(within(review).getByRole("button", { name: "Derivar a CAPA" }))
    return screen.findByRole("dialog", { name: "Derivar hallazgo a CAPA" })
  }

  it("con el ejecutor en la plataforma, quien completó la inspección se propone como quien la ejecutó", async () => {
    const capa = await abrirDerivar("platform_user")
    expect(within(capa).getByRole("combobox", { name: "Responsable de la CAPA" })).toHaveTextContent("Dora Digitadora")
    expect(within(capa).getByText(/Sugerido: Dora Digitadora, quien ejecutó la inspección/)).toBeInTheDocument()
  })

  it("con declared_in_form, el digitador no se propone como ejecutor y, con dos candidatos, no se propone a nadie", async () => {
    const capa = await abrirDerivar("declared_in_form")
    expect(within(capa).getByRole("combobox", { name: "Responsable de la CAPA" })).toHaveTextContent("Selecciona responsable")
    expect(within(capa).queryByText(/quien ejecutó la inspección/)).toBeNull()
    expect(within(capa).getByText("Falta: elegir un responsable.")).toBeInTheDocument()
  })
})
