import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guardPermission: vi.fn(),
  isRouteOperational: vi.fn(),
  insert: vi.fn(),
  saveTollAccount: vi.fn(),
  clearTollAccount: vi.fn(),
  saveTollMailbox: vi.fn(),
  saveTollSchedule: vi.fn(),
  tollSettingsStatus: vi.fn(),
  cancelPending: vi.fn(),
  enqueueLogin: vi.fn(),
  currentCatalog: vi.fn(),
  checkTariffs: vi.fn(),
  settleTariffs: vi.fn(),
  exitsStatus: vi.fn(),
  saveExit: vi.fn(),
  removeExit: vi.fn(),
  raiseExit: vi.fn(),
  askExitCheck: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/db", () => ({ db: { insert: mocks.insert } }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: mocks.guardPermission }))
vi.mock("@/lib/services/module-toggles", () => ({ isRouteOperational: mocks.isRouteOperational }))
vi.mock("@/lib/fleet/tolls/queries", () => ({ cancelPending: mocks.cancelPending, enqueueLogin: mocks.enqueueLogin }))
vi.mock("@/lib/fleet/tolls/exits", async (original) => ({
  exitSchema: (await original<typeof import("@/lib/fleet/tolls/exits")>()).exitSchema,
  exitsStatus: mocks.exitsStatus,
  saveExit: mocks.saveExit,
  removeExit: mocks.removeExit,
  raiseExit: mocks.raiseExit,
  askExitCheck: mocks.askExitCheck,
}))
vi.mock("@/lib/fleet/tolls/sync", () => ({ currentCatalog: mocks.currentCatalog }))
vi.mock("@/lib/fleet/tolls/watch", () => ({
  checkTariffs: mocks.checkTariffs,
  settleTariffs: mocks.settleTariffs,
  tariffProblems: (state: { problems?: string[] }) => state.problems ?? [],
}))
vi.mock("@/lib/fleet/tolls/settings", () => ({
  saveTollAccount: mocks.saveTollAccount,
  clearTollAccount: mocks.clearTollAccount,
  saveTollMailbox: mocks.saveTollMailbox,
  saveTollSchedule: mocks.saveTollSchedule,
  tollSettingsStatus: mocks.tollSettingsStatus,
}))

import { initialCatalog } from "@/lib/fleet/tolls/catalog"
import { EncryptedSettingsError } from "@/lib/services/encrypted-settings"
import * as actions from "./actions"

const ACCOUNT = "ruta_maipo_chome"
const actor = { userId: "admin-1", userEmail: "admin@test.cl" }
const NOTHING = { ok: false }

function form(fields: Record<string, string | File>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const access = () => form({ account: ACCOUNT, user: " 11.111.111-1 ", password: "clave" })
const mailbox = (password: string) => form({ host: "imap.test.cl", port: "993", user: "codigos@test.cl", password })
const exit = (fields: Record<string, string> = {}) => form({ id: "", kind: "ssh", name: "Debian", host: "vps.test", port: "22", user: "chome", ...fields })
const proxy = (fields: Record<string, string> = {}) => exit({ kind: "proxy", name: "Webshare", host: "45.38.107.97", port: "6014", user: "abcd-cl-1", ...fields })
const catalog = (content: unknown, version = "v1") => form({ version, file: new File([JSON.stringify(content)], "catalogo.json") })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.guardPermission.mockResolvedValue({ session: { user: { id: "admin-1", email: "admin@test.cl" } }, error: null })
  mocks.isRouteOperational.mockResolvedValue(true)
  mocks.tollSettingsStatus.mockResolvedValue({ mailbox: { password: false } })
  mocks.currentCatalog.mockResolvedValue({ id: "v1", catalog: initialCatalog })
  mocks.exitsStatus.mockResolvedValue({ authorize: null, exits: [{ id: "e1", kind: "ssh", name: "Oracle" }, { id: "p1", kind: "proxy", name: "Proxy" }] })
  mocks.insert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) })
})

it("sin `admin:toll_settings` ninguna acción toca nada", async () => {
  const denied = { ok: false, message: "No tienes permisos para realizar esta acción" }
  mocks.guardPermission.mockResolvedValue({ session: null, error: denied })
  const results = await Promise.all([
    actions.saveTollAccess(NOTHING, access()),
    actions.removeTollAccess(ACCOUNT),
    actions.testSavedAccess(ACCOUNT),
    actions.scheduleTolls({ auto: true, day: 2, hour: 7 }),
    actions.saveMailbox(NOTHING, mailbox("x")),
    actions.publishCatalog(NOTHING, catalog(initialCatalog)),
    actions.refreshTariffs(),
    actions.saveTollExit(NOTHING, exit()),
    actions.removeTollExit("e1"),
    actions.raiseTollExit("e1"),
    actions.testTollExit("e1"),
  ])
  // Una acción nueva en este archivo tiene que sumarse a la lista de arriba.
  expect(results).toHaveLength(Object.keys(actions).length)
  for (const result of results) expect(result).toEqual(denied)
  for (const call of mocks.guardPermission.mock.calls) expect(call).toEqual(["admin:toll_settings", "/admin/peajes"])
  for (const write of [mocks.saveTollAccount, mocks.clearTollAccount, mocks.cancelPending, mocks.enqueueLogin, mocks.saveTollSchedule, mocks.saveTollMailbox, mocks.insert, mocks.checkTariffs, mocks.saveExit, mocks.removeExit, mocks.raiseExit, mocks.askExitCheck])
    expect(write).not.toHaveBeenCalled()
})

describe("accesos", () => {
  it("guarda usuario y clave a nombre de quien actúa", async () => {
    expect(await actions.saveTollAccess(NOTHING, access())).toEqual({ ok: true })
    expect(mocks.saveTollAccount).toHaveBeenCalledWith(ACCOUNT, { usuario: "11.111.111-1", clave: "clave" }, actor)
  })

  it("marca el campo que falta y no acepta una concesionaria inventada", async () => {
    expect(await actions.saveTollAccess(NOTHING, form({ account: ACCOUNT, user: "", password: "clave" }))).toMatchObject({ ok: false, fieldErrors: { user: [expect.any(String)] } })
    expect(await actions.saveTollAccess(NOTHING, form({ account: "constructor", user: "u", password: "clave" }))).toMatchObject({ ok: false })
    expect(mocks.saveTollAccount).not.toHaveBeenCalled()
  })

  it("sin llavero lo dice y no afirma que guardó", async () => {
    mocks.saveTollAccount.mockRejectedValue(new EncryptedSettingsError("keyring_missing" as never))
    expect(await actions.saveTollAccess(NOTHING, access())).toMatchObject({ ok: false, message: expect.stringContaining("llavero") })
  })

  it("al borrar un acceso cancela lo que esperaba en la cola", async () => {
    expect(await actions.removeTollAccess(ACCOUNT)).toMatchObject({ ok: true })
    expect(mocks.clearTollAccount).toHaveBeenCalledWith(ACCOUNT, actor)
    expect(mocks.cancelPending).toHaveBeenCalledWith(ACCOUNT)
  })

  it("con Peajes apagado no encola la prueba de ingreso", async () => {
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await actions.testSavedAccess(ACCOUNT)).toMatchObject({ ok: false })
    expect(mocks.enqueueLogin).not.toHaveBeenCalled()
  })
})

it("el buzón exige clave sólo si no hay una guardada", async () => {
  expect(await actions.saveMailbox(NOTHING, mailbox(""))).toMatchObject({ ok: false })
  expect(mocks.saveTollMailbox).not.toHaveBeenCalled()
  mocks.tollSettingsStatus.mockResolvedValue({ mailbox: { password: true } })
  expect(await actions.saveMailbox(NOTHING, mailbox(""))).toEqual({ ok: true })
})

describe("salidas de respaldo", () => {
  it("agrega una y cambia otra a nombre de quien actúa", async () => {
    expect(await actions.saveTollExit(NOTHING, exit({ cloudflare: "on" }))).toEqual({ ok: true })
    const saved = { kind: "ssh", name: "Debian", host: "vps.test", port: 22, user: "chome", cloudflare: true }
    expect(mocks.saveExit).toHaveBeenLastCalledWith(saved, "", null, actor)
    expect(await actions.saveTollExit(NOTHING, exit({ id: "e1", name: "Oracle" }))).toEqual({ ok: true })
    expect(mocks.saveExit).toHaveBeenLastCalledWith({ ...saved, name: "Oracle", cloudflare: false }, "", "e1", actor)
  })

  it("un proxy pide clave, salvo al editar uno que ya la tiene", async () => {
    const saved = { kind: "proxy", name: "Webshare", host: "45.38.107.97", port: 6014, user: "abcd-cl-1" }
    expect(await actions.saveTollExit(NOTHING, proxy({ password: "clave" }))).toEqual({ ok: true })
    expect(mocks.saveExit).toHaveBeenLastCalledWith(saved, "clave", null, actor)
    expect(await actions.saveTollExit(NOTHING, proxy({ id: "p1", password: "" }))).toEqual({ ok: true })
    expect(mocks.saveExit).toHaveBeenLastCalledWith(saved, "", "p1", actor)
    for (const id of ["", "e1"]) expect(await actions.saveTollExit(NOTHING, proxy({ id, password: "" }))).toMatchObject({ ok: false, fieldErrors: { password: [expect.any(String)] } })
    expect(await actions.saveTollExit(NOTHING, proxy({ kind: "otro" }))).toMatchObject({ ok: false })
    expect(mocks.saveExit).toHaveBeenCalledTimes(2)
  })

  it("sin llavero, quitar una lo dice en vez de caerse", async () => {
    mocks.removeExit.mockRejectedValue(new EncryptedSettingsError("SETTINGS_KEYRING_REQUIRED"))
    expect(await actions.removeTollExit("p1")).toMatchObject({ ok: false, message: expect.stringContaining("llavero") })
  })

  it("marca lo que no sirve, no repite nombres ni guarda sobre una que ya cambió", async () => {
    expect(await actions.saveTollExit(NOTHING, exit({ host: "-oProxyCommand=id" }))).toMatchObject({ ok: false, fieldErrors: { host: [expect.any(String)] } })
    expect(await actions.saveTollExit(NOTHING, exit({ name: "oracle" }))).toMatchObject({ ok: false, fieldErrors: { name: [expect.any(String)] } })
    expect(await actions.saveTollExit(NOTHING, exit({ id: "vieja" }))).toMatchObject({ ok: false, message: expect.stringContaining("cambió") })
    mocks.saveExit.mockRejectedValue(new EncryptedSettingsError("SETTINGS_KEYRING_REQUIRED"))
    expect(await actions.saveTollExit(NOTHING, exit())).toMatchObject({ ok: false, message: expect.stringContaining("llavero") })
    expect(mocks.saveExit).toHaveBeenCalledTimes(1)
  })

  it("prueba sólo una que existe y con Peajes encendido", async () => {
    expect(await actions.testTollExit("e1")).toMatchObject({ ok: true })
    expect(await actions.testTollExit("otra")).toMatchObject({ ok: false })
    mocks.isRouteOperational.mockResolvedValue(false)
    expect(await actions.testTollExit("e1")).toMatchObject({ ok: false })
    expect(mocks.askExitCheck.mock.calls).toEqual([["e1"]])
  })
})

describe("catálogo de puntos", () => {
  it("publica uno completo sobre la versión que se está viendo", async () => {
    expect(await actions.publishCatalog(NOTHING, catalog(initialCatalog))).toEqual({ ok: true })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.settleTariffs).toHaveBeenCalledWith(initialCatalog, initialCatalog)
  })

  it("revisa el MOP en el acto y cuenta qué pasó", async () => {
    mocks.checkTariffs.mockResolvedValue({ state: {}, loaded: [ACCOUNT] })
    expect(await actions.refreshTariffs()).toEqual({ ok: true, message: "Tarifas nuevas de Ruta del Maipo" })
    expect(mocks.checkTariffs).toHaveBeenCalledWith(expect.any(Date), true)
    mocks.checkTariffs.mockResolvedValue({ state: { problems: ["x"] }, loaded: [] })
    expect(await actions.refreshTariffs()).toMatchObject({ ok: true, unchanged: true, message: "Un tarifario no se pudo leer" })
    mocks.checkTariffs.mockResolvedValue({ state: { failedSince: "2027-01-01" }, loaded: [] })
    expect(await actions.refreshTariffs()).toMatchObject({ ok: false, message: expect.stringContaining("no respondió") })
    mocks.checkTariffs.mockRejectedValue(new Error("base caída"))
    expect(await actions.refreshTariffs()).toMatchObject({ ok: false })
  })

  it("rechaza uno vacío, uno que pierde puntos y una versión vieja", async () => {
    const short = { ...initialCatalog, points: initialCatalog.points.slice(1) }
    for (const data of [catalog({}), catalog(short), catalog(initialCatalog, "v0"), form({ version: "v1", file: new File(["{"], "roto.json") })])
      expect(await actions.publishCatalog(NOTHING, data)).toMatchObject({ ok: false, message: expect.any(String) })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})
