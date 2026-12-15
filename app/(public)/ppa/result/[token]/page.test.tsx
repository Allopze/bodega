// @vitest-environment jsdom
/**
 * La página pública de resultado del PPA, lo que el trabajador ve:
 *  - F25: si el caso sigue esperando la autorización del supervisor, le dice que guarde la página y le da «Actualizar»
 *    y «Copiar enlace»; si ya puede empezar (o se resolvió), no le pide nada.
 *  - F26: siempre enlaza el reporte de incidentes, con la faena del PPA elegida.
 */
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ getPpaByToken: vi.fn() }))

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND") },
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock("@/lib/services/ppa", () => ({ getPpaByToken: mocks.getPpaByToken }))

import PpaResultPage from "./page"

function ppa(estado: string, extra: Record<string, unknown> = {}) {
  return {
    estado,
    worksiteId: "ws-faena-1",
    tipoTrabajo: "otro",
    triggeredReasons: ["faltan_controles"],
    supervisor: null,
    prevencionista: null,
    ...extra,
  }
}

async function renderResult(estado: string, extra: Record<string, unknown> = {}) {
  mocks.getPpaByToken.mockResolvedValue(ppa(estado, extra))
  render(await PpaResultPage({ params: Promise.resolve({ token: "tok" }) }))
}

beforeEach(() => mocks.getPpaByToken.mockReset())

describe("resultado del PPA para el trabajador", () => {
  it("detenido: dice que guarde la página y ofrece actualizar y copiar el enlace", async () => {
    await renderResult("detenido")
    expect(screen.getByText("Detenga el trabajo")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Guarda esta página" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Actualizar" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Copiar enlace" })).toBeTruthy()
  })

  it.each(["en_correccion", "pendiente_verificacion"])("%s: también espera la autorización", async (estado) => {
    await renderResult(estado)
    expect(screen.getByRole("heading", { name: "Guarda esta página" })).toBeTruthy()
  })

  it("en corrección: dice que corrija y avise al supervisor, y que esta misma página dirá cuándo puede empezar (no manda a repetir el PPA)", async () => {
    await renderResult("en_correccion")
    expect(screen.getByText("El supervisor solicitó correcciones")).toBeTruthy()
    expect(screen.getByText("Corrija lo indicado y avise a su supervisor. Cuando lo autoricen, esta misma página dirá que puede empezar.")).toBeTruthy()
    expect(screen.queryByText(/vuelva a realizar el PPA/)).toBeNull()
    expect(screen.getByRole("heading", { name: "Guarda esta página" })).toBeTruthy()
  })

  it.each(["autorizado", "aprobado_auto", "rechazado", "cancelado", "cerrado"])("%s: no pide guardar la página", async (estado) => {
    await renderResult(estado)
    expect(screen.queryByRole("heading", { name: "Guarda esta página" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Actualizar" })).toBeNull()
  })

  it("autorizado: dice que el supervisor autorizó y que puede empezar", async () => {
    await renderResult("autorizado")
    expect(screen.getByText("El supervisor autorizó el inicio")).toBeTruthy()
    expect(screen.getByText(/Puede iniciar el trabajo/)).toBeTruthy()
  })

  it.each(["detenido", "autorizado", "aprobado_auto", "rechazado"])("%s: enlaza el reporte de incidentes con la faena del PPA", async (estado) => {
    await renderResult(estado)
    expect(screen.getByText("¿Viste algo inseguro?")).toBeTruthy()
    const link = screen.getByRole("link", { name: "Repórtalo aquí" })
    expect(link.getAttribute("href")).toBe("/reportar-incidente?faena=ws-faena-1")
    // La dirección de esta página lleva el token del PPA: no puede viajar como Referer al canal de reporte.
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer")
  })

  it("«Hacer otro PPA» sigue ahí y es el único botón de salida hacia el formulario", async () => {
    await renderResult("detenido")
    expect(screen.getByRole("link", { name: "Hacer otro PPA" }).getAttribute("href")).toBe("/ppa")
  })

  it("un enlace revocado o inexistente sigue siendo 404", async () => {
    mocks.getPpaByToken.mockResolvedValue(null)
    await expect(PpaResultPage({ params: Promise.resolve({ token: "malo" }) })).rejects.toThrow("NEXT_NOT_FOUND")
  })
})
