import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  exitRoute: vi.fn(),
  exitsToCheck: vi.fn(),
  recordExit: vi.fn(),
  rememberExit: vi.fn(),
  abrirTunel: vi.fn(),
  probarSalida: vi.fn(),
}))
vi.mock("./exits", () => ({
  exitRoute: mocks.exitRoute,
  exitsToCheck: mocks.exitsToCheck,
  recordExit: mocks.recordExit,
  rememberExit: mocks.rememberExit,
}))
vi.mock("./portales/navegador/tunel", () => ({ abrirTunel: mocks.abrirTunel, probarSalida: mocks.probarSalida }))

const { askThroughExits, checkExits } = await import("./exit-chain")

const ACCOUNT = "costa_arauco_chome"
const debian = { id: "d", name: "debian" }
const oracle = { id: "o", name: "vps-oracle" }
const opened = { error: null, bloqueado: false }
const closed = () => ({ error: "No se pudo abrir la página del portal.", bloqueado: true })
const cerrar = vi.fn()

let steps: string[]
let stop: AbortController
const run = (ask: (proxy?: string) => Promise<unknown>) =>
  askThroughExits(ACCOUNT, { say: (m) => steps.push(m), log: () => {}, stop: stop.signal }, ask as never)

beforeEach(() => {
  vi.resetAllMocks()
  steps = []
  stop = new AbortController()
  mocks.exitRoute.mockResolvedValue([null, debian, oracle])
  mocks.abrirTunel.mockImplementation(async (exit: { id: string }) => ({ proxy: `socks5://${exit.id}`, huella: "huella", cerrar }))
})

describe("salidas de respaldo al consultar", () => {
  it("si el portal abre por el servidor, no toca ninguna", async () => {
    const ask = vi.fn().mockResolvedValue(opened)
    expect(await run(ask)).toBe(opened)
    expect(ask.mock.calls).toEqual([[undefined]])
    expect(mocks.abrirTunel).not.toHaveBeenCalled()
    expect(mocks.rememberExit).toHaveBeenCalledWith(ACCOUNT, null)
    expect(steps).toEqual([])
  })

  it("si no abre, repite por la primera, la recuerda y cierra el túnel", async () => {
    const ask = vi.fn().mockResolvedValueOnce(closed()).mockResolvedValueOnce(opened)
    expect(await run(ask)).toBe(opened)
    expect(ask.mock.calls).toEqual([[undefined], ["socks5://d"]])
    expect(mocks.recordExit).toHaveBeenCalledWith("d", { error: null, hostKey: "huella" })
    expect(mocks.rememberExit).toHaveBeenCalledWith(ACCOUNT, debian)
    expect(cerrar).toHaveBeenCalledTimes(1)
    expect(steps).toEqual(["El portal no abrió por el servidor.", "Saliendo por debian."])
  })

  it("una clave rechazada no se repite por otra salida", async () => {
    const rejected = { error: "El portal rechazó la clave.", bloqueado: false }
    const ask = vi.fn().mockResolvedValue(rejected)
    expect(await run(ask)).toBe(rejected)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it("salta la que no conecta, lo anota y dice por cuáles se intentó", async () => {
    mocks.abrirTunel.mockRejectedValueOnce(new Error("No se pudo conectar con el equipo.", { cause: "timed out" }))
    const ask = vi.fn().mockImplementation(async () => closed())
    expect(await run(ask)).toMatchObject({ error: "No se pudo abrir la página del portal. Se intentó por el servidor y vps-oracle." })
    expect(ask).toHaveBeenCalledTimes(2)
    expect(mocks.recordExit).toHaveBeenCalledWith("d", { error: "No se pudo conectar con el equipo." })
    expect(steps).toContain("No se pudo salir por debian: No se pudo conectar con el equipo.")
    expect(mocks.rememberExit).not.toHaveBeenCalled()
  })

  it("al detenerla no sigue con la siguiente, y cierra el túnel aunque la consulta lance", async () => {
    const ask = vi.fn().mockImplementation(async () => {
      stop.abort()
      return closed()
    })
    await run(ask)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(mocks.abrirTunel).not.toHaveBeenCalled()

    stop = new AbortController()
    mocks.exitRoute.mockResolvedValue([debian, null])
    await expect(run(vi.fn().mockRejectedValue(new Error("base caída")))).rejects.toThrow("base caída")
    expect(cerrar).toHaveBeenCalledTimes(1)
  })
})

it("un proxy no tiene identidad que anotar", async () => {
  mocks.exitRoute.mockResolvedValue([null, debian])
  mocks.abrirTunel.mockResolvedValue({ proxy: "http://127.0.0.1:1", cerrar })
  const ask = vi.fn().mockResolvedValueOnce(closed()).mockResolvedValueOnce(opened)
  expect(await run(ask)).toBe(opened)
  expect(ask).toHaveBeenLastCalledWith("http://127.0.0.1:1")
  expect(mocks.recordExit).toHaveBeenCalledWith("d", { error: null, hostKey: undefined })
})

it("prueba las pedidas y anota el motivo de la que falla", async () => {
  mocks.exitsToCheck.mockResolvedValue([debian, oracle])
  mocks.probarSalida.mockResolvedValueOnce("huella").mockRejectedValueOnce(new Error("Falta autorizarla."))
  await checkExits(() => {})
  expect(mocks.recordExit.mock.calls).toEqual([
    ["d", { error: null, hostKey: "huella" }],
    ["o", { error: "Falta autorizarla." }],
  ])
})
