import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

const { planRecordNotice, withoutNotify } = await import("./record-notifications")

const record = {
  id: "rec-1", folio: "MC-BIO-0001", worksiteId: "ws-bio", registeredBy: "u-firma", executorUserId: "u-ejecuta",
  equipmentSnapshot: { code: "KA-135", type: "Camión" },
}

describe("avisos del registro firmado: el plan", () => {
  it("quien firmó y quien ejecutó son los destinatarios del mecánico, sin repetirse", () => {
    expect(planRecordNotice("observed", record, "u-sup", { observationId: "obs-1", detail: "Falta la foto" })).toEqual({
      event: "observed", recordId: "rec-1", folio: "MC-BIO-0001", worksiteId: "ws-bio", actorUserId: "u-sup", workOrderId: null,
      authorUserIds: ["u-firma", "u-ejecuta"], equipment: "KA-135 · Camión", observationId: "obs-1", detail: "Falta la foto",
    })
    expect(planRecordNotice("voided", { ...record, executorUserId: "u-firma" }, "u-jefe").authorUserIds).toEqual(["u-firma"])
    expect(planRecordNotice("voided", { ...record, executorUserId: null }, "u-jefe").authorUserIds).toEqual(["u-firma"])
  })

  it("lleva la OT del registro: el aviso de la anulación abre la corrección imputada a ella (MEC-COR-3)", () => {
    expect(planRecordNotice("voided", { ...record, workOrderId: "ot-9" }, "u-jefe")).toMatchObject({ event: "voided", workOrderId: "ot-9" })
    expect(planRecordNotice("voided", { ...record, workOrderId: null }, "u-jefe").workOrderId).toBeNull()
    expect(planRecordNotice("voided", record, "u-jefe").workOrderId).toBeNull()
  })

  it("el resultado que sale al cliente no lleva los avisos (traen ids de personas)", () => {
    const plan = planRecordNotice("voided", record, "u-jefe")
    expect(withoutNotify({ ok: true, message: "Registro MC-BIO-0001 anulado.", notify: [plan] })).toEqual({ ok: true, message: "Registro MC-BIO-0001 anulado." })
    expect(withoutNotify({ ok: false, message: "No encontramos ese registro." })).toEqual({ ok: false, message: "No encontramos ese registro." })
  })
})
