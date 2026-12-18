// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { loadDraft } from "@/lib/mantencion/client/drafts"
import { deletePhotos } from "@/lib/mantencion/client/photo-store"
import type { StoredPhoto } from "@/lib/mantencion/client/types"
import { calls, click, expectSignedWithPhotos, holdCommit, installServer, openAndDefinePin, setupMantAppSuite, signPreventive } from "./mant-app-support"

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
  it("con señal: pide la credencial, define el PIN, hace la preventiva, la firma y llega con folio", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    expect(screen.getByText("Con señal")).toBeTruthy()
    expect(screen.getByText("Faena Biodiversa")).toBeTruthy()
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    expect(await screen.findByText("Ya llegó a la plataforma.", {}, { timeout: 5_000 })).toBeTruthy()
    expect(screen.getByText("MP-BIO-0042 · KA-140")).toBeTruthy()

    const sent = calls.filter((call) => call.url.includes("/sync/") && call.method !== "GET")
    expect(sent.filter((call) => call.method === "PUT")).toHaveLength(2)
    expect(sent.filter((call) => call.method === "POST")).toHaveLength(1)
    expect(new Set(sent.map((call) => call.auth))).toEqual(new Set(["Bearer token-u-1"]))
    // La credencial se pidió con la sesión (sin Bearer) y el catálogo con la credencial (nunca con la cookie).
    expect(calls.find((call) => call.url.endsWith("/api/mantencion/dispositivo"))?.auth).toBeNull()
    expect(calls.find((call) => call.url.endsWith("/sync/catalogo"))?.auth).toBe("Bearer token-u-1")

    click("Volver al inicio")
    expect(within(await screen.findByRole("region", { name: "Mis últimos registros" })).getByText("MP-BIO-0042")).toBeTruthy()
  })

  it("sin señal: se guarda en el teléfono con «Folio pendiente» y se envía solo cuando vuelve", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    // Se corta la señal con la app abierta (el catálogo ya está en el teléfono).
    await act(async () => {
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
      window.dispatchEvent(new Event("offline"))
    })
    expect(await screen.findByText(/Sin señal · puedes registrar igual/)).toBeTruthy()
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    expect(await screen.findByText("Folio pendiente · KA-140")).toBeTruthy()
    expect(await screen.findByText(/Guardado en el teléfono\. Se envía solo cuando haya señal/)).toBeTruthy()
    expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))).toHaveLength(0)

    // Vuelve la señal: la cola se envía sola y la pantalla lo muestra.
    await act(async () => {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
      window.dispatchEvent(new Event("online"))
    })
    expect(await screen.findByText("Ya llegó a la plataforma.", {}, { timeout: 5_000 })).toBeTruthy()
    expect(screen.getByText("MP-BIO-0042 · KA-140")).toBeTruthy()
    await waitFor(() => expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))).toHaveLength(1))
    // Pasó de pendiente a enviado con la pantalla abierta: el ícono nuevo es el check que se dibuja, y el círculo avisa que cambió.
    const circle = document.querySelector(".saved .circ")!
    expect(circle.classList.contains("arrived")).toBe(true)
    expect(circle.classList.contains("pend")).toBe(false)
    expect(circle.querySelector("path.chk")).not.toBeNull()
  })

  it("firmar con una foto que ya no está en el teléfono vuelve a «Fotos», dice cuál falta y no encola el registro", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await signPreventive({
      // La foto de los filtros se pierde justo antes del último toque.
      beforeSign: async () => {
        for (const stored of await idbGetAll<StoredPhoto>(STORE.photos)) if (stored.kind === "filtros") await deletePhotos([stored.id])
      },
    })

    expect(await screen.findByText("Falta la foto de los filtros usados.")).toBeTruthy()
    expect(screen.getByText(/Paso 3 de 4/)).toBeTruthy()
    expect(await idbGetAll(STORE.queue)).toHaveLength(0)
    expect(calls.some((call) => call.url.endsWith("/sync/registros"))).toBe(false)
    // El borrador ya no apunta a la foto perdida: se vuelve a sacar y el registro sí se firma.
    await waitFor(async () => expect((await loadDraft("u-1", "P"))?.photos.filtros).toBeNull())
    fireEvent.change(screen.getByLabelText("Tomar foto de Filtros usados"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: "Foto: Filtros usados" })).toBeTruthy()
    click("Volver a revisar")
    click("Firmar y guardar")
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
  })

  it("«Salir» durante la firma no responde: el botón está apagado, el borrador no reaparece y las fotos del registro siguen", async () => {
    installServer({ online: true, recordsDown: true })
    await openAndDefinePin()
    const commit = holdCommit(commitGate)
    await signPreventive()

    // La firma ya empezó y el registro todavía no entra a la cola: «Salir» no abre nada.
    expect(screen.getByRole("button", { name: "Salir del registro" })).toHaveProperty("disabled", true)
    fireEvent.click(screen.getByRole("button", { name: "Salir del registro" }))
    expect(screen.queryByRole("alertdialog", { name: "¿Salir del registro?" })).toBeNull()

    commit.release()
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    await expectSignedWithPhotos()
  })

  it("con el diálogo de salir ya abierto, «Guardar y salir» y «Descartar registro» durante la firma tampoco hacen nada", async () => {
    installServer({ online: true, recordsDown: true })
    await openAndDefinePin()
    const commit = holdCommit(commitGate)
    // En el navegador el diálogo deja inerte lo de atrás, así que no se puede firmar con él abierto: este caso lo cubre la guarda.
    await signPreventive({
      beforeSign: async () => {
        click("Salir del registro")
        await screen.findByRole("alertdialog", { name: "¿Salir del registro?" })
      },
    })

    const dialog = screen.getByRole("alertdialog", { name: "¿Salir del registro?" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar y salir" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Descartar registro" }))
    commit.release()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    // Si «Guardar y salir» hubiera corrido, la app mostraría el aviso de avance guardado y volvería al inicio.
    expect(screen.queryByText("Avance guardado en este teléfono.")).toBeNull()
    await expectSignedWithPhotos()
  })
})
