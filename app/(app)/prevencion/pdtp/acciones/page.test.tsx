/**
 * «Medidas del programa» sin programa activo ofrece «Crear programa». Esa ruta
 * (`/prevencion/pdtp/nuevo`) exige `prevention:pdtp:program:manage`: con el
 * permiso de las acciones el botón llevaba a /forbidden. Igual que Actividades y
 * Aplicabilidad, el estado vacío decide con el permiso del programa.
 */
import type { ReactNode } from "react"
import { isValidElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ permissions: [] as string[] }))

vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error(`redirect:${href}`) },
}))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u-1", permissions: mocks.permissions } }),
  can: (session: { user: { permissions: string[] } }, permission: string) => session.user.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getActivePdtpProgram: async () => null,
  getPdtpProgram: async () => null,
  listActionsByProgram: async () => [],
  listPdtpProgramActivities: async () => [],
  listPdtpProgramWorksites: async () => [],
  resolveProgramWorksiteIds: () => [],
}))
vi.mock("@/lib/services/ppa", () => ({ listScopedWorksites: async () => [] }))
vi.mock("@/lib/services/pdtp/period", () => ({ currentPdtpPeriod: () => ({ year: 2026, month: 12, week: 1 }) }))
vi.mock("../pdtp-year-program", () => ({ readPdtpYearProgramState: async () => ({ state: "ninguno" }) }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("@/components/prevention/pdtp-no-active-program-state", () => ({ PdtpNoActiveProgramState: () => null }))
vi.mock("./acciones-table", () => ({ AccionesTable: () => null }))
vi.mock("../[programId]/create-pdtp-revision-button", () => ({ CreatePdtpRevisionButton: () => null }))

import PdtpAccionesPage from "./page"
import { PdtpNoActiveProgramState } from "@/components/prevention/pdtp-no-active-program-state"

function findElement(node: ReactNode, type: unknown): { props: Record<string, unknown> } | null {
  if (!isValidElement(node)) return null
  if (node.type === type) return node as unknown as { props: Record<string, unknown> }
  const children = (node.props as { children?: ReactNode }).children
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findElement(child as ReactNode, type)
    if (found) return found
  }
  return null
}

async function emptyStateCanManage() {
  const tree = await PdtpAccionesPage({ searchParams: Promise.resolve({}) })
  const state = findElement(tree, PdtpNoActiveProgramState)
  if (!state) throw new Error("no se encontró el estado sin programa")
  return state.props.canManage
}

describe("PDTP · Medidas sin programa activo", () => {
  beforeEach(() => { mocks.permissions = ["prevention:pdtp:view"] })

  it("con sólo el permiso de las acciones no ofrece crear el programa", async () => {
    mocks.permissions.push("prevention:pdtp:action:manage")
    expect(await emptyStateCanManage()).toBe(false)
  })

  it("con el permiso del programa sí lo ofrece", async () => {
    mocks.permissions.push("prevention:pdtp:program:manage")
    expect(await emptyStateCanManage()).toBe(true)
  })
})
