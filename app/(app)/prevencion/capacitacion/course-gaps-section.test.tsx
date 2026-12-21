/**
 * «Personas sin curso o con curso vencido»: la lista móvil comparte la causa del
 * desborde de «Cursos» (H3 del recorrido 2026-12-21). Con la columna implícita
 * del `grid` un nombre largo ensancha todas las tarjetas; la columna debe ser
 * `minmax(0, 1fr)` y cada `li`, poder encogerse.
 */
import type { ReactElement, ReactNode } from "react"
import { isValidElement } from "react"
import { describe, expect, it, vi } from "vitest"

const listCourseGaps = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/prevention-courses", () => ({ listCourseGaps }))
vi.mock("./actions", () => ({ exportCourseGapsAction: vi.fn() }))

import { CourseGapsSection } from "./course-gaps-section"

type El = ReactElement<{ className?: string; children?: ReactNode }>

function findAll(node: ReactNode, match: (element: El) => boolean, found: El[] = []): El[] {
  if (Array.isArray(node)) { node.forEach((child) => findAll(child, match, found)); return found }
  if (!isValidElement(node)) return found
  const element = node as El
  if (match(element)) found.push(element)
  findAll(element.props.children, match, found)
  return found
}

describe("personas sin curso · lista móvil", () => {
  it("la columna es minmax(0, 1fr) y cada tarjeta puede encogerse", async () => {
    listCourseGaps.mockResolvedValue({
      rows: [{
        workerId: "w-1", workerName: "Persona con un nombre larguísimo ".repeat(8).trim(), rut: "1-9", position: null, worksiteId: "ws-1",
        worksiteName: "Faena Uno", status: "sin_curso", statusLabel: "Sin curso", verifyWindow: false, completedOn: null, expiresOn: null, daysToExpire: null, totalMinutes: 0,
      }],
      total: 1,
      counts: { sin_curso: 1, vencido: 0, no_completado_a_tiempo: 0, vigente: 0, por_vencer: 0, en_curso: 0 },
    })
    const tree = await CourseGapsSection({
      access: { userId: "u-1", scope: { mode: "all", ids: [] }, permissions: ["prevention:training:view"] },
      params: {},
      worksiteId: "",
      canExport: false,
    })
    const [list] = findAll(tree, (element) => element.type === "ul" && String(element.props.className).includes("md:hidden"))
    expect(list).toBeTruthy()
    expect(list!.props.className).toContain("grid-cols-1")
    const items = findAll(list!.props.children, (element) => element.type === "li")
    expect(items).toHaveLength(1)
    expect(items[0]!.props.className).toContain("min-w-0")
  })
})
