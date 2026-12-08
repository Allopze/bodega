/**
 * El filtro "Sin factura" del listado de compras, aplicado al export.
 *
 * El chip del header exporta con el filtro puesto; sin propagarlo, el Excel
 * bajaba también las OC ya facturadas. El predicado es el mismo que usan la cola
 * operacional y el listado (`INVOICE_DUE_ORDER_STATUSES` + `orderHasNoInvoice`),
 * así que este test verifica que el export lo aplica de verdad contra la base y
 * no sólo que el parámetro llega.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import type { ExportFilters } from "@/lib/reports/export-module/types"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite es compatible en runtime; difiere sólo en el HKT del resultado.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

const { comprasList } = await import("@/lib/reports/export-module/compras")
const { comprasExportHref } = await import("@/lib/adquisiciones/compras-list-scope")
const { parseListParams } = await import("@/lib/adquisiciones/list-query")
const { ocCerradasSinFactura } = await import("@/lib/reports/export-module/oc-cerradas-sin-factura")

const now = "2026-07-25T12:00:00.000Z"

const session = {
  expires: "2099-01-01T00:00:00.000Z",
  user: {
    id: "user-export",
    name: "Compradora",
    email: "compradora@example.com",
    roles: ["administrador"],
    permissions: ["purchasing:view", "purchasing:send_order"],
    worksiteIds: [],
    primaryWorksiteId: null,
    avatarColor: null,
    isActive: true,
    isGlobal: true,
  },
} as Session

async function order(
  id: string, code: string, status: string, invoiceReconciliationStatus = "no_invoices",
  extra: { issuedAt?: string; deletedAt?: string; worksiteId?: string; supplierId?: string } = {},
) {
  await inMemoryDb.insert(schema.purchaseOrders).values({
    id, code, worksiteId: extra.worksiteId ?? "ws-export", supplierId: extra.supplierId ?? "sup-export", createdBy: "user-export",
    status, invoiceReconciliationStatus, netAmount: 100, taxAmount: 19, totalAmount: 119, createdAt: now, updatedAt: now,
    issuedAt: extra.issuedAt ?? null, deletedAt: extra.deletedAt ?? null,
  })
}

/**
 * Los filtros que arma `/api/reportes/export` con el enlace de la página (los
 * mismos nombres que lee la ruta: `status`, `from`, `to`, `faena`…). La ruta se
 * prueba aparte con el exportador simulado; acá importa qué filas salen.
 */
function filtersFromHref(href: string): ExportFilters {
  const sp = new URL(href, "http://x").searchParams
  const filters: ExportFilters = {}
  if (sp.get("from")) filters.fromDate = sp.get("from")!
  if (sp.get("to")) filters.toDate = sp.get("to")!
  if (sp.get("faena")) filters.worksiteId = sp.get("faena")!
  if (sp.get("proveedor")) filters.supplierId = sp.get("proveedor")!
  if (sp.get("status")) filters.status = sp.get("status")!
  if (sp.get("q")) filters.q = sp.get("q")!
  if (sp.get("factura") === "pendiente") filters.invoicePending = true
  return filters
}

/** Los códigos que baja el Excel de `/compras` con estos parámetros de la lista. */
async function exportedCodes(listQuery: Record<string, string>, who: Session = session) {
  const href = comprasExportHref(parseListParams(listQuery))
  const report = await comprasList(who, filtersFromHref(href), 100)
  return report.rows.map((row) => String(row[0])).sort()
}

describe("export de compras con el filtro de facturas pendientes", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await inMemoryDb.insert(schema.worksites).values({
      id: "ws-export", name: "Faena export", code: "FE-01", isActive: true, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.suppliers).values({
      id: "sup-export", name: "Proveedor export", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.users).values({
      id: "user-export", name: "Compradora", email: "compradora@example.com",
      hashedPassword: "hash", createdAt: now, updatedAt: now,
    })

    await order("oc-sin-factura", "OC-EXPORT-0001", "received")       // debe salir
    await order("oc-con-factura", "OC-EXPORT-0002", "received", "matched")
    await order("oc-recien-enviada", "OC-EXPORT-0003", "sent")        // aún no corresponde
    await order("oc-cerrada", "OC-EXPORT-0004", "closed")             // ya no admite trabajo
    await order("oc-cerrada-revision", "OC-EXPORT-0005", "closed", "needs_review")
    await order("oc-cerrada-aceptada", "OC-EXPORT-0006", "closed", "accepted_exception")

    // M10: la bandeja (borrador, anulada, eliminada) y la vista «OC emitidas»
    // (por día de emisión, en otra faena y con otro proveedor).
    await inMemoryDb.insert(schema.worksites).values({
      id: "ws-otra", name: "Faena otra", code: "FE-02", isActive: true, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.suppliers).values({
      id: "sup-sur", name: "Ferretería Sur", createdAt: now, updatedAt: now,
    })
    await order("oc-borrador", "OC-EXPORT-0101", "draft")
    await order("oc-anulada", "OC-EXPORT-0102", "cancelled")
    await order("oc-eliminada", "OC-EXPORT-0103-DELETED", "draft", "no_invoices", { deletedAt: now })
    await order("oc-emitida-nov", "OC-EXPORT-0104", "sent", "no_invoices", {
      issuedAt: "2026-11-10T15:00:00.000Z", supplierId: "sup-sur",
    })
    // Último día de la ventana: `hasta` es inclusivo.
    await order("oc-emitida-fin-nov", "OC-EXPORT-0105", "received", "matched", {
      issuedAt: "2026-11-30T20:00:00.000Z", worksiteId: "ws-otra",
    })
    await order("oc-emitida-oct", "OC-EXPORT-0106", "sent", "no_invoices", { issuedAt: "2026-10-31T12:00:00.000Z" })

    await inMemoryDb.insert(schema.purchaseOrderInvoices).values([
      {
        id: "inv-export", purchaseOrderId: "oc-con-factura", invoiceNumber: "000123", amount: 119,
        fileName: "f.pdf", filePath: "storage/purchase-orders/f.pdf", uploadedBy: "user-export", uploadedAt: now,
      }, {
        id: "inv-review", purchaseOrderId: "oc-cerrada-revision", invoiceNumber: "000124", amount: 120,
        fileName: "review.pdf", filePath: "storage/purchase-orders/review.pdf", uploadedBy: "user-export", uploadedAt: now,
      }, {
        id: "inv-accepted", purchaseOrderId: "oc-cerrada-aceptada", invoiceNumber: "000125", amount: 120,
        fileName: "accepted.pdf", filePath: "storage/purchase-orders/accepted.pdf", uploadedBy: "user-export", uploadedAt: now,
      },
    ])
  })

  afterAll(async () => {
    await pg.close()
  })

  // M10: el Excel baja la lista que se ve. Sin filtros, `/compras` es la
  // bandeja (borradores y anuladas, sin eliminadas); antes el export bajaba
  // todas las OC, también las emitidas y las eliminadas con su código interno.
  it("sin filtros baja la bandeja que se ve: borradores y anuladas, sin eliminadas ni emitidas", async () => {
    expect(await exportedCodes({})).toEqual(["OC-EXPORT-0101", "OC-EXPORT-0102"])
    expect(await exportedCodes({ estado: "cancelled" })).toEqual(["OC-EXPORT-0102"])
  })

  it("la vista «OC emitidas» baja las emitidas de su ventana, con `hasta` inclusivo", async () => {
    expect(await exportedCodes({ estado: "emitidas", desde: "2026-11-01", hasta: "2026-11-30" }))
      .toEqual(["OC-EXPORT-0104", "OC-EXPORT-0105"])
    // Sin ventana: todas las emitidas, ninguna de la bandeja ni sin fecha de emisión.
    expect(await exportedCodes({ estado: "emitidas" }))
      .toEqual(["OC-EXPORT-0104", "OC-EXPORT-0105", "OC-EXPORT-0106"])
  })

  it("la vista «OC emitidas» respeta la faena elegida, el alcance del rol y la búsqueda por proveedor", async () => {
    const window = { estado: "emitidas", desde: "2026-11-01", hasta: "2026-11-30" }
    expect(await exportedCodes({ ...window, faena: "ws-otra" })).toEqual(["OC-EXPORT-0105"])
    expect(await exportedCodes({ ...window, q: "ferretería" })).toEqual(["OC-EXPORT-0104"])

    const faenaSession = {
      ...session,
      user: { ...session.user, roles: ["jefe_bodega"], isGlobal: false, worksiteIds: ["ws-export"], primaryWorksiteId: "ws-export" },
    } as Session
    expect(await exportedCodes(window, faenaSession)).toEqual(["OC-EXPORT-0104"])
  })

  it("incluye la OC cerrada con diferencias y excluye la aceptada y la cerrada sin factura", async () => {
    const report = await comprasList(session, { invoicePending: true }, 100)
    expect(report.rows.map((row) => row[0])).toEqual(expect.arrayContaining(["OC-EXPORT-0001", "OC-EXPORT-0005"]))
    expect(report.rows.map((row) => row[0])).not.toEqual(expect.arrayContaining(["OC-EXPORT-0004", "OC-EXPORT-0006"]))
    const reviewRow = report.rows.find((row) => row[0] === "OC-EXPORT-0005")
    expect(report.headers).toContain("Conciliación")
    expect(reviewRow?.[7]).toBe("Revisión requerida")
  })

  // Una OC cerrada sale de la cola operacional, así que cerrarla sin respaldo
  // tributario no deja rastro en pantalla: este reporte es el que lo audita.
  it("audita las OC cerradas sin factura con el motivo del cierre", async () => {
    await inMemoryDb.insert(schema.statusHistory).values({
      id: "sh-export", entityType: "purchase_order", entityId: "oc-cerrada",
      fromStatus: "received", toStatus: "closed", changedBy: "user-export",
      reason: "Servicio sin factura [Cierre sin conciliación de factura confirmado]",
      changedAt: now,
    })

    const report = await ocCerradasSinFactura(session, {}, 100)

    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]?.[0]).toBe("OC-EXPORT-0004")
    expect(String(report.rows[0]?.[5])).toContain("Cierre sin conciliación de factura confirmado")
  })
})
