// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { EquipmentFaultGroup, EquipmentTelematics } from "@/lib/services/mantencion/equipment-telematics"
import { EquipmentTelematicsCard } from "./equipment-telematics-card"

afterEach(cleanup)

const group = (overrides: Partial<EquipmentFaultGroup> = {}): EquipmentFaultGroup => ({
  // La llave cruda del servicio (mid|cid|eid|fmi|spn|descripción): por defecto una por código y descripción, como en la lectura.
  key: `${overrides.code ?? "MID 263 · EID 1045"}|${overrides.description ?? "Low Intake Manifold Pressure"}`,
  code: "MID 263 · EID 1045",
  description: "Low Intake Manifold Pressure",
  severity: "Media",
  type: "Evento",
  rows: 3,
  rows7d: 1,
  lastAt: "2026-12-01T15:30:00.000Z",
  ...overrides,
})

const telematics = (overrides: Partial<EquipmentTelematics> = {}): EquipmentTelematics => ({
  serialNumber: "W8K01206",
  subscription: "Performance",
  notReporting: false,
  snapshotStaleSince: null,
  lastSignalAt: "2026-12-02T12:00:00.000Z",
  hourMeter: 1_234.5,
  hourMeterAt: "2026-12-02T12:00:00.000Z",
  fuelLevelPct: 62,
  fuelLevelAt: "2026-12-02T12:00:00.000Z",
  address: "Ruta 5 Sur km 500, Los Ángeles",
  locationAt: "2026-12-02T12:00:00.000Z",
  lifetimeFuelLiters: 41_000,
  faults: [],
  highCount7d: 0,
  repeating: [],
  ...overrides,
})

const items = () => within(screen.getByRole("list", { name: "Fallas de los últimos 90 días" })).getAllByRole("listitem")
/** La fila `n` de la lista de fallas (falla con un mensaje claro si no existe, en vez de un `undefined`). */
const rowAt = (n: number): HTMLElement => {
  const row = items()[n]
  if (!row) throw new Error(`La lista de fallas no tiene la fila ${n}`)
  return row
}

describe("tarjeta «Telemetría Cat» de la ficha del equipo", () => {
  it("lleva el título y la suscripción", () => {
    render(<EquipmentTelematicsCard data={telematics()} />)
    expect(screen.getByRole("heading", { name: "Telemetría Cat" })).toBeDefined()
    expect(screen.getByText("Suscripción Performance")).toBeDefined()
  })

  it("muestra el aviso de sin reportar con la fecha de la última señal", () => {
    render(<EquipmentTelematicsCard data={telematics({ notReporting: true, lastSignalAt: "2026-08-27T15:00:00.000Z" })} />)
    expect(screen.getByRole("status").textContent).toContain("Sin reportar desde 27-08-2026")
  })

  it("sin reportar y sin ninguna señal registrada no inventa una fecha", () => {
    render(<EquipmentTelematicsCard data={telematics({ notReporting: true, lastSignalAt: null })} />)
    const notice = screen.getByRole("status").textContent ?? ""
    expect(notice).toContain("Sin reportar")
    expect(notice).not.toContain("desde")
  })

  it("con la foto sin actualizar dice desde cuándo, en un aviso neutro, y no afirma «sin reportar»", () => {
    render(<EquipmentTelematicsCard data={telematics({ snapshotStaleSince: "2026-12-03T10:15:00.000Z" })} />)
    const notice = screen.getByRole("status")
    expect(notice.textContent).toBe("Datos de VisionLink sin actualizar desde 03-12-2026 07:15")
    expect(notice.textContent).not.toContain("Sin reportar")
    // Neutro: el tono informativo, no el de advertencia que usa «sin reportar».
    expect(notice.className).toContain("info")
    expect(notice.className).not.toContain("warning")
  })

  it("el aviso de foto vieja reemplaza al de sin reportar si ambos llegaran", () => {
    render(<EquipmentTelematicsCard data={telematics({ notReporting: true, snapshotStaleSince: "2026-12-03T10:15:00.000Z" })} />)
    const notices = screen.getAllByRole("status")
    expect(notices).toHaveLength(1)
    expect(notices[0]!.textContent).toContain("Datos de VisionLink sin actualizar desde")
  })

  it("un equipo que reporta no lleva el aviso", () => {
    render(<EquipmentTelematicsCard data={telematics()} />)
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("dibuja la tira con horómetro, estanque, combustible acumulado y última ubicación, cada uno con su fecha", () => {
    render(<EquipmentTelematicsCard data={telematics()} />)
    expect(screen.getByText("1.234,5 h")).toBeDefined()
    expect(screen.getByText("62 %")).toBeDefined()
    expect(screen.getByText("41.000 L")).toBeDefined()
    expect(screen.getByText("Ruta 5 Sur km 500, Los Ángeles")).toBeDefined()
    expect(screen.getAllByText("02-12-2026").length).toBeGreaterThanOrEqual(3)
  })

  it("el dato ausente se lee «Sin dato», no 0", () => {
    const { container } = render(
      <EquipmentTelematicsCard data={telematics({
        hourMeter: null, hourMeterAt: null, fuelLevelPct: null, fuelLevelAt: null, address: null, locationAt: null, lifetimeFuelLiters: null,
      })} />,
    )
    expect(screen.getAllByText("Sin dato")).toHaveLength(4)
    expect(container.textContent).not.toMatch(/\b0 (%|h|L)/)
  })

  it("un estanque en 0 % con fecha es un dato real y se dice", () => {
    render(<EquipmentTelematicsCard data={telematics({ fuelLevelPct: 0 })} />)
    expect(screen.getByText("0 %")).toBeDefined()
  })

  it("marca «Se repite» sólo en el grupo repetido", () => {
    const repeated = group({ code: "MID 36 · CID 164 · FMI 11", description: "Injector Actuation Pressure", severity: "Alta", rows: 431, rows7d: 60 })
    render(<EquipmentTelematicsCard data={telematics({ faults: [repeated, group()], repeating: [repeated] })} />)
    expect(within(rowAt(0)).getByText("Se repite")).toBeDefined()
    expect(within(rowAt(1)).queryByText("Se repite")).toBeNull()
    expect(screen.getAllByText("Se repite")).toHaveLength(1)
  })

  it("el grupo repetido va primero y no se duplica con el de la lista de 90 días", () => {
    const quiet = group({ code: "MID 1 · EID 1", description: "Coolant Temperature", lastAt: "2026-12-02T10:00:00.000Z" })
    const repeated = group({ description: "Low Intake Manifold Pressure", rows: 431, rows7d: 60, lastAt: "2026-11-20T10:00:00.000Z" })
    // `faults` va por actividad reciente: el repetido queda segundo. `repeating` llega aparte (copia, no la misma referencia).
    render(<EquipmentTelematicsCard data={telematics({ faults: [quiet, repeated], repeating: [{ ...repeated }] })} />)
    expect(items()).toHaveLength(2)
    expect(rowAt(0).textContent).toContain("MID 263 · EID 1045")
    expect(rowAt(1).textContent).toContain("MID 1 · EID 1")
    expect(screen.getAllByText("MID 263 · EID 1045")).toHaveLength(1)
  })

  it("un grupo que se repite pero quedó fuera de los 15 de la lista igual aparece", () => {
    const repeated = group({ code: "MID 9 · EID 9", description: "Old Repeating Fault", rows: 80, rows7d: 25 })
    render(<EquipmentTelematicsCard data={telematics({ faults: [group()], repeating: [repeated] })} />)
    expect(items()).toHaveLength(2)
    expect(rowAt(0).textContent).toContain("MID 9 · EID 9")
    expect(within(rowAt(0)).getByText("Se repite")).toBeDefined()
  })

  it("deduplica por la llave del servicio, no por código y descripción: dos grupos con el mismo texto y otra llave son dos filas", () => {
    // Un evento con FMI ausente y otro con FMI 0 se escriben igual («MID 263 · EID 1045») pero son grupos distintos.
    const withoutFmi = group({ key: "263||1045|||Low Intake Manifold Pressure", rows7d: 30 })
    const withFmiZero = group({ key: "263||1045|0||Low Intake Manifold Pressure", rows7d: 2 })
    render(<EquipmentTelematicsCard data={telematics({ faults: [withoutFmi, withFmiZero], repeating: [{ ...withoutFmi }] })} />)
    expect(items()).toHaveLength(2)
    expect(within(rowAt(0)).getByText("Se repite")).toBeDefined()
    expect(within(rowAt(1)).queryByText("Se repite")).toBeNull()
  })

  it("la misma llave con distinto texto es el mismo grupo", () => {
    const repeated = group({ key: "263||1045|||Low Intake Manifold Pressure", rows7d: 30 })
    render(<EquipmentTelematicsCard data={telematics({ faults: [{ ...repeated }], repeating: [{ ...repeated, severity: "Alta" }] })} />)
    expect(items()).toHaveLength(1)
  })

  it("dos fallas con el mismo código pero distinta descripción son grupos distintos", () => {
    const a = group({ description: "Fault A", rows7d: 30 })
    const b = group({ description: "Fault B", rows7d: 2 })
    render(<EquipmentTelematicsCard data={telematics({ faults: [a, b], repeating: [a] })} />)
    expect(items()).toHaveLength(2)
  })

  it("cada grupo dice gravedad, código, registros y la última ocurrencia con hora", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group({ severity: "Alta", rows: 3, lastAt: "2026-12-01T15:30:00.000Z" })] })} />)
    const row = rowAt(0)
    expect(within(row).getByText("Alta")).toBeDefined()
    expect(within(row).getByText("MID 263 · EID 1045")).toBeDefined()
    expect(row.textContent).toContain("3 registros")
    expect(row.textContent).toContain("última 01-12-2026 12:30")
  })

  it("la falla se lee en español y el texto original de Cat queda visible debajo, con el código (UIUX-230)", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group()] })} />)
    const row = rowAt(0)
    expect(within(row).getByText("Presión baja en el múltiple de admisión")).toBeDefined()
    // El original no se esconde en un `title`: con él se busca el repuesto.
    const original = within(row).getByText("Cat: Low Intake Manifold Pressure")
    expect(original.getAttribute("lang")).toBe("en")
    expect(within(row).getByText("MID 263 · EID 1045")).toBeDefined()
  })

  it("una descripción sin traducción va tal cual arriba, con el código debajo y sin repetirla", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group({ description: "Something Cat Added Later" })] })} />)
    const row = rowAt(0)
    expect(within(row).getAllByText("Something Cat Added Later")).toHaveLength(1)
    expect(within(row).getByText("MID 263 · EID 1045")).toBeDefined()
    expect(row.textContent).not.toContain("Cat: ")
  })

  it("un solo registro va en singular", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group({ rows: 1 })] })} />)
    expect(rowAt(0).textContent).toContain("1 registro ·")
  })

  it("una falla sin descripción muestra el código en su lugar, sin repetirlo", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group({ description: "", code: "SPN 3547 · FMI 3" })] })} />)
    expect(within(rowAt(0)).getAllByText("SPN 3547 · FMI 3")).toHaveLength(1)
  })

  it("una gravedad que Cat no clasifica se muestra con su texto original", () => {
    render(<EquipmentTelematicsCard data={telematics({ faults: [group({ severity: "Crítica" })] })} />)
    expect(within(rowAt(0)).getByText("Crítica")).toBeDefined()
  })

  it("avisa cuántas fallas altas hubo en los últimos 7 días, en singular y plural", () => {
    const { rerender } = render(<EquipmentTelematicsCard data={telematics({ faults: [group()], highCount7d: 1 })} />)
    expect(screen.getByText("1 alta en 7 días")).toBeDefined()
    rerender(<EquipmentTelematicsCard data={telematics({ faults: [group()], highCount7d: 4 })} />)
    expect(screen.getByText("4 altas en 7 días")).toBeDefined()
    rerender(<EquipmentTelematicsCard data={telematics({ faults: [group()], highCount7d: 0 })} />)
    expect(screen.queryByText(/en 7 días/)).toBeNull()
  })

  it("sin fallas muestra el texto vacío y ninguna lista", () => {
    render(<EquipmentTelematicsCard data={telematics()} />)
    expect(screen.getByText("Sin fallas en los últimos 90 días")).toBeDefined()
    expect(screen.queryByRole("list")).toBeNull()
  })
})
