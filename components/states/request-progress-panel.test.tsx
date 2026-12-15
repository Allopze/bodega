// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { RequestProgressPanel } from "./request-progress-panel"
import type { RequestProgress } from "@/lib/work-queue"

afterEach(() => cleanup())

describe("RequestProgressPanel", () => {
  it("shows item attributes when the product has them", () => {
    const progress = {
      currentStage: "Recepción",
      completedStages: ["Solicitado", "Aprobación", "Compra"],
      nextAction: "Orden recibida completamente.",
      items: [{
        id: "item-1",
        productName: "Guante Cabrillita Activex con Forro",
        quantityLabel: "20 pares",
        stageLabel: "Recepción",
        statusLabel: "Recibido",
        attributes: [
          { name: "Talla", value: "L" },
          { name: "Color", value: "Azul" },
        ],
      }],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.getByText("Talla: L")).toBeInTheDocument()
    expect(screen.getByText("Color: Azul")).toBeInTheDocument()
  })

  it("does not add an empty attribute row when the product has no attributes", () => {
    const progress = {
      currentStage: "Recepción",
      completedStages: ["Solicitado", "Aprobación", "Compra"],
      nextAction: "Orden recibida completamente.",
      items: [{
        id: "item-1",
        productName: "Buzo Dupont Tyvek",
        quantityLabel: "2 unidades",
        stageLabel: "Recepción",
        statusLabel: "Recibido",
        attributes: [],
      }],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.queryByLabelText("Atributos del producto")).not.toBeInTheDocument()
  })

  // ADQ-08: SOL-0044 (Cerrada) mostraba "Recepción" con reloj, como si siguiera
  // esperando algo, aunque la etapa ya estaba completa.
  it("shows the current stage as completed (check, no clock) when it is done", () => {
    const progress = {
      currentStage: "Recepción",
      completedStages: ["Solicitado", "Aprobación", "Compra", "Recepción"],
      nextAction: "Adquisición cerrada: todo llegó a faena.",
      items: [],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.getByText("Recepción completada")).toBeInTheDocument()
  })

  it("keeps the plain stage chip while the stage is still open", () => {
    const progress = {
      currentStage: "Recepción",
      completedStages: ["Solicitado", "Aprobación", "Compra"],
      nextAction: "Pendiente de recepción: falta que lleguen los ítems del proveedor.",
      items: [],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.queryByText("Recepción completada")).not.toBeInTheDocument()
    expect(screen.getAllByText("Recepción").length).toBeGreaterThan(0)
  })

  it("dice desde cuándo está en la etapa y cuándo llega, en la cabecera y por ítem (F42)", () => {
    const progress = {
      currentStage: "Compra",
      completedStages: ["Solicitado", "Aprobación"],
      nextAction: "Falta emitir la orden de compra (OC).",
      stageSince: "2026-12-05",
      estimatedArrival: "2026-12-22",
      items: [{
        id: "item-1", productName: "Casco", quantityLabel: "2 unidades", stageLabel: "Compra",
        statusLabel: "En OC", attributes: [], statusSince: "2026-12-05", estimatedArrival: "2026-12-22",
      }],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.getByText("En esta etapa desde el 05-12-2026 · llegada estimada 22-12-2026")).toBeInTheDocument()
    expect(screen.getByText(/2 unidades · Compra · desde el 05-12-2026 · llegada estimada 22-12-2026/)).toBeInTheDocument()
  })

  it("sin fechas no agrega líneas vacías", () => {
    const progress = {
      currentStage: "Compra", completedStages: ["Solicitado", "Aprobación"], nextAction: "Falta crear la orden de compra (OC).",
      items: [{ id: "i", productName: "Casco", quantityLabel: "2 unidades", stageLabel: "Compra", statusLabel: "Aprobado", attributes: [] }],
    } as RequestProgress

    render(<RequestProgressPanel progress={progress} />)

    expect(screen.queryByText(/En esta etapa desde/)).toBeNull()
    expect(screen.getByText("2 unidades · Compra")).toBeInTheDocument()
  })

  // F110: el seguimiento de la solicitud dice que se pidió la entrega a bodega (lo lee del historial).
  describe("pedido de entrega a bodega", () => {
    const progress = {
      currentStage: "Aprobación",
      completedStages: ["Solicitado"],
      nextAction: "Esperando aprobación.",
      items: [],
    } as unknown as RequestProgress

    it("dice que se pidió, quién y cuándo", () => {
      render(<RequestProgressPanel progress={progress} warehouseAsk={{ status: "notified", byName: "Marta Pérez", at: "2026-12-15T15:30:00.000Z" }} />)
      expect(screen.getByText("Se pidió a bodega que entregue lo que ya hay · Marta Pérez · 15-12-2026 12:30")).toBeInTheDocument()
    })

    it("no promete un aviso que no llegó: sin receptores lo dice y manda a avisar por fuera", () => {
      render(<RequestProgressPanel progress={progress} warehouseAsk={{ status: "no_recipients", byName: null, at: "2026-12-15T15:30:00.000Z" }} />)
      expect(screen.getByText(/nadie de la faena pudo recibir el aviso: avísale por fuera a quien entrega/)).toBeInTheDocument()
    })

    it("si el aviso falló no dice «se pidió a bodega que entregue»: manda a avisar por fuera", () => {
      render(<RequestProgressPanel progress={progress} warehouseAsk={{ status: "notice_failed", byName: "Marta Pérez", at: "2026-12-15T15:30:00.000Z" }} />)
      expect(screen.getByText(/pero no se pudo avisar: avísale por fuera a quien entrega/)).toBeInTheDocument()
      expect(screen.queryByText(/Se pidió a bodega que entregue lo que ya hay/)).not.toBeInTheDocument()
    })

    it("sin pedido no agrega ninguna línea", () => {
      render(<RequestProgressPanel progress={progress} warehouseAsk={null} />)
      expect(screen.queryByText(/bodega/)).not.toBeInTheDocument()
    })
  })
})
