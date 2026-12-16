import { describe, expect, it } from "vitest"
import {
  EMPTY_TOTALS, addUploadFailure, addUploadResult, isCleanUpload, pageNotices, pageTitle, registeredNotices, statusOfTab, tabCounts,
  uploadFileProblem, uploadSummary,
} from "./queue"
import { summaryOf } from "./test-fixtures"

describe("cola", () => {
  it("avisa la tabla no reconocida y nada más", () => {
    expect(pageNotices(summaryOf({ tableFound: false, fallaRows: 2, undecidedRows: 5 })).map((n) => n.label)).toEqual(["Tabla no reconocida"])
  })

  it("dice fallas y filas por revisar en singular y plural", () => {
    expect(pageNotices(summaryOf({ fallaRows: 1, undecidedRows: 3 })).map((n) => n.label)).toEqual(["1 fila en falla", "3 filas por revisar"])
    expect(pageNotices(summaryOf({ fallaRows: 0, undecidedRows: 1 })).map((n) => n.label)).toEqual(["1 fila por revisar"])
    expect(pageNotices(summaryOf({ fallaRows: 0, undecidedRows: 0 }))).toEqual([])
  })

  it("mientras se lee la letra del encabezado lo dice, antes de las fallas", () => {
    expect(pageNotices(summaryOf({ headerRead: "pending", fallaRows: 1, undecidedRows: 0 })).map((n) => [n.label, n.tone])).toEqual([
      ["Leyendo la letra", "info"], ["1 fila en falla", "danger"],
    ])
    for (const headerRead of ["off", "done", "failed"] as const) {
      expect(pageNotices(summaryOf({ headerRead, fallaRows: 0, undecidedRows: 0 }))).toEqual([])
    }
  })

  it("«Leyendo la letra» sale si el encabezado o el detalle siguen pendientes, y una sola vez", () => {
    const reading = (headerRead: "off" | "pending" | "done" | "failed", detailRead: "off" | "pending" | "done" | "failed") =>
      pageNotices(summaryOf({ headerRead, detailRead, fallaRows: 0, undecidedRows: 0 })).map((n) => [n.label, n.tone])
    expect(reading("done", "pending")).toEqual([["Leyendo la letra", "info"]])
    expect(reading("pending", "done")).toEqual([["Leyendo la letra", "info"]])
    expect(reading("pending", "pending")).toEqual([["Leyendo la letra", "info"]])
    expect(reading("done", "done")).toEqual([])
    expect(reading("failed", "off")).toEqual([])
    expect(pageNotices(summaryOf({ detailRead: "pending", tableFound: false })).map((n) => n.label)).toEqual(["Tabla no reconocida"])
  })

  it("ya leída, dice que está comprobando si se registra sola; las registradas solas lo dicen", () => {
    const waiting = summaryOf({ headerRead: "done", detailRead: "done", fallaRows: 0, undecidedRows: 0, autoRegister: { state: "waiting" } })
    expect(pageNotices(waiting).map((n) => [n.label, n.tone])).toEqual([["Comprobando si se registra sola", "info"]])
    // Mientras se lee, manda «Leyendo la letra».
    expect(pageNotices({ ...waiting, detailRead: "pending" }).map((n) => n.label)).toEqual(["Leyendo la letra"])
    // Quedó para revisar: los motivos están en la revisión, la cola no agrega nada.
    expect(pageNotices({ ...waiting, autoRegister: { state: "skipped", reasons: ["Motivo"] } })).toEqual([])
    expect(registeredNotices(summaryOf({ status: "registered", autoRegister: { state: "registered" } })).map((n) => [n.label, n.tone]))
      .toEqual([["Se registró sola", "neutral"]])
    expect(registeredNotices(summaryOf({ status: "registered" }))).toEqual([])
  })

  it("la pestaña sin parámetro es Pendientes y un valor desconocido también", () => {
    expect(statusOfTab(undefined)).toBe("pending")
    expect(statusOfTab("registrados")).toBe("registered")
    expect(statusOfTab("descartados")).toBe("discarded")
    expect(statusOfTab("otra")).toBe("pending")
  })

  it("cuenta por estado y titula con archivo y página", () => {
    expect(tabCounts([{ status: "pending" }, { status: "pending" }, { status: "registered" }])).toEqual({ pending: 2, registered: 1, discarded: 0 })
    expect(pageTitle({ sourceFileName: "a.pdf", pageNumber: 3 })).toBe("a.pdf · pág. 3")
    expect(pageTitle({ sourceFileName: null, pageNumber: 1 })).toBe("Archivo sin nombre · pág. 1")
  })
})

describe("subida", () => {
  it("rechaza lo que no es PDF/JPG/PNG y lo que pasa del máximo", () => {
    expect(uploadFileProblem({ name: "a.pdf", type: "application/pdf", size: 1000 })).toBeNull()
    expect(uploadFileProblem({ name: "foto.JPG", type: "", size: 1000 })).toBeNull()
    expect(uploadFileProblem({ name: "a.docx", type: "application/msword", size: 1000 })).toMatch(/no es un PDF/)
    expect(uploadFileProblem({ name: "a.pdf", type: "application/pdf", size: 26 * 1024 * 1024 })).toMatch(/25 MB/)
    expect(uploadFileProblem({ name: "a.pdf", type: "application/pdf", size: 0 })).toMatch(/vacío/)
  })

  it("acumula el resultado de cada archivo y resume", () => {
    let totals = addUploadResult(EMPTY_TOTALS, "a.pdf", { batchId: "b1", created: [summaryOf({ id: "p1" }), summaryOf({ id: "p2" })], duplicates: [{ pageNumber: 3, existingPageId: "x" }], failed: [] })
    expect(isCleanUpload(totals)).toBe(false)
    totals = addUploadFailure(totals, "b.pdf", "No se pudo leer")
    expect(uploadSummary(totals)).toBe("2 páginas nuevas, 1 duplicada, 1 con error")
    expect(isCleanUpload(addUploadResult(EMPTY_TOTALS, "a.pdf", { batchId: "b", created: [summaryOf()], duplicates: [], failed: [] }))).toBe(true)
  })
})
