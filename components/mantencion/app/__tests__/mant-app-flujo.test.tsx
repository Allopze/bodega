// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { CATALOG, click, installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

// El Blob de Node no entra a un FormData de jsdom: la subida de la foto se hace con una petición simple (la forma real del multipart se prueba en catalog-api.test.ts).
vi.mock("@/lib/mantencion/client/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/api")>()),
  uploadPhoto: vi.fn(async (token: string, photo: { id: string }) => {
    await fetch(`/api/mantencion/sync/fotos/${photo.id}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` } })
    return { kind: "ok" as const, value: null }
  }),
}))
vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))
// Sin canvas en jsdom: la foto «sacada» es un Blob de Node (que IndexedDB sí sabe guardar).
vi.mock("@/lib/mantencion/client/photo-capture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/photo-capture")>()),
  capturePhoto: vi.fn(async () => ({
    blob: new NodeBlob(["jpeg"], { type: "image/jpeg" }) as unknown as Blob,
    width: 1600, height: 1200, sha256: "b".repeat(64), stampedAt: new Date().toISOString(), takenAtExif: null, exif: null,
  })),
}))

// La firma puede retenerse justo antes de encolar (ver `holdCommit`): así una prueba toca «Salir» con el registro todavía fuera de la cola.
const commitGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))
vi.mock("@/lib/mantencion/client/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mantencion/client/queue")>()
  return {
    ...actual,
    commitRecord: async (...args: Parameters<typeof actual.commitRecord>) => {
      if (commitGate.hold) await commitGate.hold
      return actual.commitRecord(...args)
    },
  }
})

describe("App del mecánico (arranque, PIN, preventiva completa y envío)", () => {
  setupMantAppSuite(commitGate)
  it("salir a medias guarda el avance y el inicio lo ofrece para seguir; descartar es una acción aparte", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()

    // «Salir» está en la barra de arriba en cada paso (no sólo retrocediendo hasta el primero).
    click("Salir del registro")
    const dialog = await screen.findByRole("alertdialog", { name: "¿Salir del registro?" })
    expect(within(dialog).getByText(/Tu avance queda guardado en este teléfono/)).toBeTruthy()
    // Lo principal conserva el trabajo y es donde parte el foco; descartar es otra cosa, aparte.
    const save = within(dialog).getByRole("button", { name: "Guardar y salir" })
    expect(document.activeElement).toBe(save)
    expect(save.className).toContain("pri")
    expect(within(dialog).getByRole("button", { name: "Descartar registro" }).className).toContain("quiet-danger")
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir registrando" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(screen.getByText(/Paso 2 de 5/)).toBeTruthy()

    click("Salir del registro")
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Guardar y salir" }))
    const drafts = await screen.findByRole("region", { name: "Registros sin terminar" })
    expect(within(drafts).getByText("Correctiva sin terminar · KA-140 · SGCP-84")).toBeTruthy()
    expect(within(drafts).getByText("Tu avance está guardado en este teléfono.")).toBeTruthy()

    // «Seguir» abre el borrador en el mismo paso.
    fireEvent.click(within(drafts).getByRole("button", { name: /^Seguir Correctiva sin terminar/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()

    // Descartar sí lo borra, y sólo por elección explícita.
    click("Salir del registro")
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Descartar registro" }))
    expect(await screen.findByRole("region", { name: "Nuevo registro" })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole("region", { name: "Registros sin terminar" })).toBeNull())
  })

  it("sin equipo elegido no hay nada que guardar: salir no pregunta", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    expect(await screen.findByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeTruthy()
    click("Salir del registro")
    expect(await screen.findByRole("region", { name: "Nuevo registro" })).toBeTruthy()
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("«Continuar» sin elegir equipo no se bloquea: avisa y deja el aviso arriba", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención preventiva/)
    expect(await screen.findByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeTruthy()
    click("Continuar")
    expect(await screen.findByText("Elige un equipo.")).toBeTruthy()
    expect(screen.getByText(/Paso 1 de 5/)).toBeTruthy()
  })

  it("correctiva: las fotos tienen su propio paso, se exigen ahí y «Cambiar» vuelve a Revisar", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40100" } })
    click("Continuar")

    // Paso 3 · Trabajo: sin el bloque de fotos.
    expect(await screen.findByText(/Paso 3 de 5/)).toBeTruthy()
    expect(screen.queryByLabelText("Agregar foto del trabajo")).toBeNull()
    fireEvent.click(within(screen.getByRole("group", { name: "Agregar trabajo" })).getAllByRole("button")[0]!)
    click("No se cambió aceite")
    fireEvent.change(screen.getByLabelText("Trabajo realizado"), { target: { value: "Cambio de manguera" } })
    fireEvent.click(screen.getByRole("checkbox", { name: "No se usaron repuestos" }))
    fireEvent.change(screen.getByLabelText(/Conductores de las últimas 24 h/), { target: { value: "a" } })
    fireEvent.click(within(await screen.findByRole("group", { name: "Conductores encontrados" })).getAllByRole("button")[0]!)
    click("No, ya salió")
    click("Continuar a fotos")

    // Paso 4 · Fotos: se exige al menos una, con el aviso en el paso.
    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    click("Revisar registro")
    expect(await screen.findByText("Falta al menos una foto.")).toBeTruthy()
    expect(screen.getByText(/Paso 4 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Agregar foto del trabajo"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: "Foto 1 del trabajo" })).toBeTruthy()
    click("Revisar registro")

    // Paso 5 · Revisar: «Cambiar» en Fotos lleva al paso 4 y vuelve directo a Revisar.
    expect(await screen.findByText(/Paso 5 de 5/)).toBeTruthy()
    click("Cambiar fotos")
    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    click("Volver a revisar")
    expect(await screen.findByRole("button", { name: "Firmar y guardar" })).toBeTruthy()
  })

  it("en la lectura, la pendiente es la única opción del mecánico: ni otro intervalo ni el salto de jefatura", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    fireEvent.click(within(screen.getByRole("region", { name: "Le toca mantención" })).getByRole("button", { name: /KA-140/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    // Lo último cubierto fue el 30.000: toca el 40.000. Hecha a los 55.000, sigue siendo la de 40.000, atrasada 15.000 km.
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "55000" } })
    expect(await screen.findByText(/Toca la de 40\.000 km · atrasada 15\.000 km/)).toBeTruthy()
    expect(screen.getByText(/La anterior fue la de 10\.000 km, el 12-09-2026/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Elegir otro intervalo" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Hacer la de .* en su lugar/ })).toBeNull()
    expect(screen.queryByRole("group", { name: "Intervalo a usar" })).toBeNull()
  })

  it("con permiso de jefatura la lectura ofrece el salto: cubre las dos y pide el motivo", async () => {
    installServer({ online: true, catalog: { ...CATALOG, user: { ...CATALOG.user, canAdjustMilestone: true } } })
    await openAndDefinePin()
    fireEvent.click(within(screen.getByRole("region", { name: "Le toca mantención" })).getByRole("button", { name: /KA-140/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40010" } })
    click(/Hacer la de .* en su lugar \(cubre las dos\)/)
    expect(await screen.findByLabelText("¿Por qué se hace la que sigue?")).toBeTruthy()
    expect(screen.getByText(/decisión de jefatura/)).toBeTruthy()
    click("Ver pauta")
    expect(await screen.findByText(/mínimo 10 caracteres/)).toBeTruthy()
  })
})
