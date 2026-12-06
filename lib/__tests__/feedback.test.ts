import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

import {
  countReports,
  createReport,
  getReportEvents,
  getReport,
  getReportAttachments,
  listReports,
  updateReportStatus,
} from "@/lib/services/feedback"

describe("feedback service", () => {
  beforeEach(async () => {
    await inMemoryDb.delete(schema.attachments)
    await inMemoryDb.delete(schema.feedbackReports)
    await inMemoryDb.delete(schema.users)
    // Setup test users
    await inMemoryDb.insert(schema.users).values([
      { id: "user-1", email: "user1@test.cl", name: "User One", hashedPassword: "dummy_hash", isActive: true },
      { id: "user-2", email: "user2@test.cl", name: "User Two", hashedPassword: "dummy_hash", isActive: true },
    ])
  })
  afterAll(async () => {
    const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
    delete testGlobal.__db
    await pg.close()
  })
  it("creates a report successfully", async () => {
    const input = {
      tipo: "bug" as const,
      titulo: "Error al exportar",
      descripcion: "El botón de exportar no responde",
      pagina: "/reportes",
    }
    const report = await createReport(input, "user-1")

    expect(report.id).toBeDefined()
    expect(report.tipo).toBe("bug")
    expect(report.titulo).toBe("Error al exportar")
    expect(report.estado).toBe("abierto")
    expect(report.createdBy).toBe("user-1")
    expect(report.pagina).toBe("/reportes")
  })
  it("stores priority and SLA due date for urgent support reports", async () => {
    const report = await createReport({
      tipo: "bug",
      titulo: "Error bloqueante",
      descripcion: "No puedo registrar una recepción",
      priority: "alta",
    }, "user-1")

    expect(report.priority).toBe("alta")
    expect(report.dueAt).not.toBeNull()
  })
  it("rolls back the report when attachment persistence fails", async () => {
    await pg.exec(`
      CREATE OR REPLACE FUNCTION test_fail_feedback_attachment() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'injected attachment write failure';
      END;
      $$;
      CREATE TRIGGER test_fail_feedback_attachment_trigger
      BEFORE INSERT ON attachments
      FOR EACH ROW
      WHEN (NEW.file_name = 'fail-attachment')
      EXECUTE FUNCTION test_fail_feedback_attachment();
    `)

    let failure: unknown
    try {
      await createReport({
        tipo: "bug",
        titulo: "Fallo de adjunto",
        descripcion: "La escritura del adjunto falla",
      }, "user-1", {
        fileName: "fail-attachment",
        filePath: "storage/feedback/fail-attachment",
        fileSize: 128,
        mimeType: "image/png",
      })
    } catch (error) {
      failure = error
    } finally {
      await pg.exec(`
        DROP TRIGGER test_fail_feedback_attachment_trigger ON attachments;
        DROP FUNCTION test_fail_feedback_attachment();
      `)
    }
    expect(failure).toBeInstanceOf(Error)

    const reports = await inMemoryDb.select().from(schema.feedbackReports)
    const attachments = await inMemoryDb.select().from(schema.attachments)
    expect(reports).toHaveLength(0)
    expect(attachments).toHaveLength(0)
    })

  it("throws validation error for invalid report input", async () => {
    const input = {
      tipo: "invalid-type" as unknown as "bug" | "sugerencia" | "consulta",
      titulo: "",
      descripcion: "",
    }
    await expect(createReport(input, "user-1")).rejects.toThrow()
  })
  it("retrieves a report with author details", async () => {
    const input = {
      tipo: "consulta" as const,
      titulo: "Duda sobre stock",
      descripcion: "Cómo se calcula?",
    }
    const created = await createReport(input, "user-1")
    const retrieved = await getReport(created.id)

    expect(retrieved).not.toBeNull()
    expect(retrieved!.id).toBe(created.id)
    expect(retrieved!.authorName).toBe("User One")
    expect(retrieved!.authorEmail).toBe("user1@test.cl")

    const nonexistent = await getReport("non-existent-id")
    expect(nonexistent).toBeNull()
  })
  it("no devuelve la nota interna salvo que el llamador declare el permiso (SOP-002)", async () => {
    /*
     * Antes, `getReport` incluía `notaInterna` en su proyección sin mirar
     * permisos. No había fuga porque la ficha la pintaba dentro de
     * `canManage && …`, pero el filtro vivía en la vista y no en el servicio:
     * cualquier consumidor futuro —una exportación, una API, un componente de
     * cliente— la habría recibido por omisión. El módulo de tickets TI ya lo
     * resolvía en el servicio (`getTicketComments(id, includeInternal)`).
     */
    const created = await createReport({
      tipo: "bug",
      titulo: "Con nota interna",
      descripcion: "El detalle público del problema",
    }, "user-1")
    await updateReportStatus(created.id, {
      estado: "en_progreso",
      notaInterna: "Lo provocó una credencial vencida del proveedor",
    }, "user-2")

    const paraCualquiera = await getReport(created.id)
    expect(paraCualquiera!.notaInterna).toBeNull()
    // El resto del reporte sí viaja: lo que se filtra es la nota, no la ficha.
    expect(paraCualquiera!.titulo).toBe("Con nota interna")

    const paraGestor = await getReport(created.id, true)
    expect(paraGestor!.notaInterna).toMatch(/credencial vencida/)
  })
  it("lists the attachments associated with a report", async () => {
    const created = await createReport({
      tipo: "bug",
      titulo: "Con evidencia",
      descripcion: "Incluye una captura de pantalla",
    }, "user-1", {
      fileName: "captura.png",
      filePath: "storage/feedback/captura.png",
      fileSize: 128,
      mimeType: "image/png",
    })

    const attachmentList = await getReportAttachments(created.id)

    expect(attachmentList).toEqual([expect.objectContaining({
      fileName: "captura.png",
      mimeType: "image/png",
    })])
    expect(attachmentList[0]).not.toHaveProperty("filePath")
  })
  it("lists reports with filters, limit, and offset", async () => {
    const report1 = await createReport({ tipo: "bug", titulo: "T1", descripcion: "D1" }, "user-1")
    await createReport({ tipo: "consulta", titulo: "T2", descripcion: "D2" }, "user-2")

    // Filter own
    const own = await listReports({ mode: "own", userId: "user-1" })
    expect(own).toHaveLength(1)
    expect(own[0]!.id).toBe(report1.id)

    // Filter all
    const all = await listReports({ mode: "all", userId: "user-1" })
    expect(all).toHaveLength(2)

    // Pagination
    const page = await listReports({ mode: "all", userId: "user-1" }, 1, 1)
    expect(page).toHaveLength(1)
    expect(page[0]!.id).toBe(report1.id) // Ordered by desc createdAt
  })
  it("filters and counts reports before pagination", async () => {
    const matching = await createReport({
      tipo: "bug",
      titulo: "Recepción bloqueada",
      descripcion: "La recepción no se puede confirmar",
      priority: "alta",
    }, "user-1")
    await createReport({
      tipo: "consulta",
      titulo: "Duda sobre catálogo",
      descripcion: "Consulta general",
      priority: "normal",
    }, "user-2")

    const filters = { mode: "all" as const, userId: "user-1", q: "recepción", tipo: "bug" as const, priority: "alta" as const }
    const [filtered, total] = await Promise.all([
      listReports(filters, 25, 0),
      countReports(filters),
    ])

    expect(total).toBe(1)
    expect(filtered).toHaveLength(1)
    expect(filtered[0]!.id).toBe(matching.id)
  })
  it("filters the manager inbox by overdue SLA", async () => {
    const overdue = await createReport({ tipo: "bug", titulo: "SLA vencido", descripcion: "Debe escalar" }, "user-1")
    const current = await createReport({ tipo: "bug", titulo: "SLA vigente", descripcion: "Aún hay tiempo" }, "user-2")
    await inMemoryDb.update(schema.feedbackReports)
      .set({ dueAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(schema.feedbackReports.id, overdue.id))
    await inMemoryDb.update(schema.feedbackReports)
      .set({ dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString() })
      .where(eq(schema.feedbackReports.id, current.id))

    const rows = await listReports({ mode: "all", userId: "user-1", sla: "overdue" })

    expect(rows.map((row) => row.id)).toEqual([overdue.id])
  })
  it("leaves resolved and discarded tickets out of the SLA filters (UIUX-07)", async () => {
    const open = await createReport({ tipo: "bug", titulo: "Sigue abierto", descripcion: "Debe escalar" }, "user-1")
    const resolved = await createReport({ tipo: "bug", titulo: "Ya resuelto", descripcion: "Cerrado" }, "user-1")
    const discarded = await createReport({ tipo: "bug", titulo: "Descartado", descripcion: "Cerrado" }, "user-1")
    const past = new Date(Date.now() - 60_000).toISOString()
    await inMemoryDb.update(schema.feedbackReports).set({ dueAt: past }).where(eq(schema.feedbackReports.id, open.id))
    await inMemoryDb.update(schema.feedbackReports).set({ dueAt: past }).where(eq(schema.feedbackReports.id, resolved.id))
    await inMemoryDb.update(schema.feedbackReports).set({ dueAt: past }).where(eq(schema.feedbackReports.id, discarded.id))
    await updateReportStatus(resolved.id, { estado: "resuelto" }, "user-2")
    await updateReportStatus(discarded.id, { estado: "descartado" }, "user-2")

    const overdue = await listReports({ mode: "all", userId: "user-1", sla: "overdue" })
    const overdueTotal = await countReports({ mode: "all", userId: "user-1", sla: "overdue" })

    expect(overdue.map((row) => row.id)).toEqual([open.id])
    expect(overdueTotal).toBe(1)
  })
  it("keeps resolved tickets out of the due-soon filter too (UIUX-07)", async () => {
    const resolved = await createReport({ tipo: "bug", titulo: "Resuelto con plazo vivo", descripcion: "Cerrado" }, "user-1")
    await inMemoryDb.update(schema.feedbackReports)
      .set({ dueAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString() })
      .where(eq(schema.feedbackReports.id, resolved.id))
    await updateReportStatus(resolved.id, { estado: "resuelto" }, "user-2")

    expect(await listReports({ mode: "all", userId: "user-1", sla: "due_soon" })).toEqual([])
  })
  it("updates report status and sets terminal resolution details", async () => {
    const created = await createReport({ tipo: "sugerencia", titulo: "T", descripcion: "D" }, "user-1")

    // Update non-terminal status
    const mid = await updateReportStatus(created.id, { estado: "en_progreso", notaInterna: "Nota interna" }, "user-2")
    expect(mid.estado).toBe("en_progreso")
    expect(mid.notaInterna).toBe("Nota interna")
    expect(mid.resolvedBy).toBeNull()

    // Update terminal status
    const resolved = await updateReportStatus(created.id, { estado: "resuelto" }, "user-2")
    expect(resolved.estado).toBe("resuelto")
    expect(resolved.resolvedBy).toBe("user-2")
    expect(resolved.resolvedAt).not.toBeNull()

    await expect(updateReportStatus("non-existent", { estado: "resuelto" }, "user-2")).rejects.toThrow("Reporte no encontrado")
  })
  it("keeps an append-only history for creation, state changes and internal notes", async () => {
    const created = await createReport({
      tipo: "bug",
      titulo: "Historial de soporte",
      descripcion: "Se debe conservar la trazabilidad",
    }, "user-1")

    await updateReportStatus(created.id, {
      estado: "en_progreso",
      notaInterna: "Se reprodujo el problema en producción local.",
    }, "user-2")
    await updateReportStatus(created.id, { estado: "resuelto" }, "user-2")

    const events = await getReportEvents(created.id)

    expect(events).toHaveLength(3)
    expect(events.map((event) => event.eventType)).toEqual(["status_changed", "status_changed", "created"])
    expect(events[0]).toMatchObject({ fromEstado: "en_progreso", toEstado: "resuelto", note: null, actorName: "User Two" })
    expect(events[1]).toMatchObject({ fromEstado: "abierto", toEstado: "en_progreso", note: "Se reprodujo el problema en producción local." })
    expect(events[2]).toMatchObject({ fromEstado: null, toEstado: "abierto", actorName: "User One" })
  })
  it("rejects updates and deletions of feedback history events", async () => {
    const created = await createReport({
      tipo: "consulta",
      titulo: "Evento inmutable",
      descripcion: "El historial no se puede modificar.",
    }, "user-1")
    const [event] = await getReportEvents(created.id)
    expect(event).toBeDefined()

    await expect(inMemoryDb.update(schema.feedbackReportEvents)
      .set({ note: "Intento de reescritura" })
      .where(eq(schema.feedbackReportEvents.id, event!.id)))
      .rejects.toThrow()
    await expect(inMemoryDb.delete(schema.feedbackReportEvents)
      .where(eq(schema.feedbackReportEvents.id, event!.id)))
      .rejects.toThrow()
  })
})
