import { describe, expect, it } from "vitest"
import { checklistDefinitionSchema } from "../definition-schema"
import { PREUSO_ACCESORIOS_IZAJE } from "../definitions/preuso-accesorios-izaje"
import { PREUSO_GRUA_HORQUILLA } from "../definitions/preuso-grua-horquilla"
import { PREUSO_GRUA_MOVIL } from "../definitions/preuso-grua-movil"
import { PREUSO_PLATAFORMA_ELEVADORA } from "../definitions/preuso-plataforma-elevadora"
import type { ChecklistDefinition } from "../types"

/** Ítems que, si fallan, detienen el equipo: deben llevar el daño más alto. */
const VITALES: Record<string, string[]> = {
  preuso_grua_movil: ["limitador_carga", "gancho_pestillo", "cable_izaje", "accesorios_izaje", "estabilizadores", "distancia_lineas_electricas", "frenos", "direccion"],
  preuso_plataforma_elevadora: ["barandas_portillo", "arnes_anclaje", "limitador_carga", "controles_emergencia", "descenso_emergencia", "estabilizadores", "distancia_lineas_electricas", "frenos"],
  preuso_grua_horquilla: ["horquillas", "cadenas_mastil", "frenos", "direccion"],
  preuso_accesorios_izaje: ["capacidad_suficiente", "eslinga_estado", "estrobo_estado", "grillete_estado", "gancho_pestillo", "cadena_estado", "balancin_estado", "sin_reparaciones"],
}

const DEFINICIONES: ChecklistDefinition[] = [PREUSO_GRUA_MOVIL, PREUSO_PLATAFORMA_ELEVADORA, PREUSO_GRUA_HORQUILLA, PREUSO_ACCESORIOS_IZAJE]

describe.each(DEFINICIONES.map((definition) => [definition.code, definition] as const))("%s", (code, definition) => {
  const items = definition.sections.flatMap((section) => section.items)

  it("pasa el validador de forma del catálogo", () => {
    const parsed = checklistDefinitionSchema.safeParse(definition)
    expect(parsed.success, parsed.error?.issues[0]?.message).toBe(true)
  })

  it("no repite ids de ítem ni de sección", () => {
    const ids = items.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    const sections = definition.sections.map((section) => section.id)
    expect(new Set(sections).size).toBe(sections.length)
  })

  it("marca con daño fatal cada ítem vital y existe cada uno", () => {
    for (const id of VITALES[code]!) {
      const item = items.find((candidate) => candidate.id === id)
      expect(item, `${code}: falta el ítem vital ${id}`).toBeDefined()
      expect(item?.danoPotencial, `${code}.${id}`).toBe("fatal")
    }
  })

  it("todo ítem puntuable declara su daño potencial", () => {
    const scorable = definition.sections.filter((section) => section.countsForCompliance !== false).flatMap((section) => section.items)
    expect(scorable.length).toBeGreaterThan(8)
    for (const item of scorable) expect(item.danoPotencial, `${code}.${item.id}`).toBeDefined()
  })

  it("no cita ninguna NCh como obligación", () => {
    expect(JSON.stringify(definition)).not.toMatch(/\bNCh\b/i)
  })

  it("rotula como exigencia del mandante o buena práctica, y cierra con «no operar»", () => {
    expect(JSON.stringify(definition)).toMatch(/\[MANDANTE\]/)
    expect(definition.closingAct?.resultOptions.map((option) => option.value)).toContain("no_operar")
    expect(definition.evaluationCriteria).toMatch(/NO OPERAR/)
  })
})

describe("catálogo de preuso de izaje", () => {
  it("los cuatro códigos son distintos", () => {
    expect(new Set(DEFINICIONES.map((definition) => definition.code)).size).toBe(4)
  })
  it("la grúa móvil cubre limitador, gancho y pestillo, estabilizadores, frenos, alarma de retroceso, cinturón, neumáticos, hidráulico y extintor", () => {
    const ids = PREUSO_GRUA_MOVIL.sections.flatMap((section) => section.items.map((item) => item.id))
    for (const id of ["limitador_carga", "gancho_pestillo", "estabilizadores", "accesorios_izaje", "frenos", "alarma_retroceso", "cinturon_seguridad", "neumaticos", "sistema_hidraulico", "extintor"]) {
      expect(ids).toContain(id)
    }
  })
})
