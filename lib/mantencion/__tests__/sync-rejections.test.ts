import { describe, expect, it } from "vitest"
import { classifyStatus, SERVER_REJECT_CODES } from "@/lib/mantencion/client/api"
import { isRecordableRejection, peekSyncPayload, syncRejectionTitle, SYNC_REJECTION_KINDS, SYNC_REJECTION_KIND_LABEL } from "@/lib/mantencion/sync-rejections"

describe("isRecordableRejection (MEC-REJ-1)", () => {
  it("guarda los veredictos definitivos del servidor: 403, 409, 413 y 422 con un código de rechazo", () => {
    for (const status of [403, 409, 413, 422]) {
      for (const code of ["rejected", "invalid", "missing_photos"]) expect(isRecordableRejection(status, code)).toBe(true)
    }
  })

  it("no guarda 401, 429, 408 ni 5xx: no dicen nada del envío", () => {
    for (const status of [401, 408, 425, 429, 500, 502, 503]) {
      expect(isRecordableRejection(status, "rejected")).toBe(false)
      expect(isRecordableRejection(status, "invalid")).toBe(false)
    }
  })

  it("no guarda un 409 que pide reenviar (foto alterada, `retry`) ni los códigos de autenticación", () => {
    expect(isRecordableRejection(409, "retry")).toBe(false)
    for (const code of ["unauthorized", "forbidden", "rate_limited", "error", "device_revoked", "session_expired", undefined, null, 5]) {
      expect(isRecordableRejection(403, code)).toBe(false)
    }
  })

  it("coincide con lo que el teléfono lee como «Rechazado»: ninguna respuesta que la app reintenta se guarda", () => {
    // La app reintenta lo que `classifyStatus` manda a `retry` o `auth`; la bitácora sólo guarda lo que ella deja «Rechazado».
    for (const status of [401, 408, 425, 429, 500, 503]) expect(["auth", "retry"]).toContain(classifyStatus(status))
    for (const code of SERVER_REJECT_CODES) expect(isRecordableRejection(422, code)).toBe(true)
  })
})

describe("peekSyncPayload", () => {
  it("lee el id del envío, el equipo y la OT sin confiar en el cuerpo", () => {
    expect(peekSyncPayload("record", { id: "abc", vehicleId: "v1", workOrderId: "ot1", otro: 1 })).toMatchObject({ operationId: "abc", vehicleId: "v1", workOrderId: "ot1", action: null })
  })

  it("una operación de OT lleva su acción; el taller, si sigue o salió", () => {
    expect(peekSyncPayload("work_order", { id: "op1", workOrderId: "ot1", action: "finish" }).action).toBe("finish")
    expect(peekSyncPayload("workshop", { id: "w1", recordId: "r1", kind: "salio" })).toMatchObject({ action: "salio", recordId: "r1" })
  })

  it("«Pedir corrección» apunta al destino: el ingreso es la OT, y también el registro y la nota", () => {
    expect(peekSyncPayload("request", { id: "q1", kind: "correction", target: { type: "entry", id: "ot9" } })).toMatchObject({ workOrderId: "ot9", action: "correction" })
    expect(peekSyncPayload("request", { id: "q2", kind: "correction", target: { type: "record", id: "r9" } }).recordId).toBe("r9")
    expect(peekSyncPayload("request", { id: "q3", kind: "correction", target: { type: "note", id: "n9" } }).noteId).toBe("n9")
    expect(peekSyncPayload("request", { id: "q4", kind: "work_order", vehicleId: "v2" })).toMatchObject({ vehicleId: "v2", action: "work_order" })
  })

  it("la respuesta a una observación se identifica por la observación", () => {
    expect(peekSyncPayload("observation", { observationId: "obs1", response: "ok" }).operationId).toBe("obs1")
  })

  it("la faena la decide el servidor: lo que diga el cuerpo de `worksiteId` no se lee", () => {
    expect(peekSyncPayload("parts_note", { id: "n1", worksiteId: "ws-ajena", destination: "taller" })).not.toHaveProperty("worksiteId")
  })

  it("un cuerpo que no es un objeto, o con campos que no son texto corto, no deja nada", () => {
    for (const raw of [null, undefined, "hola", 5, [], { id: 5, vehicleId: { x: 1 }, workOrderId: "x".repeat(200) }]) {
      expect(peekSyncPayload("record", raw)).toEqual({ operationId: null, vehicleId: null, workOrderId: null, recordId: null, noteId: null, action: null })
    }
  })
})

describe("textos", () => {
  it("cada clase de envío tiene su nombre y los títulos dicen la acción cuando la hay", () => {
    for (const kind of SYNC_REJECTION_KINDS) expect(SYNC_REJECTION_KIND_LABEL[kind].length).toBeGreaterThan(3)
    expect(syncRejectionTitle("work_order", "finish")).toBe("Cambio en una orden de trabajo · Salida de taller")
    expect(syncRejectionTitle("work_order", "desconocida")).toBe("Cambio en una orden de trabajo")
    expect(syncRejectionTitle("record", null)).toBe("Registro de mantención")
    expect(syncRejectionTitle("workshop", "sigue")).toBe("Estado del equipo en taller · Sigue en taller")
  })
})
