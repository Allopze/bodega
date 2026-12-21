/**
 * Acciones de vinculación actividad ↔ instrumento: permisos de entrada,
 * validación de lo que llega del cliente, traducción de errores del contrato y
 * qué pantallas se refrescan. Las reglas de negocio las prueba el servicio
 * (`lib/__tests__/pdtp-instrument-links.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const guardAnyPermission = vi.hoisted(() => vi.fn())
const coverage = vi.hoisted(() => vi.fn())
const revalidatePath = vi.hoisted(() => vi.fn())
const service = vi.hoisted(() => ({
  applyPdtpLinkBatch: vi.fn(),
  describePdtpFactImputation: vi.fn(),
  getPdtpLinkRevalidationFacts: vi.fn(),
  linkPdtpInstrument: vi.fn(),
  listPdtpLinksForInstrument: vi.fn(),
  listPdtpProgramIdsOfActivities: vi.fn(),
  pdtpLinkActorFromSession: vi.fn(),
  previewPdtpLinkBatch: vi.fn(),
  replacePdtpInstrumentLink: vi.fn(),
  searchPdtpActivitiesForInstrument: vi.fn(),
  unlinkPdtpInstrument: vi.fn(),
}))
const catalog = vi.hoisted(() => ({ searchPdtpInstruments: vi.fn(), describePdtpInstrument: vi.fn(), loadPdtpInstrumentOwnWorksite: vi.fn() }))
const overviewLoader = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission, guardAnyPermission }))
vi.mock("@/lib/services/pdtp/fulfillment", () => ({ assertPdtpFulfillmentCoverage: coverage }))
vi.mock("next/cache", () => ({ revalidatePath, revalidateTag: vi.fn() }))
vi.mock("@/lib/services/pdtp/instrument-links", () => service)
vi.mock("@/lib/services/pdtp/instrument-catalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/pdtp/instrument-catalog")>()),
  searchPdtpInstruments: catalog.searchPdtpInstruments,
  describePdtpInstrument: catalog.describePdtpInstrument,
  loadPdtpInstrumentOwnWorksite: catalog.loadPdtpInstrumentOwnWorksite,
}))
vi.mock("@/lib/services/pdtp/link-state", () => ({ loadPdtpActivityLinkOverview: overviewLoader }))
vi.mock("@/db", () => ({ db: {} }))

import {
  PdtpLinkConflictError,
  PdtpLinkForbiddenError,
  PdtpLinkValidationError,
} from "@/lib/services/pdtp/instrument-links-contract"
import {
  applyPdtpLinkBatchAction,
  getPdtpActivityLinkOverviewAction,
  getPdtpFactImputationAction,
  getPdtpInstrumentLinksAction,
  linkPdtpInstrumentAction,
  previewPdtpLinkBatchAction,
  replacePdtpInstrumentLinkAction,
  searchPdtpActivitiesForInstrumentAction,
  searchPdtpInstrumentsAction,
  unlinkPdtpInstrumentAction,
} from "./instrument-links"

const COURSE = { sourceType: "capacitacion_ocurrencia", sourceId: "course-1", eventType: "close" as const }
const ACTOR = { userId: "u1", access: { scope: "all" as const, permissions: ["prevention:pdtp:program:manage", "prevention:training:record"] } }
const session = { user: { id: "u1" } }

beforeEach(() => {
  vi.clearAllMocks()
  guardPermission.mockResolvedValue({ session, error: null })
  guardAnyPermission.mockResolvedValue({ session, error: null })
  catalog.loadPdtpInstrumentOwnWorksite.mockResolvedValue(null)
  service.pdtpLinkActorFromSession.mockReturnValue(ACTOR)
  service.listPdtpProgramIdsOfActivities.mockResolvedValue(["prog-1"])
})

describe("permisos de entrada", () => {
  it("las consultas exigen ver el programa de trabajo y las escrituras administrarlo", async () => {
    const denied = { ok: false, message: "No tienes permisos para realizar esta acción" }
    guardPermission.mockResolvedValue({ session: null, error: denied })

    await expect(searchPdtpInstrumentsAction({ connectorKey: "training" })).resolves.toEqual(denied)
    expect(guardPermission).toHaveBeenLastCalledWith("prevention:pdtp:view")
    await expect(linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE })).resolves.toEqual(denied)
    expect(guardPermission).toHaveBeenLastCalledWith("prevention:pdtp:program:manage")
    await expect(unlinkPdtpInstrumentAction({ linkId: "l1", reason: "motivo suficiente" })).resolves.toEqual(denied)
    await expect(replacePdtpInstrumentLinkAction({ linkId: "l1", instrument: COURSE, reason: "motivo suficiente" })).resolves.toEqual(denied)
    await expect(applyPdtpLinkBatchAction({ rows: [], reason: "motivo suficiente" })).resolves.toEqual(denied)
    await expect(previewPdtpLinkBatchAction([])).resolves.toEqual(denied)
    await expect(getPdtpActivityLinkOverviewAction("a1")).resolves.toEqual(denied)
    await expect(getPdtpInstrumentLinksAction(COURSE)).resolves.toEqual(denied)
    await expect(searchPdtpActivitiesForInstrumentAction({ instrument: COURSE })).resolves.toEqual(denied)
    expect(service.linkPdtpInstrument).not.toHaveBeenCalled()
    expect(service.unlinkPdtpInstrument).not.toHaveBeenCalled()
  })
})

describe("validación de la entrada", () => {
  it("rechaza lo que no cumple el formato sin llegar al servicio", async () => {
    const invalidInstrument = await linkPdtpInstrumentAction({ activityId: "a1", instrument: { ...COURSE, eventType: "inventado" as never } })
    expect(invalidInstrument.ok).toBe(false)
    const invalidDate = await linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE, validFrom: "mañana" })
    expect(invalidDate).toMatchObject({ ok: false })
    const noActivity = await linkPdtpInstrumentAction({ activityId: "", instrument: COURSE })
    expect(noActivity.ok).toBe(false)
    const hugeBatch = await previewPdtpLinkBatchAction(Array.from({ length: 201 }, () => ({ activityId: "a", instrument: COURSE })))
    expect(hugeBatch).toMatchObject({ ok: false, message: expect.stringContaining("200") })
    expect(service.linkPdtpInstrument).not.toHaveBeenCalled()
    expect(service.previewPdtpLinkBatch).not.toHaveBeenCalled()
  })
})

describe("escrituras", () => {
  it("vincula con el actor de la sesión y refresca el programa, su centro, su editor y la pantalla del instrumento", async () => {
    service.linkPdtpInstrument.mockResolvedValue({ linkId: "l1", changed: true, fingerprint: "l1-abc" })

    const result = await linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE, worksiteId: "ws-1", expectedFingerprint: "l0-0" })

    expect(result).toEqual({ ok: true, data: { linkId: "l1", changed: true, fingerprint: "l1-abc" } })
    expect(service.linkPdtpInstrument).toHaveBeenCalledWith(expect.objectContaining({ activityId: "a1", instrument: COURSE, worksiteId: "ws-1" }), ACTOR)
    const paths = revalidatePath.mock.calls.map(([path]) => path)
    expect(paths).toEqual(expect.arrayContaining([
      "/prevencion/pdtp/prog-1",
      "/prevencion/pdtp/prog-1/habilitacion",
      "/prevencion/pdtp/prog-1/editar",
      "/prevencion/capacitacion",
    ]))
    expect(paths).not.toContain("/prevencion/pdtp")
  })

  it("el conflicto de huella vuelve con conflict: true y el resto de los errores del contrato, sólo con el mensaje", async () => {
    service.linkPdtpInstrument.mockRejectedValueOnce(new PdtpLinkConflictError())
    await expect(linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE })).resolves.toMatchObject({ ok: false, conflict: true, message: expect.stringContaining("cambiaron") })

    service.linkPdtpInstrument.mockRejectedValueOnce(new PdtpLinkForbiddenError("No tienes permiso para configurar Capacitación."))
    await expect(linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE })).resolves.toEqual({ ok: false, message: "No tienes permiso para configurar Capacitación." })

    service.linkPdtpInstrument.mockRejectedValueOnce(new PdtpLinkValidationError("El mes de enero de 2026 está cerrado."))
    await expect(linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE })).resolves.toEqual({ ok: false, message: "El mes de enero de 2026 está cerrado." })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("un error inesperado no expone detalles de la base", async () => {
    service.linkPdtpInstrument.mockRejectedValueOnce(Object.assign(new Error("Failed query: select * from secret"), { query: "select", cause: new Error("driver") }))
    const result = await linkPdtpInstrumentAction({ activityId: "a1", instrument: COURSE })
    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).not.toContain("secret")
  })

  it("desvincular y cambiar refrescan el programa del vínculo y las pantallas de los dos instrumentos", async () => {
    service.getPdtpLinkRevalidationFacts.mockResolvedValue({ programId: "prog-9", instrument: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" } })
    service.unlinkPdtpInstrument.mockResolvedValue({ linkId: "l1", changed: true, fingerprint: "l0-x" })
    service.replacePdtpInstrumentLink.mockResolvedValue({ linkId: "l2", changed: true, fingerprint: "l1-y" })

    await unlinkPdtpInstrumentAction({ linkId: "l1", reason: "Ya no corresponde a esta actividad." })
    expect(service.unlinkPdtpInstrument).toHaveBeenCalledWith(expect.objectContaining({ linkId: "l1" }), ACTOR)
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(expect.arrayContaining(["/prevencion/pdtp/prog-9/editar", "/prevencion/inspecciones/plantillas"]))

    revalidatePath.mockClear()
    await replacePdtpInstrumentLinkAction({ linkId: "l1", instrument: COURSE, reason: "Se cambia por el curso nuevo." })
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(expect.arrayContaining(["/prevencion/pdtp/prog-9", "/prevencion/inspecciones/plantillas", "/prevencion/capacitacion"]))
  })

  it("el lote rechazado devuelve las filas sin refrescar nada y el confirmado refresca los programas afectados", async () => {
    service.applyPdtpLinkBatch.mockResolvedValueOnce({ ok: false, rows: [{ status: "conflict" }] })
    const rejected = await applyPdtpLinkBatchAction({ rows: [{ activityId: "a1", instrument: COURSE, expectedFingerprint: "l0-0" }], reason: "Carga inicial de cursos." })
    expect(rejected).toEqual({ ok: true, data: { ok: false, rows: [{ status: "conflict" }] } })
    expect(revalidatePath).not.toHaveBeenCalled()

    service.applyPdtpLinkBatch.mockResolvedValueOnce({ ok: true, applied: 1, unchanged: 0 })
    const applied = await applyPdtpLinkBatchAction({ rows: [{ activityId: "a1", instrument: COURSE, expectedFingerprint: null }], reason: "Carga inicial de cursos." })
    expect(applied).toEqual({ ok: true, data: { ok: true, applied: 1, unchanged: 0 } })
    expect(service.applyPdtpLinkBatch).toHaveBeenLastCalledWith({ rows: [{ activityId: "a1", instrument: COURSE, expectedFingerprint: null }], reason: "Carga inicial de cursos." }, ACTOR)
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/pdtp/prog-1/habilitacion")
  })
})

describe("consultas", () => {
  it("la vista general de una actividad fuera del alcance responde con un mensaje, no con datos", async () => {
    overviewLoader.mockResolvedValueOnce(null)
    await expect(getPdtpActivityLinkOverviewAction("a1")).resolves.toEqual({ ok: false, message: "La actividad no existe o está fuera de tu alcance." })

    overviewLoader.mockResolvedValueOnce({ activityId: "a1" })
    await expect(getPdtpActivityLinkOverviewAction("a1")).resolves.toEqual({ ok: true, data: { activityId: "a1", canLinkAllWorksites: true } })
    expect(overviewLoader).toHaveBeenLastCalledWith("a1", "all", { permissions: ACTOR.access.permissions })
  })

  it("avisa a la interfaz si quien consulta puede vincular a todas las faenas, sin quitarle autoridad al servidor", async () => {
    const scoped = { ...ACTOR, access: { scope: ["ws-1"], permissions: ACTOR.access.permissions } }
    service.pdtpLinkActorFromSession.mockReturnValue(scoped)

    overviewLoader.mockResolvedValueOnce({ activityId: "a1" })
    await expect(getPdtpActivityLinkOverviewAction("a1")).resolves.toEqual({ ok: true, data: { activityId: "a1", canLinkAllWorksites: false } })
    expect(overviewLoader).toHaveBeenLastCalledWith("a1", ["ws-1"], { permissions: ACTOR.access.permissions })

    service.listPdtpLinksForInstrument.mockResolvedValue({ links: [], catalogBindings: [] })
    catalog.describePdtpInstrument.mockResolvedValue(null)
    await expect(getPdtpInstrumentLinksAction(COURSE)).resolves.toMatchObject({ ok: true, data: { canManage: true, canLinkAllWorksites: false } })
  })

  it("una actividad histórica pasa al cargador los problemas de la compuerta de SU actividad, con el alcance de la sesión", async () => {
    const own = { activityId: "a1", n: 90, activity: "Histórica", status: "permission_gap", reason: "Sin responsable que pueda registrar." }
    const other = { activityId: "a2", n: 91, activity: "Otra", status: "config_required", reason: "Otra actividad." }
    coverage.mockResolvedValue([own, other])
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: null, state: "configured" })
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: null, state: "invalid" })

    const result = await getPdtpActivityLinkOverviewAction("a1")

    expect(result).toMatchObject({ ok: true, data: { state: "invalid", canLinkAllWorksites: true } })
    expect(coverage).toHaveBeenCalledWith("prog-1", undefined, undefined)
    expect(overviewLoader).toHaveBeenCalledTimes(2)
    expect(overviewLoader).toHaveBeenLastCalledWith("a1", "all", { permissions: ACTOR.access.permissions, coverageIssues: [own] })

    // Con alcance limitado el informe sólo habla de sus faenas.
    service.pdtpLinkActorFromSession.mockReturnValue({ ...ACTOR, access: { scope: ["ws-1"], permissions: ACTOR.access.permissions } })
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: null })
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: null })
    await getPdtpActivityLinkOverviewAction("a1")
    expect(coverage).toHaveBeenLastCalledWith("prog-1", undefined, { worksiteIds: ["ws-1"] })
  })

  it("no consulta la compuerta si la actividad tiene modo explícito o no tiene problemas propios", async () => {
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: "instrument", state: "pending_link" })
    await getPdtpActivityLinkOverviewAction("a1")
    expect(coverage).not.toHaveBeenCalled()
    expect(overviewLoader).toHaveBeenCalledTimes(1)

    coverage.mockResolvedValue([{ activityId: "otra", n: 5, activity: "x", status: "config_required", reason: "x" }])
    overviewLoader.mockResolvedValueOnce({ activityId: "a1", programId: "prog-1", accreditationMode: null, state: "configured" })
    await expect(getPdtpActivityLinkOverviewAction("a1")).resolves.toMatchObject({ ok: true, data: { state: "configured" } })
    expect(coverage).toHaveBeenCalledTimes(1)
    expect(overviewLoader).toHaveBeenCalledTimes(2)
  })

  it("los vínculos del instrumento traen su faena propia cuando existe (un plan de emergencia) y sólo si el instrumento es visible", async () => {
    const PLAN = { sourceType: "emergencia", sourceId: "plan-1", eventType: "complete_drill" as const }
    service.listPdtpLinksForInstrument.mockResolvedValue({ links: [], catalogBindings: [] })
    catalog.describePdtpInstrument.mockResolvedValue({ ref: PLAN, name: "Plan Alfa" })
    catalog.loadPdtpInstrumentOwnWorksite.mockResolvedValue({ id: "ws-1", name: "Faena Alfa" })

    await expect(getPdtpInstrumentLinksAction(PLAN)).resolves.toMatchObject({ ok: true, data: { ownWorksite: { id: "ws-1", name: "Faena Alfa" } } })
    expect(catalog.loadPdtpInstrumentOwnWorksite).toHaveBeenCalledWith(PLAN)

    // Un instrumento que no es visible para quien consulta no revela su faena.
    catalog.loadPdtpInstrumentOwnWorksite.mockClear()
    catalog.describePdtpInstrument.mockResolvedValue(null)
    await expect(getPdtpInstrumentLinksAction(PLAN)).resolves.toMatchObject({ ok: true, data: { ownWorksite: null } })
    expect(catalog.loadPdtpInstrumentOwnWorksite).not.toHaveBeenCalled()

    // Un curso no pertenece a una faena.
    catalog.describePdtpInstrument.mockResolvedValue({ ref: COURSE })
    catalog.loadPdtpInstrumentOwnWorksite.mockResolvedValue(null)
    await expect(getPdtpInstrumentLinksAction(COURSE)).resolves.toMatchObject({ ok: true, data: { ownWorksite: null } })
  })

  it("los vínculos del instrumento dicen si quien consulta puede administrarlos y a quién pedírselo", async () => {
    service.listPdtpLinksForInstrument.mockResolvedValue({ links: [], catalogBindings: [] })
    // El instrumento mismo viaja aunque no tenga vínculos, con el alcance de la
    // sesión: la sección lo usa para explicar qué pasará al vincular.
    catalog.describePdtpInstrument.mockResolvedValue(null)

    const allowed = await getPdtpInstrumentLinksAction(COURSE)
    expect(allowed).toEqual({ ok: true, data: { links: [], catalogBindings: [], instrument: null, ownWorksite: null, canManage: true, manageHint: null, canLinkAllWorksites: true } })
    expect(catalog.describePdtpInstrument).toHaveBeenCalledWith(COURSE, ACTOR.access)

    service.pdtpLinkActorFromSession.mockReturnValue({ ...ACTOR, access: { scope: "all", permissions: ["prevention:pdtp:view", "prevention:pdtp:program:manage"] } })
    const noConfigure = await getPdtpInstrumentLinksAction(COURSE)
    expect(noConfigure).toMatchObject({ ok: true, data: { canManage: false, manageHint: "Pídeselo a quien configura Capacitación." } })

    service.pdtpLinkActorFromSession.mockReturnValue({ ...ACTOR, access: { scope: "all", permissions: ["prevention:pdtp:view"] } })
    const noManage = await getPdtpInstrumentLinksAction(COURSE)
    expect(noManage).toMatchObject({ ok: true, data: { canManage: false, manageHint: expect.stringContaining("programa de trabajo") } })
  })

  it("las búsquedas pasan el actor y el alcance de la sesión, no los del cliente", async () => {
    catalog.searchPdtpInstruments.mockResolvedValue({ items: [], page: 1, hasMore: false })
    await searchPdtpInstrumentsAction({ connectorKey: "training", query: "manejo" })
    expect(catalog.searchPdtpInstruments).toHaveBeenCalledWith(expect.objectContaining({ connectorKey: "training", query: "manejo", worksiteId: null }), ACTOR.access)

    service.searchPdtpActivitiesForInstrument.mockResolvedValue({ items: [], page: 1, hasMore: false })
    await searchPdtpActivitiesForInstrumentAction({ instrument: COURSE, state: "pending_link", year: 2026 })
    expect(service.searchPdtpActivitiesForInstrument).toHaveBeenCalledWith(expect.objectContaining({ instrument: COURSE, state: "pending_link", year: 2026 }), ACTOR)
  })
})

describe("a qué compromiso se imputa un hecho", () => {
  const input = { instrument: COURSE, worksiteId: "ws-1", date: "2026-12-21" }
  const IMPUTATION = [{ activityId: "a1", programId: "prog-1", programYear: 2026, n: 3, title: "Capacitar", href: null }]

  it("lo ve quien puede ver el programa o quien ejecuta en el submódulo del instrumento", async () => {
    service.describePdtpFactImputation.mockResolvedValue(IMPUTATION)

    const result = await getPdtpFactImputationAction(input)

    expect(result).toEqual({ ok: true, data: { activities: IMPUTATION } })
    // Curso → Capacitación: ver el programa O registrar capacitación (el operador de terreno no ve el programa).
    expect(guardAnyPermission).toHaveBeenCalledWith(["prevention:pdtp:view", "prevention:training:record"])
    expect(service.describePdtpFactImputation).toHaveBeenCalledWith(input, ACTOR.access)

    await getPdtpFactImputationAction({ instrument: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" }, worksiteId: "ws-1" })
    expect(guardAnyPermission).toHaveBeenLastCalledWith(["prevention:pdtp:view", "prevention:inspections:execute"])
  })

  it("sin ninguno de los dos permisos no consulta nada, y una clase desconocida sólo admite el de ver el programa", async () => {
    const denied = { ok: false, message: "No tienes permisos para realizar esta acción" }
    guardAnyPermission.mockResolvedValueOnce({ session: null, error: denied })
    await expect(getPdtpFactImputationAction(input)).resolves.toEqual(denied)
    expect(service.describePdtpFactImputation).not.toHaveBeenCalled()

    service.describePdtpFactImputation.mockResolvedValue([])
    await getPdtpFactImputationAction({ instrument: { sourceType: "inventado", sourceId: "x", eventType: "close" }, worksiteId: "ws-1" })
    expect(guardAnyPermission).toHaveBeenLastCalledWith(["prevention:pdtp:view"])
  })

  it("valida la entrada después de autenticar y no llega al servicio con una entrada inválida", async () => {
    const bad = await getPdtpFactImputationAction({ instrument: COURSE, worksiteId: "" })
    expect(bad.ok).toBe(false)
    const badDate = await getPdtpFactImputationAction({ instrument: COURSE, worksiteId: "ws-1", date: "mañana" })
    expect(badDate.ok).toBe(false)
    expect(guardAnyPermission).toHaveBeenCalled()
    expect(service.describePdtpFactImputation).not.toHaveBeenCalled()
  })

  it("traduce los errores del servicio a un mensaje", async () => {
    service.describePdtpFactImputation.mockRejectedValueOnce(new PdtpLinkValidationError("La fecha del hecho no es válida."))
    await expect(getPdtpFactImputationAction(input)).resolves.toEqual({ ok: false, message: "La fecha del hecho no es válida." })
  })
})
