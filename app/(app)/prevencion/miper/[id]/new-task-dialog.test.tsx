// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams("") }))
const saveMiperEntryAction = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({ saveMiperEntryAction }))

import { NewTaskDialog } from "./new-task-dialog"

const rows = [{ id: "a", rowNumber: 5, activity: "Transporte" }, { id: "b", rowNumber: 9, activity: "transporte " }, { id: "c", rowNumber: 12, activity: "Oficina" }] as MiperEntrySnapshot[]
const dictionaries = { activities: ["Transporte"], tasks: [], positions: [], locations: [], hazards: [], risks: [], damages: [], measures: [] }
const type = (label: string, value: string) => {
  const input = screen.getByRole("combobox", { name: label })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

describe("NewTaskDialog", () => {
  it("exige actividad, tarea y puesto, crea el primer riesgo tras la actividad existente y abre su editor", async () => {
    saveMiperEntryAction.mockResolvedValueOnce({ ok: true, data: { id: "nuevo", version: 1 } })
    render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} />)
    const create = screen.getByRole("button", { name: "Crear tarea" }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    type("Actividad", "TRANSPORTE")
    type("Tarea", "Lavado de camión")
    type("Puesto de trabajo", "Conductor")
    fireEvent.click(create)
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/prevencion/miper/m1?fila=nuevo&paso=identificacion"))
    expect(saveMiperEntryAction).toHaveBeenCalledWith({ matrixId: "m1", insertAfterRowNumber: 9, values: { activity: "Transporte", task: "Lavado de camión", position: "Conductor", location: null, hazard: null } })
  })
  it("dos clics seguidos en Crear tarea llaman a la acción una sola vez", async () => {
    saveMiperEntryAction.mockClear()
    saveMiperEntryAction.mockReturnValueOnce(new Promise(() => {}))
    render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} />)
    type("Actividad", "Oficina")
    type("Tarea", "Archivo")
    type("Puesto de trabajo", "Asistente")
    const create = screen.getByRole("button", { name: "Crear tarea" })
    fireEvent.click(create)
    fireEvent.click(create)
    expect(saveMiperEntryAction).toHaveBeenCalledTimes(1)
  })

  it("antes de abrir el editor del riesgo creado guarda el scroll actual y olvida el del destino", async () => {
    window.history.replaceState(null, "", "/prevencion/miper/m1")
    const destino = "/prevencion/miper/m1?fila=nuevo&paso=identificacion"
    sessionStorage.setItem(`miper:scroll:${destino}`, "500")
    const well = document.createElement("div")
    well.setAttribute("data-shell-scroll", "")
    well.scrollTop = 360
    document.body.appendChild(well)
    router.push.mockClear()
    try {
      saveMiperEntryAction.mockResolvedValueOnce({ ok: true, data: { id: "nuevo", version: 1 } })
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} />)
      type("Actividad", "Oficina")
      type("Tarea", "Archivo")
      type("Puesto de trabajo", "Asistente")
      fireEvent.click(screen.getByRole("button", { name: "Crear tarea" }))
      await waitFor(() => expect(router.push).toHaveBeenCalledWith(destino))
      expect(sessionStorage.getItem(`miper:scroll:${destino}`)).toBeNull()
      expect(sessionStorage.getItem("miper:scroll:/prevencion/miper/m1")).toBe("360")
    } finally {
      well.remove()
      sessionStorage.clear()
    }
  })

  it("mientras crea, el diálogo no se cierra: ni Escape ni «Cancelar»", () => {
    saveMiperEntryAction.mockReturnValueOnce(new Promise(() => {}))
    const onOpenChange = vi.fn()
    render(<NewTaskDialog open onOpenChange={onOpenChange} matrixId="m1" rows={rows} dictionaries={dictionaries} />)
    type("Actividad", "Oficina")
    type("Tarea", "Archivo")
    type("Puesto de trabajo", "Asistente")
    fireEvent.click(screen.getByRole("button", { name: "Crear tarea" }))
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Nueva tarea" }), { key: "Escape" })
    expect((screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole("dialog", { name: "Nueva tarea" })).toBeTruthy()
  })

  describe("con una plantilla de Chome (cobertura de la MIPER)", () => {
    it("precarga actividad, tarea, puesto y el primer peligro, y ofrece una fila por cada peligro esperable", () => {
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: "CHB-GRUA" }} />)
      expect((screen.getByRole("combobox", { name: "Actividad" }) as HTMLInputElement).value).toBe("Izaje de cargas con grúa")
      expect((screen.getByRole("combobox", { name: "Puesto de trabajo" }) as HTMLInputElement).value).toBe("Operador de grúa y rigger")
      expect((screen.getByRole("combobox", { name: "Primer peligro" }) as HTMLInputElement).value).toBe("Caída de carga suspendida")
      expect(screen.getByText(/Plantilla «Operador de grúa y rigger» \(referencia de Chome\)/)).toBeTruthy()
      expect(screen.getByRole("checkbox", { name: /Crear también una fila por cada uno de los otros 6 peligros esperables/ })).toBeChecked()
      expect((screen.getByRole("button", { name: "Crear tarea" }) as HTMLButtonElement).disabled).toBe(false)
    })

    it("un cargo de la nómina como faltante reemplaza el puesto de la plantilla", () => {
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: "CHB-GRUA", position: "Operador de grúa móvil 25 t" }} />)
      expect((screen.getByRole("combobox", { name: "Puesto de trabajo" }) as HTMLInputElement).value).toBe("Operador de grúa móvil 25 t")
    })

    it("sin plantilla (un cargo sin equivalente) sólo precarga el puesto", () => {
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: null, position: "Administrativo" }} />)
      expect((screen.getByRole("combobox", { name: "Puesto de trabajo" }) as HTMLInputElement).value).toBe("Administrativo")
      expect((screen.getByRole("combobox", { name: "Actividad" }) as HTMLInputElement).value).toBe("")
      expect(screen.queryByText(/referencia de Chome/)).toBeNull()
    })

    it("con un solo peligro crea una fila con el factor de la plantilla y abre su editor", async () => {
      saveMiperEntryAction.mockReset()
      router.push.mockClear()
      saveMiperEntryAction
        .mockResolvedValueOnce({ ok: true, data: { id: "r1", version: 1, rowNumber: 13 } })
        .mockResolvedValue({ ok: true, data: { id: "rx", version: 1, rowNumber: 14 } })
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: "CHB-CALOR" }} factorIdByCode={{ fisico_calor: "f-calor" }} />)
      fireEvent.click(screen.getByRole("button", { name: "Crear tarea" }))
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/prevencion/miper/m1?fila=r1&paso=identificacion"))
      // «Calor» trae un solo peligro: una sola fila, con su factor.
      expect(saveMiperEntryAction).toHaveBeenCalledTimes(1)
      expect(saveMiperEntryAction).toHaveBeenCalledWith({ matrixId: "m1", insertAfterRowNumber: null, values: { activity: "Condiciones generales de trabajo", task: "Trabajo con altas temperaturas", position: "Todos los puestos", location: null, hazard: "Exposición a calor", riskFactorId: "f-calor" } })
    })

    it("con varios peligros encadena las filas por su N°; si desmarcas la casilla crea sólo la primera", async () => {
      saveMiperEntryAction.mockReset()
      router.push.mockClear()
      saveMiperEntryAction
        .mockResolvedValueOnce({ ok: true, data: { id: "r1", version: 1, rowNumber: 13 } })
        .mockResolvedValueOnce({ ok: true, data: { id: "r2", version: 1, rowNumber: 14 } })
        .mockResolvedValueOnce({ ok: true, data: { id: "r3", version: 1, rowNumber: 15 } })
      const { unmount } = render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: "CHB-VIOLENCIA" }} factorIdByCode={{ violencia_acoso: "f-viol" }} />)
      fireEvent.click(screen.getByRole("button", { name: "Crear tarea" }))
      await waitFor(() => expect(router.push).toHaveBeenCalled())
      expect(saveMiperEntryAction).toHaveBeenCalledTimes(2)
      expect(saveMiperEntryAction.mock.calls[1]![0]).toMatchObject({ insertAfterRowNumber: 13, values: { hazard: "Violencia externa (terceros)", riskFactorId: "f-viol" } })
      unmount()
      saveMiperEntryAction.mockReset()
      saveMiperEntryAction.mockResolvedValueOnce({ ok: true, data: { id: "r1", version: 1, rowNumber: 13 } })
      render(<NewTaskDialog open onOpenChange={() => {}} matrixId="m1" rows={rows} dictionaries={dictionaries} prefill={{ templateCode: "CHB-VIOLENCIA" }} />)
      fireEvent.click(screen.getByRole("checkbox", { name: /Crear también una fila/ }))
      fireEvent.click(screen.getByRole("button", { name: "Crear tarea" }))
      await waitFor(() => expect(saveMiperEntryAction).toHaveBeenCalledTimes(1))
    })
  })
})
