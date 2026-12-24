// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ProgramLifecycleControls } from "./program-lifecycle-controls"

const actions = vi.hoisted(() => ({
  submit: vi.fn(async () => ({ ok: true })),
  decide: vi.fn(async () => ({ ok: true })),
  activate: vi.fn(async () => ({ ok: true })),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../actions", () => ({
  submitPdtpProgramForReviewAction: actions.submit,
  decidePdtpApprovalStepAction: actions.decide,
  approvePdtpProgramJdprAction: vi.fn(),
  signPdtpProgramLegalAction: vi.fn(),
  activatePdtpProgramAction: actions.activate,
  rejectPdtpProgramAsJdprAction: vi.fn(),
  rejectPdtpProgramAsLegalAction: vi.fn(),
  reopenRejectedPdtpProgramAction: vi.fn(),
  archivePdtpProgramAction: vi.fn(),
  closePdtpProgramYearAction: vi.fn(),
}))

const baseProgram = {
  id: "program-1",
  status: "draft",
  contentVersion: 1,
  contentDigest: null,
  elaboratedByName: "Ana Prevención",
  elaboratedByTitle: "Prevencionista",
  reviewStartedAt: null,
  approvedByJdprAt: null,
  approvedByLegalAt: null,
  activatedAt: null,
  rejectionReason: null,
  archiveReason: null,
}

const permissions = {
  canSubmitReview: true,
  canApprove: true,
  canSignLegal: true,
  canActivate: true,
  canManageLifecycle: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
})

const MINIMUM_ROWS = [
  { key: "alcohol_drogas", label: "Prevención del consumo de alcohol y drogas", basis: "Art. 8 inc. 2 del DS 44", status: "included", foundNumbers: [87], expectedNumbers: [87], verifyNote: null },
  { key: "epp_art13", label: "Capacitación en elementos de protección personal (1 hora, con refuerzo anual)", basis: "Art. 13 del DS 44", status: "missing", foundNumbers: [], expectedNumbers: [63], verifyNote: null },
  { key: "curso_art16", label: "Curso de capacitación en prevención (8 horas, al menos cada 2 años)", basis: "Art. 16 del DS 44", status: "included", foundNumbers: [15], expectedNumbers: [], verifyNote: "Verificar: confirmar que la actividad define la periodicidad." },
] as const
const MINIMUM_CONTENT = {
  rows: [...MINIMUM_ROWS],
  activities: [
    { id: "act-epp", n: 164, title: "Uso y cuidado de los elementos de protección" },
    { id: "act-charla", n: 12, title: "Charla de seguridad" },
  ],
}

const inReview = {
  ...baseProgram,
  status: "in_review",
  contentDigest: "a".repeat(64),
  reviewStartedAt: "2026-07-21T12:00:00.000Z",
  approvedByJdprAt: "2026-07-21T13:00:00.000Z",
}

describe("ProgramLifecycleControls", () => {
  it("offers review submission, not an approval, while content is draft", () => {
    render(<ProgramLifecycleControls program={baseProgram} permissions={permissions} />)
    expect(screen.getByText("Borrador")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Aprobar:/ })).not.toBeInTheDocument()
  })

  it("explains what blocks the submission instead of letting the action fail", () => {
    render(<ProgramLifecycleControls
      program={baseProgram}
      permissions={permissions}
      submitBlockers={["22 actividades aún requieren confirmar cuándo se realizan."]}
    />)
    expect(screen.getByText(/22 actividades aún requieren confirmar/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled()
  })

  it("sin faenas ofrece ir a elegirlas", () => {
    render(<ProgramLifecycleControls
      program={baseProgram}
      permissions={permissions}
      submitBlockers={["Falta decir en qué faenas se aplica el programa."]}
      chooseWorksitesHref="/prevencion/pdtp/program-1/editar?seccion=faenas"
    />)
    expect(screen.getByRole("link", { name: "Elegir las faenas" })).toHaveAttribute("href", "/prevencion/pdtp/program-1/editar?seccion=faenas")
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled()
  })

  it("a quien no puede aprobar el paso no le ofrece el botón y le dice por qué", () => {
    render(<ProgramLifecycleControls
      program={{ ...inReview, approvedByJdprAt: null }}
      permissions={{ ...permissions, canApprove: false }}
      approvalSteps={[{ id: "s1", code: "jdpr", label: "Revisión técnica", isRequired: true, canDecide: false, decision: null }]}
      approverNote="Tú elaboraste este programa, así que este paso lo aprueba otra persona."
    />)
    expect(screen.getByText(/Tú elaboraste este programa/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Aprobar:/ })).not.toBeInTheDocument()
  })

  // M-14 (auditoría 2026-09-28): una periódica sin planificar se avisa sin bloquear.
  it("avisa de actividades periódicas sin planificar sin bloquear el envío", () => {
    render(<ProgramLifecycleControls
      program={baseProgram}
      permissions={permissions}
      submitWarnings={["1 actividad periódica no tiene ninguna semana planificada (N°12)."]}
    />)
    expect(screen.getByText(/no tiene ninguna semana planificada/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeEnabled()
  })

  it("shows the signed content version and only the next valid technical decision", () => {
    render(<ProgramLifecycleControls program={{
      ...baseProgram,
      status: "in_review",
      contentVersion: 3,
      contentDigest: "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
      reviewStartedAt: "2026-07-21T12:00:00.000Z",
    }} permissions={permissions} />)

    expect(screen.getByText("En revisión")).toBeInTheDocument()
    // La huella va plegada: es para una auditoría, no para el trabajo diario.
    expect(screen.getByText("Ver huella de lo firmado").closest("details")).not.toHaveAttribute("open")
    expect(screen.getByText(/Contenido v3 · SHA-256 abcdef123456/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Aprobar: Revisión JDPR" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Aprobar: Decisión Legal" })).not.toBeInTheDocument()
    expect(screen.getByText("Registrada")).toBeInTheDocument()
  })

  /*
   * La expansión de la sigla ya no vive en un atributo `title`.
   *
   * `title` sólo aparece al pasar el ratón: en un teléfono no existe y con
   * teclado tampoco, así que la sigla se quedaba sin expandir justo para quien
   * más lo necesita — y MICRO-001 pide expandirlas, no esconderlas detrás de un
   * gesto de escritorio. Ahora es un `Tooltip`, que responde a foco.
   *
   * Lo que se comprueba es eso: que el rótulo es **alcanzable**. El contenido
   * del tooltip lo monta Radix en un portal al abrirse, y forzar esa apertura
   * en jsdom probaría la biblioteca, no la aplicación.
   */
  it("expands the JDPR abbreviation through a focusable tooltip, not a hover-only title", () => {
    render(<ProgramLifecycleControls program={{
      ...baseProgram,
      status: "in_review",
      contentDigest: "a".repeat(64),
      reviewStartedAt: "2026-07-21T12:00:00.000Z",
    }} permissions={permissions} />)

    const stepLabel = screen.getByText("Revisión JDPR", { selector: "p" })
    expect(stepLabel).not.toHaveAttribute("title")
    expect(stepLabel).toHaveAttribute("tabindex", "0")
    // Radix marca su disparador; sin él no habría tooltip que abrir.
    expect(stepLabel).toHaveAttribute("data-state")
  })

  it("advances to Legal only after JDPR approved", () => {
    render(<ProgramLifecycleControls program={{
      ...baseProgram,
      status: "in_review",
      contentDigest: "a".repeat(64),
      reviewStartedAt: "2026-07-21T12:00:00.000Z",
      approvedByJdprAt: "2026-07-21T13:00:00.000Z",
    }} permissions={permissions} />)

    expect(screen.getByRole("button", { name: "Aprobar: Decisión Legal" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Aprobar: Revisión JDPR" })).not.toBeInTheDocument()
  })

  it("makes acceptance the explicit start of program validity", () => {
    render(<ProgramLifecycleControls program={{
      ...baseProgram,
      status: "in_review",
      contentDigest: "a".repeat(64),
      reviewStartedAt: "2026-07-21T12:00:00.000Z",
      approvedByJdprAt: "2026-07-21T13:00:00.000Z",
      approvedByLegalAt: "2026-07-21T14:00:00.000Z",
    }} permissions={permissions} />)

    expect(screen.getByText(/La vigencia comenzará en ese momento/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Aceptar y activar versión" })).toBeInTheDocument()
  })

  it("renders the next configured step instead of assuming fixed cargos", () => {
    render(<ProgramLifecycleControls
      program={{
        ...baseProgram,
        status: "in_review",
        contentDigest: "c".repeat(64),
        reviewStartedAt: "2026-07-21T12:00:00.000Z",
      }}
      permissions={permissions}
      approvalSteps={[
        { id: "s1", code: "tecnica", label: "Revisión técnica", isRequired: true, canDecide: false, decision: { decision: "approved", decidedAt: "2026-07-21T13:00:00.000Z" } },
        { id: "s2", code: "operacion", label: "Validación operacional", isRequired: true, canDecide: true, decision: null },
        { id: "s3", code: "final", label: "Aprobación final", isRequired: true, canDecide: false, decision: null },
      ]}
    />)

    expect(screen.getByText(/falta completar: Validación operacional/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Aprobar: Validación operacional" })).toBeInTheDocument()
    expect(screen.getByText("Aprobación final")).toBeInTheDocument()
  })

  /*
   * PREV-I14: las etapas eran una grilla de `div` sin semántica. Un lector de
   * pantalla no anunciaba que es una secuencia ni cuántos pasos tiene, y a 390 px
   * la grilla de una columna dependía de que ningún valor largo la desbordara.
   * Ahora son una lista ordenada que envuelve (flex-wrap): el orden es parte del
   * significado (elaboración → congelamiento → decisiones), y jsdom no mide
   * layout, así que el contrato de envoltura se fija por clase y se verifica en
   * el navegador a 390 px.
   */
  it("expone las etapas como una lista ordenada que envuelve, con rótulo y estado por etapa", () => {
    render(<ProgramLifecycleControls
      program={{ ...baseProgram, status: "in_review", contentDigest: "e".repeat(64), reviewStartedAt: "2026-07-21T12:00:00.000Z" }}
      permissions={permissions}
      approvalSteps={[
        { id: "s1", code: "tecnica", label: "Revisión técnica", isRequired: true, canDecide: false, decision: { decision: "approved", decidedAt: "2026-07-21T13:00:00.000Z" } },
        { id: "s2", code: "operacion", label: "Validación operacional", isRequired: true, canDecide: true, decision: null },
        { id: "s3", code: "final", label: "Aprobación final", isRequired: false, canDecide: false, decision: null },
      ]}
    />)

    const list = screen.getByRole("list", { name: "Etapas del programa" })
    expect(list.tagName).toBe("OL")
    // En móvil una fila por etapa (grid de una columna); desde sm, en línea que envuelve.
    expect(list).toHaveClass("grid", "sm:flex", "sm:flex-wrap")
    expect(list.className).not.toMatch(/grid-cols/)

    const items = within(list).getAllByRole("listitem")
    expect(items.map((item) => item.textContent)).toEqual([
      "ElaboraciónAna Prevención",
      "Versión congeladaRegistrada",
      "Revisión técnicaAprobada",
      "Validación operacionalPendiente",
      "Aprobación finalOpcional · pendiente",
    ])
    // El rótulo de cada etapa sigue siendo alcanzable con teclado (tooltip de siglas).
    expect(within(items[0]!).getByText("Elaboración")).toHaveAttribute("tabindex", "0")
  })

  it("explains a rejection and offers audited reopen or archive actions", () => {
    render(<ProgramLifecycleControls program={{
      ...baseProgram,
      status: "rejected",
      contentDigest: "b".repeat(64),
      reviewStartedAt: "2026-07-21T12:00:00.000Z",
      rejectionReason: "Falta justificar la programación crítica.",
    }} permissions={permissions} />)

    expect(screen.getByText("Rechazado")).toBeInTheDocument()
    expect(screen.getByText(/Falta justificar la programación crítica/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reabrir versión" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Archivar versión" })).toBeInTheDocument()
  })

  describe("cierre anual (PREV-C03.6)", () => {
    const activeProgram = { ...baseProgram, status: "active", year: 2025, yearClosedAt: null, contentDigest: "d".repeat(64), reviewStartedAt: "2025-01-02T12:00:00.000Z" }

    it("ofrece cerrar el año terminado cuando todos los meses están cerrados", () => {
      render(<ProgramLifecycleControls
        program={activeProgram}
        permissions={permissions}
        yearClose={{ year: 2025, canClose: true, blockers: [] }}
      />)
      expect(screen.getByRole("button", { name: "Cerrar el año 2025" })).toBeEnabled()
    })

    it("explica qué falta en vez de dejar fallar el cierre", () => {
      render(<ProgramLifecycleControls
        program={activeProgram}
        permissions={permissions}
        yearClose={{ year: 2025, canClose: false, blockers: ["Faltan cierres mensuales del año 2025. Faena Norte: diciembre."] }}
      />)
      expect(screen.getByText(/Faena Norte: diciembre/)).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Cerrar el año 2025" })).toBeDisabled()
    })

    it("enlaza cada faena dada de baja con meses pendientes, para poder cerrarlos", () => {
      render(<ProgramLifecycleControls
        program={activeProgram}
        permissions={permissions}
        yearClose={{
          year: 2025, canClose: false,
          blockers: ["Faltan cierres mensuales del año 2025. Faena Sur: mayo, junio."],
          deactivatedWorksites: [{ name: "Faena Sur", href: "/prevencion/pdtp/prog-1?faena=ws-sur" }],
        }}
      />)
      expect(screen.getByRole("link", { name: "Cerrar los meses de Faena Sur (dada de baja)" }))
        .toHaveAttribute("href", "/prevencion/pdtp/prog-1?faena=ws-sur")
    })

    it("sin permiso de ciclo de vida no se ofrece", () => {
      render(<ProgramLifecycleControls
        program={activeProgram}
        permissions={{ ...permissions, canManageLifecycle: false }}
        yearClose={{ year: 2025, canClose: true, blockers: [] }}
      />)
      expect(screen.queryByRole("button", { name: /Cerrar el año/ })).not.toBeInTheDocument()
    })

    it("un año cerrado se nombra como tal y no se puede archivar", () => {
      render(<ProgramLifecycleControls
        program={{ ...activeProgram, status: "closed", yearClosedAt: "2026-01-20T12:00:00.000Z" }}
        permissions={permissions}
      />)
      expect(screen.getByText(/año 2025 está cerrado formalmente/)).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Archivar versión" })).not.toBeInTheDocument()
    })
  })
  describe("firma del representante legal (PRG-02)", () => {
    it("el paso legal pide la casilla con la razón social y manda la declaración exacta", async () => {
      render(<ProgramLifecycleControls
        program={inReview}
        permissions={permissions}
        companyName="Servicios Industriales Chome"
      />)

      fireEvent.click(screen.getByRole("button", { name: "Aprobar: Decisión Legal" }))
      const statement = "Firmo como representante legal de Servicios Industriales Chome según poder vigente"
      const checkbox = await screen.findByRole("checkbox", { name: statement })
      const confirm = screen.getByRole("button", { name: "Firmar y aprobar" })
      expect(confirm).toBeDisabled()
      expect(actions.decide).not.toHaveBeenCalled()

      fireEvent.click(checkbox)
      expect(confirm).toBeEnabled()
      fireEvent.click(confirm)

      await waitFor(() => expect(actions.decide).toHaveBeenCalledWith({
        programId: "program-1",
        stepId: "program-1-approval-legal",
        decision: "approved",
        actingAs: "representante_legal",
        actingAsStatement: statement,
      }))
    })

    it("sin razón social usa «la empresa»", async () => {
      render(<ProgramLifecycleControls program={inReview} permissions={permissions} />)
      fireEvent.click(screen.getByRole("button", { name: "Aprobar: Decisión Legal" }))
      expect(await screen.findByRole("checkbox", { name: "Firmo como representante legal de la empresa según poder vigente" })).toBeInTheDocument()
    })

    it("el paso técnico se aprueba sin casilla", () => {
      render(<ProgramLifecycleControls
        program={{ ...inReview, approvedByJdprAt: null }}
        permissions={permissions}
      />)
      fireEvent.click(screen.getByRole("button", { name: "Aprobar: Revisión JDPR" }))
      expect(actions.decide).toHaveBeenCalledWith(expect.not.objectContaining({ actingAs: expect.anything() }))
    })
  })

  describe("compuerta de la MIPER al activar (PRG-01)", () => {
    const signed = { ...inReview, approvedByLegalAt: "2026-07-21T14:00:00.000Z" }

    it("lista lo pendiente antes de pulsar y deshabilita la activación", () => {
      render(<ProgramLifecycleControls
        program={signed}
        permissions={permissions}
        activateBlockers={["1 de 3 riesgos Importantes e Intolerables de la MIPER vigente no tienen una medida vinculada a una actividad del programa: «Atrapamiento» (Faena Uno)."]}
      />)
      expect(screen.getByText(/«Atrapamiento» \(Faena Uno\)/)).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Aceptar y activar versión" })).toBeDisabled()
    })

    it("sin pendientes deja activar", () => {
      render(<ProgramLifecycleControls program={signed} permissions={permissions} />)
      expect(screen.getByRole("button", { name: "Aceptar y activar versión" })).toBeEnabled()
    })
  })

  describe("contenido mínimo del programa (PRG-03)", () => {
    it("muestra una fila por elemento con Incluido o Falta y no bloquea el envío", () => {
      render(<ProgramLifecycleControls program={baseProgram} permissions={permissions} minimumContent={MINIMUM_CONTENT} />)
      const region = screen.getByRole("region", { name: "Contenido mínimo del programa" })
      const items = within(region).getAllByRole("listitem")
      expect(items).toHaveLength(3)
      expect(within(items[0]!).getByText("Incluido")).toBeInTheDocument()
      expect(within(items[1]!).getByText("Falta")).toBeInTheDocument()
      expect(within(items[2]!).getByText(/^Verificar:/)).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeEnabled()
    })

    it("«No aplica» pide un motivo y lo manda al enviar a revisión", async () => {
      render(<ProgramLifecycleControls program={baseProgram} permissions={permissions} minimumContent={MINIMUM_CONTENT} />)
      fireEvent.click(screen.getByRole("button", { name: "No aplica" }))
      const reason = "La faena no entrega EPP propios: lo hace el mandante."
      fireEvent.change(screen.getByLabelText(/Motivo por el que no aplica/), { target: { value: reason } })

      fireEvent.click(screen.getByRole("button", { name: "Enviar a revisión" }))
      const buttons = await screen.findAllByRole("button", { name: "Enviar a revisión" })
      fireEvent.click(buttons.at(-1)!)

      await waitFor(() => expect(actions.submit).toHaveBeenCalledWith("program-1", { epp_art13: reason }, {}))
    })

    describe("F126: una actividad propia del programa que el número no reconoce", () => {
      const row = () => within(screen.getByRole("region", { name: "Contenido mínimo del programa" })).getAllByRole("listitem")[1]!
      const renderDraft = (minimumContent: typeof MINIMUM_CONTENT = MINIMUM_CONTENT) =>
        render(<ProgramLifecycleControls program={baseProgram} permissions={permissions} minimumContent={minimumContent} />)
      const chooseEpp = () => {
        fireEvent.click(within(row()).getByRole("button", { name: "Ya está en el programa" }))
        fireEvent.focus(within(row()).getByLabelText("¿Qué actividad lo cubre?"))
        fireEvent.mouseDown(within(row()).getByRole("option", { name: /N°164/ }))
      }

      it("dice qué actividad buscó y deja indicar otra, sin preseleccionar ninguna", () => {
        renderDraft()
        expect(within(row()).getByText(/No está en el programa la actividad N°63 del programa base/)).toBeInTheDocument()
        fireEvent.click(within(row()).getByRole("button", { name: "Ya está en el programa" }))
        expect(within(row()).getByLabelText("¿Qué actividad lo cubre?")).toHaveValue("")
        expect(within(row()).getByText("Falta")).toBeInTheDocument()
      })

      it("al indicarla queda incluida, se cuenta y viaja al enviar a revisión", async () => {
        renderDraft()
        expect(screen.getByText("1 falta; no impide el envío")).toBeInTheDocument()
        chooseEpp()
        expect(within(row()).getByText("Incluido")).toBeInTheDocument()
        expect(within(row()).getByText(/Lo cubre la N°164 «Uso y cuidado de los elementos de protección»/)).toBeInTheDocument()
        expect(within(row()).getByRole("button", { name: /^Quitar la actividad/ })).toHaveFocus()
        expect(screen.getByText("Nada pendiente")).toBeInTheDocument()

        fireEvent.click(screen.getByRole("button", { name: "Enviar a revisión" }))
        fireEvent.click((await screen.findAllByRole("button", { name: "Enviar a revisión" })).at(-1)!)
        await waitFor(() => expect(actions.submit).toHaveBeenCalledWith("program-1", {}, { epp_art13: "act-epp" }))
      })

      it("sigue indicada al volver de editar el programa, y vuelve a faltar si la actividad ya no está", () => {
        const first = renderDraft()
        chooseEpp()
        first.unmount()

        const second = renderDraft()
        expect(within(row()).getByText("Incluido")).toBeInTheDocument()
        second.unmount()

        renderDraft({ ...MINIMUM_CONTENT, activities: MINIMUM_CONTENT.activities.slice(1) })
        expect(within(row()).getByText("Falta")).toBeInTheDocument()
      })

      it("«Quitar» la devuelve a «Falta»", () => {
        renderDraft()
        chooseEpp()
        fireEvent.click(within(row()).getByRole("button", { name: /^Quitar la actividad/ }))
        expect(within(row()).getByText("Falta")).toBeInTheDocument()
        expect(within(row()).getByRole("button", { name: "No aplica" })).toBeInTheDocument()
      })
    })
  })
})
