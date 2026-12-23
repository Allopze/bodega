import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { DIR_DATA } from "../config"
import {
  abrirContextoCuenta,
  borrarPerfil,
  guardarStorageState,
  haySesionGuardada,
  motorParaConcesionaria,
  prepararPerfil,
} from "../navegador/lanzador"
import { conNavegador } from "./navegador"

const cuentaId = `prueba_navegador_${process.pid}_${Date.now()}`
let dirDescargas = ""

beforeAll(() => {
  // En tests usamos el Chromium que instala Patchright, no el Chrome del sistema.
  process.env.PEAJES_CANAL_CHROME = "chromium"
  dirDescargas = mkdtempSync(join(tmpdir(), "peajes-descargas-"))
})

afterAll(() => {
  borrarPerfil(cuentaId)
  rmSync(dirDescargas, { recursive: true, force: true })
  delete process.env.PEAJES_CANAL_CHROME
})

describe.skipIf(!conNavegador || !process.env.PEAJES_PRUEBA_VENTANA)("perfil persistente por cuenta", () => {
  it("conserva cookies entre contextos", async () => {
    const { context: ctx1 } = await abrirContextoCuenta(cuentaId, { concesionaria: "ruta_sur", dirDescargas })
    const page1 = ctx1.pages()[0] ?? (await ctx1.newPage())
    await page1.goto("about:blank")
    // Cookie de sesión (sin `expires`): Chrome no la conserva al cerrar, pero
    // `storageState` sí la guarda y la restaura en el próximo contexto.
    await ctx1.addCookies([{ name: "prueba_persistencia", value: "ok", domain: ".example.com", path: "/" }])
    await guardarStorageState(ctx1, cuentaId)
    await ctx1.close()

    const { context: ctx2 } = await abrirContextoCuenta(cuentaId, { concesionaria: "ruta_sur", dirDescargas })
    try {
      const cookies = await ctx2.cookies("https://example.com")
      expect(cookies.some((c) => c.name === "prueba_persistencia" && c.value === "ok")).toBe(true)
      expect(haySesionGuardada(cuentaId)).toBe(true)
    } finally {
      await ctx2.close()
    }
  }, 60_000)

  it("restaura el almacenamiento local una sola vez: no repone una sesión cerrada", async () => {
    const abrir = async () => {
      const { context: ctx } = await abrirContextoCuenta(cuentaId, { concesionaria: "ruta_sur", dirDescargas })
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      await page.route("https://portal.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<p>portal</p>" }))
      await page.goto("https://portal.test/")
      return { ctx, page, token: () => page.evaluate(() => localStorage.getItem("token")) }
    }
    const a = await abrir()
    await a.page.evaluate(() => localStorage.setItem("token", "viejo"))
    await guardarStorageState(a.ctx, cuentaId)
    await a.page.evaluate(() => localStorage.clear())
    await a.ctx.close()

    const b = await abrir()
    try {
      expect(await b.token()).toBe("viejo")
      await b.page.evaluate(() => localStorage.clear())
      await b.page.goto("about:blank")
      await b.page.goto("https://portal.test/mi-cuenta")
      expect(await b.token()).toBeNull()
    } finally {
      await b.ctx.close()
    }
  }, 60_000)
})

describe("perfil y motor de cada cuenta", () => {
  it("conserva el perfil con las mismas credenciales y lo descarta si cambian", () => {
    prepararPerfil(cuentaId, "11111111-1", "una")
    writeFileSync(join(DIR_DATA, "perfiles", cuentaId, "storage-state.json"), "{}")
    prepararPerfil(cuentaId, "11111111-1", "una")
    expect(haySesionGuardada(cuentaId)).toBe(true)
    prepararPerfil(cuentaId, "11111111-1", "otra")
    expect(haySesionGuardada(cuentaId)).toBe(false)
  })

  it("elige Camoufox sólo para los portales con Turnstile", () => {
    expect(motorParaConcesionaria("costanera_norte")).toBe("camoufox")
    expect(motorParaConcesionaria("vespucio_sur")).toBe("camoufox")
    expect(motorParaConcesionaria("ruta_sur")).toBe("patchright")
  })
})
