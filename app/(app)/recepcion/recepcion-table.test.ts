import { describe, expect, it } from "vitest"
import { canRegisterReceiptForOrder, quietOrderStatusesForTab } from "./recepcion-table.helpers"
import { stageHasPending } from "./receipt-remaining"

describe("canRegisterReceiptForOrder", () => {
  it("does not offer direct-to-worksite receipt to an office-only actor", () => {
    expect(canRegisterReceiptForOrder("directo_faena", "sent", true, false)).toBe(false)
  })

  it("allows the direct route only to an actor who can receive at the worksite", () => {
    expect(canRegisterReceiptForOrder("directo_faena", "sent", false, true)).toBe(true)
  })

  it("offers each office-route stage only to its valid receiver", () => {
    expect(canRegisterReceiptForOrder("via_oficina", "sent", true, false)).toBe(true)
    expect(canRegisterReceiptForOrder("via_oficina", "sent", false, true)).toBe(false)
    expect(canRegisterReceiptForOrder("via_oficina", "office_received", true, false)).toBe(false)
    expect(canRegisterReceiptForOrder("via_oficina", "office_received", false, true)).toBe(true)
    expect(canRegisterReceiptForOrder("via_oficina", "partially_office_received", false, true)).toBe(true)
  })

  it("F41: no ofrece «Recibir» cuando la OC ya no espera nada o la etapa que queda no es de esa persona", () => {
    // Una OC directa ya recibida seguía mostrando «Recibir» a quien tenía el permiso de faena.
    expect(canRegisterReceiptForOrder("directo_faena", "received", false, true)).toBe(false)
    expect(canRegisterReceiptForOrder("directo_faena", "closed", true, true)).toBe(false)
    // Vía oficina con faena parcial: puede haber una línea rezagada por llegar a la oficina, así que la oficina conserva
    // su botón y la faena también (el formulario decide con las cantidades).
    expect(canRegisterReceiptForOrder("via_oficina", "partially_received", true, false)).toBe(true)
    expect(canRegisterReceiptForOrder("via_oficina", "partially_received", false, true)).toBe(true)
    expect(canRegisterReceiptForOrder("directo_faena", "partially_received", true, false)).toBe(false)
  })

  it("una línea rezagada llega a la oficina cuando otra ya salió a faena: queda una vía en la UI para registrarla", () => {
    // A llegó a oficina y se recibió en faena; B no había llegado. El resumen de la OC ya es `partially_received`.
    const A = { id: "a", requestItemId: null, productName: "A", productSku: null, quantity: 5, quantityOfficeReceived: 5, quantityReceived: 5, quantityOfficeDisposed: 5, quantityFaenaDisposed: 5, unitOfMeasure: "unidad", notes: null }
    const B = { ...A, id: "b", productName: "B", quantityOfficeReceived: 0, quantityReceived: 0, quantityOfficeDisposed: 0, quantityFaenaDisposed: 0 }
    // Quien sólo registra oficina ve «Recibir» en la bandeja…
    expect(canRegisterReceiptForOrder("via_oficina", "partially_received", true, false)).toBe(true)
    // …y el formulario ofrece la etapa de oficina porque queda saldo real allí.
    expect(stageHasPending([A, B], "office", "via_oficina")).toBe(true)
    // Cuando B llega, ya no hay nada de oficina que registrar.
    expect(stageHasPending([A, { ...B, quantityOfficeReceived: 5, quantityOfficeDisposed: 5 }], "office", "via_oficina")).toBe(false)
  })
})

describe("quietOrderStatusesForTab", () => {
  it("«Por atender» (sin estado) da por sabida la OC pendiente de recepción", () => {
    expect(quietOrderStatusesForTab(null)).toEqual(["sent"])
    expect(quietOrderStatusesForTab("")).toEqual(["sent"])
  })

  it("una pestaña de un solo estado lo da por sabido", () => {
    expect(quietOrderStatusesForTab("sent")).toEqual(["sent"])
    expect(quietOrderStatusesForTab("partially_received")).toEqual(["partially_received"])
  })

  it("una pestaña con varios estados no silencia ninguno", () => {
    expect(quietOrderStatusesForTab("partially_office_received,office_received")).toEqual([])
    expect(quietOrderStatusesForTab("sent,office_received,received,closed")).toEqual([])
  })
})
