/**
 * Pantallas de Solicitudes, compras, bodega, facturación y sus maestros.
 *
 * Ids `dev-pc-*`; los que alimentan vistas «del mes» llevan el período. Todo lo
 * que mueve existencias deja su movimiento dentro de la misma transacción.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import type { PgInsertValue, PgTable } from "drizzle-orm/pg-core"
import * as schema from "../../../db/schema"
import { nextCodeTx } from "@/lib/code-sequences"
import { persistPurchaseOrderInvoiceReconciliationTx } from "@/lib/services/purchasing-module/invoice-reconciliation-service"
import { addDays, dateOnly, daysAgo, shortHash, type Db, type SeedContext, type SeedResult } from "../shared"

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]
type Worksite = SeedContext["base"]["worksites"][number]

type Ctx = SeedContext & {
  tally: { inserted: number; skipped: number; notes: string[] }
  office: string | null
  codEmp: string
}

const IVA = 0.19

async function add<T extends PgTable>(ctx: Ctx, table: T, rows: T["$inferInsert"][], client: Db | Tx = ctx.db): Promise<number> {
  if (rows.length === 0) return 0
  if (!ctx.apply) {
    ctx.tally.skipped += rows.length
    return 0
  }
  const result = await client.insert(table).values(rows as PgInsertValue<T>[]).onConflictDoNothing().returning()
  const count = (result as unknown[]).length
  ctx.tally.inserted += count
  ctx.tally.skipped += rows.length - count
  return count
}

/** `YYYY-MM` de hace `offset` meses. */
function period(today: Date, offset: number): string {
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - offset, 1)).toISOString().slice(0, 7)
}

/** Un día de ese período que nunca queda en el futuro. */
function dayIn(today: Date, offset: number, day: number): string {
  const candidate = `${period(today, offset)}-${String(Math.min(day, 28)).padStart(2, "0")}`
  return notAfter(today, candidate)
}

const notAfter = (today: Date, day: string) => (day > dateOnly(today) ? dateOnly(today) : day)
const shift = (day: string, days: number) => dateOnly(addDays(new Date(`${day}T12:00:00Z`), days))
const at = (day: string, hour = 10) => `${day}T${String(hour + 3).padStart(2, "0")}:00:00.000Z`
const slug = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

/* ── Maestros ─────────────────────────────────────────────────────────────── */

async function seedContainers(ctx: Ctx) {
  const places = ["Patio de acopio", "Junto al taller", "Frente a la oficina de faena", "Sector de combustibles"]
  const statuses = ["operational", "operational", "observed", "operational", "out_of_service"] as const
  const notes: Record<string, string> = { observed: "Puerta con bisagra vencida, pendiente de soldadura.", out_of_service: "Piso corroído; no usar para almacenar." }
  const rows: (typeof schema.preventionContainers.$inferInsert)[] = []
  ctx.base.worksites.forEach((worksite, w) => {
    for (const n of [1, 2]) {
      const status = statuses[(w * 2 + n) % statuses.length]!
      rows.push({
        id: `dev-pc-cont-${worksite.id}-${n}`,
        worksiteId: worksite.id,
        code: `CNT-${worksite.code}-${n}`,
        location: places[(w + n) % places.length]!,
        status,
        notes: notes[status] ?? (n === 1 ? "Bodega de herramientas y EPP." : null),
        createdByUserId: ctx.actors.adminUserId,
        createdAt: at(dateOnly(daysAgo(ctx.today, 120 + w))),
        updatedAt: at(dateOnly(daysAgo(ctx.today, 20 + w))),
      })
    }
  })
  await add(ctx, schema.preventionContainers, rows)
}

async function seedContracts(ctx: Ctx) {
  const clients = await ctx.db.select().from(schema.clients).where(eq(schema.clients.isActive, true)).orderBy(asc(schema.clients.id))
  if (clients.length === 0) {
    ctx.tally.notes.push("sin clientes: no se crean contratos")
    return
  }
  const services = ["Cosecha y madereo", "Mantención de caminos", "Carguío y transporte", "Aseo industrial de planta", "Control de vegetación", "Apoyo de cuadrilla en patio"]
  const existing = await ctx.db.select().from(schema.contracts)
  const targets: Worksite[] = []
  for (const worksite of ctx.base.worksites) {
    if (existing.some((c) => c.worksiteId === worksite.id && !c.id.startsWith("dev-pc-"))) continue
    // La primera y una de cada tres quedan con dos contratos.
    targets.push(worksite)
    if (targets.length % 3 === 1) targets.push(worksite)
  }
  for (const [index, worksite] of targets.entries()) {
    const id = `dev-pc-contract-${worksite.id}-${index}`
    if (!ctx.apply || existing.some((c) => c.id === id)) continue
    await ctx.db.transaction(async (tx) => {
      await add(ctx, schema.contracts, [{
        id,
        code: await nextCodeTx(tx, "CTR", ctx.today.getUTCFullYear()),
        clientId: clients[index % clients.length]!.id,
        name: `${services[index % services.length]} ${worksite.name}`,
        worksiteId: worksite.id,
        clientPoNumber: `45000${31200 + index * 17}`,
        startDate: dateOnly(daysAgo(ctx.today, 300 - index * 9)),
        endDate: dateOnly(addDays(ctx.today, 120 + index * 45)),
        paymentTermsDays: 30,
        billingCycle: "monthly",
        periodAmount: 3_200_000 + index * 640_000,
        ownerUserId: ctx.actors.adminUserId,
        status: "active",
        createdAt: at(dateOnly(daysAgo(ctx.today, 300))),
        updatedAt: at(dateOnly(daysAgo(ctx.today, 30))),
      }], tx)
    })
  }
  await assignVehicles(ctx)
}

async function assignVehicles(ctx: Ctx) {
  const contracts = await ctx.db.select().from(schema.contracts).where(eq(schema.contracts.status, "active")).orderBy(asc(schema.contracts.id))
  const open = await ctx.db.select({ vehicleId: schema.contractVehicleAssignments.vehicleId }).from(schema.contractVehicleAssignments).where(isNull(schema.contractVehicleAssignments.validTo))
  const taken = new Set(open.map((r) => r.vehicleId))
  const rows: (typeof schema.contractVehicleAssignments.$inferInsert)[] = []
  const perWorksite = new Map<string, number>()
  for (const vehicle of [...ctx.base.fuelVehicles].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!vehicle.isActive || !vehicle.worksiteId) continue
    const options = contracts.filter((c) => c.worksiteId === vehicle.worksiteId)
    const seen = perWorksite.get(vehicle.worksiteId) ?? 0
    perWorksite.set(vehicle.worksiteId, seen + 1)
    // El cuarto equipo de cada faena queda sin contrato: la ficha muestra ambos grupos.
    if (taken.has(vehicle.id) || options.length === 0 || seen === 3) continue
    rows.push({
      id: `dev-pc-asig-${vehicle.id}`,
      contractId: options[seen % options.length]!.id,
      vehicleId: vehicle.id,
      validFrom: dateOnly(daysAgo(ctx.today, 150)),
      reason: "Destinado al servicio desde el inicio de temporada",
      createdByUserId: ctx.actors.adminUserId,
    })
  }
  await add(ctx, schema.contractVehicleAssignments, rows)
}

const EPP_ZONES: [RegExp, string][] = [[/casco/i, "cabeza"], [/lente|careta/i, "ojos_cara"], [/auditiv/i, "auditiva"], [/respirador|mascarilla/i, "respiratoria"], [/guante/i, "manos"], [/bot[ií]n|zapato/i, "pies"], [/arn[eé]s|eslinga/i, "caidas"]]

async function seedEppFamilies(ctx: Ctx) {
  const types = await ctx.db.select().from(schema.eppTypes)
  const groups = new Map<string, { categoryId: string; ids: string[] }>()
  for (const product of ctx.base.products) {
    if (!product.isEpp || !product.categoryId) continue
    const name = product.name.replace(/\s+(demo\s*)?\d+$/i, "").trim()
    const group = groups.get(name) ?? { categoryId: product.categoryId, ids: [] }
    group.ids.push(product.id)
    groups.set(name, group)
  }
  const brands = ["3M", "MSA", "Steelpro", "Ansell"]
  const candidates = [...groups].filter(([, g]) => g.ids.length > 1).sort(([a], [b]) => a.localeCompare(b, "es")).slice(0, 14)
  for (const [index, [name, group]] of candidates.entries()) {
    const id = `dev-pc-fam-${slug(name)}`
    const zone = EPP_ZONES.find(([pattern]) => pattern.test(name))?.[1] ?? "cuerpo"
    await add(ctx, schema.eppProductFamilies, [{
      id,
      categoryId: group.categoryId,
      canonicalName: name,
      identityKey: id,
      eppTypeId: types.find((t) => t.code === zone)?.id ?? null,
      brand: brands[index % brands.length],
      certification: index % 3 === 0 ? null : "Certificado ISP",
      lifespanMonths: [6, 12, 24][index % 3],
    }])
    if (!ctx.apply) continue
    await ctx.db.update(schema.products).set({ familyId: id })
      .where(and(inArray(schema.products.id, group.ids), isNull(schema.products.familyId)))
  }
}

async function seedSupplierPrices(ctx: Ctx) {
  const suppliers = [...ctx.base.suppliers].sort((a, b) => a.id.localeCompare(b.id))
  const products = ctx.base.products.filter((p) => !p.isService).sort((a, b) => a.id.localeCompare(b.id)).slice(0, 36)
  if (suppliers.length < 2) return
  const relations: (typeof schema.productSuppliers.$inferInsert)[] = []
  const history: (typeof schema.productSupplierPriceHistory.$inferInsert)[] = []
  const steps = [[0.88, 210, "baseline"], [0.94, 110, "purchase_order"], [1, 18, "invoice_reconciliation"]] as const
  products.forEach((product, p) => {
    for (const slot of [0, 1]) {
      const supplier = suppliers[(p + slot * 3) % suppliers.length]!
      const current = Math.round((4_500 + (p % 9) * 3_900) * (1 + slot * 0.07))
      const id = `dev-pc-ps-${product.id}-${slot}`
      relations.push({ id, productId: product.id, supplierId: supplier.id, unitPrice: current, isPreferred: slot === 0, lastUpdated: at(dateOnly(daysAgo(ctx.today, 18 + p))), notes: slot === 0 ? "Entrega en 5 días hábiles" : null })
      let previous: number | null = null
      steps.forEach(([factor, age, source], h) => {
        const price = Math.round(current * factor)
        const when = at(dateOnly(daysAgo(ctx.today, age + p)))
        history.push({ id: `${id}-h${h}`, productId: product.id, supplierId: supplier.id, previousPrice: previous, newPrice: price, source, effectiveDate: when, createdByUserId: ctx.actors.adminUserId, createdAt: when })
        previous = price
      })
    }
  })
  await add(ctx, schema.productSuppliers, relations)
  await add(ctx, schema.productSupplierPriceHistory, history)
  await add(ctx, schema.productExternalReferences, products.slice(0, 12).map((product, p) => ({
    id: `dev-pc-ref-${product.id}`, productId: product.id, supplierId: suppliers[p % suppliers.length]!.id, source: "catalogo_proveedor", externalCode: `PRV-${4100 + p * 13}`,
  })))
  await add(ctx, schema.supplierProductAliases, products.slice(0, 10).map((product, p) => {
    const alias = `${product.name.replace(/\s+demo\s*\d*$/i, "")} ref. ${200 + p}`
    return { id: `dev-pc-alias-${product.id}`, supplierId: suppliers[p % suppliers.length]!.id, productId: product.id, supplierProductCode: `AL-${700 + p}`, supplierProductName: alias, normalizedCode: `al-${700 + p}`, normalizedName: slug(alias).replace(/-/g, " "), unitOfMeasure: product.unitOfMeasure, confirmedBy: ctx.actors.adminUserId }
  }))
}

async function seedWorksiteAliases(ctx: Ctx) {
  await add(ctx, schema.worksiteAliases, ctx.base.worksites.map((w) => ({
    id: `dev-pc-wsalias-${w.id}`, worksiteId: w.id, aliasText: `Faena ${w.code}`, aliasKey: slug(`faena ${w.code}`), createdBy: ctx.actors.adminUserId,
  })))
}

/* ── Bodega ───────────────────────────────────────────────────────────────── */

type Move = {
  id: string
  worksiteId: string
  productId: string
  type: typeof schema.inventoryMovements.$inferInsert["type"]
  delta: number
  day: string
  reason: string
  referenceType?: string
  referenceId?: string
}

/** Movimiento y saldo juntos, dentro de la transacción del documento que lo origina. */
async function moveStock(ctx: Ctx, tx: Tx, move: Move) {
  const stock = schema.worksiteStock
  const [row] = await tx.select().from(stock).where(and(eq(stock.worksiteId, move.worksiteId), eq(stock.productId, move.productId))).for("update")
  const before = Number(row?.quantity ?? 0)
  const after = before + move.delta
  const when = at(move.day, 11)
  const count = await add(ctx, schema.inventoryMovements, [{
    id: move.id, worksiteId: move.worksiteId, productId: move.productId, type: move.type, quantity: move.delta,
    referenceType: move.referenceType, referenceId: move.referenceId, stockBefore: before, stockAfter: after,
    performedBy: ctx.actors.adminUserId, performedAt: when, reason: move.reason,
  }], tx)
  if (count === 0) return
  if (row) await tx.update(stock).set({ quantity: after, lastMovementAt: when, updatedAt: when }).where(eq(stock.id, row.id))
  else await tx.insert(stock).values({ id: `dev-pc-stock-${move.worksiteId}-${move.productId}`, worksiteId: move.worksiteId, productId: move.productId, quantity: after, lastMovementAt: when })
}

async function goodsStock(ctx: Ctx, worksiteId: string, minimum: number) {
  const goods = new Set(ctx.base.products.filter((p) => !p.isService).map((p) => p.id))
  const rows = await ctx.db.select().from(schema.worksiteStock).where(eq(schema.worksiteStock.worksiteId, worksiteId)).orderBy(asc(schema.worksiteStock.productId))
  return rows.filter((r) => goods.has(r.productId) && Number(r.quantity) >= minimum)
}

/** [días desde la emisión, estado, días hasta confirmar] */
const GUIDE_PLAN = [
  [1, "draft", 0], [3, "draft", 0], [2, "dispatched", 0], [6, "dispatched", 0], [13, "dispatched", 0],
  [9, "received", 2], [24, "received", 4], [41, "received", 1], [58, "received", 6], [77, "received", 3], [101, "received", 9], [130, "received", 2],
  [33, "cancelled", 0],
  // Todas a la primera faena: con cinco confirmadas se publica su tiempo de tránsito.
  [16, "received", 3], [38, "received", 2], [52, "received", 5], [69, "received", 1], [88, "received", 4], [4, "dispatched", 0],
] as const

async function seedGuides(ctx: Ctx) {
  const stock = ctx.office ? await goodsStock(ctx, ctx.office, 30) : []
  const destinations = ctx.base.worksites.filter((w) => w.id !== ctx.office)
  if (!ctx.office || stock.length < 4 || destinations.length === 0) {
    ctx.tally.notes.push("sin bodega de oficina con stock: no se crean guías")
    return
  }
  const office = ctx.office
  const notes = ["Reposición mensual de EPP de la cuadrilla", "Pedido de la jefatura de faena", "Recambio por temporada de lluvias", "Completa el pedido anterior"]
  for (const [index, [age, status, lag]] of GUIDE_PLAN.entries()) {
    const id = `dev-pc-gdi-${period(ctx.today, 0)}-${index}`
    const [exists] = await ctx.db.select({ id: schema.dispatchGuides.id }).from(schema.dispatchGuides).where(eq(schema.dispatchGuides.id, id))
    if (exists || !ctx.apply) continue
    const destination = destinations[index > 12 ? 0 : index % destinations.length]!
    const issued = dateOnly(daysAgo(ctx.today, age))
    const confirmed = dateOnly(daysAgo(ctx.today, Math.max(age - lag, 0)))
    const workers = ctx.base.workers.filter((w) => w.worksiteId === destination.id)
    const items = [0, 1, 2].slice(0, 2 + (index % 2)).map((n) => ({ productId: stock[(index * 3 + n) % stock.length]!.productId, quantity: 2 + ((index + n * 2) % 5) }))
    const sent = status === "dispatched" || status === "received"
    const done = status === "received"
    const cancelled = status === "cancelled"
    await ctx.db.transaction(async (tx) => {
      const code = await nextCodeTx(tx, "GDI", ctx.today.getUTCFullYear())
      await add(ctx, schema.dispatchGuides, [{
        id, code, status, originWorksiteId: office, destinationWorksiteId: destination.id,
        issuedBy: ctx.actors.adminUserId, issuedAt: at(issued, 9),
        receiverWorkerId: workers[index % Math.max(workers.length, 1)]?.id ?? null,
        notes: notes[index % notes.length],
        dispatchedAt: sent ? at(issued, 12) : null, dispatchedBy: sent ? ctx.actors.adminUserId : null,
        receivedAt: done ? at(confirmed, 16) : null, receivedBy: done ? ctx.actors.adminUserId : null,
        receivedByWorkerId: done ? (workers[0]?.id ?? null) : null,
        cancelledAt: cancelled ? at(issued, 15) : null, cancelledBy: cancelled ? ctx.actors.adminUserId : null,
        cancellationReason: cancelled ? "La faena pidió juntar el envío con el de la próxima semana." : null,
        createdAt: at(issued, 9), updatedAt: at(done ? confirmed : issued, 16),
      }], tx)
      await add(ctx, schema.dispatchGuideItems, items.map((item, n) => ({
        id: `${id}-i${n}`, guideId: id, productId: item.productId, quantity: item.quantity, unitOfMeasure: "unidad", sortOrder: n,
        quantityReceived: done ? item.quantity : null,
      })), tx)
      const flow: [string | null, string, string][] = [[null, "draft", at(issued, 9)]]
      if (sent) flow.push(["draft", "dispatched", at(issued, 12)])
      if (done) flow.push(["dispatched", "received", at(confirmed, 16)])
      if (cancelled) flow.push(["draft", "cancelled", at(issued, 15)])
      await add(ctx, schema.statusHistory, flow.map(([fromStatus, toStatus, changedAt], n) => ({
        id: `${id}-h${n}`, entityType: "dispatch_guide", entityId: id, fromStatus, toStatus, changedBy: ctx.actors.adminUserId, changedAt,
      })), tx)
      if (!sent) return
      for (const [n, item] of items.entries()) {
        const common = { productId: item.productId, day: issued, referenceType: "dispatch_guide", referenceId: id }
        await moveStock(ctx, tx, { ...common, id: `${id}-m${n}o`, worksiteId: office, type: "egreso_traslado", delta: -item.quantity, reason: `Guía ${code} · salida a ${destination.name}` })
        await moveStock(ctx, tx, { ...common, id: `${id}-m${n}i`, worksiteId: destination.id, type: "ingreso_traslado", delta: item.quantity, reason: `Guía ${code} · ingreso desde oficina` })
      }
    })
  }
}

/** Entradas y entregas que se compensan: dan historia de consumo sin mover el saldo final. */
async function seedConsumption(ctx: Ctx) {
  const month = period(ctx.today, 0)
  for (const worksite of ctx.base.worksites) {
    const rows = (await goodsStock(ctx, worksite.id, 5)).slice(0, 12)
    for (const [index, row] of rows.entries()) {
      const id = `dev-pc-cons-${month}-${worksite.id}-${row.productId}`
      const [exists] = await ctx.db.select({ id: schema.inventoryMovements.id }).from(schema.inventoryMovements).where(eq(schema.inventoryMovements.id, `${id}-in`))
      if (exists || !ctx.apply) continue
      const each = Math.max(1, Math.round(Number(row.quantity) * [0.05, 0.3, 1, 3.5][index % 4]!))
      await ctx.db.transaction(async (tx) => {
        const common = { worksiteId: worksite.id, productId: row.productId }
        await moveStock(ctx, tx, { ...common, id: `${id}-in`, type: "ingreso_oc", delta: each * 4, day: dateOnly(daysAgo(ctx.today, 82)), reason: "Recepción de compra trimestral" })
        for (const [n, age] of [61, 40, 22, 6].entries()) {
          await moveStock(ctx, tx, { ...common, id: `${id}-e${n}`, type: "egreso_entrega", delta: -each, day: dateOnly(daysAgo(ctx.today, age + (index % 4))), reason: "Entrega a cuadrilla" })
        }
      })
    }
  }
}

async function seedAdjustments(ctx: Ctx) {
  const office = ctx.office
  if (!office) return
  const stock = await goodsStock(ctx, office, 30)
  const plan = [
    ["ajuste", -3, 4, "Diferencia en conteo de fin de mes"], ["ajuste", 6, 19, "Devolución encontrada sin registrar"],
    ["desecho", -2, 27, "Unidades dañadas por humedad"], ["ajuste", -1, 48, "Corrección de ingreso duplicado"], ["desecho", -4, 66, "Producto vencido retirado de estante"],
  ] as const
  for (const [index, [kind, delta, age, reason]] of plan.entries()) {
    const row = stock[(index * 5 + 2) % Math.max(stock.length, 1)]
    const id = `dev-pc-aju-${period(ctx.today, 0)}-${index}`
    const [exists] = await ctx.db.select({ id: schema.stockAdjustments.id }).from(schema.stockAdjustments).where(eq(schema.stockAdjustments.id, id))
    if (!row || exists || !ctx.apply) continue
    const day = dateOnly(daysAgo(ctx.today, age))
    await ctx.db.transaction(async (tx) => {
      const code = await nextCodeTx(tx, kind === "ajuste" ? "AJU" : "DES", ctx.today.getUTCFullYear())
      await add(ctx, schema.stockAdjustments, [{ id, code, worksiteId: office, productId: row.productId, quantity: delta, reason, kind, createdBy: ctx.actors.adminUserId, createdAt: at(day, 11) }], tx)
      await moveStock(ctx, tx, { id: `${id}-m`, worksiteId: office, productId: row.productId, type: kind === "ajuste" ? "ajuste" : "egreso_desecho", delta, day, reason: `${code} · ${reason}`, referenceType: "stock_adjustment", referenceId: id })
    })
  }
}

/* ── Facturas de proveedor y DTE ──────────────────────────────────────────── */

type DteDraft = {
  id: string
  rut: string
  name: string
  day: string
  folio: number
  tipo?: string
  lines: { name: string; quantity: number; price: number }[]
  invoiceId?: string
  extra?: number
}

async function addDte(ctx: Ctx, draft: DteDraft) {
  const tipo = draft.tipo ?? "33"
  const net = draft.lines.reduce((sum, l) => sum + Math.round(l.quantity * l.price), 0) + (draft.extra ?? 0)
  const iva = tipo === "34" ? 0 : Math.round(net * IVA)
  const count = await add(ctx, schema.dteDocuments, [{
    id: draft.id, tipoDte: tipo, folio: draft.folio, rutEmisor: draft.rut, razonSocialEmisor: draft.name,
    fechaEmision: draft.day, fechaRecepcion: draft.day, montoNeto: net, iva, montoTotal: net + iva,
    estadoSii: "aceptado", estadoIntercambio: draft.invoiceId ? "aceptado" : "pendiente", codEmp: ctx.codEmp, periodo: draft.day.slice(0, 7),
    xmlPath: `dev/compras/dte-${tipo}-${draft.folio}.xml`, pdfPath: `dev/compras/dte-${tipo}-${draft.folio}.pdf`,
    rawHash: shortHash(draft.id), purchaseOrderInvoiceId: draft.invoiceId ?? null,
    // Sólo hay corridas sembradas de los últimos seis meses.
    syncRunId: draft.day.slice(0, 7) >= period(ctx.today, 5) ? `dev-pc-dterun-${draft.day.slice(0, 7)}-1` : null,
    syncedAt: at(draft.day, 14), createdAt: at(draft.day, 14),
    // «ready»: con «pending» el cron saldría a pedir el XML al portal.
    lineEnrichmentStatus: "ready", lineEnrichedAt: at(draft.day, 15),
  }])
  if (count === 0) return
  await add(ctx, schema.dteDocumentItems, draft.lines.map((line, n) => ({
    id: `${draft.id}-l${n + 1}`, dteDocumentId: draft.id, lineNumber: n + 1, productName: line.name, unitOfMeasure: "UN",
    quantity: line.quantity, unitPrice: line.price, discount: 0, amount: Math.round(line.quantity * line.price),
  })))
}

async function seedDteRuns(ctx: Ctx) {
  const rows: (typeof schema.dteSyncRuns.$inferInsert)[] = []
  for (let offset = 0; offset <= 5; offset += 1) {
    const month = period(ctx.today, offset)
    for (const [index, dayOfMonth] of [5, 15, 26].entries()) {
      const n = index + 1
      const day = dayIn(ctx.today, offset, dayOfMonth)
      const partial = offset === 1 && n === 2
      const failed = offset === 2 && n === 2
      rows.push({
        id: `dev-pc-dterun-${month}-${n}`, periodo: month, codEmp: ctx.codEmp,
        trigger: n === 2 ? "manual" : "cron",
        status: failed ? "failed" : partial ? "partial" : "success",
        rowsSeen: failed ? 0 : 18 + offset * 3 + n * 4, rowsInserted: failed ? 0 : 3 + n, rowsUpdated: failed ? 0 : n,
        error: failed ? "DTE_TIMEOUT: el portal cortó la conexión a los 120 segundos." : partial ? "DTE_NOT_FOUND: dos documentos no traían XML descargable." : null,
        startedAt: at(day, 3), finishedAt: at(day, 4), importerId: ctx.actors.adminUserId, correlationId: `dev-pc-dte-${month}-${n}`,
        reconciliationStatus: failed ? "not_run" : partial ? "partial" : "success",
      })
    }
  }
  await add(ctx, schema.dteSyncRuns, rows)
}

/** Facturas (con líneas y DTE) para las OC recibidas que aún no tienen ninguna. */
async function seedSupplierInvoices(ctx: Ctx) {
  const po = schema.purchaseOrders
  const orders = await ctx.db.select({ id: po.id, total: po.totalAmount, createdAt: po.createdAt, rut: schema.suppliers.rut, supplier: schema.suppliers.name })
    .from(po).innerJoin(schema.suppliers, eq(schema.suppliers.id, po.supplierId))
    .where(and(eq(po.status, "received"), isNull(po.deletedAt))).orderBy(asc(po.createdAt), asc(po.id))
  const invoices = await ctx.db.select({ id: schema.purchaseOrderInvoices.id, orderId: schema.purchaseOrderInvoices.purchaseOrderId }).from(schema.purchaseOrderInvoices)
  const billed = new Set(invoices.filter((r) => !r.id.startsWith("dev-pc-")).map((r) => r.orderId))
  // Las tres más nuevas quedan sin factura: es el trabajo pendiente de la bandeja.
  const targets = orders.filter((o) => o.rut && !billed.has(o.id)).slice(0, -3)
  for (const [index, order] of targets.entries()) {
    const id = `dev-pc-inv-${order.id}`
    if (!ctx.apply || invoices.some((r) => r.id === id)) continue
    const items = await ctx.db.select({ item: schema.purchaseOrderItems, product: schema.products.name })
      .from(schema.purchaseOrderItems).leftJoin(schema.products, eq(schema.products.id, schema.purchaseOrderItems.productId))
      .where(and(eq(schema.purchaseOrderItems.purchaseOrderId, order.id), eq(schema.purchaseOrderItems.status, "issued")))
      .orderBy(asc(schema.purchaseOrderItems.sortOrder))
    const lines = items.filter((r) => r.item.unitPrice !== null).map((r, n) => ({
      itemId: r.item.id, name: r.product ?? r.item.productNameFree ?? "Ítem de la orden", quantity: r.item.quantity,
      // Una de cada seis llega con sobreprecio: la conciliación la deja por revisar.
      price: Number(r.item.unitPrice) + (index % 6 === 5 && n === 0 ? 2_500 : 0),
    }))
    if (lines.length === 0) continue
    // Las últimas diez se facturan en los dos meses más recientes.
    const late = targets.length - index
    const issued = late <= 10 ? dayIn(ctx.today, late <= 5 ? 0 : 1, 4 + late * 2) : notAfter(ctx.today, dateOnly(addDays(new Date(order.createdAt), 12)))
    const net = lines.reduce((sum, l) => sum + Math.round(l.quantity * l.price), 0)
    const folio = 58_000 + index * 37
    const receipts = await ctx.db.select({ id: schema.receipts.id }).from(schema.receipts).where(and(eq(schema.receipts.purchaseOrderId, order.id), isNull(schema.receipts.voidedAt)))
    await ctx.db.transaction(async (tx) => {
      const count = await add(ctx, schema.purchaseOrderInvoices, [{
        id, purchaseOrderId: order.id, invoiceNumber: String(folio), amount: net + Math.round(net * IVA), issueDate: issued,
        fileName: `factura-${folio}.pdf`, filePath: `dev/compras/factura-${folio}.pdf`, fileSize: 88_000 + index * 512, mimeType: "application/pdf",
        uploadedBy: ctx.actors.adminUserId, uploadedAt: at(issued, 17), documentSupplierRut: order.rut,
        supplierIdentityStatus: "verified", supplierIdentitySource: "dte_xml", linkMethod: "dte_candidate", linkOrderReference: "exact", documentKind: "invoice",
      }], tx)
      if (count === 0) return
      await add(ctx, schema.purchaseOrderInvoiceItems, lines.map((l, n) => ({
        id: `${id}-l${n}`, invoiceId: id, purchaseOrderItemId: l.itemId, productName: l.name, quantity: l.quantity, unitPrice: l.price, subtotal: Math.round(l.quantity * l.price),
      })), tx)
      await add(ctx, schema.purchaseOrderInvoiceItemAllocations, lines.map((l, n) => ({
        id: `${id}-a${n}`, invoiceItemId: `${id}-l${n}`, purchaseOrderItemId: l.itemId, quantity: l.quantity, subtotal: Math.round(l.quantity * l.price), source: "operator" as const, createdBy: ctx.actors.adminUserId,
      })), tx)
      await add(ctx, schema.purchaseOrderInvoiceReceipts, receipts.map((r) => ({ invoiceId: id, receiptId: r.id, linkedBy: ctx.actors.adminUserId, linkedAt: at(issued, 17) })), tx)
    })
    // Algunos DTE traen un monto distinto al de la factura registrada.
    const differs = index % 13 === 9 || index === targets.length - 2
    await addDte(ctx, { id: `dev-pc-dte-${order.id}`, rut: order.rut!, name: order.supplier, day: issued, folio, lines, invoiceId: id, extra: differs ? 10_000 : 0 })
    await ctx.db.transaction(async (tx) => { await persistPurchaseOrderInvoiceReconciliationTx(tx, order.id) })
  }
}

async function seedUnlinkedDte(ctx: Ctx) {
  const suppliers = ctx.base.suppliers.filter((s) => s.rut).sort((a, b) => a.id.localeCompare(b.id))
  const goods = ["Guantes de cuero reforzados", "Aceite de cadena 20 L", "Filtro hidráulico", "Flete Concepción - faena", "Bidón de agua 20 L", "Cadena de motosierra 3/8", "Arriendo de baño químico", "Neumático 17.5-25"]
  if (suppliers.length === 0) return
  for (let offset = 0; offset <= 4; offset += 1) {
    const month = period(ctx.today, offset)
    for (let n = 0; n < 7; n += 1) {
      const supplier = suppliers[(offset * 3 + n) % suppliers.length]!
      await addDte(ctx, {
        id: `dev-pc-dte-${month}-${n}`, rut: supplier.rut!, name: supplier.name, day: dayIn(ctx.today, offset, 3 + n * 4),
        folio: 71_000 + (Number(month.slice(5)) + (Number(month.slice(0, 4)) - 2026) * 12) * 10 + n,
        tipo: n === 5 ? "61" : n === 6 ? "34" : "33",
        lines: [0, 1].slice(0, 1 + (n % 2)).map((k) => ({ name: goods[(offset + n + k * 3) % goods.length]!, quantity: 1 + ((n + k) % 6), price: 8_400 + ((n * 3 + offset + k) % 11) * 6_300 })),
      })
    }
  }
}

/* ── Facturación a clientes ───────────────────────────────────────────────── */

const ISSUER = { issuerTaxId: "76.000.000-1", issuerName: "Chome demo SpA" }
const SERVICES = ["Servicio mensual de faena", "Horas máquina adicionales", "Traslado de equipos", "Cuadrilla de apoyo en patio"]

/** Meses viejos casi todo pagado; queda algún moroso, abonos parciales y el mes corriente por cobrar. */
function paymentOutcome(offset: number, n: number): "paid" | "partial" | "unpaid" {
  if (offset === 0) return "unpaid"
  if (offset === 1) return n < 3 ? "paid" : n === 3 ? "partial" : "unpaid"
  if (offset === 2) return n < 4 ? "paid" : n === 4 ? "partial" : "unpaid"
  return n === 6 ? "unpaid" : n === 5 && offset === 3 ? "partial" : "paid"
}

async function seedInvoices(ctx: Ctx) {
  const clients = await ctx.db.select().from(schema.clients)
  const contracts = await ctx.db.select().from(schema.contracts).orderBy(asc(schema.contracts.id))
  for (let offset = 0; offset <= 5 && contracts.length > 0; offset += 1) {
    for (let n = 0; n < 7; n += 1) {
      const contract = contracts[(offset * 3 + n) % contracts.length]!
      const client = clients.find((c) => c.id === contract.clientId)
      if (client) await seedInvoice(ctx, offset, n, contract, client)
    }
  }
}

async function seedInvoice(ctx: Ctx, offset: number, n: number, contract: typeof schema.contracts.$inferSelect, client: typeof schema.clients.$inferSelect) {
  const month = period(ctx.today, offset)
  const id = `dev-pc-fac-${month}-${n}`
  const user = ctx.actors.adminUserId
  const issued = dayIn(ctx.today, offset, 2 + n * 4)
  const due = shift(issued, 30)
  const lines = [0, 1, 2].slice(0, 1 + (n % 3)).map((k) => ({
    description: SERVICES[k === 0 ? 0 : 1 + ((n + k) % 3)]!,
    net: k === 0 ? 2_100_000 + ((offset * 5 + n * 3) % 9) * 385_000 : 180_000 + ((n + k + offset) % 5) * 95_000,
  }))
  const net = lines.reduce((sum, l) => sum + l.net, 0)
  const tax = lines.reduce((sum, l) => sum + Math.round(l.net * IVA), 0)
  const total = net + tax
  const outcome = paymentOutcome(offset, n)
  const paid = outcome === "paid" ? total : outcome === "partial" ? Math.round(total * 0.4) : 0
  const overdue = outcome !== "paid" && due < dateOnly(ctx.today)
  const follow = overdue ? (["in_progress", "committed", "disputed"] as const)[(offset + n) % 3]! : "none"
  const monthNumber = (Number(month.slice(0, 4)) - 2026) * 12 + Number(month.slice(5))
  const folio = 2000 + monthNumber * 20 + n
  const manual = n % 3 === 0
  const count = await add(ctx, schema.billingInvoices, [{
    id, direction: "sale", docType: "factura", folio, ...ISSUER, receiverTaxId: client.rut, receiverName: client.name,
    issueDate: issued, dueDate: due, dueDateSource: "contract", currency: "CLP", netAmount: net, taxAmount: tax, totalAmount: total,
    documentStatus: "accepted", paymentStatus: outcome, collectionStatus: follow, paidAmount: paid,
    source: manual ? "manual" : "factura_en_linea", sourceLastSyncedAt: manual ? null : at(issued, 18), ownerUserId: user,
    createdAt: at(issued, 12), updatedAt: at(issued, 18),
  }])
  if (count === 0) return
  await add(ctx, schema.billingInvoiceItems, lines.map((l, k) => ({
    id: `${id}-i${k}`, invoiceId: id, description: `${l.description} (${month})`, quantity: 1, unit: "servicio", unitPrice: l.net,
    netAmount: l.net, taxAmount: Math.round(l.net * IVA), totalAmount: l.net + Math.round(l.net * IVA), sortOrder: k, createdAt: at(issued, 12),
  })))
  // Dos del mes quedan sin vincular para la bandeja de pendientes.
  if (!(offset === 0 && n >= 5)) {
    await add(ctx, schema.billingInvoiceLinks, [{
      id: `${id}-link`, invoiceId: id, clientId: client.id, contractId: contract.id, worksiteId: contract.worksiteId, costCenterId: contract.costCenterId,
      servicePeriod: month, clientPoNumber: contract.clientPoNumber, amount: total, status: "confirmed", matchedBy: "user", confidence: "high",
      evidence: {}, confirmedBy: user, confirmedAt: at(issued, 19), createdBy: user, createdAt: at(issued, 19), updatedAt: at(issued, 19),
    }])
  }
  if (!manual) {
    await add(ctx, schema.billingExternalRefs, [{
      id: `${id}-ref`, invoiceId: id, provider: "factura_en_linea", externalId: `FEL-${folio}`, externalFolio: String(folio),
      externalStatus: "aceptado", payloadHash: shortHash(id), snapshot: { folio, total }, firstSeenAt: at(issued, 18), lastSeenAt: at(issued, 18),
    }])
  }
  await add(ctx, schema.billingInvoiceEvents, [{ id: `${id}-ev0`, invoiceId: id, eventType: manual ? "invoice_created" : "invoice_imported", actorKind: manual ? "user" : "provider", actorUserId: manual ? user : null, occurredAt: at(issued, 12) }])
  if (paid > 0) await addPayment(ctx, { id, folio, amount: paid, day: notAfter(ctx.today, shift(issued, 18 + n * 3)), client })
  if (overdue) await addCollections(ctx, id, due, total - paid, follow, client.name)
}

async function addPayment(ctx: Ctx, input: { id: string; folio: number; amount: number; day: string; client: typeof schema.clients.$inferSelect }) {
  const { id, folio, amount, day, client } = input
  const user = ctx.actors.adminUserId
  await add(ctx, schema.billingBankTransactions, [{
    id: `${id}-bank`, provider: "chipax", externalId: `CHX-${folio}`, transactionDate: day, amount, currency: "CLP",
    description: `Transferencia factura ${folio}`, counterpartyName: client.name, counterpartyTaxId: client.rut, accountRef: "Cta. corriente 001",
    allocatedAmount: amount, payloadHash: shortHash(`${id}-bank`), syncedAt: at(day, 7), createdAt: at(day, 7),
  }])
  await add(ctx, schema.billingInvoicePayments, [{
    id: `${id}-pay`, invoiceId: id, bankTransactionId: `${id}-bank`, paymentDate: day, amount, currency: "CLP", method: "transferencia",
    source: "chipax", externalTransactionId: `CHX-${folio}`, verificationStatus: "confirmed", confidence: "high", evidence: {}, matchedBy: "user",
    confirmedBy: user, confirmedAt: at(day, 9), createdBy: user, createdAt: at(day, 9), updatedAt: at(day, 9),
  }])
  await add(ctx, schema.billingInvoiceEvents, [{ id: `${id}-ev1`, invoiceId: id, eventType: "payment_confirmed", actorKind: "user", actorUserId: user, detail: { amount }, occurredAt: at(day, 9) }])
}

async function addCollections(ctx: Ctx, invoiceId: string, due: string, balance: number, follow: string, clientName: string) {
  const first = notAfter(ctx.today, shift(due, 2))
  const later = notAfter(ctx.today, shift(first, 6))
  const soon = shift(dateOnly(ctx.today), 8)
  const common = { invoiceId, contactName: `Cuentas por pagar ${clientName}`, assigneeUserId: ctx.actors.adminUserId, createdBy: ctx.actors.adminUserId }
  const followUp: typeof schema.billingCollectionActions.$inferInsert = follow === "committed"
    ? { ...common, id: `${invoiceId}-c2`, actionDate: later, actionType: "commitment", channel: "phone", outcome: "promised_payment", commitmentDate: soon, commitmentAmount: balance, nextActionDate: soon, notes: "Confirman pago con la próxima nómina." }
    : follow === "disputed"
      ? { ...common, id: `${invoiceId}-c2`, actionDate: later, actionType: "dispute", channel: "email", outcome: "disputed", nextActionDate: soon, notes: "Objetan las horas adicionales; se envía reporte firmado." }
      : { ...common, id: `${invoiceId}-c2`, actionDate: later, actionType: "call", channel: "phone", outcome: "no_answer", nextActionDate: soon, notes: "Sin respuesta; se reintenta." }
  await add(ctx, schema.billingCollectionActions, [
    { ...common, id: `${invoiceId}-c1`, actionDate: first, actionType: "email", channel: "email", outcome: "contacted", notes: "Se envía estado de cuenta.", createdAt: at(first, 9) },
    { ...followUp, createdAt: at(later, 11) },
  ])
}

/** Tres pares ambiguos para revisar y uno ya descartado. */
async function seedDuplicates(ctx: Ctx) {
  const month = period(ctx.today, 1)
  const cases = [
    { kind: "probable", status: "open", days: 0, extra: 0, docType: "factura", note: "Mismo cliente, monto y fecha con folio distinto" },
    { kind: "possible", status: "open", days: 2, extra: 0, docType: "factura", note: "Mismo monto con dos días de diferencia" },
    { kind: "conflict", status: "open", days: 0, extra: 119_000, docType: "factura_exenta", note: "Mismo documento con montos distintos" },
    { kind: "possible", status: "dismissed", days: 4, extra: 0, docType: "factura", note: "Mismo monto con cuatro días de diferencia" },
  ] as const
  for (const [n, item] of cases.entries()) {
    const [origin] = await ctx.db.select().from(schema.billingInvoices).where(eq(schema.billingInvoices.id, `dev-pc-fac-${month}-${n + 3}`))
    if (!origin) continue
    const id = `dev-pc-dup-${month}-${n}`
    const issued = notAfter(ctx.today, shift(origin.issueDate, item.days))
    const total = Number(origin.totalAmount) + item.extra
    await add(ctx, schema.billingInvoices, [{
      ...origin, id, docType: item.docType, folio: item.kind === "conflict" ? origin.folio : origin.folio + 500, issueDate: issued,
      netAmount: total - Number(origin.taxAmount), totalAmount: total, paidAmount: 0, paymentStatus: "unpaid", collectionStatus: "none", source: "chipax",
    }])
    await add(ctx, schema.billingDuplicateCandidates, [{
      id: `${id}-par`, invoiceId: origin.id, otherInvoiceId: id, classification: item.kind, status: item.status,
      evidence: {
        sameCounterparty: true, sameTotal: item.extra === 0, sameIssueDate: issued === origin.issueDate, daysApart: item.days,
        sameDocType: item.docType === "factura", sameFolio: item.kind === "conflict", notes: [item.note],
      },
      resolvedBy: item.status === "dismissed" ? ctx.actors.adminUserId : null,
      resolvedAt: item.status === "dismissed" ? at(dateOnly(daysAgo(ctx.today, 3))) : null,
      createdAt: at(dateOnly(daysAgo(ctx.today, 6))),
    }])
  }
}

async function seedBillingRuns(ctx: Ctx) {
  const sources = [["factura_en_linea", "sales_invoices"], ["chipax", "sales_invoices"], ["chipax", "bank_transactions"]] as const
  const rows: (typeof schema.billingSyncRuns.$inferInsert)[] = []
  for (const age of [1, 3, 8, 15, 29, 46]) {
    const day = dateOnly(daysAgo(ctx.today, age))
    for (const [index, [provider, scope]] of sources.entries()) {
      const failed = age === 15 && index === 1
      const partial = age === 8 && index === 2
      rows.push({
        id: `dev-pc-brun-${day}-${index}`, provider, scope, trigger: age === 3 ? "manual" : "cron",
        status: failed ? "failed" : partial ? "partial" : "success", periodFrom: `${day.slice(0, 7)}-01`, periodTo: day,
        recordsFetched: failed ? 0 : 12 + index * 6, recordsCreated: failed ? 0 : 2 + index, recordsUpdated: failed ? 0 : 1, recordsUnchanged: failed ? 0 : 9 + index * 4,
        errorsCount: failed || partial ? 1 : 0,
        errorSummary: failed ? "El proveedor no respondió dentro del plazo." : partial ? "Un movimiento llegó sin monto y se omitió." : null,
        correlationId: `dev-pc-brun-${day}-${index}`, triggeredBy: age === 3 ? ctx.actors.adminUserId : null, startedAt: at(day, 4 + index), finishedAt: at(day, 4 + index),
      })
    }
  }
  await add(ctx, schema.billingSyncRuns, rows)
}

/** Las dos facturas de `completar` no cuadraban con sus líneas ni con sus pagos. */
async function fixBaseInvoices(ctx: Ctx) {
  if (!ctx.apply) return
  for (const n of [1, 2]) {
    const id = `dev-billing-invoice-${n}`
    const rows = await ctx.sql`
      update billing_invoices b set
        net_amount = round(b.total_amount / 1.19), tax_amount = b.total_amount - round(b.total_amount / 1.19),
        paid_amount = p.paid,
        payment_status = case when p.paid = 0 then 'unpaid' when p.paid >= b.total_amount then 'paid' else 'partial' end
      from (select coalesce(sum(amount), 0) as paid from billing_invoice_payments where invoice_id = ${id} and verification_status = 'confirmed') p
      where b.id = ${id} and (b.net_amount is null or b.paid_amount is distinct from p.paid)
      returning b.id`
    const items = await ctx.sql`
      with inv as (select round(total_amount / 1.19) as net, total_amount as total from billing_invoices where id = ${id}),
      parts as (
        select i.id, row_number() over (order by i.id) as n, count(*) over () as c
        from billing_invoice_items i where i.invoice_id = ${id}
      ),
      split as (
        select parts.id, parts.n,
          case when n = c then inv.net - (c - 1) * floor(inv.net / c) else floor(inv.net / c) end as net,
          case when n = c then inv.total - (c - 1) * floor(inv.total / c) else floor(inv.total / c) end as total
        from parts cross join inv
      )
      update billing_invoice_items i set
        description = 'Servicio de faena, jornada ' || split.n, quantity = 1, unit = 'jornada',
        unit_price = split.net, net_amount = split.net, tax_amount = split.total - split.net, total_amount = split.total
      from split where i.id = split.id and i.net_amount is distinct from split.net
      returning i.id`
    ctx.tally.inserted += rows.length + items.length
  }
}

/* ── Recargas, importación de EPP ─────────────────────────────────────────── */

async function seedRecharges(ctx: Ctx) {
  const resources = await ctx.db.select().from(schema.preventionEmergencyResources).orderBy(asc(schema.preventionEmergencyResources.id))
  const service = ctx.base.products.find((p) => p.id === "prod-srv-recarga-extintor") ?? ctx.base.products.find((p) => p.isService)
  if (!service || resources.length === 0) {
    ctx.tally.notes.push("sin activos de emergencia o producto de servicio: no hay casos de recarga")
    return
  }
  await add(ctx, schema.preventionEmergencyResourceTypes, [{ id: "dev-pc-emtype-botiquin", resourceClass: "first_aid_kit", canonicalName: "Botiquín de faena tipo B" }])
  const [extinguisher] = await ctx.db.select().from(schema.preventionEmergencyResourceTypes).where(eq(schema.preventionEmergencyResourceTypes.resourceClass, "extinguisher")).limit(1)
  for (const [index, resource] of rechargeTargets(resources).entries()) {
    const isKit = /botiqu/i.test(resource.name)
    const typeId = isKit ? "dev-pc-emtype-botiquin" : extinguisher?.id
    if (ctx.apply && typeId && !resource.typeId) {
      await ctx.db.update(schema.preventionEmergencyResources)
        .set({ typeId, assetCode: resource.assetCode ?? `${isKit ? "BOT" : "EXT"}-${String(index + 1).padStart(3, "0")}-${resource.worksiteId.slice(-5)}` })
        .where(and(eq(schema.preventionEmergencyResources.id, resource.id), isNull(schema.preventionEmergencyResources.typeId)))
    }
    await openRecharge(ctx, resource, service.id, isKit, 4 + (index % 9) * 2)
  }
}

/** Un botiquín por faena (es lo primero que lista cada una) y los extintores que piden recarga. */
function rechargeTargets(resources: (typeof schema.preventionEmergencyResources.$inferSelect)[]) {
  const kits = new Map(resources.filter((r) => /botiqu/i.test(r.name)).map((r) => [r.worksiteId, r]))
  const extinguishers = resources.filter((r) => /extintor/i.test(r.name) && (r.status === "needs_maintenance" || !r.assetCode || r.id.startsWith("dev-synth-")))
  return [...kits.values(), ...extinguishers.slice(0, 4)]
}

async function openRecharge(ctx: Ctx, resource: typeof schema.preventionEmergencyResources.$inferSelect, productId: string, isKit: boolean, age: number) {
  const id = `dev-pc-rec-${resource.id}`
  const cases = schema.preventionEmergencyResourceServiceCases
  const [exists] = await ctx.db.select({ id: schema.purchaseRequests.id }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, `${id}-sol`))
  const [open] = await ctx.db.select({ id: cases.id }).from(cases).where(and(eq(cases.resourceId, resource.id), eq(cases.status, "open")))
  if (exists || open || !ctx.apply) return
  const day = dateOnly(daysAgo(ctx.today, age))
  const user = ctx.actor("dev-prev-faena")
  await ctx.db.transaction(async (tx) => {
    await add(ctx, schema.purchaseRequests, [{
      id: `${id}-sol`, code: await nextCodeTx(tx, "SOL", ctx.today.getUTCFullYear()), worksiteId: resource.worksiteId, requesterId: user,
      requestType: "servicios", urgency: "high", requiredDate: shift(dateOnly(ctx.today), 6), status: "submitted", submittedAt: at(day, 10),
      notes: isKit ? "Reposición de insumos del botiquín tras atención en terreno." : "Recarga de extintor usado en un amago junto al taller.", createdAt: at(day, 10), updatedAt: at(day, 10),
    }], tx)
    await add(ctx, schema.purchaseRequestItems, [{
      id: `${id}-item`, requestId: `${id}-sol`, productId, quantity: 1, unitOfMeasure: "servicio", status: "requested",
      emergencyResourceId: resource.id, createdAt: at(day, 10), updatedAt: at(day, 10),
    }], tx)
    await add(ctx, cases, [{ id: `${id}-case`, resourceId: resource.id, requestItemId: `${id}-item`, status: "open", openedByUserId: user, openedAt: at(day, 10) }], tx)
    await add(ctx, schema.statusHistory, [{ id: `${id}-h0`, entityType: "request", entityId: `${id}-sol`, toStatus: "submitted", changedBy: user, changedAt: at(day, 10) }], tx)
    await add(ctx, schema.preventionEmergencyResourceEvents, [
      { id: `${id}-ev0`, worksiteId: resource.worksiteId, resourceId: resource.id, eventType: "used" as const, occurredAt: at(day, 8), actorUserId: user, notes: isKit ? "Se usaron gasas y suero en una atención menor." : "Descarga parcial al controlar un amago." },
      { id: `${id}-ev1`, worksiteId: resource.worksiteId, resourceId: resource.id, eventType: "service_requested" as const, occurredAt: at(day, 10), actorUserId: user, notes: "Solicitud de recarga enviada." },
    ], tx)
  })
}

const EPP_ROWS = [
  { name: "Guante nitrilo térmico", size: "L", price: 3_900, severity: "info", decision: "create", issue: null },
  { name: "Guante nitrilo térmico", size: "XL", price: 3_900, severity: "info", decision: "create", issue: null },
  { name: "Antiparra sello completo", size: "Única", price: 6_200, severity: "warning", decision: "pending", issue: "Se parece a un producto del catálogo; confirma si es el mismo." },
  { name: "Traje de agua amarillo", size: "M", price: 14_500, severity: "warning", decision: "pending", issue: "La marca venía escrita de dos formas." },
  { name: "Bota forestal con puntera", size: "42", price: null, severity: "blocking", decision: "blocked", issue: "Falta el precio unitario." },
  { name: "Fonos adosables a casco", size: "Única", price: 11_800, severity: "info", decision: "skip", issue: null },
] as const

function normalizedEpp(code: string, name: string, size: string, price: number | null, severity: "info" | "warning" | "blocking", issue: string | null) {
  return JSON.stringify({
    sourceCode: code, name: `${name} talla ${size}`, canonicalName: name, description: null, supplierName: null, price,
    categoryName: "EPP", unitOfMeasure: "unidad", attributes: [{ name: "Talla", value: size }], eppType: null, brand: null, model: null, material: null,
    identityKey: slug(`${name} ${size}`), familyIdentityKey: slug(name), issues: issue ? [{ severity, message: issue }] : [],
  })
}

async function seedEppImport(ctx: Ctx) {
  const batchId = `dev-pc-eppimp-${period(ctx.today, 0)}`
  const day = dateOnly(daysAgo(ctx.today, 2))
  await add(ctx, schema.eppImportBatches, [{
    id: batchId, source: "xlsx", fileName: "cotizacion-epp-invierno.xlsx", fileHash: shortHash(batchId), status: "review",
    headersJson: JSON.stringify(["CODIGO", "NOMBRE", "TALLA", "PRECIO"]), sourceFileJson: "{}", sourceFileData: "",
    rulesVersion: "epp-normalization-v1", createdBy: ctx.actors.adminUserId, createdAt: at(day), updatedAt: at(day),
  }])
  await add(ctx, schema.eppImportRows, EPP_ROWS.map((row, n) => {
    const code = `INV-${301 + n}`
    return {
      id: `${batchId}-r${n}`, batchId, rowNumber: n + 2, sourceCode: code,
      originalJson: JSON.stringify({ CODIGO: code, NOMBRE: row.name, TALLA: row.size, PRECIO: row.price === null ? "" : String(row.price) }),
      normalizedJson: normalizedEpp(code, row.name, row.size, row.price, row.severity, row.issue),
      identityKey: slug(`${row.name} ${row.size}`), severity: row.severity, decision: row.decision, createdAt: at(day), updatedAt: at(day),
    }
  }))
  if (ctx.apply) await fixOldEppRows(ctx)
}

/** El lote antiguo guardaba filas sin atributos ni observaciones: su revisión se caería al abrirlo. */
async function fixOldEppRows(ctx: Ctx) {
  const old = await ctx.db.select().from(schema.eppImportRows).where(eq(schema.eppImportRows.batchId, "dev-epp-import-batch-1")).orderBy(asc(schema.eppImportRows.rowNumber))
  for (const [n, row] of old.entries()) {
    if (row.normalizedJson.includes("\"issues\"")) continue
    const source = EPP_ROWS[n % EPP_ROWS.length]!
    const code = `EPP-${201 + n}`
    await ctx.db.update(schema.eppImportRows).set({
      originalJson: JSON.stringify({ CODIGO: code, NOMBRE: source.name, TALLA: source.size }),
      normalizedJson: normalizedEpp(code, source.name, source.size, source.price ?? 9_900, "info", null),
    }).where(eq(schema.eppImportRows.id, row.id))
  }
}

export async function seedPantallasCompras(context: SeedContext): Promise<SeedResult> {
  const tally = { inserted: 0, skipped: 0, notes: [] as string[] }
  const [setting] = await context.db.select().from(schema.systemSettings).where(eq(schema.systemSettings.key, "warehouse.office_worksite_id"))
  const [previous] = await context.db.select({ codEmp: schema.dteDocuments.codEmp }).from(schema.dteDocuments).limit(1)
  const ctx: Ctx = {
    ...context,
    tally,
    office: setting?.value ?? null,
    codEmp: process.env.DTE_PORTAL_CODEMP?.trim() || previous?.codEmp || "433",
  }

  const steps = [
    seedContainers, seedContracts, seedEppFamilies, seedSupplierPrices, seedWorksiteAliases,
    seedGuides, seedAdjustments, seedConsumption,
    seedDteRuns, seedSupplierInvoices, seedUnlinkedDte,
    seedInvoices, seedDuplicates, seedBillingRuns, fixBaseInvoices,
    seedRecharges, seedEppImport,
  ]
  for (const step of steps) await step(ctx)

  return { domain: "pantallas-compras", ...tally }
}
