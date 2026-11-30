import { describe, expect, it } from "vitest"
import { PARTS_NOTE_STATUSES, type PartsNoteLineStage } from "../contracts"
import {
  IN_FAENA_STAGE_TEXT, LINE_STAGE_TEXT, LINE_STAGE_TONE, NOTE_STATUS_DETAIL, NOTE_STATUS_TEXT, NOTE_STATUS_TONE, PARTIAL_ARRIVAL_TEXT,
} from "../parts-note-status"

describe("estados de la nota de pedido: texto y tono de los nueve (UI-NP-13, UI-NP-33)", () => {
  it("cada estado tiene el rótulo y el tono que pidió producto", () => {
    expect(PARTS_NOTE_STATUSES.map((status) => [status, NOTE_STATUS_TEXT[status], NOTE_STATUS_TONE[status]])).toEqual([
      ["enviada", "Enviada", "signal"],
      ["aceptada", "Aceptada", "signal"],
      ["en_espera", "En espera", "neutral"],
      ["en_gestion", "Por resolver", "signal"],
      ["en_compra", "En compra", "info"],
      ["recibida_parcial", "Llegó una parte", "signal"],
      ["cerrada", "Cerrada", "neutral"],
      ["rechazada", "Rechazada", "danger"],
      ["anulada", "Anulada", "neutral"],
    ])
  })

  it("«En gestión» y «Aceptada» van en naranja: siguen pendientes de jefatura (UI-NP-13 (3))", () => {
    expect(NOTE_STATUS_TONE.en_gestion).toBe("signal")
    expect(NOTE_STATUS_TONE.aceptada).toBe("signal")
  })

  it("«Llegó una parte» va en naranja, como lo pendiente: sigue faltando lo que no llegó", () => {
    expect(NOTE_STATUS_TONE.recibida_parcial).toBe("signal")
  })

  it("«Anulada» va en gris, porque es un estado final y no un error (UI-NP-13 (2))", () => {
    expect(NOTE_STATUS_TONE.anulada).toBe("neutral")
    expect(NOTE_STATUS_TONE.rechazada).toBe("danger")
  })

  it("ningún estado comparte rótulo con otro: una nota tiene un solo nombre en todas las pantallas", () => {
    const labels = PARTS_NOTE_STATUSES.map((status) => NOTE_STATUS_TEXT[status])
    expect(new Set(labels).size).toBe(PARTS_NOTE_STATUSES.length)
  })

  it("cada estado tiene su frase para la app, que termina en punto", () => {
    for (const status of PARTS_NOTE_STATUSES) {
      expect(NOTE_STATUS_DETAIL[status], status).toMatch(/\.$/)
    }
  })
})

describe("etapa de la línea y llegada parcial (UI-NP-10, UI-NP-13)", () => {
  it("Pedido, En compra, Reservado y Rechazado, con su tono; la etapa nunca es gris", () => {
    expect(LINE_STAGE_TEXT).toEqual({ pedido: "Pedido", en_compra: "En compra", en_bodega: "Reservado", rechazado: "Rechazado" })
    expect(LINE_STAGE_TONE).toEqual({ pedido: "signal", en_compra: "info", en_bodega: "success", rechazado: "danger" })
    for (const stage of Object.keys(LINE_STAGE_TONE) as PartsNoteLineStage[]) expect(LINE_STAGE_TONE[stage]).not.toBe("neutral")
  })

  it("la llegada parcial dice «Llegó una parte» (app y web), y sin OT lo que llega dice «En la faena»", () => {
    expect(PARTIAL_ARRIVAL_TEXT).toBe("Llegó una parte")
    expect(IN_FAENA_STAGE_TEXT).toBe("En la faena")
    expect(NOTE_STATUS_TEXT.recibida_parcial).toBe(PARTIAL_ARRIVAL_TEXT)
  })
})
