// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { otDetail, otRow } from "./__tests__/ot-fixtures"
import {
  OtHeaderSection, OtItemsSection, OtProgressSection, OtRejectionNotice, OtRepairSection, OtTransferredNotice,
  OtVoidedNotice, nextStepText, requestShownAbove,
} from "./ot-sections"
import { OtTable } from "./ot-table"

// Sólo `OtListFilters` lee la URL: el resto de lo que se prueba aquí no usa el router.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/ot",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

beforeEach(() => navigation.replace.mockClear())

afterEach(cleanup)

describe("OT de un equipo trasladado", () => {
  it("sin traslado la ficha no dice nada", () => {
    const { container } = render(<OtTransferredNotice detail={otDetail()} />)
    expect(container.textContent).toBe("")
  })

  it("con el equipo en otra faena, una línea: quién da la recepción y la conformidad y adónde van las horas", () => {
    render(<OtTransferredNotice detail={otDetail({ equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Mininco" })} />)
    expect(screen.getByRole("status").textContent).toContain(
      "El equipo está ahora en Mininco; la recepción y la conformidad las da esa faena. Las horas las paga Biodiversa.",
    )
  })

  it("la lista marca «Equipo ahora en X» sólo en la OT trasladada, en la tabla y en la tarjeta", () => {
    render(<OtTable rows={[otRow({ id: "ot-1" }), otRow({ id: "ot-2", folio: "OT-BIO-0002", equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Mininco" })]} />)
    expect(screen.getAllByText("Equipo ahora en Mininco")).toHaveLength(2)
  })
})

describe("clasificación Trinorma en el detalle", () => {
  it("sin tipo declarado ni casillas claras dice «Sin clasificar» (como el Panel y el Historial); los datos vacíos no se dibujan", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail()} />)
    expect(screen.getByText("Tipo de acción").nextElementSibling?.textContent).toBe("Sin clasificar")
    // Crítica 2026-12-01 (P2): un «—» no informa; sin horas ni especialidades ni faena de ejecución, no hay fila.
    expect(screen.queryByText("Horas hombre")).toBeNull()
    expect(screen.queryByText("Especialidades")).toBeNull()
    expect(screen.queryByText("Faena de ejecución")).toBeNull()
    expect(screen.queryByText("—")).toBeNull()
    rerender(<OtHeaderSection detail={otDetail({
      actionType: "preventiva", effectiveActionType: "preventiva", specialties: ["mecanica", "hidraulica"], laborHours: 6.5,
      executionWorksiteId: "ws-2", executionWorksiteName: "Santa Fe", status: "trabajo_terminado", daysStopped: 3,
    })} />)
    expect(screen.getByText("Tipo de acción").nextElementSibling?.textContent).toBe("Preventiva")
    expect(screen.getByText("Especialidades").nextElementSibling?.textContent).toBe("Mecánica, Hidráulica")
    expect(screen.getByText("Faena de ejecución").nextElementSibling?.textContent).toBe("Santa Fe")
    expect(screen.getByText("Horas hombre").nextElementSibling?.textContent).toContain("6,5")
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("3 días")
  })

  it("«Días en taller» de una OT en taller dice que sigue; una cerrada el mismo día dice «Mismo día», no «Desde hoy» (UI-OT-7, UI-FIC-4)", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail({ daysInWorkshop: 0 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("Desde hoy · sigue en taller")
    rerender(<OtHeaderSection detail={otDetail({ daysInWorkshop: 3 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("3 días · sigue en taller")
    rerender(<OtHeaderSection detail={otDetail({ status: "cerrada", daysInWorkshop: 0, daysStopped: 0 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("Mismo día")
    rerender(<OtHeaderSection detail={otDetail({ status: "trabajo_terminado", daysInWorkshop: 0, daysStopped: 1 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("1 día")
  })

  it("las horas hombre se leen con hasta dos decimales, como en la lista y el Historial (UI-TRV-1)", () => {
    render(<OtHeaderSection detail={otDetail({ laborHours: 1.25 })} />)
    expect(screen.getByText("Horas hombre").nextElementSibling?.textContent).toBe("1,25 h")
  })
})

describe("secciones del detalle, en el orden del talonario", () => {
  it("cabecera: la parte que falla y si el equipo puede seguir trabajando; sin datos no se dibujan", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail()} />)
    expect(screen.queryByText("Parte que falla")).toBeNull()
    expect(screen.queryByText("¿Puede seguir trabajando?")).toBeNull()
    rerender(<OtHeaderSection detail={otDetail({ repair: true, affectedSystems: ["motor", "frenos"], canKeepWorking: false })} />)
    expect(screen.getByText("Parte que falla").nextElementSibling?.textContent).toBe("Motor y Frenos")
    expect(screen.getByText("¿Puede seguir trabajando?").nextElementSibling?.textContent).toBe("No, queda detenido")
    // Una excavadora no tiene neumáticos.
    rerender(<OtHeaderSection detail={otDetail({ repair: true, affectedSystems: ["neumaticos"], equipmentTracked: true })} />)
    expect(screen.getByText("Parte que falla").nextElementSibling?.textContent).toBe("Orugas")
    rerender(<OtHeaderSection detail={otDetail({ repair: false, maintenance: true, affectedSystems: ["hidraulico"], canKeepWorking: null })} />)
    expect(screen.getByText("Parte del equipo").nextElementSibling?.textContent).toBe("Hidráulico")
    expect(screen.queryByText("¿Puede seguir trabajando?")).toBeNull()
  })

  it("la reparación marca «Equipo detenido» sólo cuando la falla no deja seguir trabajando", () => {
    const { rerender } = render(<OtRepairSection detail={otDetail({ canKeepWorking: false })} />)
    expect(screen.getByText("Equipo detenido")).toBeTruthy()
    // Terminado el trabajo, el equipo salió de taller: la falla ya no lo detiene.
    rerender(<OtRepairSection detail={otDetail({ canKeepWorking: false, status: "trabajo_terminado" })} />)
    expect(screen.queryByText("Equipo detenido")).toBeNull()
    rerender(<OtRepairSection detail={otDetail({ canKeepWorking: true })} />)
    expect(screen.queryByText("Equipo detenido")).toBeNull()
    rerender(<OtRepairSection detail={otDetail({ canKeepWorking: null })} />)
    expect(screen.queryByText("Equipo detenido")).toBeNull()
  })

  it("cabecera: qué pide en texto, fecha, solicitante y mecánico; folio, equipo y faena ya van en el título", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail({ repair: true, maintenance: false })} />)
    // Las casillas de papel parecían controles: ahora es un dato de texto (crítica 2026-12-01, P2).
    expect(screen.queryByRole("group", { name: "Tipo de trabajo" })).toBeNull()
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.getByText("Pide").nextElementSibling?.textContent).toBe("Reparación")
    rerender(<OtHeaderSection detail={otDetail({ repair: true, maintenance: true })} />)
    expect(screen.getByText("Pide").nextElementSibling?.textContent).toBe("Reparación y mantención")
    expect(screen.getByText("Fecha de la orden")).toBeTruthy()
    expect(screen.queryByText("Fecha OT")).toBeNull()
    expect(screen.getByText("30-10-2026")).toBeTruthy()
    // SIM-OT-2: «Creada por» sólo si no es quien la pidió.
    expect(screen.getAllByText("Ana Pérez", { selector: "dd" })).toHaveLength(1)
    expect(screen.queryByText("Creada por")).toBeNull()
    expect(screen.getByText(/Javier Roa · desde/)).toBeTruthy()
    // M6: lo que ya dice el título de la página no se repite en una tarjeta.
    expect(screen.queryByText("Nº (folio)")).toBeNull()
    expect(screen.queryByText("OT-BIO-0001")).toBeNull()
    expect(screen.queryByText("KA-135 · RBYD-98")).toBeNull()
    expect(screen.queryByText("Faena")).toBeNull()
    // SIM-OT-2: la faena que paga ya la dice el título; «Creada por» aparece cuando difiere del solicitante.
    expect(screen.queryByText("Faena que paga la orden")).toBeNull()
    rerender(<OtHeaderSection detail={otDetail({ requestedByName: "Luis Campos" })} />)
    expect(screen.getByText("Creada por").nextElementSibling?.textContent).toBe("Luis Campos")
  })

  it("el tipo de acción deducido de lo que se pide se lee sin jerga: «Correctiva», no «(según la casilla Reparación)»", () => {
    render(<OtHeaderSection detail={otDetail({ repair: true, maintenance: false, actionType: null, effectiveActionType: "correctiva" })} />)
    expect(screen.getByText("Tipo de acción").nextElementSibling?.textContent).toBe("Correctiva")
    expect(screen.queryByText(/según la casilla/)).toBeNull()
  })

  it("sin mecánico no hay fila «Mecánico»: «Avance» ya dice que falta asignarlo", () => {
    render(<OtHeaderSection detail={otDetail({ status: "solicitada", assignedToName: null, assignedAt: null })} />)
    expect(screen.queryByText("Mecánico")).toBeNull()
    expect(screen.queryByText("Sin asignar")).toBeNull()
  })

  it("en el teléfono «Datos de la orden» se pliega y abre plegada si lo pedido ya está arriba; sin nada arriba, abierta", () => {
    expect(requestShownAbove(otDetail())).toBe(true)
    expect(requestShownAbove(otDetail({ repairDescription: null, items: [], observations: null }))).toBe(false)
    expect(requestShownAbove(otDetail({ repair: false, maintenance: true, items: [], observations: null }))).toBe(false)
    render(<OtHeaderSection detail={otDetail()} />)
    const toggle = screen.getByRole("button", { name: "Ver datos de la orden" })
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    // Plegada sólo bajo md: en escritorio el CSS la muestra igual.
    const content = document.getElementById(toggle.getAttribute("aria-controls")!)!
    expect(content.className).toBe("hidden md:block")
    fireEvent.click(toggle)
    expect(screen.getByRole("button", { name: "Ocultar datos de la orden" }).getAttribute("aria-expanded")).toBe("true")
    expect(content.className).toBe("")
    cleanup()
    render(<OtHeaderSection detail={otDetail({ repairDescription: null, items: [], observations: null })} />)
    expect(screen.getByRole("button", { name: "Ocultar datos de la orden" }).getAttribute("aria-expanded")).toBe("true")
  })

  it("la descripción de la reparación sólo aparece si se marcó REPARACIÓN", () => {
    const { rerender } = render(<OtRepairSection detail={otDetail()} />)
    expect(screen.getByText(/Pierde aceite/)).toBeTruthy()
    rerender(<OtRepairSection detail={otDetail({ repair: false, maintenance: true })} />)
    expect(screen.queryByText(/Pierde aceite/)).toBeNull()
  })

  it("trabajos anexos y mantenciones: líneas numeradas con Sí / No / Pendiente, nota y origen en taller", () => {
    render(
      <>
        <OtItemsSection detail={otDetail()} kind="anexo" />
        <OtItemsSection detail={otDetail()} kind="mantencion" />
      </>,
    )
    const anexos = within(screen.getByRole("region", { name: "Trabajos anexos (reparación)" }))
    expect(anexos.getByText("Sí")).toBeTruthy()
    expect(anexos.getByText("Pendiente")).toBeTruthy()
    expect(anexos.getByText("Agregado en el taller")).toBeTruthy()
    const mantenciones = within(screen.getByRole("region", { name: "Mantenciones solicitadas o asignadas en taller" }))
    expect(mantenciones.getByText("No")).toBeTruthy()
    expect(mantenciones.getByText("Falta el filtro")).toBeTruthy()
  })

  it("«Avance»: el estado y lo que sigue arriba, y las cuatro etapas en línea con «Pendiente» donde aún no ocurren", () => {
    render(<OtProgressSection detail={otDetail({ entry: null, status: "asignada" })} />)
    expect(screen.getByRole("heading", { name: "Avance" })).toBeTruthy()
    expect(screen.getByText("Asignada")).toBeTruthy()
    expect(screen.getByText(/Falta que Javier Roa registre el ingreso del equipo al taller/)).toBeTruthy()
    const stages = within(screen.getByRole("list", { name: "Etapas de la orden" })).getAllByRole("listitem")
    expect(stages.map((stage) => stage.querySelector("p")!.textContent)).toEqual(["Ingreso a taller", "Salida de taller", "Recepción del equipo", "Conformidad en faena"])
    for (const stage of stages) expect(stage.textContent).toContain("Pendiente")
    // Ya no hay cuatro tarjetas con «Aún no…» por etapa.
    expect(screen.queryByText(/aún no ingresa al taller/)).toBeNull()
    expect(screen.queryByText("Aún no se registra la recepción.")).toBeNull()
    expect(screen.queryByText("Aún sin conformidad en faena.")).toBeNull()
  })

  it("cada etapa cumplida lleva fecha y hora, quién la registró y quién recibió (sin «Sr.»)", () => {
    const detail = otDetail({
      status: "cerrada",
      exit: { exitAt: "2026-11-03T14:30:00.000Z", finishedByName: "Javier Roa" },
      reception: { receivedAt: "2026-11-03T18:00:00.000Z", receiverName: "Marco Vera", recordedByName: "Alexis Soto", recordedAt: "2026-11-03T18:05:00.000Z" },
      faenaReception: { receivedAt: "2026-11-04T13:00:00.000Z", receiverName: "Ana Pérez", recordedByName: "Ana Pérez", closedAt: "2026-11-04T13:01:00.000Z" },
    })
    render(<OtProgressSection detail={detail} />)
    const stages = within(screen.getByRole("list", { name: "Etapas de la orden" })).getAllByRole("listitem")
    expect(stages).toHaveLength(4)
    for (const stage of stages) expect(stage.textContent).not.toContain("Pendiente")
    expect(stages[0]!.textContent).toContain("Externo · Taller Los Aromos")
    expect(stages[0]!.textContent).toContain("Encargado Luis Mena")
    expect(stages[0]!.textContent).toContain("Operador Pedro Díaz")
    expect(stages[0]!.textContent).toContain("Odómetro 120.500 km")
    expect(stages[1]!.textContent).toContain("Registrada por Javier Roa")
    expect(stages[2]!.textContent).toContain("Recibió Marco Vera")
    expect(stages[3]!.textContent).toContain("Recibió Ana Pérez")
    expect(screen.queryByText("Sr.")).toBeNull()
    expect(screen.getByText("La orden está cerrada.")).toBeTruthy()
  })

  it("el taller de la etapa de ingreso dice «Propio · <taller>», «Propio · sin taller asignado» o «Externo · <taller>» (2026-12-17)", () => {
    const stage = (entry: Partial<NonNullable<ReturnType<typeof otDetail>["entry"]>>) => {
      const { unmount } = render(<OtProgressSection detail={otDetail({ entry: { ...otDetail().entry!, ...entry } })} />)
      const text = within(screen.getByRole("list", { name: "Etapas de la orden" })).getAllByRole("listitem")[0]!.textContent ?? ""
      unmount()
      return text
    }
    expect(stage({ workshopKind: "interno", workshopId: "own-cho", workshopName: "Taller Cholguán" })).toContain("Propio · Taller Cholguán")
    // Propio sin taller del catálogo: se guarda el texto de relleno «Taller interno», que no se muestra como si fuera un taller.
    const unassigned = stage({ workshopKind: "interno", workshopId: null, workshopName: "Taller interno" })
    expect(unassigned).toContain("Propio · sin taller asignado")
    expect(unassigned).not.toContain("Taller interno")
    expect(stage({ workshopKind: "externo", workshopId: "w-2", workshopName: "Salfa" })).toContain("Externo · Salfa")
    expect(stage({ workshopKind: "externo", workshopId: "w-2", workshopName: "Salfa" })).not.toContain("(externo)")
  })

  it("el siguiente paso sigue la cadena de estados y la entrega estimada sólo aparece mientras el equipo está en taller", () => {
    const base = { assignedToName: "Javier Roa", needsLinkedRecord: false }
    expect(nextStepText({ ...base, status: "solicitada" })).toBe("Falta asignar un mecánico.")
    expect(nextStepText({ ...base, status: "en_ejecucion", needsLinkedRecord: true })).toBe("Falta registrar el trabajo y la salida de taller.")
    expect(nextStepText({ ...base, status: "trabajo_terminado" })).toContain("recibir el equipo")
    expect(nextStepText({ ...base, status: "recepcionada" })).toContain("conformidad en faena")
    const { rerender } = render(<OtProgressSection detail={otDetail()} />)
    expect(screen.getByText(/Entrega estimada:/)).toBeTruthy()
    rerender(<OtProgressSection detail={otDetail({ status: "cerrada" })} />)
    expect(screen.queryByText(/Entrega estimada:/)).toBeNull()
  })

  it("una OT anulada se marca con su motivo; una devuelta muestra el último motivo de rechazo", () => {
    const { rerender } = render(<OtVoidedNotice detail={otDetail({ status: "anulada", voided: { at: "2026-11-02T10:00:00.000Z", byName: "Alexis Soto", reason: "Equipo equivocado" } })} />)
    expect(screen.getByText("Esta orden está anulada")).toBeTruthy()
    expect(screen.getByText("Motivo: Equipo equivocado")).toBeTruthy()
    rerender(<OtRejectionNotice detail={otDetail({ rejectionCount: 1 })} />)
    expect(screen.getByText("Esta orden fue devuelta una vez")).toBeTruthy()
    expect(screen.getByText("Motivo: Sigue la fuga de aceite")).toBeTruthy()
    rerender(<OtRejectionNotice detail={otDetail({ rejectionCount: 1, status: "cerrada" })} />)
    expect(screen.queryByText(/devuelta/)).toBeNull()
  })
})
