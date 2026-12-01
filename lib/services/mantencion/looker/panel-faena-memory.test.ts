// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  PANEL_FAENA_COOKIE,
  PANEL_FAENA_COOKIE_PATH,
  parsePanelFaenaCookie,
  rememberPanelFaena,
  withRememberedFaenaHref,
} from "./panel-faena-memory"

describe("parsePanelFaenaCookie", () => {
  it("lee una faena y varias separadas por coma, sin repetidos ni espacios", () => {
    expect(parsePanelFaenaCookie("ws-1")).toEqual(["ws-1"])
    expect(parsePanelFaenaCookie("ws-1,%20ws-2 ,ws-1")).toEqual(["ws-1", "ws-2"])
  })

  it("descarta lo que no parece un id y no falla con una cookie rota", () => {
    expect(parsePanelFaenaCookie(undefined)).toEqual([])
    expect(parsePanelFaenaCookie("")).toEqual([])
    expect(parsePanelFaenaCookie("<script>,ws-1")).toEqual(["ws-1"])
    expect(parsePanelFaenaCookie("%E0%A4%A")).toEqual([])
  })

  it("tiene un tope de faenas recordadas", () => {
    const many = Array.from({ length: 50 }, (_, i) => `ws-${i}`).join(",")
    expect(parsePanelFaenaCookie(many)).toHaveLength(20)
  })
})

describe("withRememberedFaenaHref", () => {
  it("pone la faena recordada y conserva el resto de los parámetros", () => {
    expect(withRememberedFaenaHref("/mantencion/panel", { pestana: "correctivo", unidad: "h", desde: "2026-11-01", page: ["2", "3"] }, ["ws-2"]))
      .toBe("/mantencion/panel?pestana=correctivo&unidad=h&desde=2026-11-01&page=2&page=3&faena=ws-2")
  })
})

describe("rememberPanelFaena (navegador)", () => {
  // jsdom sólo guarda una cookie con `Path` igual a la página: la URL es la del Panel.
  beforeAll(() => {
    window.history.replaceState({}, "", PANEL_FAENA_COOKIE_PATH)
  })
  afterEach(() => {
    rememberPanelFaena([])
  })

  it("escribe la cookie del Panel con su ruta y la borra con una lista vacía", () => {
    rememberPanelFaena(["ws-1", "ws-2"])
    expect(document.cookie).toContain(`${PANEL_FAENA_COOKIE}=ws-1%2Cws-2`)
    rememberPanelFaena([])
    expect(document.cookie).not.toContain(`${PANEL_FAENA_COOKIE}=ws-1`)
  })

  it("no escribe ids que no parecen tales", () => {
    rememberPanelFaena(["mala id con espacios"])
    expect(document.cookie).not.toContain(PANEL_FAENA_COOKIE)
  })
})
