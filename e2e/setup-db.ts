import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import bcrypt from "bcryptjs"
import { loadEnvConfig } from "@next/env"
import { eq, sql } from "drizzle-orm"
import * as schema from "../db/schema"
import { SYSTEM_PERMISSIONS } from "../lib/auth/system-rbac"
import { seedMantencionE2E } from "./fixtures/mantencion-setup"
import { seedRepuestosCatalogoE2E } from "./fixtures/repuestos-catalogo-setup"
import { INSPECCION_EXTINTORES } from "../lib/sst/definitions/inspeccion-extintores"
import { residualColumns } from "../lib/prevention/miper/entry-extras"
import {
  assertSafeDestructiveDatabase,
  getDatabaseNameFromUrl,
  getMaintenanceDatabaseUrl,
  quotePostgresIdentifier,
} from "../lib/testing/destructive-database-guard"

loadEnvConfig(process.cwd())

const dbUrl = process.env.DATABASE_URL
if (!dbUrl) throw new Error("DATABASE_URL is required for E2E setup")

const migrationsFolder = path.resolve(process.cwd(), "db/migrations")

async function main() {
  assertSafeDestructiveDatabase({
    databaseUrl: dbUrl!,
    allowDestructiveReset: process.env.E2E_ALLOW_DESTRUCTIVE_RESET === "true",
    context: "E2E",
  })
  await ensureDatabaseExists(dbUrl!)

  // Drop and recreate the public schema to start from a clean slate
  const setupClient = postgres(dbUrl!, { max: 1 })
  const setupDb = drizzle(setupClient)
  await setupDb.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`)
  await setupDb.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`)
  await setupDb.execute(sql`CREATE SCHEMA public`)
  await setupDb.execute(sql`CREATE SCHEMA drizzle`)
  await setupDb.execute(sql`GRANT ALL ON SCHEMA public TO PUBLIC`)
  await setupClient.end()

  // Run migrations
  const migrationClient = postgres(dbUrl!, { max: 1 })
  await migrate(drizzle(migrationClient), { migrationsFolder })
  await migrationClient.end()

  // Insert test fixtures
  const client = postgres(dbUrl!, { max: 1 })
  const db = drizzle(client, { schema })

  const password = await bcrypt.hash("chome2026", 10)
  const now = new Date().toISOString()

  await db.insert(schema.roles).values({
    id: "rol-admin",
    name: "administrador",
    label: "Administrador",
    description: "Control total E2E",
    isGlobal: true,
  })

  // Los permisos se derivan del registry de módulos (`SYSTEM_PERMISSIONS`), no
  // de una copia a mano. Antes eran 93 hardcodeados contra los 204 que declaran
  // los manifests, así que al admin de e2e le faltaban los `*:view` de 12
  // módulos de prevención y ~13 specs de humo morían en /forbidden sin que la
  // causa se pareciera en nada a un problema de permisos. Derivarlos hace que
  // un permiso nuevo en cualquier manifest quede sembrado solo.
  await db.insert(schema.permissions).values(SYSTEM_PERMISSIONS)
  await db.insert(schema.rolePermissions).values(
    SYSTEM_PERMISSIONS.map((permission) => ({ roleId: "rol-admin", permissionId: permission.id })),
  )

  await db.insert(schema.users).values({
    id: "user-admin-e2e",
    name: "Admin E2E",
    email: "admin@e2e.chome.cl",
    hashedPassword: password,
    avatarColor: "160",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-admin-e2e", roleId: "rol-admin" })

  await db.insert(schema.worksites).values({
    id: "ws-e2e",
    name: "Faena E2E",
    code: "E2E-001",
    address: "Ruta E2E",
    region: "Testing",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-admin-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  // Jefe de faena: reproduce el rol real que traspasa el reporte físico.
  // No recibe revisión, administración de plantillas ni gestión de flota.
  await db.insert(schema.roles).values({
    id: "rol-jefe-terreno-e2e",
    name: "jefe_terreno",
    label: "Jefe de faena",
    description: "Ejecuta e ingresa reportes físicos de su faena — E2E",
    isGlobal: false,
  })
  await db.insert(schema.rolePermissions).values([
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-prev-insp-view" },
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-prev-insp-execute" },
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-prev-insp-ingest" },
    // Fase 5: el jefe de terreno es el destinatario natural de una asignación
    // nominal del programa preventivo, y sin estos dos permisos su cola de
    // pendientes no trae ninguna actividad del PDTP — que es justo lo que
    // e2e/pdtp-asignacion-nominal.spec.ts tiene que ver aparecer.
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-prev-pdtp-view" },
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-prev-pdtp-execute" },
    // `modules/operations/manifest.ts` concede `operations:view_work` al rol
    // `jefe_terreno` por defecto: sin esta fila el sembrado E2E le negaba
    // /pendientes a un rol que en producción SÍ la tiene, y la cola —que es
    // justo donde se ve el efecto de una asignación nominal— respondía
    // /forbidden.
    { roleId: "rol-jefe-terreno-e2e", permissionId: "p-ops-view-work" },
  ])
  await db.insert(schema.users).values({
    id: "user-jefe-terreno-e2e",
    name: "Jefe Faena E2E",
    email: "jefe.faena@e2e.chome.cl",
    hashedPassword: password,
    avatarColor: "35",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-jefe-terreno-e2e", roleId: "rol-jefe-terreno-e2e" })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-jefe-terreno-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  /* MIPER F1 (spec 2026-09-30): las tres firmas del flujo, cada una con sólo su
   * permiso, para que el E2E pruebe la segregación real y no la del admin.
   *
   * Van como roles propios y no sobre `rol-admin` porque el flujo RE-04 prohíbe
   * que una misma persona envíe, revise y apruebe: con el admin —que tiene los
   * cuatro permisos— el E2E certificaría la excepción, no la regla. Los ids de
   * permiso son los del manifiesto (`modules/prevention/manifest.ts`) y
   * `SYSTEM_PERMISSIONS` los sembró arriba, así que la FK se cumple.
   *
   * `prevencionista` sólo aparecía hasta acá como rótulo de firma en otros
   * fixtures, no como `roles.name`: el nombre queda libre para la jefatura. */
  const miperRoles = [
    { id: "rol-prev-faena-e2e", name: "prevencionista_faena", label: "Prevencionista faena", isGlobal: false, permissions: ["p-prev-risk-view", "p-prev-risk-edit"] },
    { id: "rol-prev-jefa-e2e", name: "prevencionista", label: "Jefe del Departamento de Prevención de Riesgos", isGlobal: true, permissions: ["p-prev-risk-view", "p-prev-risk-review"] },
    { id: "rol-legal-e2e", name: "gerente_legal_rrhh", label: "Gerencia Legal y Recursos Humanos", isGlobal: true, permissions: ["p-prev-risk-view", "p-prev-risk-approve-legal"] },
    // Sólo ver (V1): la persona que consulta la MIPER sin poder tocarla.
    { id: "rol-miper-lectura-e2e", name: "miper_lectura", label: "MIPER — sólo lectura", isGlobal: true, permissions: ["p-prev-risk-view"] },
  ]
  for (const role of miperRoles) {
    await db.insert(schema.roles).values({ id: role.id, name: role.name, label: role.label, description: `${role.label} — E2E MIPER`, isGlobal: role.isGlobal })
    await db.insert(schema.rolePermissions).values(role.permissions.map((permissionId) => ({ roleId: role.id, permissionId })))
  }
  const miperUsers = [
    // Acotada a ws-e2e: la MIPER de una faena sólo la edita quien la tiene en
    // su alcance, y ese recorte también es parte de lo que se prueba.
    { id: "user-prev-faena-e2e", name: "Prevencionista Faena E2E", email: "prev.faena@e2e.chome.cl", roleId: "rol-prev-faena-e2e", scoped: true },
    { id: "user-jefa-prev-e2e", name: "Jefa Prevención E2E", email: "jefa.prevencion@e2e.chome.cl", roleId: "rol-prev-jefa-e2e", scoped: false },
    { id: "user-legal-e2e", name: "Legal y RRHH E2E", email: "legal.rrhh@e2e.chome.cl", roleId: "rol-legal-e2e", scoped: false },
    { id: "user-miper-lectura-e2e", name: "MIPER Lectura E2E", email: "miper.lectura@e2e.chome.cl", roleId: "rol-miper-lectura-e2e", scoped: false },
  ]
  for (const user of miperUsers) {
    await db.insert(schema.users).values({ id: user.id, name: user.name, email: user.email, hashedPassword: password, avatarColor: "200", isActive: true, createdAt: now, updatedAt: now })
    await db.insert(schema.userRoles).values({ userId: user.id, roleId: user.roleId })
    if (user.scoped) await db.insert(schema.worksiteUsers).values({ userId: user.id, worksiteId: "ws-e2e", isPrimary: true })
  }

  /* Segundo jefe de terreno de la MISMA faena (Fase 5). Dos personas con el
   * mismo cargo es la situación que hace necesaria la asignación nominal: sin
   * ella la misma fila le aparece a los dos en /pendientes y ninguno sabe si
   * es suya. `e2e/pdtp-asignacion-nominal.spec.ts` le asigna la actividad a
   * este usuario y comprueba que el otro deja de verla. */
  await db.insert(schema.users).values({
    id: "user-jt-pdtp-e2e",
    name: "JT Asignado E2E",
    email: "jt@e2e.chome.cl",
    hashedPassword: password,
    avatarColor: "95",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-jt-pdtp-e2e", roleId: "rol-jefe-terreno-e2e" })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-jt-pdtp-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  await db.insert(schema.users).values({
    id: "user-ops-e2e",
    name: "Comprador E2E",
    email: "comprador@e2e.chome.cl",
    hashedPassword: password,
    avatarColor: "180",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-ops-e2e", roleId: "rol-admin" })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-ops-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  await db.insert(schema.fuelSuppliers).values({
    id: "fuel-sup-e2e",
    name: "Proveedor Combustible E2E",
    rut: "76.111.222-3",
    contactName: "Proveedor E2E",
    contactEmail: "combustible@e2e.cl",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.fuelVehicles).values({
    id: "fuel-veh-e2e",
    plate: "E2E-FUEL-1",
    type: "camioneta",
    equipmentTypeId: "fet-camioneta",
    meterType: "odometer",
    performanceUnit: "km_per_liter",
    brand: "Toyota",
    model: "Hilux",
    year: 2024,
    worksiteId: "ws-e2e",
    responsibleUserId: "user-admin-e2e",
    operationalStatus: "operativo",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.fuelVehicleProducts).values({
    vehicleId: "fuel-veh-e2e",
    productId: "fuel-diesel",
  })

  // ── TI fixture: un tipo, un activo y un ticket para el módulo de TI
  // (e2e/ti-modulo.spec.ts). El admin e2e ya tiene todos los permisos `ti:*`
  // porque se derivan de SYSTEM_PERMISSIONS más arriba.
  await db.insert(schema.itAssetTypes).values({
    id: "it-type-e2e",
    name: "Notebook",
    codePrefix: "NB",
    category: "computacion",
    hasSpecs: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.itAssets).values({
    id: "it-asset-e2e",
    code: "TI-E2E-0001",
    assetTypeId: "it-type-e2e",
    brand: "Lenovo",
    model: "ThinkPad T14",
    serialNumber: "E2E-SN-0001",
    status: "disponible",
    worksiteId: "ws-e2e",
    location: "Oficina central E2E",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.itTickets).values({
    id: "it-ticket-e2e",
    code: "INC-E2E-0001",
    subject: "Notebook no enciende",
    description: "Ticket de prueba E2E para el módulo TI.",
    category: "hardware",
    priority: "normal",
    status: "nuevo",
    requesterUserId: "user-admin-e2e",
    worksiteId: "ws-e2e",
    createdAt: now,
    updatedAt: now,
  })

  // Second worksite for scope testing
  await db.insert(schema.worksites).values({
    id: "ws-restricted-e2e",
    name: "Faena Restringida E2E",
    code: "E2E-RESTR",
    address: "Ruta Restringida",
    region: "Testing",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  // Scoped user (solicitante_faena) — only has access to ws-e2e
  await db.insert(schema.roles).values({
    id: "rol-sol-faena",
    name: "solicitante_faena",
    label: "Solicitante faena",
    description: "Solicita ítems para sus faenas asignadas — E2E",
  })
  const solFaenaPermissions = [
    { roleId: "rol-sol-faena", permissionId: "p-req-create" },
    { roleId: "rol-sol-faena", permissionId: "p-req-own" },
    { roleId: "rol-sol-faena", permissionId: "p-rec-reg-faena" },
    { roleId: "rol-sol-faena", permissionId: "p-rec-view" },
    { roleId: "rol-sol-faena", permissionId: "p-wh-stock" },
    { roleId: "rol-sol-faena", permissionId: "p-wh-mov" },
    { roleId: "rol-sol-faena", permissionId: "p-ops-view-work" },
  ]
  await db.insert(schema.rolePermissions).values(solFaenaPermissions)

  /*
   * Observador de prevención: ve los indicadores pero **no** puede cargar los
   * denominadores. Existe para una pregunta concreta de TASK-UI-009 que no se
   * podía responder con los tres usuarios anteriores: cuando falta el
   * denominador de horas-hombre y la tasa aparece como «—», ¿quien no puede
   * corregirlo entiende **por qué** falta, o se queda ante un guion mudo?
   *
   * Sin este rol, la prueba por rol sólo podía ejercitar el caso de quien sí
   * puede arreglarlo, que es el fácil.
   */
  await db.insert(schema.roles).values({
    id: "rol-prev-lectura",
    name: "prevencion_lectura",
    label: "Prevención — sólo lectura",
    description: "Consulta indicadores SST sin poder registrar denominadores — E2E",
  })
  await db.insert(schema.rolePermissions).values([
    { roleId: "rol-prev-lectura", permissionId: "p-prev-ind-view" },
  ])
  await db.insert(schema.users).values({
    id: "user-prev-lectura-e2e",
    name: "Prevención Lectura E2E",
    email: "prevencion.lectura@e2e.chome.cl",
    hashedPassword: await bcrypt.hash("chome2026", 10),
    avatarColor: "260",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-prev-lectura-e2e", roleId: "rol-prev-lectura" })
  // Con alcance a una faena: sin él no ve ningún indicador y la prueba por rol
  // se saltaría sin comprobar nada, que es peor que fallar.
  await db.insert(schema.worksiteUsers).values({
    userId: "user-prev-lectura-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  /*
   * Combustible sin costos: `combustibles:view` + `create`, como
   * `jefe_mantencion`. Prueba que «Facturas y pagos» no aparece en el menú y
   * que las pantallas con montos (facturas, nueva carga) rechazan la ruta
   * escrita a mano (control-operacional-navegacion.spec.ts).
   */
  await db.insert(schema.roles).values({
    id: "rol-comb-sin-costos",
    name: "combustible_sin_costos",
    label: "Combustible sin costos",
    description: "Ve consumo y cargas de combustible, sin montos — E2E",
  })
  await db.insert(schema.rolePermissions).values([
    { roleId: "rol-comb-sin-costos", permissionId: "p-fuel-view" },
    { roleId: "rol-comb-sin-costos", permissionId: "p-fuel-create" },
  ])
  await db.insert(schema.users).values({
    id: "user-comb-sin-costos-e2e",
    name: "Combustible Sin Costos E2E",
    email: "combustible.sincostos@e2e.chome.cl",
    hashedPassword: await bcrypt.hash("chome2026", 10),
    avatarColor: "120",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-comb-sin-costos-e2e", roleId: "rol-comb-sin-costos" })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-comb-sin-costos-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })
  await db.insert(schema.users).values({
    id: "user-scoped-e2e",
    name: "Scoped E2E",
    email: "scoped@e2e.chome.cl",
    hashedPassword: await bcrypt.hash("scoped2026", 10),
    avatarColor: "200",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-scoped-e2e", roleId: "rol-sol-faena" })
  await db.insert(schema.worksiteUsers).values({
    userId: "user-scoped-e2e",
    worksiteId: "ws-e2e",
    isPrimary: true,
  })

  /*
   * Admin con permisos parciales: agrupa "admin:products" y
   * "admin:deviation_catalog" (categoría Catálogos, dos de sus ítems) más
   * "admin:notifications" y "admin:smtp" (dos de los cuatro ítems de
   * Comunicaciones e integraciones — dos, no uno, para que esa categoría siga
   * mostrándose como acordeón y no colapse al caso plano de un solo ítem, que
   * ya cubre "Prevención"), dejando fuera el resto. Sin este rol, ningún e2e
   * ejercita el sidebar de Administración con una sesión real y parcialmente
   * autorizada — todo pasaba por rol-admin (todos los permisos) o por roles
   * sin ningún admin:* (ninguno), que no distinguen un bug de filtrado por ítem.
   */
  const partialAdminPermissionIds = [
    "admin:products", "admin:deviation_catalog", "admin:notifications", "admin:smtp",
  ].map((name) => SYSTEM_PERMISSIONS.find((p) => p.name === name)!.id)
  await db.insert(schema.roles).values({
    id: "rol-admin-parcial",
    name: "admin_parcial",
    label: "Admin parcial E2E",
    description: "Ve solo Catálogos (parcial) y Comunicaciones en Administración — E2E",
  })
  await db.insert(schema.rolePermissions).values(
    partialAdminPermissionIds.map((permissionId) => ({ roleId: "rol-admin-parcial", permissionId })),
  )
  await db.insert(schema.users).values({
    id: "user-admin-parcial-e2e",
    name: "Admin Parcial E2E",
    email: "admin.parcial@e2e.chome.cl",
    hashedPassword: await bcrypt.hash("chome2026", 10),
    avatarColor: "310",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-admin-parcial-e2e", roleId: "rol-admin-parcial" })

  /*
   * RR. HH. sin administración de integraciones: ve /admin/talana
   * (`admin:workers_hr`) pero no puede configurar la sincronización
   * (`admin:talana_settings` es sólo del administrador). Es la frontera que
   * `e2e/talana-configuracion.spec.ts` verifica con una sesión real.
   */
  const hrPermissionIds = ["admin:workers_hr"]
    .map((name) => SYSTEM_PERMISSIONS.find((p) => p.name === name)!.id)
  await db.insert(schema.roles).values({
    id: "rol-rrhh-e2e",
    name: "rrhh_e2e",
    label: "RR. HH. E2E",
    description: "Ve la sincronización con Talana sin poder configurarla — E2E",
    isGlobal: true,
  })
  await db.insert(schema.rolePermissions).values(
    hrPermissionIds.map((permissionId) => ({ roleId: "rol-rrhh-e2e", permissionId })),
  )
  await db.insert(schema.users).values({
    id: "user-rrhh-e2e",
    name: "RR. HH. E2E",
    email: "rrhh@e2e.chome.cl",
    hashedPassword: await bcrypt.hash("chome2026", 10),
    avatarColor: "200",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.userRoles).values({ userId: "user-rrhh-e2e", roleId: "rol-rrhh-e2e" })

  await db.insert(schema.suppliers).values({
    id: "sup-e2e",
    name: "Proveedor E2E",
    rut: "76.000.000-0",
    businessActivity: "Venta de material industrial",
    address: "Av. Industrial 1234",
    commune: "Santiago",
    city: "Santiago",
    paymentTerms: "30 días",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.productCategories).values({
    id: "cat-e2e",
    name: "Categoría E2E",
    slug: "categoria-e2e",
    isEpp: false,
    requiresPrevencion: false,
    sortOrder: 1,
  })
  await db.insert(schema.productCategories).values({
    id: "cat-epp-e2e",
    name: "EPP E2E",
    slug: "epp-e2e",
    isEpp: true,
    requiresPrevencion: false,
    sortOrder: 2,
  })
  await db.insert(schema.products).values({
    id: "prod-e2e",
    sku: "E2E-001",
    name: "Guante E2E",
    categoryId: "cat-e2e",
    unitOfMeasure: "unidad",
    referencePrice: 1000,
    isEpp: false,
    requiresPrevencion: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.products).values({
    id: "prod-epp-e2e",
    sku: "E2E-EPP-001",
    name: "Casco EPP E2E",
    categoryId: "cat-epp-e2e",
    unitOfMeasure: "unidad",
    referencePrice: 2500,
    isEpp: true,
    requiresPrevencion: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  // Aislado de los flujos de recepción/entrega: este stock sólo existe para
  // certificar que una solicitud EPP pide confirmación antes de crearse.
  await db.insert(schema.products).values({
    id: "prod-epp-stock-preflight-e2e",
    sku: "E2E-EPP-PREFLIGHT-001",
    name: "Casco Preflight E2E",
    categoryId: "cat-epp-e2e",
    unitOfMeasure: "unidad",
    referencePrice: 2500,
    isEpp: true,
    requiresPrevencion: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  // Producto dedicado para los fixtures masivos de export/paginación. Mantenerlo
  // separado de "Guante E2E" (prod-e2e) evita que los 120 ítems bulk contaminen
  // la pantalla de creación de OC, donde compartirían la etiqueta "Incluir Guante
  // E2E" con el ítem del flujo funcional y volverían no determinista al .first().
  await db.insert(schema.products).values({
    id: "prod-bulk-e2e",
    sku: "E2E-BULK-001",
    name: "Bulk Export E2E",
    categoryId: "cat-e2e",
    unitOfMeasure: "unidad",
    referencePrice: 500,
    isEpp: false,
    requiresPrevencion: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.productSuppliers).values({
    id: "prod-sup-e2e",
    productId: "prod-e2e",
    supplierId: "sup-e2e",
    unitPrice: 1000,
    isPreferred: true,
    lastUpdated: now,
  })
  await db.insert(schema.productSuppliers).values({
    id: "prod-sup-epp-e2e",
    productId: "prod-epp-e2e",
    supplierId: "sup-e2e",
    unitPrice: 2500,
    isPreferred: true,
    lastUpdated: now,
  })
  // Instrumento del registro para el flujo de servicios (mantención de monogás).
  await db.insert(schema.serviceEquipment).values({
    id: "eq-monogas-e2e",
    code: "MG-E2E",
    name: "Monogás E2E",
    kind: "monogas",
    brand: "Dräger",
    model: "Pac 6500",
    serialNumber: "E2E-0001",
    worksiteId: "ws-e2e",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.workers).values({
    id: "worker-e2e",
    rut: "11111111-1",
    firstName: "Trabajador",
    lastName: "E2E",
    position: "Operario E2E",
    worksiteId: "ws-e2e",
    isActive: true,
    createdAt: now,
  })
  await db.insert(schema.purchaseRequests).values({
    id: "req-delivery-e2e",
    code: "SOL-2026-EPP",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "epp",
    urgency: "normal",
    requiredDate: "2026-07-15",
    status: "closed",
    submittedAt: now,
    closedAt: now,
    notes: "Fixture E2E para entrega de EPP a trabajador",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequests).values([
    {
      id: "req-delivery-invalid-file-e2e",
      code: "SOL-2026-EPP-BAD",
      worksiteId: "ws-e2e",
      requesterId: "user-admin-e2e",
      requestType: "epp",
      urgency: "normal",
      requiredDate: "2026-07-15",
      status: "closed",
      submittedAt: now,
      closedAt: now,
      notes: "Fixture E2E para entrega con comprobante inválido",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "req-delivery-attachment-e2e",
      code: "SOL-2026-EPP-ADJ",
      worksiteId: "ws-e2e",
      requesterId: "user-admin-e2e",
      requestType: "epp",
      urgency: "normal",
      requiredDate: "2026-07-15",
      status: "closed",
      submittedAt: now,
      closedAt: now,
      notes: "Fixture E2E para entrega con comprobante descargable",
      createdAt: now,
      updatedAt: now,
    },
  ])
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-delivery-e2e",
    requestId: "req-delivery-e2e",
    productId: "prod-epp-e2e",
    productNameFree: null,
    quantity: 4,
    unitOfMeasure: "unidad",
    status: "received",
    urgency: "normal",
    requiredDate: "2026-07-15",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values([
    {
      id: "req-item-delivery-invalid-file-e2e",
      requestId: "req-delivery-invalid-file-e2e",
      productId: "prod-epp-e2e",
      productNameFree: null,
      quantity: 1,
      unitOfMeasure: "unidad",
      status: "received",
      urgency: "normal",
      requiredDate: "2026-07-15",
      workerId: null,
      suggestedSupplierId: "sup-e2e",
      sortOrder: 1,
      notes: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "req-item-delivery-attachment-e2e",
      requestId: "req-delivery-attachment-e2e",
      productId: "prod-epp-e2e",
      productNameFree: null,
      quantity: 2,
      unitOfMeasure: "unidad",
      status: "received",
      urgency: "normal",
      requiredDate: "2026-07-15",
      workerId: null,
      suggestedSupplierId: "sup-e2e",
      sortOrder: 1,
      notes: null,
      createdAt: now,
      updatedAt: now,
    },
  ])
  await db.insert(schema.worksiteStock).values([
    {
      id: "stock-epp-e2e",
      worksiteId: "ws-e2e",
      productId: "prod-epp-e2e",
      quantity: 10,
      minStock: 0,
      lastMovementAt: now,
      updatedAt: now,
    },
    {
      id: "stock-epp-preflight-e2e",
      worksiteId: "ws-e2e",
      productId: "prod-epp-stock-preflight-e2e",
      quantity: 7,
      minStock: 0,
      lastMovementAt: now,
      updatedAt: now,
    },
  ])

  /*
   * Bodega de la oficina para las Guías de Despacho Internas (GDI).
   *
   * Es una faena aparte —el origen del traslado— y se declara explícitamente en
   * `system_settings`, no por su nombre: así el fixture ejercita el mismo camino
   * de resolución que usa producción cuando la oficina está configurada.
   */
  await db.insert(schema.worksites).values({
    id: "ws-oficina-e2e",
    name: "Oficina Central E2E",
    code: "E2E-OFI",
    address: "Casa Matriz E2E",
    region: "Testing",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.systemSettings).values({
    key: "warehouse.office_worksite_id",
    value: "ws-oficina-e2e",
    updatedAt: now,
  })
  await db.insert(schema.worksiteStock).values([
    {
      id: "stock-oficina-epp-e2e",
      worksiteId: "ws-oficina-e2e",
      productId: "prod-epp-e2e",
      quantity: 25,
      minStock: 0,
      lastMovementAt: now,
      updatedAt: now,
    },
    {
      id: "stock-oficina-e2e",
      worksiteId: "ws-oficina-e2e",
      productId: "prod-e2e",
      quantity: 40,
      minStock: 0,
      lastMovementAt: now,
      updatedAt: now,
    },
  ])

  // Estas entregas E2E deben seguir el mismo circuito que producción: solicitud
  // → OC → recepción en faena → entrega. Marcar sólo la solicitud como
  // "received" hacía que el formulario la ofreciera pero el servicio la
  // rechazara, porque no existía evidencia de recepción trazable.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-delivery-e2e",
    code: "OC-2026-0088",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "received",
    deliveryMode: "directo_faena",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-15",
    netAmount: 17500,
    taxAmount: 3325,
    totalAmount: 20825,
    notes: "Fixture E2E para entregas trazables de EPP",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values([
    {
      id: "oc-item-delivery-e2e",
      purchaseOrderId: "oc-delivery-e2e",
      requestItemId: "req-item-delivery-e2e",
      productId: "prod-epp-e2e",
      productNameFree: null,
      quantity: 4,
      unitOfMeasure: "unidad",
      unitPrice: 2500,
      discount: 0,
      subtotal: 10000,
      quantityReceived: 4,
      status: "issued",
      sortOrder: 1,
      notes: null,
    },
    {
      id: "oc-item-delivery-invalid-file-e2e",
      purchaseOrderId: "oc-delivery-e2e",
      requestItemId: "req-item-delivery-invalid-file-e2e",
      productId: "prod-epp-e2e",
      productNameFree: null,
      quantity: 1,
      unitOfMeasure: "unidad",
      unitPrice: 2500,
      discount: 0,
      subtotal: 2500,
      quantityReceived: 1,
      status: "issued",
      sortOrder: 2,
      notes: null,
    },
    {
      id: "oc-item-delivery-attachment-e2e",
      purchaseOrderId: "oc-delivery-e2e",
      requestItemId: "req-item-delivery-attachment-e2e",
      productId: "prod-epp-e2e",
      productNameFree: null,
      quantity: 2,
      unitOfMeasure: "unidad",
      unitPrice: 2500,
      discount: 0,
      subtotal: 5000,
      quantityReceived: 2,
      status: "issued",
      sortOrder: 3,
      notes: null,
    },
  ])
  await db.insert(schema.receipts).values({
    id: "rec-delivery-e2e",
    code: "REC-2026-0088",
    purchaseOrderId: "oc-delivery-e2e",
    receivedBy: "user-admin-e2e",
    receivedAt: now,
    locationType: "faena",
    worksiteId: "ws-e2e",
    dispatchGuideNo: "GD-EPP-E2E",
    status: "closed",
    notes: "Fixture E2E para entregas trazables de EPP",
    createdAt: now,
  })
  await db.insert(schema.receiptItems).values([
    {
      id: "rec-item-delivery-e2e",
      receiptId: "rec-delivery-e2e",
      purchaseOrderItemId: "oc-item-delivery-e2e",
      quantityReceived: 4,
      quantityRejected: 0,
      quantityDamaged: 0,
      status: "received",
      notes: null,
    },
    {
      id: "rec-item-delivery-invalid-file-e2e",
      receiptId: "rec-delivery-e2e",
      purchaseOrderItemId: "oc-item-delivery-invalid-file-e2e",
      quantityReceived: 1,
      quantityRejected: 0,
      quantityDamaged: 0,
      status: "received",
      notes: null,
    },
    {
      id: "rec-item-delivery-attachment-e2e",
      receiptId: "rec-delivery-e2e",
      purchaseOrderItemId: "oc-item-delivery-attachment-e2e",
      quantityReceived: 2,
      quantityRejected: 0,
      quantityDamaged: 0,
      status: "received",
      notes: null,
    },
  ])

  /**
   * 120 solicitudes aprobadas sin OC. NO es relleno: son exactamente el
   * conjunto que mide `export-volume.spec.ts`, que exige `rowCount >= 121` en
   * el export `items_sin_oc`. Bajar el número rompe esa prueba.
   *
   * El efecto colateral es que la cola de Compras (`/compras`) llega con ~12
   * páginas en la BD E2E, y como está ordenada FIFO —lo que lleva más tiempo
   * esperando va primero— cualquier solicitud que cree un test cae en la
   * última. Los specs que persiguen la suya la buscan con `/compras?q=<código>`
   * en vez de asumir que está en la primera página (ver
   * `flujo-cuatro-modulos.spec.ts`); es además lo que hace un comprador real.
   */
  const bulkRequests = Array.from({ length: 120 }, (_, index) => {
    const number = String(index + 1).padStart(3, "0")
    return {
      id: `req-bulk-e2e-${number}`,
      code: `SOL-BULK-E2E-${number}`,
      worksiteId: "ws-e2e",
      requesterId: "user-admin-e2e",
      requestType: "otro",
      urgency: "normal",
      requiredDate: "2026-08-15",
      status: "approved",
      submittedAt: now,
      notes: "Fixture E2E para exportes masivos",
      createdAt: now,
      updatedAt: now,
    } satisfies typeof schema.purchaseRequests.$inferInsert
  })
  await db.insert(schema.purchaseRequests).values(bulkRequests)

  await db.insert(schema.purchaseRequestItems).values(
    bulkRequests.map((request, index) => {
      const number = String(index + 1).padStart(3, "0")
      return {
        id: `req-item-bulk-e2e-${number}`,
        requestId: request.id,
        productId: "prod-bulk-e2e",
        productNameFree: null,
        quantity: 1 + (index % 9),
        unitOfMeasure: "unidad",
        status: "approved",
        urgency: "normal",
        requiredDate: "2026-08-15",
        workerId: null,
        suggestedSupplierId: "sup-e2e",
        sortOrder: 1,
        notes: `Bulk E2E ${number}`,
        createdAt: now,
        updatedAt: now,
      } satisfies typeof schema.purchaseRequestItems.$inferInsert
    }),
  )

  // ── Purchase Order fixture ──────────────────────────────────────────────
  // Provides a self-contained OC for e2e/pdf-exports.spec.ts PO tests so they
  // don't depend on purchase-flow.spec.ts creating one first.
  await db.insert(schema.purchaseRequests).values({
    id: "req-oc-e2e",
    code: "SOL-OC-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "otro",
    urgency: "normal",
    requiredDate: "2026-07-15",
    status: "approved",
    submittedAt: now,
    notes: "Fixture E2E para orden de compra",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-oc-e2e",
    requestId: "req-oc-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 10,
    unitOfMeasure: "unidad",
    status: "approved",
    urgency: "normal",
    requiredDate: "2026-07-15",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.requestItemAttributes).values([
    {
      id: "req-item-oc-e2e-size",
      requestItemId: "req-item-oc-e2e",
      attributeId: null,
      attributeName: "Talla",
      value: "L",
    },
    {
      id: "req-item-oc-e2e-color",
      requestItemId: "req-item-oc-e2e",
      attributeId: null,
      attributeName: "Color",
      value: "Azul",
    },
  ])
  await db.insert(schema.purchaseOrders).values({
    id: "oc-e2e",
    code: "OC-2026-0001",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "sent",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-20",
    deliveryAddress: "Ruta E2E",
    paymentTerms: "30 días",
    netAmount: 11400,
    taxAmount: 2166,
    totalAmount: 13566,
    notes: "Fixture E2E para PDF",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-e2e-01",
    purchaseOrderId: "oc-e2e",
    requestItemId: "req-item-oc-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 10,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 10000,
    status: "issued",
    sortOrder: 1,
    notes: null,
  })
  // Second item (uncatalogued) to exercise the productNameFree path
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-e2e-02",
    purchaseOrderId: "oc-e2e",
    requestItemId: null,
    productId: null,
    productNameFree: "Servicio de consultoría E2E",
    quantity: 1,
    unitOfMeasure: "servicio",
    unitPrice: 1400,
    discount: 0,
    subtotal: 1400,
    status: "issued",
    sortOrder: 2,
    notes: "Consultoría de implementación",
  })

  // OC con suficientes ítems para que el PDF pase de una hoja (pdf-exports.spec.ts
  // verifica numeración, encabezado repetido y que el bloque de firma no se
  // duplique). Va en estado cerrado a propósito: queda fuera de las colas de
  // pendientes y aprobaciones, así no mueve los conteos de otros specs.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-multipagina-e2e",
    code: "OC-2026-0077",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "closed",
    deliveryMode: "directo_faena",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-20",
    paymentTerms: "30 días",
    netAmount: 120000,
    taxAmount: 22800,
    totalAmount: 142800,
    notes: "Fixture E2E para PDF multipágina",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values(
    Array.from({ length: 40 }, (_, index) => ({
      id: `oc-item-multipagina-e2e-${String(index + 1).padStart(2, "0")}`,
      purchaseOrderId: "oc-multipagina-e2e",
      requestItemId: null,
      productId: null,
      productNameFree: `Insumo multipágina ${index + 1} de línea extendida`,
      quantity: 2,
      unitOfMeasure: "unidad",
      unitPrice: 1500,
      discount: 0,
      subtotal: 3000,
      quantityReceived: 2,
      // El estado de línea sólo distingue activa/anulada (ARQ-12): la recepción
      // se trackea con los contadores numéricos.
      status: "issued",
      sortOrder: index + 1,
      notes: "Detalle largo para que la fila ocupe dos líneas en la hoja A4.",
    })),
  )

  // OC dedicada al flujo completo enviada → oficina → faena → recibida → cerrada
  // (oc-flow.spec.ts). Es propia porque ese spec avanza el estado y no puede
  // pisar a `oc-e2e`, que otros specs leen esperando una OC recién emitida.
  await db.insert(schema.purchaseRequests).values({
    id: "req-oc-flow-e2e",
    code: "SOL-OC-FLOW-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "otro",
    urgency: "normal",
    requiredDate: "2026-07-15",
    status: "approved",
    submittedAt: now,
    notes: "Fixture E2E para el flujo OC → recepción",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-oc-flow-e2e",
    requestId: "req-oc-flow-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 10,
    unitOfMeasure: "unidad",
    status: "in_purchase_order",
    urgency: "normal",
    requiredDate: "2026-07-15",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrders).values({
    id: "oc-flow-e2e",
    code: "OC-2026-0090",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "draft",
    deliveryMode: "via_oficina",
    estimatedDelivery: "2026-07-20",
    deliveryAddress: "Ruta E2E",
    paymentTerms: "30 días",
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    notes: "Fixture E2E para el flujo OC → recepción",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-flow-e2e",
    purchaseOrderId: "oc-flow-e2e",
    requestItemId: "req-item-oc-flow-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 10,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 10000,
    status: "issued",
    sortOrder: 1,
    notes: null,
  })

  // Borrador estable dedicado a la guarda del receptor. No lo reutiliza el
  // flujo OC, que avanza sus fixtures y volvía dependiente del orden al spec de
  // roles restringidos.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-restricted-draft-e2e",
    code: "OC-2026-0089",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "draft",
    deliveryMode: "directo_faena",
    estimatedDelivery: "2026-07-20",
    deliveryAddress: "Ruta E2E",
    paymentTerms: "30 días",
    netAmount: 1000,
    taxAmount: 190,
    totalAmount: 1190,
    notes: "Fixture estable para guarda de borradores por rol",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-restricted-draft-e2e",
    purchaseOrderId: "oc-restricted-draft-e2e",
    requestItemId: null,
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 1,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 1000,
    status: "issued",
    sortOrder: 1,
    notes: null,
  })

  // OC dedicada al E2E de la GDI integrada: llega primero a Oficina CHOME,
  // prepara automáticamente el documento y permite probar despacho/PDF/cotejo
  // sin competir con el spec que recorre `oc-flow-e2e`.
  await db.insert(schema.purchaseRequests).values({
    id: "req-gdi-e2e",
    code: "SOL-GDI-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "epp",
    urgency: "normal",
    requiredDate: "2026-07-20",
    status: "in_purchasing",
    submittedAt: now,
    notes: "Fixture E2E para la Guía de Despacho Interna integrada",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-gdi-e2e",
    requestId: "req-gdi-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 6,
    unitOfMeasure: "unidad",
    status: "purchased",
    urgency: "normal",
    requiredDate: "2026-07-20",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrders).values({
    id: "oc-gdi-e2e",
    code: "OC-2026-0093",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "sent",
    deliveryMode: "via_oficina",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-22",
    deliveryAddress: "Oficina CHOME",
    netAmount: 6000,
    taxAmount: 1140,
    totalAmount: 7140,
    notes: "Fixture E2E para GDI integrada",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-gdi-e2e",
    purchaseOrderId: "oc-gdi-e2e",
    requestItemId: "req-item-gdi-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 6,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 6000,
    status: "issued",
    sortOrder: 1,
    notes: null,
  })

  // OC vía oficina con el MISMO producto en dos líneas: la reposición EPP crea
  // una línea por trabajador. Hasta 2026-10-01 la GDI exigía un producto por
  // guía y la llegada a oficina de una OC así fallaba entera (OC-2026-0032).
  await db.insert(schema.purchaseRequests).values({
    id: "req-gdi-dup-e2e",
    code: "SOL-GDI-DUP-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "epp",
    urgency: "normal",
    requiredDate: "2026-07-20",
    status: "in_purchasing",
    submittedAt: now,
    notes: "Fixture E2E: GDI con dos líneas del mismo producto",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values([4, 2].map((quantity, index) => ({
    id: `req-item-gdi-dup-e2e-${index + 1}`,
    requestId: "req-gdi-dup-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity,
    unitOfMeasure: "unidad",
    status: "purchased" as const,
    urgency: "normal" as const,
    requiredDate: "2026-07-20",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: index + 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })))
  await db.insert(schema.purchaseOrders).values({
    id: "oc-gdi-dup-e2e",
    code: "OC-2026-0095",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "sent",
    deliveryMode: "via_oficina",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-22",
    deliveryAddress: "Oficina CHOME",
    netAmount: 6000,
    taxAmount: 1140,
    totalAmount: 7140,
    notes: "Fixture E2E: GDI con dos líneas del mismo producto",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values([4, 2].map((quantity, index) => ({
    id: `oc-item-gdi-dup-e2e-${index + 1}`,
    purchaseOrderId: "oc-gdi-dup-e2e",
    requestItemId: `req-item-gdi-dup-e2e-${index + 1}`,
    productId: "prod-e2e",
    productNameFree: null,
    quantity,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: quantity * 1000,
    status: "issued" as const,
    sortOrder: index + 1,
    notes: null,
  })))

  // OC de despacho DIRECTO A FAENA para el camino alternativo completo
  // (directo-faena-flow.spec.ts): sin checkpoint de oficina, `sent` pasa
  // directo a `partially_received` y luego a `received`/`closed`. Ese camino
  // no tenía ninguna cobertura, incluida la guarda que rechaza registrar
  // oficina sobre una OC directa.
  await db.insert(schema.purchaseRequests).values({
    id: "req-directo-faena-e2e",
    code: "SOL-DIRECTO-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "otro",
    urgency: "high",
    deliveryMode: "directo_faena",
    requiredDate: "2026-07-15",
    status: "approved",
    submittedAt: now,
    notes: "Fixture E2E para el flujo directo a faena",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-directo-faena-e2e",
    requestId: "req-directo-faena-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 8,
    unitOfMeasure: "unidad",
    status: "in_purchase_order",
    urgency: "high",
    requiredDate: "2026-07-15",
    workerId: null,
    suggestedSupplierId: "sup-e2e",
    sortOrder: 1,
    notes: null,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrders).values({
    id: "oc-directo-faena-e2e",
    code: "OC-2026-0092",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "draft",
    deliveryMode: "directo_faena",
    estimatedDelivery: "2026-07-20",
    deliveryAddress: "Faena E2E",
    paymentTerms: "30 días",
    netAmount: 8000,
    taxAmount: 1520,
    totalAmount: 9520,
    notes: "Fixture E2E para el flujo directo a faena",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-directo-faena-e2e",
    purchaseOrderId: "oc-directo-faena-e2e",
    requestItemId: "req-item-directo-faena-e2e",
    productId: "prod-e2e",
    productNameFree: null,
    quantity: 8,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 8000,
    status: "issued",
    sortOrder: 1,
    notes: null,
  })

  // OC recibida completa y sin factura: el caso que antes no se veía desde
  // ninguna parte (oc-reconciliation.spec.ts). Propia porque los otros fixtures
  // de OC ya tienen factura o avanzan de estado.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-sin-factura-e2e",
    code: "OC-2026-0091",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "received",
    deliveryMode: "directo_faena",
    issuedAt: now,
    sentAt: now,
    estimatedDelivery: "2026-07-18",
    netAmount: 5000,
    taxAmount: 950,
    totalAmount: 5950,
    notes: "Fixture E2E para OC recibida sin factura",
    createdAt: "2026-07-01T12:00:00.000Z",
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-sin-factura-e2e",
    purchaseOrderId: "oc-sin-factura-e2e",
    requestItemId: null,
    productId: "prod-e2e",
    productNameFree: "Insumo recibido sin factura E2E",
    quantity: 5,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    discount: 0,
    subtotal: 5000,
    status: "issued",
    quantityReceived: 5,
    sortOrder: 1,
    notes: null,
  })
  // Su recepción, con el número de guía que el atajo "Adjuntar factura" del
  // detalle de recepción prellena en el formulario de la OC.
  await db.insert(schema.receipts).values({
    id: "rec-sin-factura-e2e",
    code: "REC-2026-0091",
    purchaseOrderId: "oc-sin-factura-e2e",
    receivedBy: "user-admin-e2e",
    receivedAt: now,
    locationType: "faena",
    worksiteId: "ws-e2e",
    dispatchGuideNo: "GD-77123",
    status: "closed",
    notes: "Fixture E2E: recepción sin factura adjunta",
    createdAt: now,
  })
  await db.insert(schema.receiptItems).values({
    id: "rec-item-sin-factura-e2e",
    receiptId: "rec-sin-factura-e2e",
    purchaseOrderItemId: "oc-item-sin-factura-e2e",
    quantityReceived: 5,
    quantityRejected: 0,
    quantityDamaged: 0,
    status: "received",
    notes: null,
  })

  // Facturación parcial real: OC de 10, una recepción aceptada por 6 y una
  // primera factura por esas mismas 6 unidades. La segunda parte todavía no
  // llegó ni fue facturada.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-facturacion-parcial-e2e",
    code: "OC-2026-0193",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "partially_received",
    deliveryMode: "directo_faena",
    invoiceReconciliationStatus: "partially_invoiced",
    issuedAt: now,
    sentAt: now,
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    notes: "Fixture E2E para facturación y recepción parciales",
    createdAt: "2026-07-02T12:00:00.000Z",
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-facturacion-parcial-e2e",
    purchaseOrderId: "oc-facturacion-parcial-e2e",
    productId: "prod-e2e",
    productNameFree: "EPP facturado parcialmente E2E",
    quantity: 10,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    subtotal: 10000,
    status: "issued",
    quantityReceived: 6,
    sortOrder: 1,
  })
  await db.insert(schema.receipts).values({
    id: "rec-facturacion-parcial-e2e",
    code: "REC-2026-0193",
    purchaseOrderId: "oc-facturacion-parcial-e2e",
    receivedBy: "user-admin-e2e",
    receivedAt: now,
    locationType: "faena",
    worksiteId: "ws-e2e",
    dispatchGuideNo: "GD-0093-1",
    status: "closed",
    createdAt: now,
  })
  await db.insert(schema.receiptItems).values({
    id: "rec-item-facturacion-parcial-e2e",
    receiptId: "rec-facturacion-parcial-e2e",
    purchaseOrderItemId: "oc-item-facturacion-parcial-e2e",
    quantityReceived: 6,
    status: "received",
  })
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "invoice-facturacion-parcial-e2e",
    purchaseOrderId: "oc-facturacion-parcial-e2e",
    invoiceNumber: "FAC-PARCIAL-6",
    amount: 7140,
    issueDate: "2026-07-03",
    fileName: "factura-parcial-e2e.pdf",
    filePath: "storage/purchase-orders/factura-parcial-e2e.pdf",
    uploadedBy: "user-admin-e2e",
    supplierIdentityStatus: "verified",
    supplierIdentitySource: "dte_xml",
    uploadedAt: now,
  })
  await db.insert(schema.purchaseOrderInvoiceItems).values({
    id: "invoice-item-facturacion-parcial-e2e",
    invoiceId: "invoice-facturacion-parcial-e2e",
    purchaseOrderItemId: "oc-item-facturacion-parcial-e2e",
    productName: "EPP facturado parcialmente E2E",
    unitOfMeasure: "unidad",
    quantity: 6,
    unitPrice: 1000,
    subtotal: 6000,
  })
  await db.insert(schema.purchaseOrderInvoiceReceipts).values({
    invoiceId: "invoice-facturacion-parcial-e2e",
    receiptId: "rec-facturacion-parcial-e2e",
    linkedBy: "user-admin-e2e",
  })

  // Mismo escenario ya completado: dos entregas (6 + 4) respaldadas por dos
  // facturas distintas. Complementa el fixture parcial sin mutarlo durante la
  // suite, por lo que ambos estados pueden verificarse en cualquier orden.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-facturacion-completa-e2e",
    code: "OC-2026-0195",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "closed",
    deliveryMode: "directo_faena",
    invoiceReconciliationStatus: "matched",
    issuedAt: now,
    sentAt: now,
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    notes: "Fixture E2E para dos recepciones y dos facturas conciliadas",
    createdAt: "2026-07-04T12:00:00.000Z",
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-facturacion-completa-e2e",
    purchaseOrderId: "oc-facturacion-completa-e2e",
    productId: "prod-e2e",
    productNameFree: "EPP facturado en dos entregas E2E",
    quantity: 10,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    subtotal: 10000,
    status: "issued",
    quantityReceived: 10,
    sortOrder: 1,
  })
  await db.insert(schema.receipts).values([
    {
      id: "rec-facturacion-completa-6-e2e",
      code: "REC-2026-0195-1",
      purchaseOrderId: "oc-facturacion-completa-e2e",
      receivedBy: "user-admin-e2e",
      receivedAt: "2026-07-04T12:00:00.000Z",
      locationType: "faena",
      worksiteId: "ws-e2e",
      dispatchGuideNo: "GD-0095-1",
      status: "closed",
      createdAt: now,
    },
    {
      id: "rec-facturacion-completa-4-e2e",
      code: "REC-2026-0195-2",
      purchaseOrderId: "oc-facturacion-completa-e2e",
      receivedBy: "user-admin-e2e",
      receivedAt: "2026-07-05T12:00:00.000Z",
      locationType: "faena",
      worksiteId: "ws-e2e",
      dispatchGuideNo: "GD-0095-2",
      status: "closed",
      createdAt: now,
    },
  ])
  await db.insert(schema.receiptItems).values([
    {
      id: "rec-item-facturacion-completa-6-e2e",
      receiptId: "rec-facturacion-completa-6-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      quantityReceived: 6,
      status: "partially_received",
    },
    {
      id: "rec-item-facturacion-completa-4-e2e",
      receiptId: "rec-facturacion-completa-4-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      quantityReceived: 4,
      status: "received",
    },
  ])
  await db.insert(schema.purchaseOrderInvoices).values([
    {
      id: "invoice-facturacion-completa-6-e2e",
      purchaseOrderId: "oc-facturacion-completa-e2e",
      invoiceNumber: "FAC-COMPLETA-6",
      amount: 7140,
      issueDate: "2026-07-04",
      fileName: "factura-completa-6-e2e.pdf",
      filePath: "storage/purchase-orders/factura-completa-6-e2e.pdf",
      uploadedBy: "user-admin-e2e",
      supplierIdentityStatus: "verified",
      supplierIdentitySource: "dte_xml",
      uploadedAt: now,
    },
    {
      id: "invoice-facturacion-completa-4-e2e",
      purchaseOrderId: "oc-facturacion-completa-e2e",
      invoiceNumber: "FAC-COMPLETA-4",
      amount: 4760,
      issueDate: "2026-07-05",
      fileName: "factura-completa-4-e2e.pdf",
      filePath: "storage/purchase-orders/factura-completa-4-e2e.pdf",
      uploadedBy: "user-admin-e2e",
      supplierIdentityStatus: "verified",
      supplierIdentitySource: "dte_xml",
      uploadedAt: now,
    },
  ])
  await db.insert(schema.purchaseOrderInvoiceItems).values([
    {
      id: "invoice-item-facturacion-completa-6-e2e",
      invoiceId: "invoice-facturacion-completa-6-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      productName: "EPP facturado en dos entregas E2E",
      unitOfMeasure: "unidad",
      quantity: 6,
      unitPrice: 1000,
      subtotal: 6000,
    },
    {
      id: "invoice-item-facturacion-completa-4-e2e",
      invoiceId: "invoice-facturacion-completa-4-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      productName: "EPP facturado en dos entregas E2E",
      unitOfMeasure: "unidad",
      quantity: 4,
      unitPrice: 1000,
      subtotal: 4000,
    },
  ])
  await db.insert(schema.purchaseOrderInvoiceReceipts).values([
    {
      invoiceId: "invoice-facturacion-completa-6-e2e",
      receiptId: "rec-facturacion-completa-6-e2e",
      linkedBy: "user-admin-e2e",
    },
    {
      invoiceId: "invoice-facturacion-completa-4-e2e",
      receiptId: "rec-facturacion-completa-4-e2e",
      linkedBy: "user-admin-e2e",
    },
  ])

  // Factura anticipada completa sin recepción: debe mostrarse como trabajo de
  // Recepción y nunca como una diferencia comercial aceptable.
  await db.insert(schema.purchaseOrders).values({
    id: "oc-factura-anticipada-e2e",
    code: "OC-2026-0094",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "sent",
    deliveryMode: "directo_faena",
    invoiceReconciliationStatus: "awaiting_receipt",
    issuedAt: now,
    sentAt: now,
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    createdAt: "2026-07-03T12:00:00.000Z",
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-factura-anticipada-e2e",
    purchaseOrderId: "oc-factura-anticipada-e2e",
    productId: "prod-e2e",
    productNameFree: "EPP con factura anticipada E2E",
    quantity: 10,
    unitOfMeasure: "unidad",
    unitPrice: 1000,
    subtotal: 10000,
    status: "issued",
    quantityReceived: 0,
    sortOrder: 1,
  })
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "invoice-factura-anticipada-e2e",
    purchaseOrderId: "oc-factura-anticipada-e2e",
    invoiceNumber: "FAC-ANTICIPADA-10",
    amount: 11900,
    issueDate: "2026-07-03",
    fileName: "factura-anticipada-e2e.pdf",
    filePath: "storage/purchase-orders/factura-anticipada-e2e.pdf",
    uploadedBy: "user-admin-e2e",
    supplierIdentityStatus: "verified",
    supplierIdentitySource: "dte_xml",
    uploadedAt: now,
  })
  await db.insert(schema.purchaseOrderInvoiceItems).values({
    id: "invoice-item-factura-anticipada-e2e",
    invoiceId: "invoice-factura-anticipada-e2e",
    purchaseOrderItemId: "oc-item-factura-anticipada-e2e",
    productName: "EPP con factura anticipada E2E",
    unitOfMeasure: "unidad",
    quantity: 10,
    unitPrice: 1000,
    subtotal: 10000,
  })

  // SST seed — one closed evaluation used by sst-pdf.spec.ts to verify the
  // /sst/[id]/print/pdf route works in standalone without MODULE_NOT_FOUND.
  await db.insert(schema.sstEvaluations).values({
    id: "sst-eval-e2e",
    worksiteId: "ws-e2e",
    workerId: "worker-e2e",
    createdBy: "user-admin-e2e",
    definicionCode: "trabajador_nuevo",
    definicionVersion: "01",
    tipo: "nuevo",
    fechaEvaluacion: "2026-06-20",
    estado: "cerrado",
    resultadoFinal: "cumple",
    porcentajeCumplimiento: 100,
    resultadoEficacia: "eficaz",
    createdAt: now,
    updatedAt: now,
  })

  // Documentación SST — lo mínimo para la subida tipada
  // (prevencion-documentacion.spec.ts): una categoría y un tipo que no
  // requiere aprobación, con el mismo id determinista que siembra
  // `seedDefaultDocumentTypes`.
  await db.insert(schema.sstDocumentCategories).values({
    slug: "legal_normativa",
    name: "Legal y normativa",
    description: "RIOHS, protocolos obligatorios, fiscalización, evidencias regulatorias.",
    sortOrder: 20,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.sstDocumentTypes).values({
    id: "sstdt-legal_normativa-riohs-seremi",
    categorySlug: "legal_normativa",
    code: "RIOHS-SEREMI",
    name: "Carta conductora del RIOHS a la SEREMI de Salud",
    description: "Constancia del envío del Reglamento Interno vigente a la SEREMI de Salud.",
    requiresApproval: false,
    requiresAcknowledgment: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })

  // Delivery fixture — for worker-delivery and delivery-print E2E specs
  await db.insert(schema.deliveries).values({
    id: "del-e2e",
    code: "ENT-2026-0001",
    deliveredBy: "user-admin-e2e",
    deliveredAt: now,
    destinationType: "worker",
    worksiteId: "ws-e2e",
    workerId: "worker-e2e",
    receiverName: "Trabajador E2E",
    notes: "Fixture E2E para comprobante de entrega",
    createdAt: now,
  })
  await db.insert(schema.deliveryItems).values({
    id: "del-item-e2e",
    deliveryId: "del-e2e",
    requestItemId: "req-item-delivery-e2e",
    productId: "prod-epp-e2e",
    quantity: 2,
    unitOfMeasure: "unidad",
    notes: null,
  })
  // The fixture occupies ENT-2026-0001; advance the native document sequence
  // so the first UI-created delivery gets the next unique code.
  await db.execute(sql`SELECT next_document_code('ENT', 2026)`)

  // Historical exception used by the integrity E2E: delivery tied to a request
  // item before any receipt in faena. The cancelled OC is context only; the
  // detector must still report the delivery excess, never the cancellation.
  await db.insert(schema.purchaseRequests).values({
    id: "req-integrity-e2e",
    code: "SOL-INTEGRITY-E2E",
    worksiteId: "ws-e2e",
    requesterId: "user-admin-e2e",
    requestType: "epp",
    urgency: "normal",
    status: "approved",
    deliveryMode: "directo_faena",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseRequestItems).values({
    id: "req-item-integrity-e2e",
    requestId: "req-integrity-e2e",
    productId: "prod-epp-e2e",
    quantity: 1,
    unitOfMeasure: "unidad",
    status: "received",
  })
  await db.insert(schema.purchaseOrders).values({
    id: "oc-integrity-e2e",
    code: "OC-INTEGRITY-E2E",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "cancelled",
    deliveryMode: "directo_faena",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values({
    id: "oc-item-integrity-e2e",
    purchaseOrderId: "oc-integrity-e2e",
    requestItemId: "req-item-integrity-e2e",
    productId: "prod-epp-e2e",
    quantity: 1,
    unitOfMeasure: "unidad",
    status: "cancelled",
  })
  await db.insert(schema.deliveries).values({
    id: "del-integrity-e2e",
    code: "ENT-2026-0002",
    deliveredBy: "user-admin-e2e",
    deliveredAt: now,
    destinationType: "worker",
    worksiteId: "ws-e2e",
    workerId: "worker-e2e",
    receiverName: "Trabajador E2E",
    notes: "Entrega histórica para revisar integridad",
    createdAt: now,
  })
  await db.insert(schema.deliveryItems).values({
    id: "del-item-integrity-e2e",
    deliveryId: "del-integrity-e2e",
    requestItemId: "req-item-integrity-e2e",
    productId: "prod-epp-e2e",
    quantity: 1,
    unitOfMeasure: "unidad",
  })
  await db.insert(schema.inventoryMovements).values({
    id: "adjustment-integrity-e2e",
    worksiteId: "ws-e2e",
    productId: "prod-epp-e2e",
    type: "ajuste",
    quantity: 1,
    stockBefore: 10,
    stockAfter: 11,
    performedBy: "user-admin-e2e",
    performedAt: now,
    reason: "Ajuste compensatorio E2E",
  })
  // The extra historical fixture occupies ENT-2026-0002 too.
  await db.execute(sql`SELECT next_document_code('ENT', 2026)`)

  /**
   * Split fixture — owned by the allocation E2E alone.
   *
   * Una OC con dos líneas (6 y 4) y una única línea de factura por 10: es la
   * forma mínima en que el reparto N:N tiene algo que repartir. Aislado del
   * fixture de facturación parcial para que dividir aquí no altere lo que ese
   * spec afirma.
   */
  await db.insert(schema.purchaseOrders).values({
    id: "oc-qa-reparto-e2e",
    code: "OC-2026-0451",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "partially_received",
    deliveryMode: "directo_faena",
    issuedAt: now,
    sentAt: now,
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    notes: "Fixture QA para repartir una línea de factura entre dos de OC",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values([
    {
      id: "oc-item-qa-reparto-a",
      purchaseOrderId: "oc-qa-reparto-e2e",
      productId: "prod-e2e",
      productNameFree: "Línea QA reparto A",
      quantity: 6,
      unitOfMeasure: "unidad",
      unitPrice: 1000,
      subtotal: 6000,
      status: "issued",
      sortOrder: 1,
    },
    {
      id: "oc-item-qa-reparto-b",
      purchaseOrderId: "oc-qa-reparto-e2e",
      productId: "prod-e2e",
      productNameFree: "Línea QA reparto B",
      quantity: 4,
      unitOfMeasure: "unidad",
      unitPrice: 1000,
      subtotal: 4000,
      status: "issued",
      sortOrder: 2,
    },
  ])
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "invoice-qa-reparto-e2e",
    purchaseOrderId: "oc-qa-reparto-e2e",
    invoiceNumber: "FAC-QA-REPARTO",
    amount: 11900,
    issueDate: "2026-09-01",
    fileName: "factura-qa-reparto.pdf",
    filePath: "storage/purchase-orders/factura-qa-reparto.pdf",
    uploadedBy: "user-admin-e2e",
    supplierIdentityStatus: "verified",
    supplierIdentitySource: "dte_xml",
    uploadedAt: now,
  })
  // Sin espejo 1:1: la línea nace sin asignar, que es el punto de partida del
  // reparto y lo que el editor debe permitir resolver.
  await db.insert(schema.purchaseOrderInvoiceItems).values({
    id: "invoice-item-qa-reparto-e2e",
    invoiceId: "invoice-qa-reparto-e2e",
    productName: "Ítem QA para repartir",
    unitOfMeasure: "unidad",
    quantity: 10,
    unitPrice: 1000,
    subtotal: 10000,
  })

  /**
   * Gemelo del anterior para el caso de exceso. Separado a propósito: el spec
   * que reparte 6 + 4 deja ambas líneas asignadas, y un segundo caso sobre el
   * mismo fixture dependería del orden de ejecución.
   */
  await db.insert(schema.purchaseOrders).values({
    id: "oc-qa-exceso-e2e",
    code: "OC-2026-0452",
    worksiteId: "ws-e2e",
    supplierId: "sup-e2e",
    createdBy: "user-admin-e2e",
    status: "partially_received",
    deliveryMode: "directo_faena",
    issuedAt: now,
    sentAt: now,
    netAmount: 10000,
    taxAmount: 1900,
    totalAmount: 11900,
    notes: "Fixture QA para el rechazo de un reparto que excede lo facturado",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.purchaseOrderItems).values([
    {
      id: "oc-item-qa-exceso-a",
      purchaseOrderId: "oc-qa-exceso-e2e",
      productId: "prod-e2e",
      productNameFree: "Línea QA exceso A",
      quantity: 7,
      unitOfMeasure: "unidad",
      unitPrice: 1000,
      subtotal: 7000,
      status: "issued",
      sortOrder: 1,
    },
    {
      id: "oc-item-qa-exceso-b",
      purchaseOrderId: "oc-qa-exceso-e2e",
      productId: "prod-e2e",
      productNameFree: "Línea QA exceso B",
      quantity: 5,
      unitOfMeasure: "unidad",
      unitPrice: 1000,
      subtotal: 5000,
      status: "issued",
      sortOrder: 2,
    },
  ])
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "invoice-qa-exceso-e2e",
    purchaseOrderId: "oc-qa-exceso-e2e",
    invoiceNumber: "FAC-QA-EXCESO",
    amount: 11900,
    issueDate: "2026-09-01",
    fileName: "factura-qa-exceso.pdf",
    filePath: "storage/purchase-orders/factura-qa-exceso.pdf",
    uploadedBy: "user-admin-e2e",
    supplierIdentityStatus: "verified",
    supplierIdentitySource: "dte_xml",
    uploadedAt: now,
  })
  await db.insert(schema.purchaseOrderInvoiceItems).values({
    id: "invoice-item-qa-exceso-e2e",
    invoiceId: "invoice-qa-exceso-e2e",
    productName: "Ítem QA para exceder",
    unitOfMeasure: "unidad",
    quantity: 10,
    unitPrice: 1000,
    subtotal: 10000,
  })

  /**
   * Operational-integrity fixture — owned by the integrity E2E alone.
   *
   * A dedicated product keeps the spec from acknowledging or resolving rows
   * that other specs assert on: the kardex chain below is internally coherent
   * (45 - 8 = 37) but the materialised stock says 40, so only
   * STOCK_BALANCE_MISMATCH fires and the case is unambiguous.
   */
  await db.insert(schema.products).values({
    id: "prod-qa-integridad-e2e",
    sku: "QA-INT-001",
    name: "Guante QA Integridad E2E",
    categoryId: "cat-epp-e2e",
    unitOfMeasure: "unidad",
    referencePrice: 1500,
    isEpp: true,
    requiresPrevencion: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.worksiteStock).values({
    id: "stock-qa-integridad-e2e",
    worksiteId: "ws-e2e",
    productId: "prod-qa-integridad-e2e",
    quantity: 40,
    minStock: 0,
    lastMovementAt: now,
    updatedAt: now,
  })
  await db.insert(schema.inventoryMovements).values({
    id: "mov-qa-integridad-e2e",
    worksiteId: "ws-e2e",
    productId: "prod-qa-integridad-e2e",
    type: "ajuste",
    quantity: -8,
    stockBefore: 45,
    stockAfter: 37,
    performedBy: "user-admin-e2e",
    performedAt: now,
    reason: "Fixture QA de integridad operacional",
  })

  // Fleet document fixture — for flota E2E spec
  await db.insert(schema.fleetVehicleDocuments).values({
    id: "fleet-doc-e2e",
    vehicleId: "fuel-veh-e2e",
    documentType: "Seguro",
    fileName: "seguro-e2e.pdf",
    filePath: "storage/fleet/seguro-e2e-fixture.pdf",
    fileSize: 1024,
    mimeType: "application/pdf",
    expiresAt: "2026-12-31",
    uploadedBy: "user-admin-e2e",
    createdAt: now,
  })

  // Add received quantities to the OC items so the receiving flow has data
  await db.update(schema.purchaseOrderItems)
    .set({ quantityOfficeReceived: 10, quantityReceived: 5 })
    .where(eq(schema.purchaseOrderItems.id, "oc-item-e2e-01"))

  // El panel "Conciliación por línea" del detalle OC sólo se muestra cuando la
  // orden tiene factura: separa el total monetario de la evidencia por línea,
  // nunca de la cantidad recibida.
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "oc-invoice-e2e",
    purchaseOrderId: "oc-e2e",
    invoiceNumber: "FAC-E2E-0001",
    amount: 10000,
    issueDate: "2026-07-15",
    fileName: "factura-e2e.pdf",
    filePath: "storage/purchase-orders/factura-e2e-fixture.pdf",
    uploadedBy: "user-admin-e2e",
    uploadedAt: now,
  })
  await db.insert(schema.purchaseOrderInvoiceItems).values({
    id: "oc-invoice-item-e2e",
    invoiceId: "oc-invoice-e2e",
    purchaseOrderItemId: "oc-item-e2e-01",
    productName: "Guante E2E",
    quantity: 10,
    unitPrice: 1000,
    subtotal: 10000,
  })

  /**
   * El vínculo línea-de-factura ↔ línea-de-OC vive en
   * `purchase_order_invoice_item_allocations` desde que una línea puede repartirse
   * entre varias de la OC. `purchaseOrderItemId` en la línea quedó como dato
   * histórico: `reconcilePurchaseOrderInvoices` lee las asignaciones y nada más.
   *
   * La migración que introdujo la tabla trajo las filas existentes con
   * `source: "legacy_backfill"`, pero este sembrado corre DESPUÉS de migrar, así
   * que sus facturas nacían sin asignación: toda línea salía "sin vínculo con la
   * OC", ninguna OC llegaba a "Conciliada" y los escenarios parcial/completo
   * dejaron de existir aunque los datos siguieran ahí.
   *
   * Las dos líneas de reparto QA (`invoice-item-qa-*`) NO van acá a propósito: su
   * spec existe justamente para asignarlas a mano desde la pantalla.
   */
  await db.insert(schema.purchaseOrderInvoiceItemAllocations).values([
    {
      id: "alloc-facturacion-parcial-e2e",
      invoiceItemId: "invoice-item-facturacion-parcial-e2e",
      purchaseOrderItemId: "oc-item-facturacion-parcial-e2e",
      quantity: 6,
      subtotal: 6000,
      source: "legacy_backfill",
    },
    {
      id: "alloc-facturacion-completa-6-e2e",
      invoiceItemId: "invoice-item-facturacion-completa-6-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      quantity: 6,
      subtotal: 6000,
      source: "legacy_backfill",
    },
    {
      id: "alloc-facturacion-completa-4-e2e",
      invoiceItemId: "invoice-item-facturacion-completa-4-e2e",
      purchaseOrderItemId: "oc-item-facturacion-completa-e2e",
      quantity: 4,
      subtotal: 4000,
      source: "legacy_backfill",
    },
    {
      id: "alloc-factura-anticipada-e2e",
      invoiceItemId: "invoice-item-factura-anticipada-e2e",
      purchaseOrderItemId: "oc-item-factura-anticipada-e2e",
      quantity: 10,
      subtotal: 10000,
      source: "legacy_backfill",
    },
    {
      id: "alloc-oc-invoice-item-e2e",
      invoiceItemId: "oc-invoice-item-e2e",
      purchaseOrderItemId: "oc-item-e2e-01",
      quantity: 10,
      subtotal: 10000,
      source: "legacy_backfill",
    },
  ])
  // The invoice total exactly completes the OC total but deliberately carries
  // no line items. This proves that monetary reconciliation never invents
  // documentary evidence by line.
  await db.insert(schema.purchaseOrderInvoices).values({
    id: "oc-invoice-no-lines-e2e",
    purchaseOrderId: "oc-e2e",
    invoiceNumber: "FAC-E2E-SIN-LINEAS",
    amount: 3566,
    issueDate: "2026-07-16",
    fileName: "factura-e2e-sin-lineas.pdf",
    filePath: "storage/purchase-orders/factura-e2e-sin-lineas-fixture.pdf",
    uploadedBy: "user-admin-e2e",
    uploadedAt: now,
  })

  // ── DTE fixture: portal DTE FacturaEnLínea (Bandeja de Entrada) ──────────────
  // Da a e2e/export-volume.spec.ts datos para los 3 reportes de DTE: uno
  // vinculado sin discrepancia (oc-invoice-e2e, $10.000), uno vinculado CON
  // discrepancia (oc-invoice-no-lines-e2e, $3.566 → $500 de diferencia) y uno
  // huérfano (sin OC ni combustible).
  //
  // Cada DTE cuelga de una factura distinta a propósito:
  // `dte_documents_purchase_invoice_single_unique` (migración 0159) admite un
  // solo DTE por factura de OC. Antes los dos vinculados compartían
  // oc-invoice-e2e y el sembrado fallaba, dejando el servidor E2E sin arrancar.
  const dtePeriodo = "2026-07"
  await db.insert(schema.dteSyncRuns).values({
    id: "dte-sync-run-e2e",
    periodo: dtePeriodo,
    codEmp: "433",
    trigger: "manual",
    status: "success",
    rowsSeen: 4,
    rowsInserted: 4,
    rowsUpdated: 0,
    importerId: "user-admin-e2e",
    startedAt: now,
    finishedAt: now,
  })
  await db.insert(schema.dteDocuments).values([
    {
      id: "dte-e2e-matched",
      tipoDte: "33",
      folio: 900001,
      rutEmisor: "76000000-0",
      razonSocialEmisor: "Proveedor E2E",
      fechaEmision: "2026-07-15",
      montoNeto: 8403,
      iva: 1597,
      montoTotal: 10000,
      estadoSii: "aceptado",
      codEmp: "433",
      periodo: dtePeriodo,
      rawHash: "e2e-hash-matched",
      purchaseOrderInvoiceId: "oc-invoice-e2e",
      syncRunId: "dte-sync-run-e2e",
      syncedAt: now,
      createdAt: now,
    },
    {
      id: "dte-e2e-discrepancia",
      tipoDte: "33",
      folio: 900002,
      rutEmisor: "76000000-0",
      razonSocialEmisor: "Proveedor E2E",
      fechaEmision: "2026-07-16",
      // $4.066 contra una factura de $3.566: la discrepancia sigue siendo $500.
      montoNeto: 3417,
      iva: 649,
      montoTotal: 4066,
      estadoSii: "aceptado",
      codEmp: "433",
      periodo: dtePeriodo,
      rawHash: "e2e-hash-discrepancia",
      purchaseOrderInvoiceId: "oc-invoice-no-lines-e2e",
      syncRunId: "dte-sync-run-e2e",
      syncedAt: now,
      createdAt: now,
    },
    {
      id: "dte-e2e-huerfana",
      tipoDte: "61",
      folio: 900003,
      rutEmisor: "99999999-9",
      razonSocialEmisor: "Proveedor Huérfano E2E",
      fechaEmision: "2026-07-17",
      montoNeto: 21008,
      iva: 3992,
      montoTotal: 25000,
      estadoSii: "pendiente_envio",
      codEmp: "433",
      periodo: dtePeriodo,
      rawHash: "e2e-hash-huerfana",
      syncRunId: "dte-sync-run-e2e",
      syncedAt: now,
      createdAt: now,
    },
    {
      // Resultado de un portal simulado para probar el ranking y el diálogo
      // sin descargar XML/PDF ni depender de FacturaEnLínea en E2E.
      id: "dte-e2e-candidato-oc",
      tipoDte: "33",
      folio: 900004,
      rutEmisor: "76000000-0",
      razonSocialEmisor: "Proveedor E2E",
      fechaEmision: "2026-07-18",
      montoNeto: 5000,
      iva: 950,
      montoTotal: 5950,
      estadoSii: "aceptado",
      codEmp: "433",
      periodo: dtePeriodo,
      lineEnrichmentStatus: "ready",
      lineEnrichmentAttempts: 1,
      lineEnrichedAt: now,
      rawHash: "e2e-hash-candidato-oc",
      syncRunId: "dte-sync-run-e2e",
      syncedAt: now,
      createdAt: now,
    },
  ])
  await db.insert(schema.dteDocumentItems).values({
    id: "dte-line:dte-e2e-candidato-oc:1",
    dteDocumentId: "dte-e2e-candidato-oc",
    lineNumber: 1,
    productCode: "PROD-E2E",
    productName: "Insumo recibido sin factura E2E",
    description: "Línea tributaria simulada para la sugerencia de OC",
    unitOfMeasure: "unidad",
    quantity: 5,
    unitPrice: 1000,
    discount: 0,
    amount: 5000,
    createdAt: now,
    updatedAt: now,
  })
  await db.update(schema.dteDocuments)
    .set(await cacheCandidateDteFiles())
    .where(eq(schema.dteDocuments.id, "dte-e2e-candidato-oc"))
  await writePdtpEvidenceFixture()

  // Advance the OC sequence past the fixture code (OC-2026-0001) so the
  // first real app call gets OC-2026-0002 and doesn't collide.
  await db.execute(sql`SELECT next_document_code('OC', EXTRACT(YEAR FROM NOW())::int)`)

  // ── PDTP fixture: programa + actividad + hoja + checklist activo + ejecución ──
  // Da a e2e/pdtp-flow.spec.ts un flujo completo y un borrador anual para
  // comprobar que el creador idempotente abre el programa existente.
  await db.insert(schema.pdtpPrograms).values({
    id: "pdtp-prog-e2e",
    year: 2026,
    version: 1,
    status: "active",
    // Alcance corporativo explícito. Desde que `resolveProgramWorksiteIds` y
    // `assertPdtpWorksiteCanOperateProgram` fallan cerrado, un programa activo
    // sin membresía en `pdtp_program_worksites` y sin esta declaración no
    // tiene ninguna faena operable: el visor, el reporte de gestión, los
    // desvíos, el cierre mensual y la exportación quedan todos en su estado
    // vacío. Este fixture no declara membresía a propósito —los specs eligen
    // libremente entre las faenas sembradas—, así que la declaración va acá.
    appliesToAllWorksites: true,
    title: "Programa PDTP E2E",
    elaboratedByName: "Admin E2E",
    elaboratedByTitle: "Prevencionista",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpPrograms).values({
    id: "pdtp-draft-e2e",
    year: 2027,
    version: 1,
    status: "draft",
    // Igual que el programa activo: sin membresía ni alcance corporativo
    // declarado, "Ajustes por faena" abre en "No hay faenas disponibles" y el
    // visor anual no lista ninguna actividad, porque
    // `resolveProgramWorksiteIds` devuelve vacío.
    appliesToAllWorksites: true,
    title: "Programa anual PDTP 2027 E2E",
    periodStart: "2027-01-01",
    periodEnd: "2027-12-31",
    creationMode: "base_2026",
    elaboratedByUserId: "user-admin-e2e",
    elaboratedByName: "Admin E2E",
    elaboratedByTitle: "Prevencionista",
    createdAt: now,
    updatedAt: now,
  })
  /* PREV-C03.6/C03.7 (tanda T5): dos años propios, sin tocar el fixture 2026.
   *
   * - 2024 (cierre anual): activo, con la faena E2E como única faena y sus
   *   doce cierres mensuales hechos. Es el único año que e2e/pdtp-cierre-anual
   *   cierra; ningún otro spec lo lee.
   * - 2025 (transición): activo y sin cerrar mientras corre el año civil
   *   siguiente, que es exactamente la situación de enero con dos programas
   *   activos (el reloj del servidor no se controla desde Playwright). El
   *   tablero, /prevencion/pdtp y el menú de cierres deben mostrar su cierre
   *   pendiente; e2e/pdtp-transicion-anual lo verifica sin mutarlo.
   *
   * Ninguno declara actividades: no agregan obligaciones, casillas ni opciones
   * a los otros specs. */
  await db.insert(schema.pdtpPrograms).values([
    {
      id: "pdtp-2024-e2e",
      year: 2024,
      version: 1,
      status: "active",
      appliesToAllWorksites: false,
      title: "Programa PDTP 2024 E2E (cierre anual)",
      periodStart: "2024-01-01",
      periodEnd: "2024-12-31",
      elaboratedByUserId: "user-admin-e2e",
      elaboratedByName: "Admin E2E",
      elaboratedByTitle: "Prevencionista",
      activatedAt: "2024-01-02T12:00:00.000Z",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "pdtp-2025-e2e",
      year: 2025,
      version: 1,
      status: "active",
      appliesToAllWorksites: false,
      title: "Programa PDTP 2025 E2E (transición)",
      periodStart: "2025-01-01",
      periodEnd: "2025-12-31",
      elaboratedByUserId: "user-admin-e2e",
      elaboratedByName: "Admin E2E",
      elaboratedByTitle: "Prevencionista",
      activatedAt: "2025-01-02T12:00:00.000Z",
      createdAt: now,
      updatedAt: now,
    },
  ])
  await db.insert(schema.pdtpProgramWorksites).values([
    { id: "pdtp-2024-e2e-ws", programId: "pdtp-2024-e2e", worksiteId: "ws-e2e", isActive: true, addedByUserId: "user-admin-e2e", addedAt: "2024-01-01T12:00:00.000Z" },
    { id: "pdtp-2025-e2e-ws", programId: "pdtp-2025-e2e", worksiteId: "ws-e2e", isActive: true, addedByUserId: "user-admin-e2e", addedAt: "2025-01-01T12:00:00.000Z" },
  ])
  await db.insert(schema.pdtpPeriodClosures).values(Array.from({ length: 12 }, (_, index) => ({
    id: `pdtp-2024-e2e-closure-${index + 1}`,
    programId: "pdtp-2024-e2e",
    worksiteId: "ws-e2e",
    year: 2024,
    month: index + 1,
    status: "closed",
    version: 1,
    snapshotJson: {},
    digest: "0".repeat(64),
    closedByUserId: "user-admin-e2e",
    closedAt: `2024-${String(index + 1).padStart(2, "0")}-28T12:00:00.000Z`,
    closeReason: "Cierre mensual del fixture 2024",
    createdAt: now,
    updatedAt: now,
  })))
  /* Evaluación anual 2024 firmada (art. 14 DS 44): desde la T2 de Prevención el
   * año no se cierra sin ella, y `pdtp-cierre-anual.spec.ts` cierra 2024.
   * `pdtp-evaluacion-anual.spec.ts` la encuentra firmada y sólo comprueba la
   * vista de sólo lectura. */
  await db.insert(schema.pdtpAnnualEvaluations).values({
    id: "pdtp-2024-e2e-eval",
    programId: "pdtp-2024-e2e",
    year: 2024,
    objectives: [],
    indicatorsSnapshot: {},
    conclusions: "Se cumplió el programa del año; queda reforzar la capacitación en terreno.",
    improvements: [{ description: "Reforzar la capacitación en terreno", ownerName: null, dueOn: null }],
    signedByUserId: "user-admin-e2e",
    signedAt: "2024-12-30T12:00:00.000Z",
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })
  /* Catálogo corporativo de actividades preventivas.
   *
   * Desde `33490263 feat(pdtp): centralize preventive activities catalog` el
   * diálogo "Acreditación PDTP" de una plantilla de inspección ofrece
   * IDENTIDADES DEL CATÁLOGO, no los números del programa anual. El sembrado
   * E2E nunca tuvo ninguna, así que ese diálogo abría con "No hay actividades
   * publicadas en el catálogo corporativo" y el botón Guardar deshabilitado:
   * la corrección de la acreditación no se podía recorrer por pantalla.
   */
  await db.insert(schema.pdtpCatalogActivities).values([
    { id: "pdtp-cat-act-e2e-contenedores", code: "PDT-CONTENEDORES-E2E", status: "active", currentRevision: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now },
    { id: "pdtp-cat-act-e2e-orden-aseo", code: "PDT-ORDEN-ASEO-E2E", status: "active", currentRevision: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now },
  ])
  await db.insert(schema.pdtpCatalogActivityRevisions).values([
    {
      id: "pdtp-cat-rev-e2e-contenedores",
      catalogActivityId: "pdtp-cat-act-e2e-contenedores",
      revision: 1,
      title: "Inspección de contenedores E2E",
      description: "Revisión del estado de los contenedores de la faena.",
      executionGuidance: "Recorrer la faena y completar la lista de verificación.",
      createdByUserId: "user-admin-e2e",
      createdAt: now,
    },
    {
      id: "pdtp-cat-rev-e2e-orden-aseo",
      catalogActivityId: "pdtp-cat-act-e2e-orden-aseo",
      revision: 1,
      title: "Orden y aseo de la faena E2E",
      description: "Verificación de orden y aseo en las áreas de trabajo.",
      executionGuidance: "Recorrer las áreas comunes y registrar desviaciones.",
      createdByUserId: "user-admin-e2e",
      createdAt: now,
    },
  ])
  await db.insert(schema.pdtpActivities).values({
    id: "pdtp-draft-act-e2e",
    programId: "pdtp-draft-e2e",
    n: 90,
    displayOrder: 1,
    activity: "Actividad ajustable anual E2E",
    program: "Guía preventiva E2E",
    responsibleSlugs: [],
    responsibleDisplay: "Prevencionista",
    sourceSheetRow: 0,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpSheets).values({
    id: "pdtp-draft-sheet-e2e",
    code: "pdtp_general",
    programId: "pdtp-draft-e2e",
    label: "General",
    area: "SG-SST",
    defaultScopeRoles: [],
    isActive: true,
  })
  await db.insert(schema.pdtpSheetActivities).values({
    id: "pdtp-draft-sheet-act-e2e",
    sheetId: "pdtp-draft-sheet-e2e",
    sheetCode: "pdtp_general",
    activityId: "pdtp-draft-act-e2e",
    sheetRow: 1,
    displayOrder: 1,
  })
  /* Segunda actividad del mismo programa y hoja, sin objetivo: le da
   * contraste al filtro `?objetivo=` de e2e/pdtp-objetivos.spec.ts. Sin ella,
   * el programa sólo tendría una actividad y filtrar por objetivo no
   * demostraría nada (se vería igual con o sin el filtro). */
  await db.insert(schema.pdtpActivities).values({
    id: "pdtp-draft-act-sin-objetivo-e2e",
    programId: "pdtp-draft-e2e",
    n: 91,
    displayOrder: 2,
    activity: "Actividad sin objetivo E2E",
    program: "Guía preventiva E2E",
    responsibleSlugs: [],
    responsibleDisplay: "Prevencionista",
    sourceSheetRow: 0,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpSheetActivities).values({
    id: "pdtp-draft-sheet-act-sin-objetivo-e2e",
    sheetId: "pdtp-draft-sheet-e2e",
    sheetCode: "pdtp_general",
    activityId: "pdtp-draft-act-sin-objetivo-e2e",
    sheetRow: 2,
    displayOrder: 2,
  })
  /* Tercera actividad, exclusiva de e2e/pdtp-planificacion-presets.spec.ts:
   * la N°90 termina retirada por pdtp-annual-adjustments.spec.ts (que corre
   * antes, alfabéticamente) y la N°91 la usa pdtp-objetivos.spec.ts para su
   * propio filtro — ninguna de las dos es un ancla segura para un spec que
   * necesita aplicar un preset de planificación y leer el total resultante.
   * Dos responsables a propósito: le da al panel "Carga por rol" algo que
   * sumar en más de una columna. */
  await db.insert(schema.pdtpActivities).values({
    id: "pdtp-draft-act-planificacion-e2e",
    programId: "pdtp-draft-e2e",
    n: 92,
    displayOrder: 3,
    activity: "Actividad de planificación por preset E2E",
    program: "Guía preventiva E2E",
    responsibleSlugs: ["sup", "jt"],
    responsibleDisplay: "Supervisor y Jefe de Turno",
    sourceSheetRow: 0,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpSheetActivities).values({
    id: "pdtp-draft-sheet-act-planificacion-e2e",
    sheetId: "pdtp-draft-sheet-e2e",
    sheetCode: "pdtp_general",
    activityId: "pdtp-draft-act-planificacion-e2e",
    sheetRow: 3,
    displayOrder: 3,
  })
  await db.insert(schema.pdtpProgramTemplates).values({
    id: "pdtp-base-template-e2e",
    code: "base_preventiva_2026",
    name: "Base preventiva 2026",
    description: "Base anual E2E",
    isActive: true,
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpProgramTemplateVersions).values({
    id: "pdtp-base-template-e2e-v1",
    templateId: "pdtp-base-template-e2e",
    version: 1,
    sourceProgramId: "pdtp-draft-e2e",
    sourceContentVersion: 1,
    contentDigest: "e".repeat(64),
    snapshotJson: {
      approvalSteps: [],
      views: [{
        code: "pdtp_general",
        label: "General",
        area: "SG-SST",
        defaultScopeRoles: [],
        isActive: true,
      }],
      activities: [{
        n: 90,
        displayOrder: 1,
        status: "active",
        activity: "Actividad ajustable anual E2E",
        program: "Guía preventiva E2E",
        responsibleSlugs: [],
        responsibleDisplay: "Prevencionista",
        audienceRoles: [],
        scheduleMode: "scheduled",
        scheduleClassificationStatus: "confirmed",
      }],
      schedules: [],
      memberships: [{
        viewCode: "pdtp_general",
        activityNumber: 90,
        sheetRow: 1,
        displayOrder: 1,
      }],
      checklists: [],
    },
    publishedByUserId: "user-admin-e2e",
    publishedAt: now,
    createdAt: now,
  })
  await db.update(schema.pdtpPrograms)
    .set({ sourceTemplateVersionId: "pdtp-base-template-e2e-v1" })
    .where(eq(schema.pdtpPrograms.id, "pdtp-draft-e2e"))
  await db.insert(schema.pdtpActivities).values({
    id: "pdtp-act-e2e",
    programId: "pdtp-prog-e2e",
    n: 1,
    activity: "Charla de seguridad E2E",
    program: "Programa E2E",
    responsibleSlugs: [],
    responsibleDisplay: "Prevencionista",
    sourceSheetRow: 1,
    createdAt: now,
    updatedAt: now,
  })
  /* `sourceType: "audit"` de `linkPdtpActivitySource` no acepta un id suelto:
   * resuelve la fuente contra una corrida real del motor de inspecciones cuya
   * plantilla sea de tipo `audit` (DS 44 art. 22 n°4) y verifica que pertenezca
   * a la faena. Sin este fixture, `pdtp-cobertura.spec.ts` fallaba con
   * "Auditoría no encontrada" y el diálogo se quedaba abierto. */
  await db.insert(schema.preventionInspectionTemplates).values({
    id: "insptpl-audit-e2e",
    code: "AUD-E2E",
    versionLabel: "01",
    name: "Auditoría interna del SGSST E2E",
    kind: "audit",
    definitionSnapshot: {},
    // El CHECK exige exactamente 64 caracteres (SHA-256 en hexadecimal).
    contentHash: "e".repeat(64),
    authorUserId: "user-admin-e2e",
  })
  await db.insert(schema.preventionInspectionRuns).values({
    id: "audit-e2e-1",
    code: "AUD-E2E-2026-0001",
    templateId: "insptpl-audit-e2e",
    worksiteId: "ws-e2e",
    status: "planned",
    createdByUserId: "user-admin-e2e",
  })

  /* ── Motor de inspecciones: instrumento vigente y sus ejecuciones ───────
   * `scripts/seed-pdtp-inspection-templates-2026.ts` instala el catálogo en
   * borrador y no corre en E2E, así que sin esto ninguna pantalla del módulo
   * tiene con qué operar: el picker de "Nueva inspección" ni siquiera aparece
   * (`InspectionRunList` lo condiciona a que exista una plantilla aprobada).
   *
   * Se elige el Anexo 2 (extintores) por ser la definición más pequeña del
   * catálogo con las dos naturalezas de ítem en la misma plantilla: cinco
   * puntuables `cumple_nocumple_na_obs` y cinco que sólo registran contenido
   * (select, texto, fecha). Eso deja probar en un mismo formulario el
   * cumplimiento, los hallazgos por daño potencial y el estado `recorded`.
   *
   * `contentHash` replica `contentHashOf` (lib/services/prevention-inspections.ts).
   * Si divergen, el catálogo marca la plantilla como derivada ("Catálogo
   * actualizado") aunque el contenido sea idéntico.
   */
  const extintoresSnapshot = INSPECCION_EXTINTORES as unknown as Record<string, unknown>
  await db.insert(schema.preventionInspectionTemplates).values({
    id: "insptpl-insp-e2e",
    code: INSPECCION_EXTINTORES.code,
    versionLabel: "E2E",
    name: INSPECCION_EXTINTORES.title,
    kind: "inspection",
    sourceDefinitionCode: INSPECCION_EXTINTORES.code,
    definitionSnapshot: extintoresSnapshot,
    contentHash: createHash("sha256").update(JSON.stringify(extintoresSnapshot)).digest("hex"),
    status: "approved",
    legalFramework: INSPECCION_EXTINTORES.legalFramework?.join(" · ") ?? null,
    authorUserId: "user-admin-e2e",
    approvedByUserId: "user-admin-e2e",
    approvedAt: now,
  })

  /* Equipo propio del módulo: "Sacar de servicio" cambia el estado operacional
   * del sujeto, y hacerlo sobre `fuel-veh-e2e` dejaría a combustibles.spec.ts
   * sin equipo elegible en su combobox de cargas. */
  await db.insert(schema.fuelVehicles).values({
    id: "fuel-veh-insp-e2e",
    plate: "E2E-INSP-1",
    type: "camioneta",
    equipmentTypeId: "fet-camioneta",
    meterType: "odometer",
    performanceUnit: "km_per_liter",
    brand: "Mercedes",
    model: "Actros",
    year: 2023,
    worksiteId: "ws-e2e",
    responsibleUserId: "user-admin-e2e",
    operationalStatus: "operativo",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })

  /* Traslado de equipos entre faenas (e2e/traslado-equipos.spec.ts). La migración 0391 deja el
   * submódulo `/flota/traslados` apagado hasta que corra la reconstrucción del pasado; en el E2E se
   * enciende para ejercer el botón «Trasladar equipos» y la lista. El equipo es propio del spec: lo
   * traslada y lo anula, y así ningún otro spec depende de en qué faena queda `fuel-veh-e2e`. */
  await db.insert(schema.systemSettings).values({
    key: "submodule.enabled:flota:/flota/traslados",
    value: "true",
    updatedAt: now,
  }).onConflictDoUpdate({
    target: schema.systemSettings.key,
    set: { value: "true", updatedAt: now },
  })
  await db.insert(schema.fuelVehicles).values({
    id: "fuel-veh-traslado-e2e",
    plate: "E2E-TRAS-1",
    code: "QA-TRAS-1",
    type: "camioneta",
    equipmentTypeId: "fet-camioneta",
    meterType: "odometer",
    performanceUnit: "km_per_liter",
    brand: "Nissan",
    model: "Navara",
    year: 2022,
    worksiteId: "ws-e2e",
    responsibleUserId: "user-admin-e2e",
    operationalStatus: "operativo",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })

  /* Contenedor del catálogo: la tercera rama de `listInspectionSubjects`, y el
   * sujeto que la inspección del Anexo 14 exige. */
  await db.insert(schema.preventionContainers).values({
    id: "cont-insp-e2e",
    worksiteId: "ws-e2e",
    code: "CT-E2E-001",
    location: "Acopio norte E2E",
    status: "operational",
    isActive: true,
    version: 1,
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })

  /* Sujeto del inventario de emergencias: la otra rama de `listInspectionSubjects`. */
  await db.insert(schema.preventionEmergencyResources).values({
    id: "emres-insp-e2e",
    worksiteId: "ws-e2e",
    name: "Extintor PQS Pañol E2E",
    kind: "extintor",
    location: "Pañol",
    serialNumber: "EXT-E2E-001",
    status: "operational",
    createdAt: now,
    updatedAt: now,
  })

  /* Las cinco respuestas puntuables de una ejecución: todas conformes salvo la
   * que el escenario necesita fallando. La sección `estado_extintor` es la
   * única que cuenta para el cumplimiento, así que 4 de 5 dan siempre 80%. */
  const estadoSection = INSPECCION_EXTINTORES.sections.find((section) => section.id === "estado_extintor")!
  const answersFor = (runId: string, failingItemId: string) => estadoSection.items.map((item) => ({
    id: `inspans-${runId}-${item.id}`,
    runId,
    sectionId: estadoSection.id,
    itemId: item.id,
    itemLabel: item.label,
    result: item.id === failingItemId ? "non_conforming" : "conforming",
    danoPotencial: item.danoPotencial ?? null,
    createdAt: now,
    updatedAt: now,
  }))
  const labelOf = (itemId: string) => estadoSection.items.find((item) => item.id === itemId)!.label

  /* Un escenario por ejecución, y no una compartida por todas: revisar,
   * reabrir, cancelar y derivar a CAPA son transiciones terminales, y
   * encadenarlas en la misma fila obligaría a que las pruebas corran en un
   * orden fijo — el acoplamiento que `prevencion-cphs-maturity.spec.ts` ya
   * evitó dándole a cada escenario su propio recurso. */
  const completedRun = (args: {
    id: string
    code: string
    executedByUserId: string
    subjectLabel: string
    subjectVehicleId?: string
  }) => ({
    id: args.id,
    code: args.code,
    templateId: "insptpl-insp-e2e",
    worksiteId: "ws-e2e",
    subjectType: "extintor",
    subjectLabel: args.subjectLabel,
    subjectVehicleId: args.subjectVehicleId ?? null,
    origin: "prevencion",
    status: "completed",
    executedByUserId: args.executedByUserId,
    executedAt: now,
    conformingCount: 4,
    nonConformingCount: 1,
    compliancePercent: 80,
    closingResult: "con_observaciones",
    // INS-002: la firma dice si su identidad está verificada contra el registro
    // de usuarios y quién la capturó.
    closingSignatures: [
      { role: "prevencionista", name: "Admin E2E", userId: "user-admin-e2e", verified: true, capturedByUserId: "user-admin-e2e", signedAt: now },
      { role: "supervisor", name: "Comprador E2E", userId: "user-ops-e2e", verified: true, capturedByUserId: "user-admin-e2e", signedAt: now },
    ],
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })

  await db.insert(schema.preventionInspectionRuns).values([
    // Planificada: cancelar con motivo (A-04).
    {
      id: "insp-e2e-cancelar",
      code: "INSP-E2E-0001",
      templateId: "insptpl-insp-e2e",
      worksiteId: "ws-e2e",
      subjectType: "extintor",
      subjectLabel: "Extintor Bodega E2E",
      status: "planned",
      createdByUserId: "user-admin-e2e",
      createdAt: now,
      updatedAt: now,
    },
    // Ejecutada por el propio admin: el revisor no puede ser el ejecutante.
    completedRun({ id: "insp-e2e-autorrevision", code: "INSP-E2E-0002", executedByUserId: "user-admin-e2e", subjectLabel: "Extintor Oficina E2E" }),
    // Ejecutadas por el otro usuario: el admin sí puede revisarlas.
    completedRun({ id: "insp-e2e-bloqueada", code: "INSP-E2E-0003", executedByUserId: "user-ops-e2e", subjectLabel: "Extintor Taller E2E" }),
    completedRun({ id: "insp-e2e-capa", code: "INSP-E2E-0004", executedByUserId: "user-ops-e2e", subjectLabel: "Extintor Comedor E2E" }),
    completedRun({ id: "insp-e2e-revisar", code: "INSP-E2E-0005", executedByUserId: "user-ops-e2e", subjectLabel: "Extintor Portería E2E" }),
    completedRun({ id: "insp-e2e-reabrir", code: "INSP-E2E-0006", executedByUserId: "user-ops-e2e", subjectLabel: "Extintor Sala Eléctrica E2E" }),
    completedRun({ id: "insp-e2e-hallazgo", code: "INSP-E2E-0007", executedByUserId: "user-ops-e2e", subjectLabel: "Extintor Casino E2E" }),
    // Con equipo de flota como sujeto: derivar a mantención y sacar de servicio.
    completedRun({ id: "insp-e2e-equipo", code: "INSP-E2E-0008", executedByUserId: "user-ops-e2e", subjectLabel: "E2E-INSP-1", subjectVehicleId: "fuel-veh-insp-e2e" }),
  ])

  await db.insert(schema.preventionInspectionAnswers).values([
    ...answersFor("insp-e2e-autorrevision", "sello"),
    ...answersFor("insp-e2e-bloqueada", "manometro"),
    ...answersFor("insp-e2e-capa", "manometro"),
    ...answersFor("insp-e2e-revisar", "sello"),
    ...answersFor("insp-e2e-reabrir", "sello"),
    ...answersFor("insp-e2e-hallazgo", "sello"),
    ...answersFor("insp-e2e-equipo", "manometro"),
  ])

  /* La criticidad la deriva `criticalityFromDanoPotencial` del daño potencial
   * de la plantilla: `manometro` es 'grave' → Alta (bloquea el cierre sin
   * CAPA), `sello` es 'moderado' → Media (no lo bloquea). */
  await db.insert(schema.preventionInspectionFindings).values([
    { id: "inspfind-e2e-autorrevision", runId: "insp-e2e-autorrevision", answerId: "inspans-insp-e2e-autorrevision-sello", description: labelOf("sello"), criticality: "medium", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-bloqueada", runId: "insp-e2e-bloqueada", answerId: "inspans-insp-e2e-bloqueada-manometro", description: labelOf("manometro"), criticality: "high", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-capa", runId: "insp-e2e-capa", answerId: "inspans-insp-e2e-capa-manometro", description: labelOf("manometro"), criticality: "high", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-revisar", runId: "insp-e2e-revisar", answerId: "inspans-insp-e2e-revisar-sello", description: labelOf("sello"), criticality: "medium", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-reabrir", runId: "insp-e2e-reabrir", answerId: "inspans-insp-e2e-reabrir-sello", description: labelOf("sello"), criticality: "medium", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-hallazgo", runId: "insp-e2e-hallazgo", answerId: "inspans-insp-e2e-hallazgo-sello", description: labelOf("sello"), criticality: "medium", status: "open", createdAt: now, updatedAt: now },
    { id: "inspfind-e2e-equipo", runId: "insp-e2e-equipo", answerId: "inspans-insp-e2e-equipo-manometro", description: labelOf("manometro"), criticality: "high", status: "open", createdAt: now, updatedAt: now },
  ])
  await db.insert(schema.pdtpSheets).values({
    id: "pdtp-sheet-e2e",
    code: "s1",
    programId: "pdtp-prog-e2e",
    label: "Hoja E2E",
    area: "SG-SST",
    defaultScopeRoles: [],
    isActive: true,
  })
  await db.insert(schema.pdtpSheetActivities).values({
    id: "pdtp-sheet-act-e2e",
    sheetId: "pdtp-sheet-e2e",
    sheetCode: "s1",
    activityId: "pdtp-act-e2e",
    sheetRow: 1,
    displayOrder: 1,
  })
  await db.insert(schema.pdtpActivityChecklists).values({
    id: "pdtp-cl-e2e",
    activityId: "pdtp-act-e2e",
    programId: "pdtp-prog-e2e",
    version: "01",
    label: "Checklist E2E",
    definitionJson: {
      code: "e2e", version: "01", revisionDate: "2026-01-01",
      title: "Checklist E2E", tipo: "nuevo",
      legalFramework: [], applicableTo: "",
      sections: [{
        id: "s1", title: "Sección E2E",
        items: [{ id: "i1", label: "Ítem conforme al procedimiento", kind: "cumple_nocumple_obs" }],
      }],
      closingAct: { title: "Cierre", resultOptions: [], signatureRoles: [] },
    },
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.pdtpExecutions).values({
    id: "pdtp-exec-e2e",
    activityId: "pdtp-act-e2e",
    worksiteId: "ws-e2e",
    year: 2026,
    month: 7,
    week: 1,
    executedQuantity: 1,
    // PREV-B02: aprobar exige un archivo real (ver writePdtpEvidenceFixture).
    evidenceUrl: PDTP_E2E_EVIDENCE_URL,
    status: "submitted",
    createdAt: now,
    updatedAt: now,
  })
  // Ejecuciones dedicadas para e2e/pdtp-lifecycle-approvals.spec.ts: no
  // reutilizan pdtp-exec-e2e porque ese fixture lo consume el flujo de
  // checklist de e2e/pdtp-flow.spec.ts y aprobar/rechazar lo dejaría en un
  // estado que podría romper ese otro test según el orden de ejecución.
  await db.insert(schema.pdtpExecutions).values([
    {
      id: "pdtp-exec-approve-e2e",
      activityId: "pdtp-act-e2e",
      worksiteId: "ws-e2e",
      year: 2026,
      month: 7,
      week: 2,
      executedQuantity: 1,
      // PREV-B02: aprobar exige un archivo real (ver writePdtpEvidenceFixture).
      evidenceUrl: PDTP_E2E_EVIDENCE_URL,
      status: "submitted",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "pdtp-exec-reject-e2e",
      activityId: "pdtp-act-e2e",
      worksiteId: "ws-e2e",
      year: 2026,
      month: 7,
      week: 3,
      executedQuantity: 1,
      // PREV-B02: aprobar exige un archivo real (ver writePdtpEvidenceFixture).
      evidenceUrl: PDTP_E2E_EVIDENCE_URL,
      status: "submitted",
      createdAt: now,
      updatedAt: now,
    },
  ])
  // Actividad "por evento" confirmada para e2e/pdtp-obligaciones.spec.ts:
  // la actividad pdtp-act-e2e es "scheduled", así que sin esta segunda
  // actividad el botón "Registrar necesidad o evento" queda siempre
  // deshabilitado (listPdtpDemandActivities exige scheduleMode
  // on_demand/triggered + scheduleClassificationStatus confirmed).
  await db.insert(schema.pdtpActivities).values({
    id: "pdtp-act-event-e2e",
    programId: "pdtp-prog-e2e",
    n: 2,
    activity: "Inducción a trabajador nuevo E2E",
    program: "Programa E2E",
    responsibleSlugs: [],
    responsibleDisplay: "Prevencionista",
    scheduleMode: "triggered",
    triggerType: "evento_operacional",
    triggerDescription: "Ingreso de un trabajador nuevo",
    dueDays: 5,
    evidenceRequirement: "Registro de inducción firmado",
    // Espejo de la N°15 real: el registro firmado vive en el expediente
    // físico, una de las excepciones declaradas de PREV-B02.
    manualEvidencePolicy: "declaration_allowed",
    indicatorMode: "closed_on_time",
    sourceSheetRow: 2,
    createdAt: now,
    updatedAt: now,
  })

  // Planificación + ejecución aprobada para pdtp-act-e2e: sin esto el único
  // actividad del reporte de gestión siempre cae en "En desviación" (no hay
  // nada planificado). e2e/pdtp-reporte-gestion.spec.ts espera "Cumple meta".
  await db.insert(schema.pdtpActivitySchedule).values({
    id: "pdtp-sched-e2e",
    activityId: "pdtp-act-e2e",
    year: 2026,
    month: 1,
    week: 1,
    plannedQuantity: 1,
    sourceColumn: "manual-e2e",
  })
  await db.insert(schema.pdtpExecutions).values({
    id: "pdtp-exec-approved-e2e",
    activityId: "pdtp-act-e2e",
    worksiteId: "ws-e2e",
    year: 2026,
    month: 1,
    week: 1,
    executedQuantity: 1,
    status: "approved",
    createdAt: now,
    updatedAt: now,
  })

  // Requisito legal publicado + aplicabilidad + reloj de actualización para
  // e2e/pdtp-cobertura.spec.ts ("Declarar incorporada"): resolvePdtpUpdateObligation
  // exige que exista un preventionPdtpSourceLinks activo con el mismo
  // sourceType/sourceId, que solo se puede crear vinculando una fuente real
  // desde el picker de Cobertura.
  await db.insert(schema.preventionLegalRequirements).values({
    id: "legalreq-e2e",
    code: "RE-99-E2E",
    requirementVersion: 1,
    sourceType: "legal",
    authority: "SEREMI E2E",
    sourceTitle: "Ley E2E de prevención",
    sourceReference: "Art. 1",
    article: "Art. 1",
    requirement: "Requisito legal de prueba E2E.",
    versionLabel: "v1",
    validFrom: "2026-01-01",
    topic: "seguridad",
    chomeRole: "prevencionista",
    evidenceRequired: "Registro de cumplimiento",
    frequency: "anual",
    status: "published",
    createdByUserId: "user-admin-e2e",
    reviewedByUserId: "user-admin-e2e",
    approvedByUserId: "user-admin-e2e",
  })
  await db.insert(schema.preventionLegalApplicabilities).values({
    id: "legalapp-e2e",
    requirementId: "legalreq-e2e",
    worksiteId: "ws-e2e",
    applicabilityStatus: "applicable",
    rationale: "Aplica a la faena E2E.",
    responsibleSnapshot: "Prevencionista E2E",
  })
  await db.insert(schema.preventionPdtpUpdateObligations).values({
    id: "pdtpobl-e2e",
    idempotencyKey: "pdtpobl-e2e-key",
    worksiteId: "ws-e2e",
    sourceType: "legal_requirement",
    sourceId: "legalreq-e2e",
    sourceVersionSnapshot: "RE-99-E2E v1",
    dueAt: "2026-08-15T00:00:00.000Z",
    status: "pending",
  })

  // EPP family + variant products to test the variant-quantity-grid feature.
  await db.insert(schema.eppProductFamilies).values({
    id: "family-epp-e2e",
    categoryId: "cat-epp-e2e",
    canonicalName: "Casco E2E Variantes",
    identityKey: "casco-e2e-variantes",
    brand: "3M",
    model: "H-700",
    createdAt: now,
    updatedAt: now,
  })
  // `prod-epp-e2e` NO entra a la familia: es el casco genérico de los fixtures
  // de recepción y entrega, y no tiene atributo "Talla". El selector de talla
  // anulaba la familia entera si **algún** miembro carecía de talla, así que
  // meterlo aquí dejaba al `VariantSelector` sin renderizar y a
  // `epp-variant-request-flow` sin nada que probar — el mismo síntoma que ya
  // documenta el comentario de más abajo, por otra causa.
  await db.insert(schema.products).values([
    {
      id: "prod-epp-var-s", sku: "E2E-CASCO-S", name: "Casco E2E S",
      categoryId: "cat-epp-e2e", familyId: "family-epp-e2e",
      unitOfMeasure: "unidad", isEpp: true, isActive: true,
      createdAt: now, updatedAt: now,
    },
    {
      id: "prod-epp-var-m", sku: "E2E-CASCO-M", name: "Casco E2E M",
      categoryId: "cat-epp-e2e", familyId: "family-epp-e2e",
      unitOfMeasure: "unidad", isEpp: true, isActive: true,
      createdAt: now, updatedAt: now,
    },
    {
      id: "prod-epp-var-l", sku: "E2E-CASCO-L", name: "Casco E2E L",
      categoryId: "cat-epp-e2e", familyId: "family-epp-e2e",
      unitOfMeasure: "unidad", isEpp: true, isActive: true,
      createdAt: now, updatedAt: now,
    },
  ])
  // Cada fila de catálogo es UNA talla, así que su atributo declara sólo la
  // suya. Antes las tres recibían `["S","M","L"]` completo y eso rompía el
  // picker: el selector de talla tomaba la primera opción como la talla de esa
  // variante, las tres resolvían a "S", detectaba labels duplicados y devolvía
  // `null` — el `VariantSelector` no se renderizaba nunca y
  // `epp-variant-request-flow` no tenía nada que probar.
  const variantSizes = [
    ["prod-epp-var-s", "S"],
    ["prod-epp-var-m", "M"],
    ["prod-epp-var-l", "L"],
  ] as const
  const variantPids = variantSizes.map(([productId]) => productId)
  for (let i = 0; i < variantSizes.length; i++) {
    const [productId, size] = variantSizes[i]!
    await db.insert(schema.productAttributes).values({
      id: `pa-epp-var-${i}`,
      productId,
      name: "Talla",
      type: "select",
      isRequired: true,
      options: JSON.stringify([size]),
      sortOrder: 0,
    })
  }
  for (const variantId of variantPids) {
    await db.insert(schema.productSuppliers).values({
      id: `ps-${variantId}`,
      productId: variantId,
      supplierId: "sup-e2e",
      unitPrice: 3200,
      isPreferred: true,
      lastUpdated: now,
    })
  }

  // ── CPHS fixture: comité base con integrantes, sesiones, programa y
  // comisión, para el flujo CRUD de e2e/prevencion-cphs-*.spec.ts. Sigue la
  // convención del resto del archivo: cada test destructivo (disolver) recibe
  // su propio comité dedicado para no interferir con los demás; los que no se
  // destruyen entre sí (agregar invitado / marcar tabla enviada) comparten
  // sesión porque ninguno invalida la precondición del otro.
  await db.insert(schema.workers).values([
    { id: "worker-cphs-e2e-1", rut: "22222222-2", firstName: "Presidenta", lastName: "CPHS E2E", position: "Prevencionista", worksiteId: "ws-e2e", isActive: true, createdAt: now },
    { id: "worker-cphs-e2e-2", rut: "33333333-3", firstName: "Secretario", lastName: "CPHS E2E", position: "Operario", worksiteId: "ws-e2e", isActive: true, createdAt: now },
    { id: "worker-cphs-e2e-3", rut: "44444444-4", firstName: "Suplente Renuncia", lastName: "CPHS E2E", position: "Operario", worksiteId: "ws-e2e", isActive: true, createdAt: now },
    { id: "worker-cphs-e2e-4", rut: "55555555-5", firstName: "Suplente Reemplazo", lastName: "CPHS E2E", position: "Operario", worksiteId: "ws-e2e", isActive: true, createdAt: now },
    // Dedicado a "agregar invitado": ni la Etapa lifecycle ni ninguna otra lo
    // incorpora como integrante, así que no colisiona si los specs corren en
    // paralelo contra la misma base compartida.
    { id: "worker-cphs-e2e-guest", rut: "66666666-6", firstName: "Invitado", lastName: "CPHS E2E", position: "Visita técnica", worksiteId: "ws-e2e", isActive: true, createdAt: now },
  ])
  await db.insert(schema.preventionCommittees).values({
    id: "cphs-e2e-base",
    worksiteId: "ws-e2e",
    name: "CPHS Faena E2E",
    constitutedOn: "2026-01-15",
    mandateEndsOn: "2030-01-15",
    status: "active",
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.preventionCommitteeMembers).values([
    { id: "cphsm-e2e-presidente", committeeId: "cphs-e2e-base", workerId: "worker-cphs-e2e-1", representation: "company", seat: "titular", role: "presidente", hasFuero: false, status: "active", createdAt: now, updatedAt: now },
    { id: "cphsm-e2e-secretario", committeeId: "cphs-e2e-base", workerId: "worker-cphs-e2e-2", representation: "workers", seat: "titular", role: "secretario", hasFuero: true, status: "active", createdAt: now, updatedAt: now },
    { id: "cphsm-e2e-renuncia", committeeId: "cphs-e2e-base", workerId: "worker-cphs-e2e-3", representation: "company", seat: "suplente", role: "integrante", hasFuero: false, status: "active", createdAt: now, updatedAt: now },
    { id: "cphsm-e2e-reemplazo", committeeId: "cphs-e2e-base", workerId: "worker-cphs-e2e-4", representation: "workers", seat: "suplente", role: "integrante", hasFuero: false, status: "active", createdAt: now, updatedAt: now },
  ])
  await db.insert(schema.preventionCommitteeMeetings).values([
    // Convocada: para "marcar tabla enviada" y "agregar invitado" (ninguna
    // de las dos cambia el estado que la otra necesita).
    {
      id: "cphsmt-e2e-agenda", code: "CPHS-E2E-AGENDA", committeeId: "cphs-e2e-base",
      meetingType: "ordinary", scheduledFor: now, agenda: "Tabla de sesión ordinaria E2E, mínimo diez caracteres.",
      status: "scheduled", quorumReached: false, version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
    },
    // Convocada dedicada: para "cancelar sesión" (destructivo, no comparte).
    {
      id: "cphsmt-e2e-cancelar", code: "CPHS-E2E-CANCELAR", committeeId: "cphs-e2e-base",
      meetingType: "extraordinary", scheduledFor: now, agenda: "Tabla de sesión a cancelar E2E, mínimo diez caracteres.",
      status: "scheduled", quorumReached: false, version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
    },
    // Cerrada: para "enviar acta a gerencia".
    {
      id: "cphsmt-e2e-cerrada", code: "CPHS-E2E-CERRADA", committeeId: "cphs-e2e-base",
      meetingType: "ordinary", scheduledFor: now, heldAt: now, agenda: "Tabla de sesión cerrada E2E, mínimo diez caracteres.",
      minutes: "Acta cerrada de fixture E2E con el mínimo de veinte caracteres exigido.",
      status: "closed", quorumReached: true, closedByUserId: "user-admin-e2e", closedAt: now,
      version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
    },
    // Cerrada dedicada: para "vincular actividad a sesión" (no comparte con
    // la anterior para no acoplar el orden de los dos tests).
    {
      id: "cphsmt-e2e-vincular", code: "CPHS-E2E-VINCULAR", committeeId: "cphs-e2e-base",
      meetingType: "ordinary", scheduledFor: now, heldAt: now, agenda: "Tabla de sesión para vincular actividad E2E, mínimo diez caracteres.",
      minutes: "Acta cerrada de fixture E2E con el mínimo de veinte caracteres exigido.",
      status: "closed", quorumReached: true, closedByUserId: "user-admin-e2e", closedAt: now,
      version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
    },
  ])
  await db.insert(schema.preventionCommitteePrograms).values({
    id: "cphspg-e2e-base", committeeId: "cphs-e2e-base", year: 2026, status: "active",
    approvedByUserId: "user-admin-e2e", approvedAt: now,
    version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionCommitteeProgramActivities).values({
    id: "cphspa-e2e-vincular", programId: "cphspg-e2e-base",
    title: "Actividad E2E para vincular a sesión", plannedMonth: 6, status: "planned",
    version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
  })
  // Sin integrantes: la asignación de integrante a comisión la ejerce el test.
  await db.insert(schema.preventionCommitteeCommissions).values({
    id: "cphscom-e2e-base", committeeId: "cphs-e2e-base",
    name: "Comisión Higiene E2E", purpose: "Comisión de fixture para asignar integrantes en el flujo E2E.",
    isActive: true, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
  })

  // Comité dedicado y desechable para "disolver comité": en una faena
  // distinta porque sólo puede existir un comité activo por faena.
  await db.insert(schema.preventionCommittees).values({
    id: "cphs-e2e-dissolve",
    worksiteId: "ws-restricted-e2e",
    name: "CPHS Faena Restringida E2E (a disolver)",
    constitutedOn: "2026-01-15",
    mandateEndsOn: "2030-01-15",
    status: "active",
    createdByUserId: "user-admin-e2e",
    createdAt: now,
    updatedAt: now,
  })

  // ── Fixture de brecha: faena con 26 trabajadores activos (supera los 25
  // del art. 8 DS 54) y SIN comité vigente, para la alerta de
  // e2e/prevencion-cphs-gestion.spec.ts. Ninguna otra faena sirve: ws-e2e y
  // ws-restricted-e2e ya tienen comité activo arriba.
  await db.insert(schema.worksites).values({
    id: "ws-cphs-gap-e2e",
    name: "Faena Sin CPHS E2E",
    code: "E2E-CPHS-GAP",
    address: "Ruta E2E",
    region: "Testing",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.workers).values(
    Array.from({ length: 26 }, (_, i) => ({
      id: `worker-cphs-gap-e2e-${i + 1}`,
      rut: `7${String(i + 1).padStart(7, "0")}-${i % 2 === 0 ? "K" : "9"}`,
      firstName: `Trabajador${i + 1}`,
      lastName: "CPHS Gap E2E",
      position: "Operario",
      worksiteId: "ws-cphs-gap-e2e",
      isActive: true,
      createdAt: now,
    })),
  )

  // ── MIPER fixture: matriz publicada con un peligro, para
  // e2e/prevencion-miper-risk-map.spec.ts (necesita un peligro que ubicar).
  await db.insert(schema.preventionRiskMethodologies).values({
    id: "riskmethod-e2e", code: "ISP-E2E", name: "Metodología ISP E2E", versionLabel: "v1",
    kind: "primary", authoritySource: "ISP", configuration: {}, isActive: true,
    createdByUserId: "user-admin-e2e", createdAt: now,
  })
  await db.insert(schema.preventionRiskProcesses).values({
    id: "riskproc-e2e", worksiteId: "ws-e2e", code: "PROC-E2E", name: "Proceso E2E",
    isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskTasks).values({
    id: "risktask-e2e", processId: "riskproc-e2e", code: "TASK-E2E", name: "Tarea E2E",
    isRoutine: true, isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskPositions).values({
    id: "riskpos-e2e", taskId: "risktask-e2e", code: "POS-E2E", name: "Puesto E2E",
    isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskMatrices).values({
    id: "riskmatrix-e2e", worksiteId: "ws-e2e", matrixVersion: 1, title: "MIPER E2E",
    status: "published", methodologyId: "riskmethod-e2e", methodologySnapshot: {},
    // Datos de la metodología anterior: la MIPER RE-04 es la del flujo nuevo.
    isLegacy: true,
    revisionReason: "Fixture E2E para el mapa de riesgos espacial, mínimo diez caracteres.",
    participationSummary: "Participación de fixture E2E, mínimo diez caracteres.",
    consultationEvidenceReference: "Evidencia de fixture E2E",
    createdByUserId: "user-admin-e2e",
    reviewedByUserId: "user-admin-e2e", reviewedAt: now,
    approvedByUserId: "user-admin-e2e", approvedAt: now,
    publishedByUserId: "user-admin-e2e", publishedAt: now,
    version: 1, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskEntries).values({
    id: "riskentry-e2e", matrixId: "riskmatrix-e2e", processId: "riskproc-e2e", taskId: "risktask-e2e", positionId: "riskpos-e2e",
    hazardCode: "HAZ-E2E", hazard: "Caída de altura E2E", riskFactor: "Trabajo en altura sin arnés",
    expectedEventOrDamage: "Caída con lesión", exposedPeopleDescription: "Operarios de mantención",
    exposedPeopleCount: 4, genderConsiderations: "Sin diferencias identificadas.",
    sensitiveWorkerConsiderations: "Sin trabajadores sensibles identificados.",
    inherentDimensions: { assessment: "alto" }, inherentLevel: "high",
    residualDimensions: { assessment: "moderado" }, residualLevel: "medium",
    isCritical: false, responsibleSnapshot: "Admin E2E",
    version: 1, createdAt: now, updatedAt: now,
  })

  /* ── MIPER F1: matrices dedicadas a las pruebas de interacción y de control ──
   *
   * `e2e/prevencion-miper-interacciones.spec.ts` y
   * `e2e/prevencion-miper-controles.spec.ts` cubren lo que el recorrido de
   * navegación declaró no verificado (`qa/reports/2026-09-30-miper-f1.md` §3).
   * Necesitan (a) MIPER RE-04 **en borrador** que se puedan editar sin que otra
   * prueba las mueva a medio camino y (b) una MIPER **vigente sellada** con
   * medidas para abrir su ficha en `/prevencion/miper/controles/[id]`.
   *
   * Van en `ws-restricted-e2e` por dos motivos. Primero, `ws-e2e` ya tiene su
   * matriz publicada (el índice único `…_one_published_scope_unique` admite una
   * sola por faena). Segundo, al vivir en otra faena el corte por alcance tiene
   * dónde ejercerse de verdad: un usuario acotado a `ws-e2e` que conoce el id de
   * una de estas matrices recibe el 404 de «fuera de alcance» y no ve un dato.
   *
   * El `id` de cada matriz es parte del contrato de las pruebas —no se crean por
   * UI—, así que los specs las nombran literalmente.
   */
  const miperDraftFixtures: (typeof schema.preventionRiskMatrices.$inferInsert)[] = [
    { id: "riskmatrix-teclado-e2e", period: 2037 },
    { id: "riskmatrix-estructura-e2e", period: 2038 },
    { id: "riskmatrix-concurrencia-e2e", period: 2039 },
  ].map((fixture, index) => ({
    ...fixture,
    worksiteId: "ws-restricted-e2e",
    matrixVersion: index + 1,
    title: `MIPER Faena Restringida E2E ${fixture.period}`,
    status: "draft",
    reviewState: "none",
    isLegacy: false,
    methodologyId: "riskmethod-e2e",
    methodologySnapshot: {},
    revisionReason: "Fixture E2E de las pruebas de interacción de la grilla MIPER.",
    participationSummary: "Participación del comité de fixture E2E para las pruebas.",
    consultationEvidenceReference: "Acta de consulta de fixture E2E",
    createdByUserId: "user-admin-e2e",
    version: 1,
    createdAt: now,
    updatedAt: now,
  }))
  await db.insert(schema.preventionRiskMatrices).values(miperDraftFixtures)

  /* MIPER Fase D (acciones masivas): un borrador propio con una tarea de tres
   * riesgos sembrados, para «Agregar medida a N» y «Cambiar ¿controlado?» de
   * `e2e/prevencion-miper-masivas.spec.ts`. Ningún otro spec lo toca. Período
   * 2040 y `matrixVersion` 6 en `ws-restricted-e2e`: 2035–2039 y 1–5 ya están
   * tomados. Actividad, tarea y puesto van por el diccionario de la faena, como
   * los escribe el editor (`resolveDictionaryId`). */
  await db.insert(schema.preventionRiskMatrices).values({
    id: "riskmatrix-masivas-e2e", worksiteId: "ws-restricted-e2e", matrixVersion: 6, period: 2040,
    title: "MIPER Faena Restringida E2E 2040", status: "draft", reviewState: "none", isLegacy: false,
    methodologyId: "riskmethod-e2e", methodologySnapshot: {},
    revisionReason: "Fixture E2E de las acciones masivas de la MIPER.",
    participationSummary: "Participación del comité de fixture E2E para las pruebas.",
    consultationEvidenceReference: "Acta de consulta de fixture E2E",
    createdByUserId: "user-admin-e2e", version: 1, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskProcesses).values({
    id: "riskproc-masivas-e2e", worksiteId: "ws-restricted-e2e", code: "A-MASIVAS", name: "Bodega de químicos", normalizedName: "bodega de quimicos",
    isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskTasks).values({
    id: "risktask-masivas-e2e", worksiteId: "ws-restricted-e2e", processId: null, code: "T-MASIVAS", name: "Trasvasije de solventes", normalizedName: "trasvasije de solventes",
    isRoutine: true, isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskPositions).values({
    id: "riskpos-masivas-e2e", worksiteId: "ws-restricted-e2e", taskId: null, code: "P-MASIVAS", name: "Bodeguero", normalizedName: "bodeguero",
    isActive: true, createdAt: now, updatedAt: now,
  })
  // Dos Moderados y un Tolerable: `?clasificacion=moderate` deja a la vista justo dos.
  await db.insert(schema.preventionRiskEntries).values(([
    ["Derrame de solvente", "Contacto con la piel", "Dermatitis", 2],
    ["Vapores de solvente", "Inhalación", "Intoxicación", 2],
    ["Tambor en altura", "Caída de objetos", "Contusiones", 1],
  ] as const).map(([hazard, risk, probableDamage, probability], index) => ({
    id: `riskentry-masivas-e2e-${index + 1}`, matrixId: "riskmatrix-masivas-e2e", rowNumber: index + 1, hazardCode: `HAZ-MASIVAS-${index + 1}`,
    processId: "riskproc-masivas-e2e", taskId: "risktask-masivas-e2e", positionId: "riskpos-masivas-e2e",
    hazard, risk, probableDamage, isRoutine: true, exposedFemale: 0, exposedMale: 2, exposedOther: 0,
    probability, consequence: 2, controlledStatus: "no", version: 1, createdAt: now, updatedAt: now,
  })))

  /* MIPER lista para revisión (V1): `e2e/prevencion-miper-revision-lectura.spec.ts`
   * la envía con «Enviar a revisión», así que nace completa según
   * `checkMiperCompleteness`: encabezado con fecha, dotación coherente y
   * representante; cada riesgo con actividad, tarea, puesto, factor, peligro,
   * riesgo, daño, P×C y «¿controlado?»; las medidas con responsable. **Sin
   * Intolerables** y con los Importantes controlados «Sí», para no exigir
   * vínculo con el Programa de Trabajo (RIE-03 lo pide al Importante no controlado). Período
   * 2041 y `matrixVersion` 7 (2035–2040 y 1–6 ya están tomados). Un Importante
   * controlado «Sí» (P×C = 2×4, medida existente con frecuencia) y un Moderado
   * con una medida existente: el recorrido filtra «Importantes e Intolerables». */
  await db.insert(schema.preventionRiskMatrices).values({
    id: "riskmatrix-revision-e2e", worksiteId: "ws-restricted-e2e", matrixVersion: 7, period: 2041,
    title: "MIPER Faena Restringida E2E 2041", status: "draft", reviewState: "none", isLegacy: false,
    methodologyId: "riskmethod-e2e", methodologySnapshot: {},
    revisionReason: "Fixture E2E del recorrido de revisión y sólo lectura.",
    participationSummary: "Participación del comité de fixture E2E para las pruebas.",
    consultationEvidenceReference: "Acta de consulta de fixture E2E",
    iperCode: "IPER-REV-E2E", elaboratedOn: "2041-01-10", companyName: "Empresa Fixture E2E", worksiteName: "Faena Restringida E2E",
    siteRepresentativeName: "Administrador E2E",
    headcountTotal: 3, headcountMale: 2, headcountFemale: 1, headcountOther: 0,
    createdByUserId: "user-admin-e2e", version: 1, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskProcesses).values({
    id: "riskproc-revision-e2e", worksiteId: "ws-restricted-e2e", code: "A-REVISION", name: "Mantención de la planta", normalizedName: "mantencion de la planta",
    isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskTasks).values({
    id: "risktask-revision-e2e", worksiteId: "ws-restricted-e2e", processId: null, code: "T-REVISION", name: "Cambio de rodamientos", normalizedName: "cambio de rodamientos",
    isRoutine: true, isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskPositions).values({
    id: "riskpos-revision-e2e", worksiteId: "ws-restricted-e2e", taskId: null, code: "P-REVISION", name: "Mecánico de mantención", normalizedName: "mecanico de mantencion",
    isActive: true, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskEntries).values(([
    ["Rodamiento caliente", "Quemadura", "Quemadura de segundo grado", 2, 4, "riskfactor-fisico"],
    ["Herramienta de impacto", "Golpe en la mano", "Contusión", 2, 2, "riskfactor-mecanico"],
    // Un segundo Importante: «Siguiente del filtro» necesita dos en el alcance para avanzar y dar la vuelta.
    ["Polea sin protección", "Atrapamiento", "Lesión de la mano", 2, 4, "riskfactor-mecanico"],
  ] as const).map(([hazard, risk, probableDamage, probability, consequence, riskFactorId], index) => ({
    id: `riskentry-revision-e2e-${index + 1}`, matrixId: "riskmatrix-revision-e2e", rowNumber: index + 1, hazardCode: `HAZ-REVISION-${index + 1}`,
    processId: "riskproc-revision-e2e", taskId: "risktask-revision-e2e", positionId: "riskpos-revision-e2e", riskFactorId,
    hazard, risk, probableDamage, isRoutine: true, exposedFemale: 0, exposedMale: 2, exposedOther: 0,
    probability, consequence, controlledStatus: index === 1 ? "partial" : "yes", version: 1, createdAt: now, updatedAt: now,
    // RIE-04: los dos Importantes (filas 1 y 3) traen el riesgo residual que se exige para enviar a revisión.
    ...(index === 1 ? {} : residualColumns(1, 2)),
  })))
  await db.insert(schema.preventionRiskControls).values([
    {
      id: "riskcontrol-revision-e2e-1", riskEntryId: "riskentry-revision-e2e-1", description: "Guantes aislantes y enfriamiento previo del rodamiento.",
      hierarchy: "ppe", isExisting: true, isCritical: false, verificationFrequency: "Mensual",
      responsibleSnapshot: "Supervisor de turno E2E", status: "implemented", effectivenessStatus: "not_assessed", version: 1, createdAt: now, updatedAt: now,
    },
    {
      id: "riskcontrol-revision-e2e-2", riskEntryId: "riskentry-revision-e2e-2", description: "Martillo con protector de mano.",
      hierarchy: "engineering", isExisting: true, isCritical: false, verificationFrequency: "Trimestral",
      responsibleSnapshot: "Supervisor de turno E2E", status: "implemented", effectivenessStatus: "not_assessed", version: 1, createdAt: now, updatedAt: now,
    },
    {
      id: "riskcontrol-revision-e2e-3", riskEntryId: "riskentry-revision-e2e-3", description: "Protección fija sobre la polea de la correa.",
      hierarchy: "engineering", isExisting: true, isCritical: false, verificationFrequency: "Mensual",
      responsibleSnapshot: "Supervisor de turno E2E", status: "implemented", effectivenessStatus: "not_assessed", version: 1, createdAt: now, updatedAt: now,
    },
  ])
  // Un Programa de Trabajo con una actividad que ejecuta las medidas de las filas 1 y 2: es lo que
  // la vista «detalle de una actividad» audita en el recorrido de revisión y sólo lectura.
  await db.insert(schema.preventionRiskPrograms).values({
    id: "riskprogram-revision-e2e", matrixId: "riskmatrix-revision-e2e", worksiteId: "ws-restricted-e2e", period: 2041,
    worksiteName: "Faena Restringida E2E", siteRepresentativeName: "Administrador E2E",
    headcountTotal: 3, headcountMale: 2, headcountFemale: 1, headcountOther: 0, elaboratedOn: "2041-01-10",
    version: 1, createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskProgramActions).values({
    id: "riskaction-revision-e2e", programId: "riskprogram-revision-e2e", actionNumber: 1, processId: "riskproc-revision-e2e",
    description: "Inspeccionar las protecciones de la planta", responsibleSnapshot: "Supervisor de turno E2E",
    scheduleKind: "annual", startsOn: "2041-01-31", status: "active", version: 1,
    createdByUserId: "user-admin-e2e", createdAt: now, updatedAt: now,
  })
  await db.insert(schema.preventionRiskProgramActionControls).values(["riskcontrol-revision-e2e-1", "riskcontrol-revision-e2e-2"].map((controlId, index) => ({
    id: `riskactionctl-revision-e2e-${index + 1}`, actionId: "riskaction-revision-e2e", controlId, linkedByUserId: "user-admin-e2e", linkedAt: now,
  })))

  /* Una MIPER **reemplazada** con su propia medida: es el tercer caso de la
   * regla `canVerify` —la medida se sigue leyendo, pero de una versión que ya no
   * rige—, y el único de los tres que depende del estado de la MIPER y no del
   * control ni del permiso. Va antes de su sucesora porque la vigente la declara
   * en `supersedes_matrix_id`. */
  await db.insert(schema.preventionRiskMatrices).values({
    id: "riskmatrix-reemplazada-e2e",
    worksiteId: "ws-restricted-e2e",
    matrixVersion: 5,
    period: 2035,
    title: "MIPER Faena Restringida E2E 2035",
    status: "superseded",
    reviewState: "none",
    isLegacy: false,
    methodologyId: "riskmethod-e2e",
    methodologySnapshot: {},
    revisionReason: "Fixture E2E de la medida de una MIPER ya reemplazada.",
    participationSummary: "Participación del comité de fixture E2E para las pruebas.",
    consultationEvidenceReference: "Acta de consulta de fixture E2E",
    createdByUserId: "user-prev-faena-e2e",
    reviewedByUserId: "user-admin-e2e",
    reviewedAt: now,
    approvedByUserId: "user-jefa-prev-e2e",
    approvedAt: now,
    publishedByUserId: "user-legal-e2e",
    publishedAt: now,
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.preventionRiskEntries).values({
    id: "riskentry-reemplazada-e2e",
    matrixId: "riskmatrix-reemplazada-e2e",
    rowNumber: 1,
    hazardCode: "HAZ-REEMPL-E2E",
    hazard: "Proyección de partículas E2E",
    risk: "Lesión ocular",
    probableDamage: "Traumatismo ocular",
    isRoutine: true,
    exposedFemale: 0,
    exposedMale: 2,
    exposedOther: 0,
    probability: 2,
    consequence: 2,
    controlledStatus: "yes",
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.preventionRiskControls).values({
    id: "riskcontrol-reemplazado-e2e",
    riskEntryId: "riskentry-reemplazada-e2e",
    description: "Pantalla de protección en el punto de esmerilado.",
    hierarchy: "engineering",
    isExisting: false,
    isCritical: false,
    responsibleSnapshot: "Supervisor de turno E2E",
    dueDate: "2026-03-31",
    status: "implemented",
    effectivenessStatus: "not_assessed",
    version: 1,
    createdAt: now,
    updatedAt: now,
  })

  await db.insert(schema.preventionRiskMatrices).values({
    id: "riskmatrix-controles-e2e",
    worksiteId: "ws-restricted-e2e",
    matrixVersion: 4,
    period: 2036,
    title: "MIPER Faena Restringida E2E 2036",
    status: "published",
    reviewState: "none",
    isLegacy: false,
    methodologyId: "riskmethod-e2e",
    methodologySnapshot: {},
    revisionReason: "Fixture E2E de la ficha de verificación de un control.",
    participationSummary: "Participación del comité de fixture E2E para las pruebas.",
    consultationEvidenceReference: "Acta de consulta de fixture E2E",
    publishedHashSha256: "3f1c0d5a7b9e24c68d0f1a3b5c7d9e0f1a2b3c4d5e6f708192a3b4c5d6e7f801",
    supersedesMatrixId: "riskmatrix-reemplazada-e2e",
    /* `created_by_user_id` NO es el admin a propósito: la verificación de una
     * medida exige una persona distinta de quien creó la versión MIPER
     * (MIPER-08), y la prueba de la ficha necesita un actor sin conflicto para
     * ver el formulario normal en vez del de excepción. */
    createdByUserId: "user-prev-faena-e2e",
    reviewedByUserId: "user-admin-e2e",
    reviewedAt: now,
    approvedByUserId: "user-jefa-prev-e2e",
    approvedAt: now,
    publishedByUserId: "user-legal-e2e",
    publishedAt: now,
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.preventionRiskEntries).values({
    id: "riskentry-controles-e2e",
    matrixId: "riskmatrix-controles-e2e",
    rowNumber: 1,
    hazardCode: "HAZ-CTRL-E2E",
    hazard: "Atrapamiento en correa transportadora E2E",
    risk: "Atrapamiento de la mano",
    probableDamage: "Amputación de dedo",
    isRoutine: true,
    exposedFemale: 0,
    exposedMale: 3,
    exposedOther: 0,
    /* P×C = 2×4 → MR 8 «Importante», que es el nivel efectivo que la ficha
     * muestra como «Alto». Deliberadamente **no** es crítico: un riesgo crítico
     * sin verificar se cuela en los bloqueos de «riesgos críticos sin control»
     * que otros specs leen de la portada. */
    probability: 2,
    consequence: 4,
    controlledStatus: "yes",
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(schema.preventionRiskControls).values([
    {
      id: "riskcontrol-activo-e2e",
      riskEntryId: "riskentry-controles-e2e",
      description: "Guardas fijas en los puntos de atrapamiento de la correa.",
      hierarchy: "engineering",
      isExisting: true,
      isCritical: false,
      performanceStandard: "Guardas instaladas según DS 44, verificadas en el checklist mensual.",
      verificationFrequency: "Mensual",
      responsibleSnapshot: "Supervisor de turno E2E",
      dueDate: "2026-12-31",
      status: "implemented",
      effectivenessStatus: "not_assessed",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      // Retirada: la ficha NO debe ofrecer verificarla (`canVerify` la excluye).
      id: "riskcontrol-retirado-e2e",
      riskEntryId: "riskentry-controles-e2e",
      description: "Señalización de advertencia en el pasillo de la correa.",
      hierarchy: "administrative",
      isExisting: false,
      isCritical: false,
      responsibleSnapshot: "Supervisor de turno E2E",
      dueDate: "2026-06-30",
      status: "retired",
      effectivenessStatus: "not_assessed",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ])

  /* Bitácora larga (V1): 60 eventos sobre la MIPER reemplazada, para que el
   * Historial pinte 50, ofrezca «Cargar más» y termine con 60. La tabla es
   * append-only: sólo `INSERT`. `createdAt` va escalonado de a un minuto, el más
   * nuevo primero en pantalla, así el orden y el cursor son deterministas. */
  const bitacoraBase = Date.parse("2035-03-01T12:00:00.000Z")
  await db.insert(schema.auditLog).values(Array.from({ length: 60 }, (_, index) => ({
    id: `audit-miper-bitacora-e2e-${String(index + 1).padStart(2, "0")}`,
    userId: "user-admin-e2e",
    userEmail: "admin@e2e.chome.cl",
    action: "update" as const,
    entityType: "risk_legal:risk:miper",
    entityId: "riskmatrix-reemplazada-e2e",
    worksiteId: "ws-restricted-e2e",
    newState: JSON.stringify({ changeType: "entry_updated", object: "entry" }),
    createdAt: new Date(bitacoraBase + index * 60_000).toISOString(),
  })))

  // Mantención de equipos: roles del módulo, carga inicial y usuarios de prueba.
  await seedMantencionE2E(db, { hashedPassword: password, now })
  // Catálogo de repuestos: dos repuestos y una compra previa para un equipo de Biodiversa.
  await seedRepuestosCatalogoE2E(db, { now })

  // ── Conductores (licencias) ──
  // Cuatro trabajadores de «Faena E2E» con un cargo que conduce y exige A4 o A5 (para
  // e2e/flota-conductores.spec.ts): una licencia vencida, una por vencer, una vigente y
  // una persona sin licencia. Las fechas son relativas a hoy (en Chile): la planilla
  // se arma en cada corrida, así que «vencida» y «por vencer» siguen siéndolo. El admin
  // E2E recibe `flota:manage_licenses` con el resto de `SYSTEM_PERMISSIONS`.
  {
    const hoyConductores = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
    const enDiasConductores = (days: number) =>
      new Date(Date.parse(`${hoyConductores}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

    await db.insert(schema.workerPositions).values({
      id: "worker-position-conductor-e2e",
      code: "CONDUCTOR-E2E",
      name: "Conductor de camión E2E",
      normalizedKey: "conductor de camion e2e",
      isActive: true,
      needsReview: false,
      isSystem: false,
      requiredLicenseClasses: ["A4", "A5"],
    })
    await db.insert(schema.workerPositionCapabilities).values({
      positionId: "worker-position-conductor-e2e",
      capabilityId: "worker-capability-drives-vehicle",
    })
    await db.insert(schema.workers).values([
      { id: "worker-lic-vencida-e2e", rut: "70100001-1", firstName: "QA Conductor", lastName: "Vencida", position: "Conductor de camión E2E", positionId: "worker-position-conductor-e2e", worksiteId: "ws-e2e", isActive: true, createdAt: now },
      { id: "worker-lic-porvencer-e2e", rut: "70100002-2", firstName: "QA Conductor", lastName: "PorVencer", position: "Conductor de camión E2E", positionId: "worker-position-conductor-e2e", worksiteId: "ws-e2e", isActive: true, createdAt: now },
      { id: "worker-lic-vigente-e2e", rut: "70100003-3", firstName: "QA Conductor", lastName: "Vigente", position: "Conductor de camión E2E", positionId: "worker-position-conductor-e2e", worksiteId: "ws-e2e", isActive: true, createdAt: now },
      { id: "worker-lic-sin-e2e", rut: "70100004-4", firstName: "QA Conductor", lastName: "SinLicencia", position: "Conductor de camión E2E", positionId: "worker-position-conductor-e2e", worksiteId: "ws-e2e", isActive: true, createdAt: now },
    ])
    await db.insert(schema.workerDriverLicenses).values([
      { workerId: "worker-lic-vencida-e2e", classes: ["A4", "A5"], expiresAt: enDiasConductores(-20), notes: "Prórroga por 6 meses" },
      { workerId: "worker-lic-porvencer-e2e", classes: ["A5"], expiresAt: enDiasConductores(10), notes: null },
      { workerId: "worker-lic-vigente-e2e", classes: ["A4", "B"], expiresAt: enDiasConductores(400), notes: null },
    ])
  }

  // ── Turnos y ralentí (e2e/flota-turnos.spec.ts) ──
  // La migración 0396 deja `/flota/turnos` apagado; aquí se enciende. Un administrador de
  // contrato de «Faena E2E» registra un turno Mañana 06–14 de ayer en `QA-TUR-01`, cuyos
  // tramos de VisionLink ya están por hora: 1 h de ralentí y 3 h de trabajo = 25,0 % (meta 30 %).
  // `QA-TUR-02` está en otra faena y no debe aparecer en su selector.
  {
    const ayerTurnos = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
    await db.insert(schema.systemSettings).values({ key: "submodule.enabled:flota:/flota/turnos", value: "true", updatedAt: now })
      .onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: "true", updatedAt: now } })
    // El rol de sistema `admin_contrato` ya lo sembró `seedMantencionE2E` con sus permisos por defecto
    // (`SYSTEM_ROLE_PERMISSIONS`), que incluyen `flota:view_shifts` y `flota:manage_shifts`: se reutiliza.
    const [contratoRole] = await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.name, "admin_contrato"))
    if (!contratoRole) throw new Error("Falta el rol admin_contrato: seedMantencionE2E debe correr antes del bloque de turnos.")
    await db.insert(schema.users).values({
      id: "user-contrato-e2e", name: "Contrato E2E", email: "contrato@e2e.chome.cl",
      hashedPassword: password, avatarColor: "140", isActive: true, createdAt: now, updatedAt: now,
    })
    await db.insert(schema.userRoles).values({ userId: "user-contrato-e2e", roleId: contratoRole.id })
    await db.insert(schema.worksiteUsers).values({ userId: "user-contrato-e2e", worksiteId: "ws-e2e", isPrimary: true })

    const turnosVehicle = (id: string, plate: string, code: string, worksiteId: string, serialNumber: string | null) => ({
      id, plate, code, type: "motoniveladora", equipmentTypeId: "fet-camioneta", meterType: "hour_meter",
      performanceUnit: "liters_per_hour", brand: "Caterpillar", model: "140K", year: 2019, serialNumber,
      worksiteId, responsibleUserId: "user-admin-e2e", operationalStatus: "operativo", isActive: true, createdAt: now, updatedAt: now,
    })
    await db.insert(schema.fuelVehicles).values([
      turnosVehicle("fuel-veh-turnos-e2e", "E2E-TUR-1", "QA-TUR-01", "ws-e2e", "QATUR0001"),
      turnosVehicle("fuel-veh-turnos-otra-e2e", "E2E-TUR-2", "QA-TUR-02", "ws-restricted-e2e", "QATUR0002"),
    ])
    await db.insert(schema.workers).values({
      id: "worker-operador-turnos-e2e", rut: "70200001-1", firstName: "QA Operador", lastName: "Turnos",
      position: "Operador de maquinaria", worksiteId: "ws-e2e", isActive: true, createdAt: now,
    })
    // 06:00–14:00 de ayer: 450 s de ralentí y 1350 s de trabajo por hora = 1 h y 3 h en el turno.
    await db.insert(schema.fuelTelemetryHourly).values(Array.from({ length: 8 }, (_, index) => ({
      vehicleId: "fuel-veh-turnos-e2e", day: ayerTurnos, hour: 6 + index, source: "visionlink-api",
      idleSeconds: 450, workingSeconds: 1350, runningSeconds: 0,
    })))
    await db.insert(schema.fuelTelemetryFetches).values({
      vehicleId: "fuel-veh-turnos-e2e", day: ayerTurnos, segmentsFetchedAt: now, dailyFetchedAt: now,
    })
  }

  await client.end()
}

/**
 * Deja en el caché local el XML y el PDF del DTE candidato, y apunta la fila a
 * ellos.
 *
 * Sin esto, "Confirmar y usar DTE" sale a FacturaEnLínea a buscar ambos
 * archivos y el flujo completo era inejecutable en E2E: la prueba llegaba hasta
 * ver el botón y se detenía, así que el camino de servidor —validación bajo
 * lock, resoluciones de línea, vínculo del DTE— no lo ejercitaba nada.
 * `getPurchaseDteXmlDetail` y `getDteDocumentPdf` prefieren el caché, así que
 * basta con poblarlo: no se simula ningún módulo.
 *
 * La identidad del XML tiene que calzar con la fila (tipo, folio, RUT y monto)
 * o `assertSameIdentity` lo rechaza, que es justo lo que debe hacer.
 */
const PDTP_E2E_EVIDENCE_NAME = "e2e-acta-pdtp.pdf"
const PDTP_E2E_EVIDENCE_URL = `storage/pdtp-evidence/${PDTP_E2E_EVIDENCE_NAME}`

/**
 * Evidencia física de las ejecuciones PDTP sembradas. Desde PREV-B02 aprobar
 * vuelve a comprobar que el archivo exista en disco: una ejecución sembrada
 * sin archivo ya no se puede aprobar, que es justo lo que debe pasar.
 */
async function writePdtpEvidenceFixture() {
  const { resolvePdtpEvidenceDir } = await import("../lib/storage/config")
  const { jsPDF } = await import("jspdf")
  const pdf = new jsPDF()
  pdf.text("Acta de charla de seguridad — E2E", 14, 20)
  const dir = resolvePdtpEvidenceDir()
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, PDTP_E2E_EVIDENCE_NAME), Buffer.from(pdf.output("arraybuffer")))
}

async function cacheCandidateDteFiles() {
  const { createDtePath, resolveDteDir } = await import("../lib/storage/config")
  const { jsPDF } = await import("jspdf")

  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><EnvDTE><SetDTE><DTE><Documento>'
    + '<Encabezado><IdDoc><TipoDTE>33</TipoDTE><Folio>900004</Folio><FchEmis>2026-07-18</FchEmis></IdDoc>'
    + '<Emisor><RUTEmisor>76.000.000-0</RUTEmisor><RznSoc>Proveedor E2E</RznSoc></Emisor>'
    + '<Totales><MntNeto>5000</MntNeto><IVA>950</IVA><MntTotal>5950</MntTotal></Totales></Encabezado>'
    + '<Detalle><NroLinDet>1</NroLinDet><CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>PROD-E2E</VlrCodigo></CdgItem>'
    + '<NmbItem>Insumo recibido sin factura E2E</NmbItem><QtyItem>5</QtyItem><UnmdItem>unidad</UnmdItem>'
    + '<PrcItem>1000</PrcItem><MontoItem>5000</MontoItem></Detalle>'
    + '</Documento></DTE></SetDTE></EnvDTE>'

  // El validador no se conforma con la firma "%PDF": abre el catálogo y exige
  // al menos una página. jsPDF ya es dependencia de la app y produce uno real.
  const pdf = new jsPDF()
  pdf.text("DTE 33 N° 900004 — Proveedor E2E", 14, 20)

  const dir = resolveDteDir()
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, "e2e-candidato-oc.xml"), xml, "latin1")
  await fs.writeFile(path.join(dir, "e2e-candidato-oc.pdf"), Buffer.from(pdf.output("arraybuffer")))

  return {
    xmlPath: createDtePath("e2e-candidato-oc.xml"),
    pdfPath: createDtePath("e2e-candidato-oc.pdf"),
  }
}

async function ensureDatabaseExists(databaseUrl: string) {
  const databaseName = getDatabaseNameFromUrl(databaseUrl)
  const maintenanceClient = postgres(getMaintenanceDatabaseUrl(databaseUrl), { max: 1 })
  try {
    const rows = await maintenanceClient<{ exists: number }[]>`
      SELECT 1 AS exists FROM pg_database WHERE datname = ${databaseName} LIMIT 1
    `
    if (rows.length === 0) {
      await maintenanceClient.unsafe(`CREATE DATABASE ${quotePostgresIdentifier(databaseName)}`)
    }
  } finally {
    await maintenanceClient.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
