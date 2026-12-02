// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { applyUpdate, fetchPublishedVersion } from "@/lib/mantencion/client/app-update"
import { click, definePin, installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))

// El servidor publica otra versión que la de la página («test»). `applyUpdate` queda registrado y NO recarga: lo que se mira es
// QUÉ pregunta `canReload` en cada momento (la función que consulta `applyUpdate` justo antes de recargar).
const canReloadAsked = vi.hoisted(() => ({ list: [] as Array<() => boolean> }))
vi.mock("@/lib/mantencion/client/app-update", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/app-update")>()),
  fetchPublishedVersion: vi.fn(async () => "build-nuevo"),
  applyUpdate: vi.fn(async (_target: string, canReload: () => boolean) => {
    canReloadAsked.list.push(canReload)
    return "reloaded" as const
  }),
}))

const lastCanReload = () => canReloadAsked.list.at(-1)!()

describe("App del mecánico: la actualización automática nunca recarga a mitad de algo", () => {
  setupMantAppSuite({ hold: null })

  it("no consulta ni aplica nada mientras la app no está lista (PIN sin definir)", async () => {
    vi.mocked(fetchPublishedVersion).mockClear()
    vi.mocked(applyUpdate).mockClear()
    canReloadAsked.list = []
    installServer({ online: true })
    await definePin()
    await screen.findByRole("heading", { name: "Repite tu PIN" })
    expect(fetchPublishedVersion).not.toHaveBeenCalled()
    expect(applyUpdate).not.toHaveBeenCalled()
  })

  it("en el inicio se aplica; con un registro abierto o su diálogo de salida no; al volver al inicio, sí", async () => {
    vi.mocked(applyUpdate).mockClear()
    canReloadAsked.list = []
    installServer({ online: true })
    await openAndDefinePin()

    // En el inicio, sin hojas ni diálogos: se aplica.
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1))
    expect(vi.mocked(applyUpdate).mock.calls[0]![0]).toBe("build-nuevo")
    expect(lastCanReload()).toBe(true)

    // Un registro a medias: no recarga (y no vuelve a intentarlo mientras siga abierto).
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(canReloadAsked.list[0]!()).toBe(false)
    expect(applyUpdate).toHaveBeenCalledTimes(1)

    // El diálogo «¿Salir del registro?» también bloquea.
    click("Salir del registro")
    const dialog = await screen.findByRole("alertdialog", { name: "¿Salir del registro?" })
    expect(canReloadAsked.list[0]!()).toBe(false)
    expect(applyUpdate).toHaveBeenCalledTimes(1)

    // «Guardar y salir» deja el avance guardado y vuelve al inicio: ahora sí se aplica.
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar y salir" }))
    expect(await screen.findByRole("region", { name: "Registros sin terminar" })).toBeTruthy()
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(2))
    expect(lastCanReload()).toBe(true)
  })

  it("una hoja de la pantalla de inicio (no la conoce MantApp) también bloquea, y al cerrarla se aplica", async () => {
    vi.mocked(applyUpdate).mockClear()
    canReloadAsked.list = []
    installServer({ online: true })
    await openAndDefinePin()
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole("button", { name: /^Cuenta de .*Cambiar de cuenta/ }))
    await screen.findByRole("dialog")
    expect(canReloadAsked.list[0]!()).toBe(false)
    expect(applyUpdate).toHaveBeenCalledTimes(1)

    fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Cerrar" })[0]!)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(2))
    expect(lastCanReload()).toBe(true)
  })
})
