/**
 * lib/__tests__/pdtp-activity-actions-config.test.ts
 *
 * Las acciones que crean y editan una actividad del programa ya no fijan a mano
 * cómo se mide (modo, meta, unidad) y llevan «¿cómo se acredita?» hasta el
 * servicio: el permiso del submódulo destino se exige también al cambiar sólo
 * la forma de acreditar, el vínculo inicial viaja con el alcance de quien crea y
 * los errores vuelven junto al campo.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGuardPermission = vi.hoisted(() => vi.fn())
const mockCan = vi.hoisted(() => vi.fn())
const mockUpdatePdtpActivity = vi.hoisted(() => vi.fn(async () => ({ programId: "prog-1" })))
const mockAddCatalogActivityToProgram = vi.hoisted(() => vi.fn(async () => ({ catalogActivityId: "cat-1", annualActivityId: "act-1", link: { linkId: "link-1", changed: true, fingerprint: "l1-x" } })))
const mockCreatePublished = vi.hoisted(() => vi.fn(async () => ({ catalogActivityId: "cat-2", annualActivityId: "act-2", code: "PDT-X-001", link: null })))
const mockDestinationOf = vi.hoisted(() => vi.fn(async () => "training" as string | null))
const mockRevalidatePath = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission: mockGuardPermission, can: mockCan }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all", ids: [] }) }))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  updatePdtpActivity: mockUpdatePdtpActivity,
  addPdtpActivity: vi.fn(),
  duplicatePdtpActivity: vi.fn(),
  batchUpdatePdtpActivities: vi.fn(),
  applyPdtpSchedulePresetToActivities: vi.fn(),
  retirePdtpActivity: vi.fn(),
  reorderPdtpActivities: vi.fn(),
  setPdtpActivityOverride: vi.fn(),
  deletePdtpActivityOverride: vi.fn(),
  reconcilePdtpDeclaredActor: vi.fn(),
  setPdtpActivityWorksiteAdjustment: vi.fn(),
  syncPdtpCphsHeadcountExclusionsForProgram: vi.fn(),
  PdtpScheduleConflictError: class PdtpScheduleConflictError extends Error {},
}))
vi.mock("@/lib/services/pdtp/catalog-activities", () => ({ adoptLatestCatalogRevision: vi.fn() }))
vi.mock("@/lib/services/pdtp/activity-creation", () => ({
  addCatalogActivityToProgram: mockAddCatalogActivityToProgram,
  createPublishedCatalogActivityAndAddToProgram: mockCreatePublished,
  PdtpCatalogCodeConflictError: class PdtpCatalogCodeConflictError extends Error {},
}))
vi.mock("@/lib/services/pdtp/activities", () => ({ getPdtpActivityDestinationConnectorKey: mockDestinationOf }))
vi.mock("@/lib/services/pdtp/instrument-links", () => ({
  pdtpLinkActorFromSession: (session: { user: { id: string; email?: string; permissions?: string[] } }) => ({
    userId: session.user.id,
    userEmail: session.user.email,
    access: { scope: "all", permissions: session.user.permissions ?? [] },
  }),
}))
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))

import { savePdtpProgramActivityAction, updatePdtpActivityAction } from "@/app/(app)/prevencion/pdtp/actions/activities"

const PERMISSIONS = ["prevention:pdtp:program:manage", "prevention:training:record", "admin:pdtp_catalog"]
const COURSE = { sourceType: "capacitacion_ocurrencia", sourceId: "cur-1", eventType: "close" } as const

function session(permissions: string[] = PERMISSIONS) {
  return { user: { id: "user-1", email: "prev@example.test", permissions } }
}

function createPayload(overrides: Record<string, unknown> = {}) {
  return {
    programId: "prog-1",
    source: { kind: "catalog", catalogActivityId: "cat-1" },
    responsibleSlug: "prf",
    scheduleMode: "on_demand",
    scheduleDefinition: { version: 1, kind: "on_demand", dueValue: 5, dueUnit: "day" },
    executionConfig: {
      destinationConnectorKey: "training",
      completionPolicy: "manual_confirmed",
      evidencePolicy: { required: false, acceptedKinds: [] },
    },
    ...overrides,
  }
}

function useSession(permissions: string[] = PERMISSIONS) {
  const current = session(permissions)
  mockGuardPermission.mockResolvedValue({ session: current })
  mockCan.mockImplementation((s: { user: { permissions: string[] } }, permission: string) => s.user.permissions.includes(permission))
}

beforeEach(() => {
  vi.clearAllMocks()
  mockDestinationOf.mockResolvedValue("training")
  useSession()
})

describe("savePdtpProgramActivityAction", () => {
  it("ya no fija modo, meta ni unidad: lo que la persona eligió llega al servicio", async () => {
    const measurement = { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 90, subjectSource: "dotacion" }
    const accreditation = { mode: "instrument", initialLink: { instrument: COURSE, worksiteId: null } }

    const result = await savePdtpProgramActivityAction(createPayload({ measurement, accreditation }))

    expect(result.ok).toBe(true)
    const call = mockAddCatalogActivityToProgram.mock.calls[0] as unknown as [{ execution: Record<string, unknown> }, Record<string, unknown>]
    const [{ execution }, actor] = call
    expect(execution).toMatchObject({ measurement, accreditation })
    for (const fixed of ["indicatorMode", "targetValue", "targetUnit"]) expect(execution).not.toHaveProperty(fixed)
    // El vínculo inicial viaja con el alcance y los permisos de quien crea.
    expect(actor).toMatchObject({ userId: "user-1", access: { scope: "all", permissions: PERMISSIONS } })
    expect(result.data).toMatchObject({ annualActivityId: "act-1", link: { linkId: "link-1", changed: true } })
    expect(mockRevalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/prog-1/habilitacion")
  })

  it("sin accreditation ni measurement no inventa ninguno (el servicio aplica los históricos)", async () => {
    await savePdtpProgramActivityAction(createPayload())
    const call = mockAddCatalogActivityToProgram.mock.calls[0] as unknown as [{ execution: Record<string, unknown> }]
    expect(call[0].execution.measurement).toBeUndefined()
    expect(call[0].execution.accreditation).toBeUndefined()
  })

  it("exige el permiso de configurar el submódulo destino", async () => {
    useSession(["prevention:pdtp:program:manage"])
    const result = await savePdtpProgramActivityAction(createPayload({ accreditation: { mode: "manual" } }))
    expect(result).toMatchObject({ ok: false, message: "No tienes permiso para configurar el submódulo seleccionado." })
    expect(mockAddCatalogActivityToProgram).not.toHaveBeenCalled()
  })

  it("una actividad de catálogo nueva sigue exigiendo admin:pdtp_catalog", async () => {
    useSession(["prevention:pdtp:program:manage", "prevention:training:record"])
    const result = await savePdtpProgramActivityAction(createPayload({
      source: { kind: "new", code: "PDT-X-001", title: "Capacitar", description: "Descripción", executionGuidance: "Guía" },
    }))
    expect(result.ok).toBe(false)
    expect(mockCreatePublished).not.toHaveBeenCalled()
  })

  it("acepta una actividad nueva sólo con el título: el servicio completa lo demás", async () => {
    const result = await savePdtpProgramActivityAction(createPayload({
      source: { kind: "new", code: "", title: "Capacitar", description: "  " },
    }))
    expect(result.ok).toBe(true)
    const call = mockCreatePublished.mock.calls[0] as unknown as [{ definition: Record<string, unknown> }]
    expect(call[0].definition.title).toBe("Capacitar")
    for (const field of ["code", "description", "executionGuidance"]) expect(call[0].definition[field]).toBeUndefined()
  })

  it("un código escrito con mal formato sigue marcando el campo", async () => {
    const result = await savePdtpProgramActivityAction(createPayload({ source: { kind: "new", code: "PDT-", title: "Capacitar" } }))
    expect(result.fieldErrors?.code?.[0]).toBe("Usa el formato PDT-AREA-ACCION")
    expect(mockCreatePublished).not.toHaveBeenCalled()
  })

  it("devuelve cada error junto a su campo", async () => {
    const result = await savePdtpProgramActivityAction(createPayload({
      measurement: { indicatorMode: "coverage" },
      accreditation: { mode: "native_event" },
    }))
    expect(result.ok).toBe(false)
    expect(result.message).toBe("Revisa los campos marcados.")
    expect(result.fieldErrors?.subjectSource?.[0]).toMatch(/población/)
    expect(result.fieldErrors?.targetValue?.[0]).toMatch(/meta de cobertura/)
    expect(result.fieldErrors?.completionEventKey?.[0]).toMatch(/Elige el evento/)
    expect(mockAddCatalogActivityToProgram).not.toHaveBeenCalled()
  })

  it("si el servicio rechaza el vínculo inicial, la persona ve el motivo", async () => {
    mockAddCatalogActivityToProgram.mockRejectedValueOnce(new Error("Esa faena no forma parte del programa de esta actividad."))
    const result = await savePdtpProgramActivityAction(createPayload({ accreditation: { mode: "instrument", initialLink: { instrument: COURSE, worksiteId: "ws-9" } } }))
    expect(result).toMatchObject({ ok: false, message: "Esa faena no forma parte del programa de esta actividad." })
  })
})

describe("updatePdtpActivityAction", () => {
  it("cambiar sólo cómo se acredita exige el permiso del destino que la actividad ya tiene", async () => {
    useSession(["prevention:pdtp:program:manage"])
    const denied = await updatePdtpActivityAction({ activityId: "act-1", accreditation: { mode: "manual" } })
    expect(denied).toMatchObject({ ok: false, message: "No tienes permiso para configurar el submódulo seleccionado." })
    expect(mockDestinationOf).toHaveBeenCalledWith("act-1")
    expect(mockUpdatePdtpActivity).not.toHaveBeenCalled()

    useSession()
    const allowed = await updatePdtpActivityAction({ activityId: "act-1", accreditation: { mode: "manual" } })
    expect(allowed.ok).toBe(true)
    expect(mockUpdatePdtpActivity).toHaveBeenCalledWith(expect.objectContaining({ activityId: "act-1", accreditation: expect.objectContaining({ mode: "manual" }) }), "user-1")
    expect(mockRevalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/prog-1/habilitacion")
  })

  it("un cambio que no toca la acreditación no consulta el destino ni pide permisos de submódulo", async () => {
    useSession(["prevention:pdtp:program:manage"])
    const result = await updatePdtpActivityAction({ activityId: "act-1", evidenceRequirement: "Registro" })
    expect(result.ok).toBe(true)
    expect(mockDestinationOf).not.toHaveBeenCalled()
  })

  it("la medición llega entera al servicio, que conserva lo que falte", async () => {
    await updatePdtpActivityAction({ activityId: "act-1", measurement: { indicatorMode: "coverage", targetValue: "75", subjectSource: "dotacion" } })
    expect(mockUpdatePdtpActivity).toHaveBeenCalledWith(
      expect.objectContaining({ measurement: expect.objectContaining({ indicatorMode: "coverage", targetValue: 75, subjectSource: "dotacion" }) }),
      "user-1",
    )
  })

  it("no acepta un vínculo inicial al editar y lo dice junto al campo", async () => {
    const result = await updatePdtpActivityAction({ activityId: "act-1", accreditation: { mode: "instrument", initialLink: { instrument: COURSE } } })
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.initialLink?.[0]).toMatch(/usa «Vincular»/)
    expect(mockUpdatePdtpActivity).not.toHaveBeenCalled()
  })

  it("corregir el texto exige además admin:pdtp_catalog", async () => {
    const text = { title: "Capacitar", description: "Descripción", executionGuidance: "Guía" }
    useSession(["prevention:pdtp:program:manage"])
    const denied = await updatePdtpActivityAction({ activityId: "act-1", text })
    expect(denied).toMatchObject({ ok: false, message: expect.stringMatching(/No tienes permiso para corregir el texto/) })
    expect(mockUpdatePdtpActivity).not.toHaveBeenCalled()

    useSession(["prevention:pdtp:program:manage", "admin:pdtp_catalog"])
    const allowed = await updatePdtpActivityAction({ activityId: "act-1", text })
    expect(allowed.ok).toBe(true)
    expect(mockUpdatePdtpActivity).toHaveBeenCalledWith(expect.objectContaining({ text }), "user-1")
    expect(mockRevalidatePath).toHaveBeenCalledWith("/admin/pdtp-catalogos")
  })
})
