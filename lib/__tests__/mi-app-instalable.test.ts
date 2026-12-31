/** `/mi` como app instalable: el manifiesto, sus íconos y el ingreso tienen que quedar dentro del mismo alcance. */
import fs from "node:fs"
import path from "node:path"
import { NextRequest } from "next/server"
import sharp from "sharp"
import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => { process.env.AUTH_SECRET = "secreto-de-prueba-con-largo-suficiente" })
vi.mock("@/db", () => ({ db: {} }))

const { default: proxy } = await import("@/proxy")
const manifest = JSON.parse(fs.readFileSync(path.resolve("public/mi-manifest.json"), "utf8")) as {
  start_url: string; scope: string; display: string; icons: { src: string; sizes: string }[]
}
const visit = async (url: string) => {
  const response = await proxy(new NextRequest(`https://chome.test${url}`)) as Response
  const location = response.headers.get("location")
  return location ? new URL(location) : null
}

describe("Mi Chome", () => {
  it("el teléfono la puede instalar: abre en su alcance, como app, y cada ícono mide lo que dice", async () => {
    expect(manifest).toMatchObject({ start_url: "/mi", scope: "/mi", display: "standalone" })
    for (const icon of manifest.icons) {
      const { width, height } = await sharp(path.join("public", icon.src)).metadata()
      expect(`${width}x${height}`, icon.src).toBe(icon.sizes)
    }
  })

  it("sin sesión no se sale de la app: entra por su propio ingreso y después sigue el aviso que tocó", async () => {
    for (const url of ["/mi", "/mi/solicitudes/a-1"]) {
      const login = await visit(url)
      expect(login?.pathname).toBe("/mi/entrar")
      expect(login?.searchParams.get("callbackUrl")).toBe(url)
    }
    expect(await visit("/mi/entrar")).toBeNull()
  })

  it("lo que sólo empieza parecido va al ingreso de la plataforma", async () => {
    expect((await visit("/mis-cosas"))?.pathname).toBe("/login")
  })
})
