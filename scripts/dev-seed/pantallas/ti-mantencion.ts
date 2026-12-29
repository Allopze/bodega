import { eq } from "drizzle-orm"
import * as schema from "../../../db/schema"
import { generateCode } from "../../../lib/id"
import { DEFAULT_TEMPLATES } from "../../../lib/services/email-template-render"
import { setProductSupplierPriceTx } from "../../../lib/services/product-supplier-prices"
import { addDays, dateOnly, daysAgo, iso, monthOnly, shortHash, type SeedContext, type SeedResult } from "../shared"

/** Pantallas de TI, administración general y Mantención que el resto de la siembra deja vacías. */
export async function seedPantallasTiMantencion(context: SeedContext): Promise<SeedResult> {
  const run: Run = { context, inserted: 0, notes: [] }
  if (!context.apply) {
    return { domain: "pantallas-ti-mantencion", inserted: 0, skipped: 0, notes: ["dry-run: no se escribe nada."] }
  }

  await seedItAssetDetails(run)
  await seedItCustody(run)
  await seedItRetirements(run)
  await seedItMaintenances(run)
  await seedItSupplierLinks(run)
  await seedItTicketActivity(run)

  await seedEmailTemplates(run)
  await seedInvitations(run)
  await seedSubstitutions(run)
  await seedRateLimits(run)
  await seedDeviations(run)
  await seedApprovalTiers(run)

  await seedWorkOrderItems(run)
  await seedMechanicRequests(run)
  await seedSyncRejections(run)
  await seedPartPrices(run)

  return { domain: "pantallas-ti-mantencion", inserted: run.inserted, skipped: 0, notes: run.notes }
}

type Run = { context: SeedContext; inserted: number; notes: string[] }

/** Instante a las `hour` h de Chile, `days` días antes de hoy. */
function at(run: Run, days: number, hour = 10): string {
  return `${dateOnly(daysAgo(run.context.today, days))}T${String(hour + 3).padStart(2, "0")}:15:00.000Z`
}

const assetId = (n: number) => `dev-it-asset-${n}`

async function existingIds(run: Run, table: string): Promise<Set<string>> {
  const rows = await run.context.sql<{ id: string }[]>`select id from ${run.context.sql(table)}`
  return new Set(rows.map((row) => row.id))
}

/* ── TI ──────────────────────────────────────────────────────────────────── */

const ASSET_DETAILS: Array<[number, string, string, number, number, number]> = [
  // n, marca, modelo, costo, días hasta el fin de garantía, proveedor
  [1, "Lenovo", "ThinkPad E14", 689_990, 212, 2],
  [2, "LG", "24MK430H", 119_990, -18, 2],
  [3, "Samsung", "Galaxy A34", 249_990, -140, 4],
  [4, "Dell", "Latitude 3540", 742_000, 25, 2],
  [5, "Samsung", "S24R350", 114_900, 58, 6],
  [6, "Motorola", "Moto G54", 179_990, 84, 4],
  [7, "HP", "ProBook 440 G10", 815_000, 340, 2],
  [8, "Philips", "243V7", 109_990, 405, 6],
  [9, "Samsung", "Galaxy XCover 6", 399_990, 12, 4],
  [10, "Lenovo", "ThinkPad L14", 768_500, 160, 2],
  [11, "Dell", "P2422H", 189_000, 500, 6],
  [12, "Xiaomi", "Redmi Note 13", 169_990, 71, 4],
]

async function seedItAssetDetails(run: Run) {
  const { db, today, base } = run.context
  const suppliers = new Set(base.suppliers.map((s) => s.id))
  const rows = await db.select().from(schema.itAssets)
  for (const [n, brand, model, cost, warrantyDays, supplier] of ASSET_DETAILS) {
    const row = rows.find((asset) => asset.id === assetId(n))
    if (!row || row.brand) continue
    const supplierId = base.suppliers[supplier % Math.max(base.suppliers.length, 1)]?.id
    await db.update(schema.itAssets).set({
      brand,
      model,
      cost,
      supplierId: supplierId && suppliers.has(supplierId) ? supplierId : null,
      purchaseDate: dateOnly(addDays(today, warrantyDays - 365)),
      warrantyEndDate: dateOnly(addDays(today, warrantyDays)),
      purchaseDocType: "factura",
      purchaseDocRef: String(48_210 + n * 37),
    }).where(eq(schema.itAssets.id, row.id))
    run.inserted += 1
  }
}

type Custody = {
  n: number
  from: number
  returned?: number
  accessories: string[]
  kind?: "delivery" | "loan"
  acceptance?: "aceptada" | "pendiente" | "sin_acuse"
}

const CUSTODY: Custody[] = [
  { n: 4, from: 210, returned: 120, accessories: ["Cargador", "Bolso"] },
  { n: 7, from: 160, returned: 35, accessories: ["Cargador", "Mouse"] },
  { n: 3, from: 300, returned: 75, accessories: ["Cargador"] },
  { n: 1, from: 96, accessories: ["Cargador", "Mouse", "Bolso"], acceptance: "aceptada" },
  { n: 10, from: 41, accessories: ["Cargador", "Dock"], acceptance: "sin_acuse" },
  { n: 11, from: 5, accessories: ["Adaptador"], kind: "loan" },
]

async function seedItCustody(run: Run) {
  const { db, sql, base, actors, actor, today } = run.context
  const known = await existingIds(run, "it_asset_assignments")
  const assets = await db.select().from(schema.itAssets)
  const tech = actor("dev-tecnico-ti")

  for (const [index, item] of CUSTODY.entries()) {
    const id = `dev-tm-it-assignment-${item.n}`
    const asset = assets.find((row) => row.id === assetId(item.n))
    if (known.has(id) || !asset?.worksiteId) continue
    const pool = base.workers.filter((worker) => worker.worksiteId === asset.worksiteId)
    const worker = pool[index % Math.max(pool.length, 1)]
    if (!worker) {
      run.notes.push(`Sin trabajadores en la faena del activo ${asset.code}; sin acta.`)
      continue
    }
    const name = `${worker.firstName} ${worker.lastName}`
    const year = daysAgo(today, item.from).getUTCFullYear()
    const [seq] = await sql<{ n: number }[]>`select next_document_code('ACT', ${year}::int)::int n`
    const code = generateCode("ACT", seq!.n, year)
    const accepted = item.returned !== undefined || item.acceptance === "aceptada"
    const status = accepted ? "aceptada" : item.acceptance ?? "pendiente"
    await db.insert(schema.itAssetAssignments).values({
      id,
      code,
      assetId: asset.id,
      workerId: worker.id,
      worksiteId: asset.worksiteId,
      kind: item.kind ?? "delivery",
      deliveredAt: at(run, item.from),
      deliveredByUserId: tech,
      physicalState: item.from > 200 ? "nuevo" : "bueno",
      observations: item.kind === "loan" ? "Préstamo mientras llega el equipo definitivo." : "Se entrega configurado con correo y accesos.",
      expectedReturnDate: item.kind === "loan" ? dateOnly(addDays(today, 20)) : null,
      acceptanceStatus: status,
      acceptanceNote: status === "sin_acuse" ? "Trabajador en turno de noche; no alcanzó a firmar." : null,
      acceptedAt: accepted ? at(run, item.from - 1) : null,
      acceptedByUserId: accepted ? actors.adminUserId : null,
      returnedAt: item.returned !== undefined ? at(run, item.returned, 16) : null,
      returnedByUserId: item.returned !== undefined ? tech : null,
      returnPhysicalState: item.returned !== undefined ? (item.n === 3 ? "malo" : "bueno") : null,
      returnObservations: item.returned !== undefined ? (item.n === 3 ? "Pantalla trizada y batería inflada." : "Devuelto sin observaciones.") : null,
      createdAt: at(run, item.from),
      updatedAt: at(run, item.returned ?? item.from),
    }).onConflictDoNothing()
    await db.insert(schema.itAssignmentAccessories).values(item.accessories.map((accessory, position) => ({
      id: `${id}-acc-${position + 1}`,
      assignmentId: id,
      name: accessory,
      returnedAt: item.returned !== undefined ? at(run, item.returned, 16) : null,
    }))).onConflictDoNothing()
    await db.insert(schema.itAssetHistory).values([
      { id: `${id}-h1`, assetId: asset.id, action: "assigned", detail: `Asignado a ${name} (acta ${code}).`, actorUserId: tech, createdAt: at(run, item.from) },
      ...(item.returned !== undefined
        ? [{ id: `${id}-h2`, assetId: asset.id, action: "returned", detail: `Devuelto (acta ${code}). Estado físico: ${item.n === 3 ? "malo" : "bueno"}.`, actorUserId: tech, createdAt: at(run, item.returned, 16) }]
        : []),
    ]).onConflictDoNothing()
    if (item.returned === undefined) {
      await db.update(schema.itAssets).set({ workerId: worker.id, status: item.kind === "loan" ? "en_prestamo" : "asignado" })
        .where(eq(schema.itAssets.id, asset.id))
    }
    run.inserted += 1 + item.accessories.length
  }
}

async function seedItRetirements(run: Run) {
  const { db, actors, actor, today } = run.context
  const assets = await db.select().from(schema.itAssets)
  const tech = actor("dev-tecnico-ti")

  if (assets.some((row) => row.id === assetId(3))) {
    const rows = await db.insert(schema.itAssetRetirements).values({
      id: "dev-tm-it-retirement-3",
      assetId: assetId(3),
      date: dateOnly(daysAgo(today, 60)),
      reason: "reciclaje",
      responsibleUserId: tech,
      authorizedByUserId: actors.adminUserId,
      destination: "Punto limpio municipal de Los Ángeles",
      observations: "Equipo sin reparación posible; se borró la información antes de entregarlo.",
      previousStatus: "en_bodega",
      createdAt: at(run, 60),
    }).onConflictDoNothing().returning({ id: schema.itAssetRetirements.id })
    run.inserted += rows.length
    await db.insert(schema.itAssetHistory).values({
      id: "dev-tm-it-retirement-3-h", assetId: assetId(3), action: "retired",
      detail: "Baja de activo (reciclaje).", actorUserId: tech, createdAt: at(run, 60),
    }).onConflictDoNothing()
  }

  const history = assets.map((asset) => ({
    id: `dev-tm-it-created-${asset.id}`, assetId: asset.id, action: "created",
    detail: `Activo ${asset.code} ingresado al inventario.`, actorUserId: tech, createdAt: at(run, 330),
  }))
  if (history.length === 0) return
  const rows = await db.insert(schema.itAssetHistory).values(history).onConflictDoNothing().returning({ id: schema.itAssetHistory.id })
  run.inserted += rows.length
}

type Repair = { n: number; days: number; type: string; cost: number; issue: string | null; done: string; parts: string | null; tech: string }

const REPAIRS: Repair[] = [
  { n: 12, days: 6, type: "reparacion", cost: 48_000, issue: "No carga la batería.", done: "Ingresado a servicio técnico para cambio de puerto de carga.", parts: null, tech: "Servicio técnico Biobío" },
  { n: 2, days: 13, type: "correctiva", cost: 35_000, issue: "La imagen parpadea al encender.", done: "Cambio de fuente de poder interna.", parts: "Fuente 12 V", tech: "Servicio técnico Biobío" },
  { n: 1, days: 2, type: "preventiva", cost: 0, issue: null, done: "Limpieza, actualización del sistema y revisión de antivirus.", parts: null, tech: "Técnico TI" },
  { n: 4, days: 48, type: "actualizacion", cost: 64_990, issue: "Equipo lento al abrir planillas.", done: "Ampliación a 16 GB de memoria.", parts: "Módulo DDR4 8 GB", tech: "Técnico TI" },
  { n: 7, days: 82, type: "reparacion", cost: 92_500, issue: "Teclado con teclas sin respuesta por líquido.", done: "Reemplazo de teclado y limpieza de placa.", parts: "Teclado español", tech: "Servicio técnico Biobío" },
  { n: 9, days: 115, type: "revision", cost: 0, issue: "Se reinicia en terreno.", done: "Revisión de batería y actualización de firmware.", parts: null, tech: "Técnico TI" },
  { n: 10, days: 164, type: "reparacion", cost: 129_000, issue: "Bisagra quebrada.", done: "Cambio de carcasa superior.", parts: "Carcasa y bisagras", tech: "Servicio técnico Biobío" },
]

async function seedItMaintenances(run: Run) {
  const { db, actor } = run.context
  const assets = await db.select().from(schema.itAssets)
  const tech = actor("dev-tecnico-ti")
  for (const [index, repair] of REPAIRS.entries()) {
    const asset = assets.find((row) => row.id === assetId(repair.n))
    if (!asset) continue
    const id = `dev-tm-it-maintenance-${index + 1}`
    const date = at(run, repair.days).slice(0, 10)
    const rows = await db.insert(schema.itMaintenances).values({
      id, assetId: asset.id, type: repair.type, date,
      reportedIssue: repair.issue, diagnosis: repair.issue ? "Falla confirmada en la revisión." : null,
      workDone: repair.done, partsUsed: repair.parts, supplierId: repair.cost > 0 ? asset.supplierId : null,
      technicianName: repair.tech, technicianUserId: repair.tech === "Técnico TI" ? tech : null,
      cost: repair.cost, createdAt: at(run, repair.days), updatedAt: at(run, repair.days),
    }).onConflictDoNothing().returning({ id: schema.itMaintenances.id })
    run.inserted += rows.length
    await db.insert(schema.itAssetHistory).values({
      id: `${id}-h`, assetId: asset.id, action: "maintenance",
      detail: `Mantención ${repair.type} registrada: ${repair.done}`, actorUserId: tech, createdAt: at(run, repair.days),
    }).onConflictDoNothing()
  }
}

async function seedItSupplierLinks(run: Run) {
  const { db, base } = run.context
  const links: Array<[number, string, string]> = [
    [2, "venta_hardware", "Notebooks y monitores, despacho a Los Ángeles."],
    [4, "telefonia", "Planes de voz y equipos para faena."],
    [6, "reparacion", "Servicio técnico con retiro en oficina."],
    [8, "licencias", "Renovación anual de ofimática y antivirus."],
  ]
  const rows = links.flatMap(([index, category, notes]) => {
    const supplier = base.suppliers[index % Math.max(base.suppliers.length, 1)]
    return supplier ? [{ id: `dev-tm-it-supplier-${category}`, supplierId: supplier.id, category, notes }] : []
  })
  if (rows.length === 0) return
  const done = await db.insert(schema.itSupplierLinks).values(rows).onConflictDoNothing().returning({ id: schema.itSupplierLinks.id })
  run.inserted += done.length
}

const TICKETS: Array<[string, string, string, string]> = [
  ["Notebook no enciende en la oficina de faena", "Desde esta mañana no prende aunque está conectado al cargador.", "¿La luz del cargador enciende? Prueba con otro enchufe.", "Sí enciende, pero el equipo sigue apagado."],
  ["No llega correo al teléfono de terreno", "El correo dejó de sincronizar después de cambiar la clave.", "Vuelve a ingresar la clave en la cuenta del teléfono.", "Quedó sincronizando, confirmo mañana."],
  ["Impresora de bodega atasca las guías", "Cada dos o tres hojas se traba y hay que abrirla.", "Se pidió el kit de rodillos al proveedor.", "Mientras tanto imprimimos en la oficina."],
  ["Clave vencida del sistema de compras", "No puedo ingresar para aprobar solicitudes.", "Clave restablecida; cámbiala al entrar.", "Ya pude ingresar, gracias."],
  ["Sin internet en el contenedor de supervisión", "El router quedó con luz roja desde el corte de energía.", "Reinicia el router y deja pasar cinco minutos.", "Sigue igual después de reiniciar."],
  ["Teléfono con pantalla trizada", "Se cayó al bajar de la camioneta, todavía responde.", "Hay un equipo de reemplazo en oficina central.", "Lo retiro el viernes con el transporte."],
  ["Instalar programa para planos", "Necesito abrir los planos de la planta en el notebook.", "Se instalará un visor gratuito por conexión remota.", "Avísame la hora para dejar el equipo encendido."],
  ["Acceso a carpeta compartida de prevención", "El equipo nuevo no muestra la carpeta.", "Se agregó el permiso y se mapeó la unidad.", "Ya aparece."],
]

async function seedItTicketActivity(run: Run) {
  const { db, actor } = run.context
  const tickets = await db.select().from(schema.itTickets)
  const tech = actor("dev-tecnico-ti")
  for (const [index, [subject, description, reply, answer]] of TICKETS.entries()) {
    const ticket = tickets.find((row) => row.id === `dev-it-ticket-${index + 1}`)
    if (!ticket) continue
    if (ticket.subject.startsWith("Ticket demo")) {
      await db.update(schema.itTickets).set({ subject, description }).where(eq(schema.itTickets.id, ticket.id))
      run.inserted += 1
    }
    const start = new Date(ticket.createdAt).getTime()
    const after = (hours: number) => iso(new Date(start + hours * 3_600_000))
    const rows = await db.insert(schema.itTicketComments).values([
      { id: `dev-tm-it-comment-${index + 1}-1`, ticketId: ticket.id, body: reply, authorUserId: tech, createdAt: after(3) },
      { id: `dev-tm-it-comment-${index + 1}-2`, ticketId: ticket.id, body: answer, authorUserId: ticket.requesterUserId, createdAt: after(6) },
      { id: `dev-tm-it-comment-${index + 1}-3`, ticketId: ticket.id, body: "Revisar si queda cubierto por la garantía antes de gastar.", authorUserId: tech, isInternal: true, createdAt: after(27) },
    ]).onConflictDoNothing().returning({ id: schema.itTicketComments.id })
    run.inserted += rows.length
  }
}

/* ── Administración ──────────────────────────────────────────────────────── */

/** Las mismas filas que «Restaurar plantillas base». Tenerlas no envía nada: sin ellas ya se usa el texto por defecto. */
async function seedEmailTemplates(run: Run) {
  const rows = await run.context.db.insert(schema.emailTemplates).values(DEFAULT_TEMPLATES.map((template) => ({
    id: `dev-tm-email-template-${template.key}`,
    key: template.key,
    name: template.name,
    subject: template.subject,
    bodyHtml: template.bodyHtml,
    isDefault: true,
  }))).onConflictDoNothing().returning({ id: schema.emailTemplates.id })
  run.inserted += rows.length
}

async function seedInvitations(run: Run) {
  const { db, sql, base, actors, today } = run.context
  const month = monthOnly(today)
  const roles = await sql<{ id: string; name: string }[]>`select id, name from roles`
  const people: Array<[string, string, string]> = [
    ["marcela.ruiz", "Marcela Ruiz Soto", "solicitante_faena"],
    ["rodrigo.pena", "Rodrigo Peña Vera", "mecanico"],
    ["claudia.saez", "Claudia Sáez Mora", "prevencionista_faena"],
  ]
  const rows = people.flatMap(([slug, name, roleName], index) => {
    const role = roles.find((row) => row.name === roleName)
    const worksite = base.worksites[index % Math.max(base.worksites.length, 1)]
    if (!role || !worksite) return []
    return [{
      id: `dev-tm-invitation-${month}-${index + 1}`,
      email: `${slug}.${month}@example.com`,
      name,
      tokenHash: shortHash(`dev-tm-invitation-${month}-${index + 1}`),
      roleIdsJson: JSON.stringify([role.id]),
      worksiteAssignmentsJson: JSON.stringify([{ worksiteId: worksite.id, isPrimary: true }]),
      invitedByUserId: actors.adminUserId,
      expiresAt: iso(addDays(today, 6 + index * 3)),
      lastSentAt: at(run, index + 1),
      sendCount: 1,
      createdAt: at(run, index + 1),
    }]
  })
  if (rows.length === 0) return
  const done = await db.insert(schema.userInvitations).values(rows).onConflictDoNothing().returning({ id: schema.userInvitations.id })
  run.inserted += done.length
}

/** Cuentas sin clave, sin roles ni faenas: no pueden entrar ni reciben avisos de ningún rol. */
async function seedSubstitutions(run: Run) {
  const { db, actor, today } = run.context
  const month = monthOnly(today)
  const list: Array<{ key: string; name: string; titular: string; start: number; end: number; active: boolean }> = [
    { key: `vigente-${month}`, name: "Paola Contreras (reemplazo)", titular: "dev-sec", start: 8, end: -18, active: true },
    { key: "vencida-1", name: "Héctor Sanhueza (reemplazo)", titular: "dev-jt", start: 95, end: 74, active: false },
    { key: "vencida-2", name: "Daniela Fuica (reemplazo)", titular: "dev-prev-faena", start: 52, end: 37, active: false },
  ]
  const rows = list.map((item) => ({
    id: `dev-tm-sub-${item.key}`,
    name: item.name,
    email: `suplente.${item.key}@example.com`,
    hashedPassword: "dev-sin-clave",
    isActive: item.active,
    isTemporary: true,
    validUntil: iso(daysAgo(today, item.end)),
    substituteForUserId: actor(item.titular),
    createdAt: at(run, item.start),
    updatedAt: at(run, item.start),
  }))
  const done = await db.insert(schema.users).values(rows).onConflictDoNothing().returning({ id: schema.users.id })
  run.inserted += done.length
}

async function seedRateLimits(run: Run) {
  const now = run.context.today.getTime()
  const rows = [
    { key: "203.0.113.24", count: 20, successCount: 2, lockUntil: now + 12 * 3_600_000 },
    { key: "porteria.norte@example.com", count: 5, successCount: 0, lockUntil: now + 8 * 3_600_000 },
    { key: "203.0.113.87", count: 6, successCount: 0, lockUntil: now - 2 * 3_600_000 },
    { key: "turno.noche@example.com", count: 3, successCount: 1, lockUntil: 0 },
  ].map((row) => ({ ...row, updatedAt: iso(new Date(now - 3_600_000)) }))
  const done = await run.context.db.insert(schema.rateLimits).values(rows).onConflictDoNothing().returning({ key: schema.rateLimits.key })
  run.inserted += done.length
}

async function seedDeviations(run: Run) {
  const list: Array<[string, "leve" | "moderado" | "grave" | "fatal", boolean]> = [
    ["Extintor descargado o con sello roto", "grave", true],
    ["Vía de evacuación obstruida", "grave", true],
    ["Trabajador sin elementos de protección personal", "moderado", true],
    ["Derrame de aceite o combustible sin contener", "moderado", true],
    ["Tablero eléctrico abierto o sin señalización", "fatal", true],
    ["Desorden y materiales en zonas de tránsito", "leve", true],
    ["Equipo en movimiento sin segregación de peatones", "fatal", true],
    ["Botiquín incompleto", "leve", false],
  ]
  const rows = list.map(([label, danoPotencial, isActive], index) => ({
    id: `dev-tm-deviation-${index + 1}`,
    label,
    danoPotencial,
    isActive,
    createdByUserId: run.context.actor("dev-prev"),
    createdAt: at(run, 120 - index),
    updatedAt: at(run, 120 - index),
  }))
  const done = await run.context.db.insert(schema.preventionDeviationCatalog).values(rows).onConflictDoNothing()
    .returning({ id: schema.preventionDeviationCatalog.id })
  run.inserted += done.length
}

/** Inactivos: se ven en la tabla sin cambiar quién aprueba. */
async function seedApprovalTiers(run: Run) {
  const rows = [
    { id: "dev-tm-tier-1", requestType: "repuestos", minAmountClp: 500_000, maxAmountClp: 2_000_000, requiredPermission: "repuestos:approve" },
    { id: "dev-tm-tier-2", requestType: "servicios", minAmountClp: 1_000_000, maxAmountClp: 5_000_000, requiredPermission: "servicios:approve" },
    { id: "dev-tm-tier-3", requestType: "*", minAmountClp: 5_000_001, maxAmountClp: null, requiredPermission: "repuestos:approve" },
  ].map((row) => ({ ...row, active: false }))
  const done = await run.context.db.insert(schema.approvalTiers).values(rows).onConflictDoNothing().returning({ id: schema.approvalTiers.id })
  run.inserted += done.length
}

/* ── Mantención ──────────────────────────────────────────────────────────── */

const OT_LINES: Array<["anexo" | "mantencion", string]> = [
  ["mantencion", "Cambio de aceite de motor y filtros"],
  ["mantencion", "Engrase general y revisión de fugas"],
  ["anexo", "Reemplazo de manguera hidráulica dañada"],
]

async function seedWorkOrderItems(run: Run) {
  const { sql, db, actor } = run.context
  const orders = await sql<{ id: string; status: string; created_at: string }[]>`
    select id, status, created_at from mant_work_orders where id like 'dev-ver-%' order by id
  `
  const mechanic = actor("dev-mecanico")
  const rows = orders.flatMap((order) => {
    const finished = ["trabajo_terminado", "recepcionada", "cerrada"].includes(order.status)
    const created = new Date(order.created_at).getTime()
    return OT_LINES.map(([kind, description], position) => ({
      id: `dev-tm-otitem-${order.id}-${position + 1}`,
      workOrderId: order.id,
      kind,
      origin: kind === "anexo" ? "taller" : "solicitud",
      description,
      sortOrder: position + 1,
      done: finished ? (position === 2 ? "no" : "si") : null,
      note: finished && position === 2 ? "Manguera en buen estado; sólo se reapretó." : null,
      markedByUserId: finished ? mechanic : null,
      markedAt: finished ? iso(new Date(created + 6 * 3_600_000)) : null,
      createdByUserId: mechanic,
      createdAt: iso(new Date(created)),
    }))
  })
  if (rows.length === 0) return
  run.inserted += (await db.insert(schema.mantWorkOrderItems).values(rows).onConflictDoNothing().returning({ id: schema.mantWorkOrderItems.id })).length
}

async function seedMechanicRequests(run: Run) {
  const { sql, db, actor } = run.context
  const mechanic = actor("dev-mecanico")
  const orders = await sql<{ id: string; vehicle_id: string; worksite_id: string }[]>`
    select id, vehicle_id, worksite_id from mant_work_orders where status = 'solicitada' and id like 'dev-%' order by id limit 2
  `
  const records = await sql<{ id: string; vehicle_id: string; worksite_id: string }[]>`
    select id, vehicle_id, worksite_id from mant_records
    where id like 'dev-mant-%' and kind = 'P' and status = 'vigente' order by work_date desc, id limit 2
  `
  const reasons = ["La lectura quedó con un dígito de más, favor corregir.", "Marqué no realizado un punto que sí se hizo."]
  const rows = [
    ...orders.map((order) => ({
      id: `dev-tm-request-ot-${order.id}`, kind: "work_order", requestedByUserId: mechanic, worksiteId: order.worksite_id,
      vehicleId: order.vehicle_id, workOrderId: order.id, targetType: null, targetId: null,
      text: "Pierde aceite por el mando final, conviene revisarlo antes del próximo turno.", createdAt: at(run, 1),
    })),
    ...records.map((record, index) => ({
      id: `dev-tm-request-fix-${record.id}`, kind: "correction", requestedByUserId: mechanic, worksiteId: record.worksite_id,
      vehicleId: record.vehicle_id, workOrderId: null, targetType: "record", targetId: record.id,
      text: reasons[index % reasons.length]!, createdAt: at(run, index),
    })),
  ]
  if (rows.length === 0) return
  run.inserted += (await db.insert(schema.mantMechanicRequests).values(rows).onConflictDoNothing().returning({ id: schema.mantMechanicRequests.id })).length
}

async function seedSyncRejections(run: Run) {
  const { sql, db, actor, actors, today } = run.context
  const orders = await sql<{ id: string; vehicle_id: string; worksite_id: string }[]>`
    select id, vehicle_id, worksite_id from mant_work_orders where id like 'dev-%' and status in ('asignada', 'en_ejecucion') order by id desc limit 3
  `
  const month = monthOnly(today)
  const cases = [
    { kind: "work_order", action: "start", httpStatus: 409, code: "rejected", message: "La OT ya estaba en taller; actualiza antes de volver a enviar." },
    { kind: "record", action: null, httpStatus: 422, code: "missing_photos", message: "Falta la foto de los filtros usados." },
    { kind: "work_order", action: "finish", httpStatus: 422, code: "invalid", message: "La lectura de término es menor que la de ingreso." },
  ]
  const rows = orders.map((order, index) => ({
    id: `dev-tm-rejection-${month}-${index + 1}`,
    ...cases[index % cases.length]!,
    operationId: `dev-tm-op-${month}-${index + 1}`,
    userId: actor("dev-mecanico"),
    worksiteId: order.worksite_id,
    vehicleId: order.vehicle_id,
    workOrderId: order.id,
    attempts: index + 1,
    createdAt: at(run, index + 1),
    lastRejectedAt: at(run, index + 1, 14),
    reviewedAt: index === 2 ? at(run, 1) : null,
    reviewedByUserId: index === 2 ? actors.adminUserId : null,
  }))
  if (rows.length === 0) return
  run.inserted += (await db.insert(schema.mantSyncRejections).values(rows).onConflictDoNothing().returning({ id: schema.mantSyncRejections.id })).length
}

/** Lo mismo que anota la emisión de una OC: un precio por proveedor, en orden de fecha. */
async function seedPartPrices(run: Run) {
  const { sql, db, actors } = run.context
  const lines = await sql<{ order_id: string; product_id: string; supplier_id: string; unit_price: number; issued_at: string }[]>`
    select po.id order_id, i.product_id, po.supplier_id, i.unit_price::float unit_price, po.issued_at
    from purchase_order_items i join purchase_orders po on po.id = i.purchase_order_id
    where i.product_id like 'dev-prod-rep-%' and po.supplier_id is not null and po.issued_at is not null
      and po.status not in ('draft', 'cancelled') and i.unit_price > 0
      and not exists (select 1 from product_supplier_price_history h where h.source_id = po.id and h.product_id = i.product_id)
    order by po.issued_at, po.id
  `
  for (const line of lines) {
    const result = await db.transaction((tx) => setProductSupplierPriceTx(tx, {
      productId: line.product_id,
      supplierId: line.supplier_id,
      unitPrice: line.unit_price,
      source: "purchase_order",
      sourceId: line.order_id,
      effectiveAt: new Date(line.issued_at).toISOString(),
      userId: actors.adminUserId,
      rejectOlderThanCurrent: true,
    }))
    if (result.changed) run.inserted += 1
  }
}
