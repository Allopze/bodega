import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type Page } from "patchright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  elegirTeselas,
  esConsignaDinamica,
  firmaTablero,
  gridDelTablero,
  marcarTeselas,
  seleccionActual,
  tableroSinCambios,
} from "../captcha/vision"
import {
  actualizarTablero4x4,
  archivarTablero4x4,
  registrarEventoImagen,
} from "../captcha/metricas_imagenes"
import { conNavegador } from "./navegador"

const IMG = "data:image/gif;base64,R0lGODlhAQABAAAAACw="

function tableroHtml(celdas: number, consigna = "Selecciona todas las imágenes con autobuses"): string {
  const lado = Math.round(Math.sqrt(celdas))
  const filas = Array.from({ length: lado }, (_, fila) =>
    `<tr>${Array.from({ length: lado }, (_, col) =>
      `<td style="width:40px;height:40px"><img src="${IMG}" style="width:40px;height:40px;top:-${fila * 100}%;left:-${col * 100}%"></td>`,
    ).join("")}</tr>`,
  ).join("")
  return `<div class="rc-imageselect-desc-wrapper">${consigna}</div><div id="rc-imageselect-target"><table><tbody>${filas}</tbody></table></div>`
}

let browser: Browser
let page: Page

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
  page = await browser.newPage()
}, 30_000)

afterAll(async () => {
  await page?.close().catch(() => {})
  await browser?.close().catch(() => {})
}, 30_000)

beforeEach(() => {
  vi.stubEnv("CAPTCHA_METRICAS", "auto")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe.skipIf(!conNavegador)("manejo de tableros 4×4", () => {
  it("detecta el lado del tablero por cantidad de celdas", async () => {
    const frame = page.mainFrame()
    await page.setContent(tableroHtml(9))
    expect(await gridDelTablero(frame)).toBe(3)

    await page.setContent(tableroHtml(16))
    expect(await gridDelTablero(frame)).toBe(4)

    await page.setContent("<div>sin tablero</div>")
    expect(await gridDelTablero(frame)).toBeUndefined()
  })

  it("la firma cubre todas las celdas y la consigna, no solo la primera imagen", async () => {
    const frame = page.mainFrame()
    await page.setContent(tableroHtml(16))
    const firma = await firmaTablero(frame)
    expect(firma).toBeTruthy()
    expect(await tableroSinCambios(frame, firma!)).toBe(true)

    // Cambiar una celda que no es la primera debe invalidar la firma.
    await page.evaluate(() => {
      const imgs = [...document.querySelectorAll("#rc-imageselect-target td img")]
      const img = imgs[10] as HTMLImageElement
      img.style.left = "-300%"
    })
    expect(await tableroSinCambios(frame, firma!)).toBe(false)

    await page.setContent(tableroHtml(16))
    const firma2 = await firmaTablero(frame)
    await page.evaluate(() => {
      const desc = document.querySelector(".rc-imageselect-desc-wrapper")
      if (desc) desc.textContent = "Selecciona todas las imágenes con taxis"
    })
    expect(await tableroSinCambios(frame, firma2!)).toBe(false)
  })

  it("seleccionActual usa el orden del td y no depende del id", async () => {
    const frame = page.mainFrame()
    await page.setContent(tableroHtml(16))
    await page.evaluate(() => {
      const tds = [...document.querySelectorAll("#rc-imageselect-target td")] as HTMLElement[]
      tds.forEach((td, i) => {
        td.id = `id-raro-${15 - i}`
      })
      tds[2]!.classList.add("rc-imageselect-tileselected")
      const span = document.createElement("span")
      span.className = "rc-imageselect-tileselected"
      tds[9]!.appendChild(span)
      tds[14]!.classList.add("rc-imageselect-dynamic-selected")
    })
    expect(await seleccionActual(frame)).toEqual([2, 9, 14])
  })

  it("marcarTeselas clickea las casillas correctas y se leen por índice", async () => {
    const frame = page.mainFrame()
    await page.setContent(
      `${tableroHtml(16)}<script>
        document.querySelectorAll("#rc-imageselect-target td").forEach((td) => {
          td.addEventListener("click", () => td.classList.toggle("rc-imageselect-tileselected"))
        })
      </script>`,
    )
    await marcarTeselas(frame, [1, 5, 14])
    expect(await seleccionActual(frame)).toEqual([1, 5, 14])

    await page.setContent(tableroHtml(16))
    const firmaIncorrecta = "firma-que-no-corresponde"
    await marcarTeselas(frame, [0, 1], { firma: firmaIncorrecta })
    expect(await seleccionActual(frame)).toEqual([])
  })

  it("aplica umbrales 4×4 configurables sin cambiar los defaults", () => {
    const clases: [string, number][][] = Array.from({ length: 16 }, () => [["Other", 0.9]])
    clases[2] = [["Bus", 0.45], ["Other", 0.4]] // por debajo de 0.58
    clases[5] = [["Other", 0.6], ["Bus", 0.3]] // segundo con 0.30, por debajo de 0.35

    expect(elegirTeselas(clases, "Bus")).toEqual([])
    expect(elegirTeselas(clases, "Bus", 0.4, 0.25, { dominante: 0.45, segundo: 0.25 })).toEqual([2, 5])
  })

  it("reconoce consignas dinámicas en español e inglés", () => {
    expect(esConsignaDinamica("Haz clic en verificar cuando ya no quede ninguna")).toBe(true)
    expect(esConsignaDinamica("Click verify once there are none left")).toBe(true)
    expect(esConsignaDinamica("Selecciona todas las imágenes con autobuses")).toBe(false)
  })
})

describe.skipIf(!conNavegador)("métricas y banco de tableros 4×4", () => {
  it("registra eventos JSONL y respeta CAPTCHA_METRICAS=off", () => {
    const dir = mkdtempSync(join(tmpdir(), "captcha-metricas-"))
    try {
      const archivo = join(dir, "metricas-imagenes.jsonl")
      vi.stubEnv("CAPTCHA_METRICAS_ARCHIVO", archivo)
      registrarEventoImagen({
        fecha: "2026-12-22T00:00:00.000Z",
        portal: "Costa Arauco",
        grid: 4,
        consigna: "consigna",
        objetivo: "autobuses",
        indices: [1, 2],
        resultado: "rechazado",
        duracionMs: 1200,
      })
      const lineas = readFileSync(archivo, "utf8").trim().split("\n")
      expect(lineas).toHaveLength(1)
      expect(JSON.parse(lineas[0]!)).toMatchObject({ grid: 4, resultado: "rechazado", indices: [1, 2] })

      vi.stubEnv("CAPTCHA_METRICAS", "off")
      registrarEventoImagen({
        fecha: "2026-12-22T00:00:01.000Z",
        portal: "Costa Arauco",
        grid: 4,
        consigna: "consigna",
        objetivo: "autobuses",
        indices: [],
        resultado: "rechazado",
      })
      expect(readFileSync(archivo, "utf8").trim().split("\n")).toHaveLength(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("archiva tableros 4×4, poda por tope y actualiza el resultado", () => {
    const dir = mkdtempSync(join(tmpdir(), "captcha-archivo-"))
    try {
      vi.stubEnv("CAPTCHA_MAX_TABLEROS_4X4", "2")
      const meta = {
        portal: "Costa Arauco",
        grid: 4,
        consigna: "consigna",
        objetivo: "autobuses",
        firma: "f",
        celdas: [],
      }
      const archivos = [0, 1, 2].map((i) => {
        const arch = archivarTablero4x4(dir, Buffer.from(`imagen-${i}`), meta)
        expect(arch).toBeTruthy()
        utimesSync(arch!.json, new Date(1_000 + i * 1_000), new Date(1_000 + i * 1_000))
        return arch!
      })
      const dir4x4 = join(dir, "4x4")
      expect(readdirSync(dir4x4).filter((f) => f.endsWith(".json"))).toHaveLength(2)
      expect(readFileSync(archivos[2]!.imagen)).toEqual(Buffer.from("imagen-2"))

      actualizarTablero4x4(dir, archivos[2]!.id, { resultado: "aceptado", indices: [3, 4] })
      const sidecar = JSON.parse(readFileSync(archivos[2]!.json, "utf8"))
      expect(sidecar).toMatchObject({ resultado: "aceptado", indices: [3, 4] })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
