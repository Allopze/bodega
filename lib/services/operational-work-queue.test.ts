import { describe, expect, it } from "vitest"
import type { OperationalWorkItem, OperationalWorkItemBase } from "./operational-work-queue"
import { sql } from "drizzle-orm"
import { buildOperationalWorkItem, mandateExpiryHorizon, paginateOperationalWorkItems, probeOperationalSourceBranches } from "./operational-work-queue"

function item(id: string, priority: OperationalWorkItem["priority"], createdAt: string): OperationalWorkItem {
  return {
    id,
    sourceType: "purchase_request",
    sourceId: id,
    actionKey: "follow_up",
    module: "solicitudes",
    title: id,
    subtitle: "Faena Norte",
    worksiteId: "ws-norte",
    worksiteName: "Faena Norte",
    status: "submitted",
    statusLabel: "Enviada",
    priority,
    blocked: false,
    createdAt,
    sourceDueAt: null,
    assignee: null,
    href: `/solicitudes/${id}`,
    ctaLabel: "Revisar solicitud",
  }
}

function baseItem(id: string, priority: OperationalWorkItem["priority"], createdAt: string): OperationalWorkItemBase {
  const { id: _id, assignee: _assignee, ...base } = item(id, priority, createdAt)
  return base
}

describe("paginateOperationalWorkItems", () => {
  it("continues after the cursor even if the previous row was resolved", () => {
    const critical = item("critical", "critical", "2026-07-01T10:00:00.000Z")
    const high = item("high", "high", "2026-07-02T10:00:00.000Z")
    const normal = item("normal", "normal", "2026-07-03T10:00:00.000Z")
    const firstPage = paginateOperationalWorkItems([critical, high, normal], { sort: "priority", limit: 1 })

    const secondPage = paginateOperationalWorkItems([high, normal], {
      sort: "priority",
      limit: 1,
      cursor: firstPage.nextCursor ?? undefined,
    })

    expect(secondPage.items.map((entry) => entry.id)).toEqual(["high"])
  })

  it("does not reuse a cursor produced for another order", () => {
    const older = item("older", "normal", "2026-07-01T10:00:00.000Z")
    const newer = item("newer", "normal", "2026-07-03T10:00:00.000Z")
    const priorityPage = paginateOperationalWorkItems([older, newer], { sort: "priority", limit: 1 })

    const newestPage = paginateOperationalWorkItems([older, newer], {
      sort: "newest",
      limit: 1,
      cursor: priorityPage.nextCursor ?? undefined,
    })

    expect(newestPage.items.map((entry) => entry.id)).toEqual(["newer"])
  })
})

describe("orden por vencimiento: entre las filas sin fecha manda la prioridad (F15)", () => {
  const due = (entry: OperationalWorkItem, sourceDueAt: string | null): OperationalWorkItem => ({ ...entry, sourceDueAt })

  it("una crítica sin fecha va antes que una normal sin fecha, aunque la normal sea más antigua", () => {
    const normal = item("normal", "normal", "2026-07-01T10:00:00.000Z")
    const critical = item("critical", "critical", "2026-07-03T10:00:00.000Z")
    expect(paginateOperationalWorkItems([normal, critical], { sort: "due", limit: 10 }).items.map((entry) => entry.id)).toEqual(["critical", "normal"])
    expect(paginateOperationalWorkItems([critical, normal], { sort: "due", limit: 10 }).items.map((entry) => entry.id)).toEqual(["critical", "normal"])
  })

  it("la fecha sigue mandando: una normal que vence antes va primero, y la prioridad sólo desempata", () => {
    const overdueNormal = due(item("atrasada", "normal", "2026-07-03T10:00:00.000Z"), "2026-01-15")
    const sameDayHigh = due(item("alta-mismo-dia", "high", "2026-07-04T10:00:00.000Z"), "2026-01-15")
    const noDateCritical = item("critica-sin-fecha", "critical", "2026-07-01T10:00:00.000Z")
    const noDateNormal = item("normal-sin-fecha", "normal", "2026-07-01T10:00:00.000Z")
    expect(paginateOperationalWorkItems([noDateNormal, noDateCritical, sameDayHigh, overdueNormal], { sort: "due", limit: 10 }).items.map((entry) => entry.id))
      .toEqual(["alta-mismo-dia", "atrasada", "critica-sin-fecha", "normal-sin-fecha"])
  })

  it("el cursor del orden por vencimiento no repite ni pierde filas entre las que no tienen fecha", () => {
    const rows = [
      item("n1", "normal", "2026-07-01T10:00:00.000Z"),
      item("c1", "critical", "2026-07-05T10:00:00.000Z"),
      item("h1", "high", "2026-07-03T10:00:00.000Z"),
      item("n2", "normal", "2026-07-02T10:00:00.000Z"),
    ]
    const seen: string[] = []
    let cursor: string | undefined
    for (let guard = 0; guard < 6; guard += 1) {
      const page = paginateOperationalWorkItems(rows, { sort: "due", limit: 1, cursor })
      seen.push(...page.items.map((entry) => entry.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen).toEqual(["c1", "h1", "n1", "n2"])
  })
})

describe("buildOperationalWorkItem", () => {
  it("preserves the date supplied by the source stage", () => {
    const result = buildOperationalWorkItem({
      ...baseItem("approval", "high", "2026-07-01T10:00:00.000Z"),
      sourceDueAt: "2026-07-10",
    })

    expect(result).toMatchObject({
      id: "purchase_request:approval:follow_up",
      sourceDueAt: "2026-07-10",
      assignee: null,
    })
  })
})

describe("probeOperationalSourceBranches", () => {
  it("keeps healthy modules and reports only the failed source", async () => {
    const branches = [
      { module: "compras" as const, query: sql`SELECT 1` },
      { module: "recepciones" as const, query: sql`SELECT 2` },
      { module: "pdtp" as const, query: sql`SELECT 3` },
    ]
    let calls = 0
    const recovery = await probeOperationalSourceBranches(branches, async () => {
      calls += 1
      if (calls === 2) throw new Error("fuente no disponible")
    })

    expect(calls).toBe(3)
    expect(recovery.healthy.map((branch) => branch.module)).toEqual(["compras", "pdtp"])
    expect(recovery.sourceErrors).toEqual([{
      module: "recepciones",
      message: "No fue posible cargar las tareas de recepciones. El resto de la cola permanece disponible.",
    }])
  })
})

describe("mandateExpiryHorizon (PAN-14)", () => {
  it("cuenta 60 días desde el día chileno, no desde el día UTC de la sesión", () => {
    // 28-nov 23:30 en Chile (UTC-3) ya es 29-nov 02:30 UTC: el umbral sigue anclado al 28.
    expect(mandateExpiryHorizon(new Date("2026-11-28T23:30:00-03:00"))).toBe("2027-01-27")
    expect(mandateExpiryHorizon(new Date("2026-11-28T12:00:00-03:00"))).toBe("2027-01-27")
  })
})
