import { describe, expect, it } from "vitest"
import { parseWarehouseAskFlash, warehouseAskFlashFor, WAREHOUSE_ASK_FLASH } from "./warehouse-ask-flash"

describe("warehouseAskFlashFor — qué se le dice a quien pidió la entrega a bodega (F110)", () => {
  it("se pidió: lo que ya hay lo entrega bodega", () => {
    expect(warehouseAskFlashFor({ kind: "notified", recipients: 2 })).toBe("pedida")
    expect(warehouseAskFlashFor({ kind: "already_asked" })).toBe("pedida")
    expect(WAREHOUSE_ASK_FLASH.pedida.message).toBe("Se pidió a bodega que entregue lo que ya hay")
  })

  it("no dice «se pidió» cuando no había stock, no había a quién avisar o el aviso falló", () => {
    expect(warehouseAskFlashFor({ kind: "nothing_to_deliver" })).toBe("sin_stock")
    expect(warehouseAskFlashFor({ kind: "no_recipients" })).toBe("sin_receptores")
    expect(warehouseAskFlashFor({ kind: "failed" })).toBe("fallo")
    expect(warehouseAskFlashFor(undefined)).toBe("fallo")
    for (const key of ["sin_stock", "sin_receptores", "fallo"] as const) expect(WAREHOUSE_ASK_FLASH[key].tone).toBe("warning")
  })
})

describe("parseWarehouseAskFlash — el valor llega de la URL", () => {
  it("acepta sólo las marcas conocidas", () => {
    expect(parseWarehouseAskFlash("pedida")).toBe("pedida")
    expect(parseWarehouseAskFlash(["sin_receptores", "pedida"])).toBe("sin_receptores")
    expect(parseWarehouseAskFlash("otra")).toBeNull()
    expect(parseWarehouseAskFlash("constructor")).toBeNull()
    expect(parseWarehouseAskFlash("")).toBeNull()
    expect(parseWarehouseAskFlash(undefined)).toBeNull()
  })
})
