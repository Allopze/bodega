/**
 * La cola tenía dos filas que el usuario no podía leer:
 *
 *  - Una solicitud se titulaba con su propio código, y la fila mostraba
 *    "SOL-0030" arriba y "SOL-0030 · 6 ítems" abajo — el código dos veces y
 *    nada sobre lo que se pedía.
 *  - Dos ítems del mismo producto en la misma solicitud (dos tallas del mismo
 *    guante) producían dos filas de texto idéntico, indistinguibles entre sí.
 *
 * Estos casos fijan la identidad visible de ambas filas. Desde F65 la cola de Compras
 * es UNA fila por solicitud (no por ítem): los dos ítems del mismo producto ya no
 * compiten entre sí, pero el ítem único conserva cantidad y atributos en el subtítulo.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import path from "node:path"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const pgLiteDb = drizzle(pg, { schema })
const inMemoryDb = pgLiteDb as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const migrationsFolder = path.resolve(process.cwd(), "db/migrations")

import { getOperationalWorkCount, getOperationalWorkQueue } from "@/lib/services/operational-work-queue"

describe("operational work queue — identidad de la fila", () => {
  const now = "2026-08-08T12:00:00.000Z"
  const worksiteId = "ws-row-identity"

  function makeSession(permissions: string[]): Session {
    return {
      expires: "2099-01-01T00:00:00.000Z",
      user: {
        id: "user-row-identity", name: "Test", email: "row-identity@chome.cl",
        roles: [], permissions, worksiteIds: [worksiteId], primaryWorksiteId: worksiteId,
        avatarColor: null, isActive: true,
      },
    } as Session
  }

  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await inMemoryDb.insert(schema.worksites).values({
      id: worksiteId, name: "Faena Identidad", code: "ROW-ID", isActive: true, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.users).values({
      id: "user-row-identity", name: "Test", email: "row-identity@chome.cl",
      hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.productCategories).values({
      id: "cat-epp", name: "EPP", slug: "epp-row-identity", isEpp: true,
    })
    await inMemoryDb.insert(schema.products).values({
      id: "prod-guante", name: "Guante Activex Nitrilo Heavy Duty", sku: "GUA-001",
      categoryId: "cat-epp", unitOfMeasure: "par", isActive: true, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseRequests).values([
      {
        id: "req-varios", code: "SOL-VARIOS", worksiteId, requesterId: "user-row-identity",
        requestType: "epp", urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
      },
      {
        id: "req-unico", code: "SOL-UNICO", worksiteId, requesterId: "user-row-identity",
        requestType: "epp", urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
      },
      // Una solicitud por escenario de orden: cada una es UNA fila de la cola (F65).
      ...(["atrasado", "urgente", "critico", "mixta"] as const).map((name) => ({
        id: `req-${name}`, code: `SOL-${name.toUpperCase()}`, worksiteId, requesterId: "user-row-identity",
        requestType: "epp", urgency: "normal", status: "in_purchasing", createdAt: now, updatedAt: now,
      })),
    ])
    // Dos ítems del MISMO producto en la misma solicitud: el caso que producía
    // dos filas de texto idéntico en la cola de compras.
    await inMemoryDb.insert(schema.purchaseRequestItems).values([
      {
        id: "item-guante-l", requestId: "req-varios", productId: "prod-guante",
        quantity: 12, unitOfMeasure: "par", status: "approved", sortOrder: 0, createdAt: now, updatedAt: now,
      },
      {
        id: "item-guante-xl", requestId: "req-varios", productId: "prod-guante",
        quantity: 2.5, unitOfMeasure: "par", status: "approved", sortOrder: 1, createdAt: now, updatedAt: now,
      },
      {
        id: "item-buzo", requestId: "req-varios", productNameFree: "Buzo Tyvek Dupont",
        quantity: 4, unitOfMeasure: "unidad", status: "approved", sortOrder: 2, createdAt: now, updatedAt: now,
      },
      {
        id: "item-solo", requestId: "req-unico", productId: "prod-guante",
        quantity: 1, unitOfMeasure: "par", status: "approved", sortOrder: 0, createdAt: now, updatedAt: now,
      },
      // Lo que NO se compra no cuenta en la fila: un ítem aún por aprobar y otro ya cubierto por una OC activa.
      {
        id: "item-sin-aprobar", requestId: "req-varios", productNameFree: "Faja lumbar",
        quantity: 1, unitOfMeasure: "unidad", status: "requested", sortOrder: 3, createdAt: now, updatedAt: now,
      },
      {
        id: "item-ya-en-oc", requestId: "req-varios", productNameFree: "Lentes de seguridad",
        quantity: 1, unitOfMeasure: "unidad", status: "approved", sortOrder: 4, createdAt: now, updatedAt: now,
      },
      // El escenario que motivó cambiar el orden por defecto: una tarea normal
      // muy atrasada contra una alta que todavía no vence.
      {
        id: "item-atrasado", requestId: "req-atrasado", productNameFree: "Casco atrasado",
        quantity: 1, unitOfMeasure: "unidad", status: "approved", urgency: "normal",
        requiredDate: "2026-01-15", sortOrder: 0, createdAt: now, updatedAt: now,
      },
      {
        id: "item-urgente", requestId: "req-urgente", productNameFree: "Arnés al día",
        quantity: 1, unitOfMeasure: "unidad", status: "approved", urgency: "high",
        requiredDate: "2099-01-15", sortOrder: 0, createdAt: now, updatedAt: now,
      },
      // F15: la solicitud que nace de una nota con el equipo detenido es crítica y NO trae fecha requerida. El id va al final del
      // alfabeto y comparte `created_at` con las demás: sin el desempate por prioridad quedaba detrás de toda tarea sin fecha.
      {
        id: "zz-critico-sin-fecha", requestId: "req-critico", productNameFree: "Bomba hidráulica (equipo detenido)",
        quantity: 1, unitOfMeasure: "unidad", status: "approved", urgency: "critical",
        sortOrder: 0, createdAt: now, updatedAt: now,
      },
      // F65: una solicitud con ítems de urgencia y fecha distintas: la fila toma la más urgente de cada una.
      {
        id: "mixta-normal", requestId: "req-mixta", productNameFree: "Guantes de cuero",
        quantity: 2, unitOfMeasure: "par", status: "approved", urgency: "normal", requiredDate: "2099-06-01", sortOrder: 0, createdAt: now, updatedAt: now,
      },
      {
        id: "mixta-alta", requestId: "req-mixta", productNameFree: "Respirador",
        quantity: 1, unitOfMeasure: "unidad", status: "pending_purchase", urgency: "high", requiredDate: "2099-03-01", sortOrder: 1, createdAt: now, updatedAt: now,
      },
      {
        id: "mixta-critico", requestId: "req-mixta", productNameFree: "Extintor",
        quantity: 1, unitOfMeasure: "unidad", status: "approved", urgency: "critical", sortOrder: 2, createdAt: now, updatedAt: now,
      },
    ])
    // Una OC activa que ya cubre «Lentes de seguridad»: ese ítem sale de la fila de su solicitud.
    await inMemoryDb.insert(schema.suppliers).values({ id: "sup-row-identity", name: "Proveedor identidad", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.purchaseOrders).values({
      id: "oc-row-identity", code: "OC-ROW-ID", worksiteId, supplierId: "sup-row-identity", createdBy: "user-row-identity",
      status: "sent", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseOrderItems).values({
      id: "oci-row-identity", purchaseOrderId: "oc-row-identity", requestItemId: "item-ya-en-oc",
      productNameFree: "Lentes de seguridad", quantity: 1, unitOfMeasure: "unidad", status: "issued",
    })
    // Borradores propios (CQ-1: la única fila de «solicitudes» en la cola), con los mismos productos.
    await inMemoryDb.insert(schema.purchaseRequests).values([
      { id: "req-b-varios", code: "SOL-BVARIOS", worksiteId, requesterId: "user-row-identity", requestType: "epp", urgency: "normal", status: "draft", createdAt: now, updatedAt: now },
      { id: "req-b-unico", code: "SOL-BUNICO", worksiteId, requesterId: "user-row-identity", requestType: "epp", urgency: "normal", status: "draft", createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.purchaseRequestItems).values([
      ...[0, 1, 2, 3, 4].map((n) => ({
        id: `item-b-${n}`, requestId: "req-b-varios", productId: "prod-guante", quantity: 1, unitOfMeasure: "par",
        status: "requested", sortOrder: n, createdAt: now, updatedAt: now,
      })),
      { id: "item-b-unico", requestId: "req-b-unico", productId: "prod-guante", quantity: 1, unitOfMeasure: "par", status: "requested", sortOrder: 0, createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.requestItemAttributes).values([
      { id: "attr-l", requestItemId: "item-guante-l", attributeName: "Talla", value: "L" },
      { id: "attr-xl", requestItemId: "item-guante-xl", attributeName: "Talla", value: "XL" },
      { id: "attr-solo", requestItemId: "item-solo", attributeName: "Talla", value: "M" },
    ])
  })

  afterAll(async () => { await pg.close() })

  it("la solicitud se titula con su contenido y el resumen de lo que falta", async () => {
    const result = await getOperationalWorkQueue(makeSession(["requests:create"]), { module: "solicitudes" })
    const varios = result.items.find((item) => item.sourceId === "req-b-varios")
    expect(varios?.title).toBe("Completar Guante Activex Nitrilo Heavy Duty y 4 ítems más")
    // El código vive en `code`; el subtítulo ya no lo repite.
    expect(varios?.code).toBe("SOL-BVARIOS")
    expect(varios?.subtitle).toBe("")
  })

  it("una solicitud de un solo ítem no dice 'y 0 ítems más'", async () => {
    const result = await getOperationalWorkQueue(makeSession(["requests:create"]), { module: "solicitudes" })
    const unico = result.items.find((item) => item.sourceId === "req-b-unico")
    expect(unico?.title).toBe("Completar Guante Activex Nitrilo Heavy Duty")
  })

  // F65: Compras armaba una OC por solicitud y veía una fila por ítem, cada una con un solo ítem preseleccionado.
  it("la cola de Compras es una fila por solicitud, con sus ítems por comprar y el destino que los preselecciona", async () => {
    const result = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", limit: 100 })
    const rows = (requestId: string) => result.items.filter((item) => item.sourceId === requestId)
    expect(rows("req-varios")).toHaveLength(1)
    const varios = rows("req-varios")[0]
    // Tres ítems por comprar (los dos guantes y el buzo); el sin aprobar y el ya cubierto por una OC no cuentan.
    expect(varios).toMatchObject({
      id: "purchase_request:req-varios:create_order", sourceType: "purchase_request", actionKey: "create_order", code: "SOL-VARIOS",
      title: "Comprar Guante Activex Nitrilo Heavy Duty y 2 ítems más", subtitle: "", ctaLabel: "Crear orden de compra",
      href: `/compras/nueva?faena=${worksiteId}&solicitud=req-varios`,
    })
    // Ningún ítem de esa solicitud sigue como fila propia.
    expect(result.items.map((item) => item.sourceType)).not.toContain("purchase_request_item")
    expect(result.items.some((item) => ["item-guante-l", "item-guante-xl", "item-buzo"].includes(item.sourceId))).toBe(false)
  })

  it("una solicitud con un solo ítem por comprar conserva su cantidad y atributos en el subtítulo", async () => {
    const result = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", limit: 100 })
    const unico = result.items.find((item) => item.sourceId === "req-unico")
    expect(unico?.title).toBe("Comprar Guante Activex Nitrilo Heavy Duty")
    expect(unico?.subtitle).toBe("1 par · Talla M")
    expect(unico?.href).toBe(`/compras/nueva?faena=${worksiteId}&solicitud=req-unico`)
  })

  it("la fila toma la prioridad y el vencimiento más urgentes de sus ítems, y el aviso del menú cuenta lo mismo que la lista", async () => {
    const session = makeSession(["purchasing:create_order"])
    const result = await getOperationalWorkQueue(session, { module: "compras", limit: 100 })
    const mixta = result.items.find((item) => item.sourceId === "req-mixta")
    expect(mixta).toMatchObject({
      title: "Comprar Guantes de cuero y 2 ítems más", priority: "critical", sourceDueAt: "2099-03-01",
    })
    // Una sola fila por solicitud: mixta, varios, único, atrasado, urgente y crítico.
    expect(result.total).toBe(6)
    expect(await getOperationalWorkCount(session)).toBe(result.total)
  })

  // F65 (revisión): la fila nombra sólo el primer ítem, pero el buscador sigue encontrando la solicitud por cualquiera de los que tiene por comprar.
  it("buscar el nombre de un ítem que no es el primero encuentra la solicitud (Guantes y Respirador → «Respirador»)", async () => {
    const session = makeSession(["purchasing:create_order"])
    const result = await getOperationalWorkQueue(session, { module: "compras", q: "Respirador", limit: 100 })
    expect(result.items.map((item) => item.sourceId)).toEqual(["req-mixta"])
    // El título muestra sólo el primero: el ítem buscado no está a la vista, pero la fila se encuentra.
    expect(result.items[0]!.title).toBe("Comprar Guantes de cuero y 2 ítems más")
    expect(result.total).toBe(1)
    // Los atributos de un ítem que no es el primero también cuentan (talla XL del segundo guante de «varios»).
    const byAttribute = await getOperationalWorkQueue(session, { module: "compras", q: "Talla XL", limit: 100 })
    expect(byAttribute.items.map((item) => item.sourceId)).toEqual(["req-varios"])
    expect(await getOperationalWorkQueue(session, { module: "compras", q: "buzo tyvek", limit: 100 })).toMatchObject({ total: 1, items: [{ sourceId: "req-varios" }] })
  })

  it("la búsqueda no encuentra por ítems que la fila no cuenta: sin aprobar o ya cubiertos por una OC activa", async () => {
    const session = makeSession(["purchasing:create_order"])
    for (const q of ["Faja lumbar", "Lentes de seguridad"]) {
      expect((await getOperationalWorkQueue(session, { module: "compras", q, limit: 100 })).total).toBe(0)
    }
  })

  it("las filas de Compras no tienen dueño nominal: «Mías» y «Del equipo» muestran lo mismo", async () => {
    const session = makeSession(["purchasing:create_order"])
    const mine = await getOperationalWorkQueue(session, { module: "compras", limit: 100, view: "mine" })
    const team = await getOperationalWorkQueue(session, { module: "compras", limit: 100, view: "team" })
    expect(team.items.map((item) => item.id)).toEqual(mine.items.map((item) => item.id))
    expect(mine.summary.otherCount).toBe(0)
  })

  // Ordenando por prioridad, lo más atrasado quedaba enterrado bajo tareas que
  // aún no vencían sólo porque su etiqueta decía "Alta": la columna de
  // vencimiento gritaba una cosa y el orden de la lista decía otra.
  it("sin criterio explícito, lo más atrasado va primero aunque su prioridad sea normal", async () => {
    const result = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras" })
    const ids = result.items.map((item) => item.sourceId)
    expect(ids[0]).toBe("req-atrasado")
    expect(ids.indexOf("req-atrasado")).toBeLessThan(ids.indexOf("req-urgente"))
  })

  it("entre las tareas sin fecha, la crítica va primero con el orden por vencimiento (F15), y el cursor no pierde ni repite filas", async () => {
    const full = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", sort: "due", limit: 100 })
    const ids = full.items.map((item) => item.sourceId)
    const firstWithoutDate = full.items.findIndex((item) => item.sourceDueAt === null)
    // Las que vencen siguen primero; la crítica sin fecha encabeza a las que no tienen.
    expect(ids.indexOf("req-atrasado")).toBeLessThan(firstWithoutDate)
    expect(ids[firstWithoutDate]).toBe("req-critico")
    expect(ids.indexOf("req-critico")).toBeLessThan(ids.indexOf("req-varios"))

    const paged: string[] = []
    let cursor: string | undefined
    for (let guard = 0; guard < 20; guard += 1) {
      const page = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", sort: "due", limit: 2, cursor })
      paged.push(...page.items.map((item) => item.sourceId))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(paged).toEqual(ids)
  })

  it("pedir orden por prioridad explícitamente sigue funcionando", async () => {
    const result = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", sort: "priority" })
    const ids = result.items.map((item) => item.sourceId)
    expect(ids.indexOf("req-urgente")).toBeLessThan(ids.indexOf("req-atrasado"))
  })

  it("el buscador encuentra la solicitud de un solo ítem por su atributo, no sólo por el producto", async () => {
    const result = await getOperationalWorkQueue(makeSession(["purchasing:create_order"]), { module: "compras", q: "Talla M" })
    expect(result.items.map((item) => item.sourceId)).toEqual(["req-unico"])
  })
})
