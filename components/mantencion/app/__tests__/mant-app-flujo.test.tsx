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
    // Una línea con lo que importa; el atraso y la anterior, tras «Ver detalle» (R3).
    expect(await screen.findByText("Toca la de 40.000 km · 4 ítems")).toBeTruthy()
    expect(screen.queryByText(/atrasada 15\.000 km/)).toBeNull()
    const detail = screen.getByRole("button", { name: "Ver detalle" })
    expect(detail.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(detail)
    expect(screen.getByRole("button", { name: "Ocultar detalle" }).getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByText("Va atrasada 15.000 km.")).toBeTruthy()
    expect(screen.getByText(/La anterior fue la de 10\.000 km, el 12-09-2026/)).toBeTruthy()
    expect(screen.queryByText(/hito|intervalo/i)).toBeNull()
    expect(screen.queryByRole("button", { name: "Elegir otra" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Hacer la de .* en su lugar/ })).toBeNull()
    expect(screen.queryByRole("group", { name: "Mantención a usar" })).toBeNull()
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

  it("el salto de lectura se pregunta al teclear; respondido, un solo toque de «Continuar» avanza (R4)", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    // La última fue 39.900 km: 90.000 es un salto. La pregunta sale bajo el campo sin tocar el botón.
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "90000" } })
    expect(screen.getByText(/Son 50\.100 km más que la última vez\. ¿Está bien\?/)).toBeTruthy()

    // La guarda sigue: sin responder, «Continuar» no avanza y la pregunta pasa a alerta.
    click("Continuar")
    expect(screen.getByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.getByRole("alert").textContent).toMatch(/¿Está bien\?/)

    // Responder no avanza solo: deja la lectura confirmada, y un toque de «Continuar» pasa al paso 3.
    click("Sí, está bien")
    expect(await screen.findByText("Lectura confirmada.")).toBeTruthy()
    expect(screen.queryByText(/¿Está bien\?/)).toBeNull()
    expect(screen.getByText(/Paso 2 de 5/)).toBeTruthy()
    click("Continuar")
    expect(await screen.findByText(/Paso 3 de 5/)).toBeTruthy()

    // Cambiar la lectura confirmada la vuelve a preguntar.
    click("Paso anterior")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "95000" } })
    expect(await screen.findByText(/Son 55\.100 km más que la última vez/)).toBeTruthy()
  })

  it("correctiva, paso 3: los aceites se ven al decir que sí y el Nº de OT en papel tras su enlace (R5)", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    fireEvent.change(await screen.findByLabelText("Odómetro actual"), { target: { value: "40100" } })
    click("Continuar")
    expect(await screen.findByText(/Paso 3 de 5/)).toBeTruthy()

    // Plegado de entrada: ni las variedades de aceite ni el campo del papel.
    expect(screen.queryByRole("group", { name: "Aceites cambiados" })).toBeNull()
    expect(screen.queryByLabelText(/Nº de OT en papel/)).toBeNull()
    const yes = screen.getByRole("button", { name: "Sí, se cambió" })
    const no = screen.getByRole("button", { name: "No se cambió aceite" })
    expect(yes.getAttribute("aria-pressed")).toBe("false")
    expect(no.getAttribute("aria-pressed")).toBe("false")

    // Sigue siendo obligatorio responder: sin respuesta, el aviso de siempre.
    click("Continuar a fotos")
    expect(await screen.findByText("Marca qué aceite se cambió, o «No se cambió aceite».")).toBeTruthy()
    // El primer error se lleva el foco dentro del paso (no queda en el pie ni en el encabezado).
    await waitFor(() => expect(document.activeElement?.closest("#flow-body")).not.toBeNull())

    fireEvent.click(yes)
    const oils = screen.getByRole("group", { name: "Aceites cambiados" })
    fireEvent.click(within(oils).getByRole("button", { name: "Motor" }))
    expect(within(oils).getByRole("button", { name: "Motor" }).getAttribute("aria-pressed")).toBe("true")
    expect(yes.getAttribute("aria-pressed")).toBe("true")

    // «No» quita los aceites y los pliega; «Sí» los vuelve a mostrar, ya sin marcar.
    fireEvent.click(no)
    expect(no.getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryByRole("group", { name: "Aceites cambiados" })).toBeNull()
    fireEvent.click(yes)
    expect(within(screen.getByRole("group", { name: "Aceites cambiados" })).getByRole("button", { name: "Motor" }).getAttribute("aria-pressed")).toBe("false")
    expect(no.getAttribute("aria-pressed")).toBe("false")

    // El Nº de OT en papel sigue pudiéndose escribir.
    click("Agregar Nº de OT en papel")
    fireEvent.change(screen.getByLabelText(/Nº de OT en papel/), { target: { value: "4521" } })
    expect(screen.getByLabelText(/Nº de OT en papel/)).toHaveProperty("value", "4521")
  })
})
