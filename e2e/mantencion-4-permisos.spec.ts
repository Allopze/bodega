import { createHash, randomUUID } from "node:crypto"
import { expect, test, type APIRequestContext, type Page } from "@playwright/test"
import sharp from "sharp"
import { cerrarSesion, login } from "./helpers"
import type { MantCatalog, MantCatalogOthers } from "../lib/mantencion/contracts"

/**
 * §16 E2E 8 · Permisos en la UI y en la API del módulo de mantención.
 *
 * Corre después de las otras tres specs del módulo (`mantencion-1…3`), sobre el
 * estado que dejaron. Lo que prueba es que la frontera es el servidor:
 * - un mecánico no entra a las vistas de jefatura (ni a las órdenes de trabajo de la
 *   plataforma, que son del administrador de contrato y la jefatura) escribiendo la URL;
 * - la sincronización sin credencial, o con una revocada, se rechaza;
 * - el catálogo de un mecánico sólo trae los equipos de sus faenas;
 * - un registro en otra faena queda «fuera de faena» y el supervisor de
 *   Biodiversa no lo ve ni por la lista ni por su URL directa.
 */

test.describe.configure({ mode: "serial" })

const MEC2 = "mecanico2@e2e.chome.cl"
let foreignRecordId = ""
let mec2Token = ""

async function deviceToken(page: Page): Promise<string> {
  const response = await page.request.post("/api/mantencion/dispositivo", {
    data: { deviceId: randomUUID(), label: "E2E permisos" },
  })
  expect(response.status()).toBe(200)
  const body = await response.json() as { token: string }
  expect(body.token.length).toBeGreaterThan(20)
  return body.token
}

async function bearerGet<T>(request: APIRequestContext, token: string, path: string): Promise<{ status: number; body: T | null }> {
  const response = await request.get(path, { headers: { authorization: `Bearer ${token}` } })
  return { status: response.status(), body: response.status() === 200 ? await response.json() as T : null }
}

test("un mecánico no entra a las vistas de jefatura por URL (sí a sus órdenes de trabajo)", async ({ page }) => {
  await login(page, "mecanico1@e2e.chome.cl")
  for (const url of ["/mantencion/panel", "/mantencion/equipos", "/mantencion/equipos/nuevo", "/mantencion/pautas", "/mantencion/dispositivos"]) {
    // La página redirige a /forbidden desde el servidor, pero en una navegación ya en curso
    // la URL cambia después de que `goto` resuelve: lo que se verifica es lo que ve el mecánico.
    await page.goto(url)
    await expect(page.getByRole("heading", { name: "Sin permisos suficientes", level: 1 }), `${url} debe quedar bloqueada para un mecánico`).toBeVisible()
  }
  // Las órdenes de trabajo sí: el mecánico trabaja desde el PC las que tiene asignadas.
  // Sin pestaña en la URL, `/mantencion/ot` y `/mantencion/registros` redirigen a `?estado=` / `?revision=` DESPUÉS de servir el
  // esqueleto de carga (que ya trae el h1): con `loading.tsx` la redirección va por el cliente, no es un 307 (docs de `redirect`
  // en streaming). Un `goto` lanzado con esa redirección pendiente se aborta con `net::ERR_ABORTED`: en el CI, la primera visita a
  // /mantencion/registros tardaba más que la redirección de /mantencion/ot (la respuesta de la ruta en frío es lenta; se reprodujo
  // con 1,5 s de retardo en esa respuesta). Por eso el `goto` no espera `load` y se espera la URL final antes de seguir.
  await page.goto("/mantencion/ot", { waitUntil: "commit" })
  await expect(page).toHaveURL(/\/mantencion\/ot\?estado=/)
  await expect(page.getByRole("heading", { level: 1, name: "Órdenes de trabajo" })).toBeVisible()
  // La app del mecánico no está en el menú de la plataforma: es una PWA aparte.
  await page.goto("/mantencion/registros", { waitUntil: "commit" })
  await expect(page).toHaveURL(/\/mantencion\/registros\?revision=todos/)
  await expect(page.getByRole("heading", { level: 1, name: "Registros firmados" })).toBeVisible()
  await expect(page.getByRole("link", { name: "App del mecánico", exact: true })).toHaveCount(0)
  // «Ayuda» de Mantención sigue el permiso del Panel: el mecánico no la ve en el menú.
  await expect(page.getByRole("link", { name: "Ayuda", exact: true })).toHaveCount(0)
  await page.goto("/m/mantencion")
  await expect(page).toHaveURL(/\/m\/mantencion/)
  await cerrarSesion(page)
})

test("la sincronización exige credencial de dispositivo", async ({ request }) => {
  const anonymous = await request.get("/api/mantencion/sync/catalogo")
  expect(anonymous.status()).toBe(401)
  const forged = await request.get("/api/mantencion/sync/catalogo", { headers: { authorization: "Bearer credencial-inventada" } })
  expect(forged.status()).toBe(401)
  const post = await request.post("/api/mantencion/sync/registros", { data: {} })
  expect(post.status()).toBe(401)
  // Las operaciones de las órdenes de trabajo (ingreso, ítems, terminar) tampoco aceptan a un anónimo.
  const otPost = await request.post("/api/mantencion/sync/ot", { data: {} })
  expect(otPost.status()).toBe(401)
})

test("el catálogo del mecánico trae sólo sus faenas y un registro ajeno queda fuera de faena", async ({ page }) => {
  await login(page, MEC2)
  mec2Token = await deviceToken(page)

  const mine = await bearerGet<MantCatalog>(page.request, mec2Token, "/api/mantencion/sync/catalogo")
  expect(mine.status).toBe(200)
  expect(mine.body!.equipment.length).toBeGreaterThan(0)
  expect(new Set(mine.body!.equipment.map((equipment) => equipment.worksiteName))).toEqual(new Set(["Biodiversa"]))

  const others = await bearerGet<MantCatalogOthers>(page.request, mec2Token, "/api/mantencion/sync/catalogo?alcance=todos")
  expect(others.status).toBe(200)
  // La unidad es del equipo (2026-11-25): los camiones de Cholguan miden en horas, y en Cholguan ya no hay equipos en km.
  // Lo que se prueba es la faena ajena, no la unidad: sirve cualquier equipo de Cholguan.
  const target = others.body!.equipment.find((equipment) => equipment.worksiteName === "Cholguan")
  expect(target, "debe haber un equipo de Cholguan en la carga liviana").toBeTruthy()

  // Correctiva por API sobre un equipo de otra faena: foto primero, registro después.
  const photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#4b4f54" } }).jpeg().toBuffer()
  const photoId = randomUUID()
  const upload = await page.request.put(`/api/mantencion/sync/fotos/${photoId}`, {
    headers: { authorization: `Bearer ${mec2Token}` },
    multipart: {
      file: { name: "trabajo.jpg", mimeType: "image/jpeg", buffer: photo },
      meta: JSON.stringify({
        kind: "correctiva", sha256: createHash("sha256").update(photo).digest("hex"), width: 64, height: 48,
        stampedAt: new Date().toISOString(), takenAtExif: null, exif: null, deviceId: randomUUID(),
      }),
    },
  })
  expect(upload.status()).toBe(200)

  const catalog = mine.body!
  const lastReading = target!.readings[0]?.value ?? 0
  foreignRecordId = randomUUID()
  const registro = {
    id: foreignRecordId, kind: "C", vehicleId: target!.id, reading: lastReading + 50,
    workDate: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date()),
    signedAt: new Date().toISOString(), offlineSince: null, deviceId: randomUUID(), appVersion: "e2e",
    readingJumpConfirmed: false, duplicateConfirmed: false, correctsRecordId: null,
    photos: [{ id: photoId, kind: "correctiva" }],
    jobs: [{ workTypeId: catalog.workTypes[0]!.id, hours: 1.5, noParts: true, parts: [] }], oilIds: [], noOilChange: true,
    executor: { kind: "yo" }, description: "Cambio de manguera hidráulica E2E",
    inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null, driverIds: [catalog.drivers[0]!.id],
  }
  const created = await page.request.post("/api/mantencion/sync/registros", {
    headers: { authorization: `Bearer ${mec2Token}` },
    data: registro,
  })
  expect(created.status()).toBe(200)
  const body = await created.json() as { ok: boolean; folio: string; warnings: Array<{ code: string }> }
  expect(body.ok).toBe(true)
  expect(body.folio).toMatch(/^MC-CHO-\d{4}$/)
  expect(body.warnings.map((warning) => warning.code)).toContain("out_of_worksite")

  // Desde 2026-12-02 la OT la exige el SERVIDOR, no sólo la pantalla: una app con las reglas nuevas (`appRulesVersion` 2) que firma sin
  // OT recibe el rechazo con su mensaje y no se crea nada. El envío anterior —sin ese marcador, de una app o una cola antiguas—
  // sigue aceptándose (arriba, con su aviso): un registro firmado en campo nunca se pierde por esto.
  const sinOt = await page.request.post("/api/mantencion/sync/registros", {
    headers: { authorization: `Bearer ${mec2Token}` },
    data: { ...registro, id: randomUUID(), appRulesVersion: 2 },
  })
  expect(sinOt.status()).toBe(422)
  expect(await sinOt.json()).toMatchObject({ ok: false, code: "rejected", field: "workOrderId", message: "Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura." })
  await cerrarSesion(page)
})

test("el supervisor de Biodiversa no ve el registro de Cholguan ni por su URL", async ({ page }) => {
  await login(page, "supervisor@e2e.chome.cl")
  await page.goto("/mantencion/registros")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.getByText(/MC-CHO-/)).toHaveCount(0)
  // `notFound()` dentro de una respuesta en streaming llega con HTTP 200: lo que se verifica es
  // que la página no muestra el registro.
  await page.goto(`/mantencion/registros/${foreignRecordId}`)
  await expect(page.getByRole("heading", { name: "No encontramos este registro", level: 1 })).toBeVisible()
  await expect(page.getByText(/MC-CHO-/)).toHaveCount(0)
  await cerrarSesion(page)
})

test("jefatura ve la alerta fuera de faena y revoca la credencial del dispositivo", async ({ page }) => {
  await login(page, "jefe.mant@e2e.chome.cl")
  await page.goto(`/mantencion/registros/${foreignRecordId}`)
  // La alerta es un aviso en tipo oración (ya no una etiqueta «Fuera de faena»).
  await expect(page.getByText("Registrado fuera de la faena del equipo", { exact: true })).toBeVisible()

  await page.goto("/mantencion/dispositivos")
  // La app se reparte por QR desde jefatura: el enlace es el de la app instalable.
  await page.getByRole("button", { name: "Instalar app del mecánico", exact: true }).click()
  const instalar = page.getByRole("dialog", { name: "Instalar la app del mecánico" })
  await expect(instalar.getByAltText("Código QR para abrir la app de mantención en el teléfono")).toBeVisible()
  await expect(instalar.getByText(/\/m\/mantencion$/)).toBeVisible()
  await page.keyboard.press("Escape")
  // Una sección por persona (`role="group"`, con su correo) y, dentro, un renglón por dispositivo.
  const person = page.getByRole("group").filter({ hasText: MEC2 })
  const device = person.getByRole("listitem").filter({ has: page.getByRole("button", { name: /Desconectar/ }) }).first()
  await device.getByRole("button", { name: /Desconectar/ }).click()
  await page.getByRole("dialog").getByRole("button", { name: /Desconectar/ }).click()
  // El dispositivo revocado deja de ser «conectado» y pasa a «anteriores», plegado bajo la persona.
  const previous = person.locator("summary").filter({ hasText: /^Ver \d+ anterior(es)?$/ })
  await expect(previous).toBeVisible()
  await previous.click()
  await expect(person.getByRole("listitem").filter({ hasText: "Revocada" }).first()).toBeVisible()

  const revoked = await page.request.get("/api/mantencion/sync/catalogo", { headers: { authorization: `Bearer ${mec2Token}` } })
  expect(revoked.status()).toBe(401)
})
