import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"
import { operators } from "./catalog"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
vi.mock("@/db", () => ({
  get db() {
    return testDb
  },
}))
vi.mock("server-only", () => ({}))
const { syncTolls } = await import("./sync")
const { report, summary } = await import("./report")
const { receiveBatch } = await import("./import")
const f = { from: "2026-12-01", to: "2026-12-31", faena: "", estado: "", cuenta: "", patente: "" }
const account = "valles_biobio_chome"
const batch = {
  version: 2,
  fuente: "peajes-scrapper",
  estado: "preliminar",
  revision: "20261221-abcd",
  revisionAnterior: null,
  motivos: ["parcial"],
  periodoDesde: f.from,
  periodoHasta: f.to,
  cuentasEsperadas: Object.keys(operators),
  totalMonto: 3800,
  totalFilas: 1,
  totalTransacciones: 1,
  cuentas: [{ cuentaId: account, origen: "automatico", cobertura: "incompleta", filas: 1, monto: 3800 }],
  transitos: [
    {
      clave: "a",
      patente: "AA0001",
      cuentaId: account,
      puntoCobro: "PLAZA DE PEAJE HUINANCO",
      sentido: "ORIENTE",
      fechaHora: "2026-12-20T12:00:06",
      monto: 3800,
    },
  ],
}
beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedControlFixtures(testDb)
  await testDb.insert(schema.tollProfiles).values({
    id: "p",
    vehicleId: IDS.vA,
    category: "Liviano",
    payment: "TAG",
    since: "2026-01-01",
    author: IDS.user,
  })
  await testDb.insert(schema.fleetGpsPositionHistory).values(
    [0, 1].map((i) => ({
      id: "p" + i,
      provider: "onway",
      vehicleId: IDS.vA,
      worksiteId: IDS.wsA,
      externalDeviceId: "test",
      externalPointKey: String(i),
      occurredAt: "2026-12-20T15:00:" + i + "0Z",
      latitude: -36.960304,
      longitude: -72.728914 + i * 0.001,
      speedKph: 35,
    })),
  )
}, 90000)
it("replays positions and batches once, reconciles only within the historical scope", async () => {
  const now = new Date("2026-12-20T15:15:00Z")
  await syncTolls(now)
  await syncTolls(now)
  const raw = JSON.stringify(batch)
  expect(await receiveBatch(raw, IDS.user)).toEqual({ duplicate: false })
  expect(await receiveBatch(raw, IDS.user)).toEqual({ duplicate: true })
  await expect(receiveBatch(JSON.stringify({ ...batch, totalMonto: 0 }), IDS.user)).rejects.toThrow()
  const { lines } = await report([IDS.wsA], f)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ status: "Diferencia", estimate: 3900, charge: 3800, site: "Faena A" })
  expect(summary(lines, "site")[0]?.difference).toBe(-100)
  expect((await report([IDS.wsB], { ...f, faena: IDS.wsA })).lines).toHaveLength(0)
  await testDb
    .insert(schema.fuelVehiclePersonalUsePeriods)
    .values({ id: "private", vehicleId: IDS.vA, startedOn: f.from, endedOn: f.to, createdByUserId: IDS.user })
  expect((await report("all", f)).lines).toHaveLength(0)
}, 30000)

it("distingue revisiones, cobertura e integridad del envío HTTPS", async () => {
  const { createHash } = await import("node:crypto")
  const closed = {
    ...batch,
    periodoDesde: "2025-11-01",
    periodoHasta: "2025-11-30",
    revision: "20251215-abc123",
    estado: "definitivo",
    motivos: [],
    cuentas: Object.keys(operators).map((cuentaId) => ({
      cuentaId,
      origen: "automatico",
      consultadaEl: "2025-12-01",
      cobertura: "sin_movimientos_confirmado",
      filas: 0,
      monto: 0,
    })),
    transitos: [],
    totalFilas: 0,
    totalTransacciones: 0,
    totalMonto: 0,
  }
  const raw = JSON.stringify(closed)
  const headers = new Headers({
    "idempotency-key": closed.revision,
    "x-content-sha256": createHash("sha256").update(raw).digest("hex"),
  })
  await expect(receiveBatch(raw, IDS.user, new Headers())).rejects.toThrow()
  await expect(receiveBatch(raw, IDS.user)).rejects.toThrow()
  await expect(
    receiveBatch(JSON.stringify({ ...closed, cuentas: closed.cuentas.slice(1) }), IDS.user, headers),
  ).rejects.toThrow()
  expect(await receiveBatch(raw, "peajes-scrapper", headers)).toEqual({ duplicate: false })
  expect(await receiveBatch(raw, "peajes-scrapper", headers)).toEqual({ duplicate: true })
  const send = (previous: string, day: string) => {
    const revision = "20251218-oficial"
    const body = JSON.stringify({
      ...closed,
      revision,
      revisionAnterior: previous,
      cuentas: closed.cuentas.map((a) => ({ ...a, consultadaEl: day })),
    })
    return receiveBatch(
      body,
      "peajes-scrapper",
      new Headers({
        "idempotency-key": revision,
        "x-content-sha256": createHash("sha256").update(body).digest("hex"),
      }),
    )
  }
  await expect(send(closed.revision, "2025-11-30")).rejects.toThrow("Cobertura")
  await expect(send("20251216-preliminar", "2025-12-01")).rejects.toThrow("posterior")
  expect(await send(closed.revision, "2025-12-01")).toEqual({ duplicate: false })
  await expect(
    receiveBatch(JSON.stringify({ ...closed, revision: "20251219-xyz", estado: "preliminar" }), IDS.user),
  ).rejects.toThrow()
})

it("Puentes Negros admite siete minutos y evita reutilizar un cobro ambiguo", async () => {
  const { reconcile } = await import("./report")
  const { initialCatalog } = await import("./catalog")
  const gate = initialCatalog.points.find((p) => p.id === "INT_281")!
  expect(gate.forward).toBe("Poniente")
  expect(gate.reverse).toBe("Oriente")
  const e = {
    vehicleId: "test",
    plate: "AA0001",
    account,
    operator: "Valles",
    day: "2026-11-26",
    time: "12:00:00",
    point: gate.name,
    site: "A",
    category: "Liviano",
    confidence: "Alta",
    provider: "onway",
    rule: "Fija",
    source: "",
    revision: "",
    official: false,
    direction: gate.forward,
    aliases: ["puentes negros"],
    status: "Solo GPS",
    estimate: 550,
    charge: null,
    toleranceSeconds: gate.toleranceSeconds,
  }
  const b = {
    ...e,
    provider: "",
    time: "11:54:00",
    status: "Solo concesionaria",
    charge: 550,
    estimate: null,
  }
  expect(reconcile([e], [b])[0]?.status).toBe("Coincide")
  expect(reconcile([e], [{ ...b, direction: "Oriente" }])).toHaveLength(2)
  expect(reconcile([e], [{ ...b, time: "11:52:59" }])).toHaveLength(2)
  expect(reconcile([e, e], [b]).map((l) => l.status)).toEqual(["Pendiente", "Pendiente", "Pendiente"])
})

it("mantiene la mejor cobertura por cuenta y distingue medianoche de hora desconocida", async () => {
  const month = { ...f, from: "2026-09-01", to: "2026-09-30" }
  const original = {
    ...batch,
    periodoDesde: month.from,
    periodoHasta: month.to,
    revision: "20261221-prueba1",
    cuentas: [{ ...batch.cuentas[0], cobertura: "completa" }],
    transitos: [{ ...batch.transitos[0], fechaHora: "2026-09-20T00:00:00", horaInformada: true }],
  }
  await receiveBatch(JSON.stringify(original), IDS.user)
  for (const n of [1, 0]) {
    const partial = {
      ...original,
      revision: "20261221-parcial" + n,
      revisionAnterior: original.revision,
      cuentas: [{ ...batch.cuentas[0], origen: "manual", filas: n, monto: n * 100 }],
      totalMonto: n * 100,
      totalFilas: n,
      totalTransacciones: n,
      transitos: n ? [{ ...original.transitos[0], monto: 100 }] : [],
    }
    await receiveBatch(JSON.stringify(partial), IDS.user)
    const result = await report("all", month)
    expect(result.lines).toMatchObject([
      { charge: 3800, chargeTime: "00:00:00", revision: original.revision },
    ])
    const { tollAssignments } = await import("./report")
    expect(tollAssignments(result.lines)).toEqual([
      ["AA-0001", "2026-09-20", "2026-09-20", "Faena A", expect.stringContaining(original.revision)],
    ])
  }
  const unknown = {
    ...original,
    revision: "20261221-sinhora",
    transitos: [{ ...original.transitos[0], horaInformada: false }],
  }
  await receiveBatch(JSON.stringify(unknown), IDS.user)
  expect((await report("all", month)).lines).toMatchObject([{ chargeTime: "", status: "Pendiente" }])
  const empty = {
    ...original,
    revision: "20261221-cero",
    totalMonto: 0,
    totalFilas: 0,
    totalTransacciones: 0,
    transitos: [],
    cuentas: [{ ...original.cuentas[0], filas: 0, monto: 0 }],
  }
  await expect(receiveBatch(JSON.stringify(empty), IDS.user)).rejects.toThrow("Cobertura")
  empty.cuentas[0]!.cobertura = "sin_movimientos_confirmado"
  await receiveBatch(JSON.stringify(empty), IDS.user)
  expect((await report("all", month)).lines).toHaveLength(0)
})
