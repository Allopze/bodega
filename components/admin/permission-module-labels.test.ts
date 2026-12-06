import { describe, expect, it } from "vitest"
import { registry } from "@/modules/registry"
import { MODULE_LABELS } from "@/lib/module-labels"
import { permissionModuleLabel } from "./permission-module-labels"

/**
 * UIUX-66: un mapa único de nombres de módulo de permisos.
 *
 * Falla si un módulo del registry no tiene etiqueta —el defecto original era
 * justamente que 10 de 21 claves se imprimían en bruto— o si la etiqueta sigue
 * siendo el slug técnico.
 */
describe("etiquetas de módulo de permisos", () => {
  it("todo módulo del registry tiene una etiqueta legible", () => {
    const missing = registry
      .map((m) => m.id)
      .filter((id) => !MODULE_LABELS[id])

    expect(missing).toEqual([])
  })
  it("ninguna etiqueta repite la clave técnica", () => {
    const raw = registry
      .map((m) => m.id)
      .filter((id) => permissionModuleLabel(id) === id)

    expect(raw).toEqual([])
  })
  it("nombra los módulos que antes salían en bruto en los editores", () => {
    expect(permissionModuleLabel("mantencion_equipos")).toBe("Mantención de equipos")
    expect(permissionModuleLabel("analytics")).toBe("Analítica")
    expect(permissionModuleLabel("ppa")).toBe("PPA digital")
    expect(permissionModuleLabel("prevention")).toBe("Prevención")
  })
})
