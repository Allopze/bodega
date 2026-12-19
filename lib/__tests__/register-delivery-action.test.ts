/**
 * Unit tests for registerWorkerDelivery / registerDelivery actions.
 *
 * Covers permission guard and scope enforcement for the deliveries flow.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import type { Session } from "next-auth"
import {
  addDaysToPlainDate,
  todayInChile,
} from "@/lib/utils"

const mockAuthFn = vi.hoisted(() => vi.fn())
const mockRegisterWorkerStock = vi.hoisted(() => vi.fn())

// El guard de módulo consulta `system_settings` en cada verificación de permiso
// (CO-007). Sin este mock la consulta falla y `requirePermission` se lee como
// "sin permisos", dejando estas pruebas verdes-por-la-razón-equivocada.
vi.mock("@/lib/services/module-toggles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/module-toggles")>()),
  assertPermissionModuleEnabled: vi.fn(async () => {}),
  assertRouteModuleEnabled: vi.fn(async () => {}),
  getNavigationToggleState: vi.fn(async () => ({ enabledModuleIds: new Set<string>(), disabledSubmoduleHrefs: new Set<string>() })),
}))

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuthFn }))
vi.mock("@/lib/services/deliveries", () => ({
  registerWorkerStockDeliveryOnce: mockRegisterWorkerStock,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
// Los avisos (certificación, capacitación) leen la base: aquí no hay.
const mockAdvisories = vi.hoisted(() => vi.fn(async (): Promise<import("@/lib/services/epp-delivery-advisories").DeliveryAdvisories> => ({ uncertified: [], newFamilies: [], trainingPending: false })))
vi.mock("@/lib/services/epp-delivery-advisories", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/epp-delivery-advisories")>()),
  getDeliveryAdvisories: mockAdvisories,
}))

import { registerWorkerDeliveryAction } from "@/app/(app)/entregas/actions"
import { earliestDeliveryDate, MAX_DELIVERY_BACKDATING_DAYS } from "@/lib/validation/operations"

const SIGNATURE_MESSAGE = "Falta la firma de la persona que recibe: fírmala en pantalla, sube el impreso firmado o indica por qué no pudo firmar."

function makeSession(overrides: Partial<Session["user"]> = {}): Session {
  return {
    expires: "2099-01-01",
    user: {
      id: "user-1",
      email: "op@test.cl",
      name: "Operador",
      roles: ["solicitante_faena"],
      permissions: ["deliveries:create"],
      worksiteIds: ["ws-1"],
      primaryWorksiteId: "ws-1",
      avatarColor: "#000",
      isActive: true,
      ...overrides,
    },
  }
}

function makeFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData()
  fd.set("sourceWorksiteId", "ws-1")
  fd.set("workerId", "w-1")
  fd.set("itemsJson", JSON.stringify([{ productId: "prod-1", quantity: 2, requestItemId: "ri-1" }]))
  // PER-09: la entrega a una persona lleva la firma de quien recibe («no pudo firmar» también cuenta).
  fd.set("firmaTrabajador.method", "no_pudo_firmar")
  fd.set("firmaTrabajador.signerName", "Andrea Rojas")
  fd.set("firmaTrabajador.unableReason", "No pudo firmar en pantalla")
  for (const [k, v] of Object.entries(overrides)) {
    if (v === "") fd.delete(k)
    else fd.set(k, v)
  }
  return fd
}

describe("registerWorkerDeliveryAction", () => {
  beforeEach(() => { vi.clearAllMocks() })

  it("returns error if user lacks permission", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession({ permissions: [] }))
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(false)
    expect(res.message).toMatch(/permisos/i)
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  it("returns error if workerId is missing", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const fd = makeFormData({ workerId: "" })
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Revisa los datos")
    expect(res.fieldErrors?.workerId).toBeDefined()
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  it("returns error if a product quantity is invalid", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const fd = makeFormData({ itemsJson: JSON.stringify([{ productId: "prod-1", quantity: 0 }]) })
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Revisa los datos")
    expect(res.fieldErrors?.items).toBeDefined()
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  it("propagates service error", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockRejectedValueOnce(new Error("Stock insuficiente"))
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Stock insuficiente")
  })

  it("registers delivery successfully", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-1", replayed: false })
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(true)
    expect(mockRegisterWorkerStock).toHaveBeenCalledOnce()
    // El id vuelve para que el historial resalte la entrega nueva («Aquí quedó»).
    expect(res.data?.id).toBe("del-1")
  })

  it("pasa el id de envío y, si era un reintento ya registrado, lo dice sin volver a descontar", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-previa", replayed: true })
    const res = await registerWorkerDeliveryAction(
      { ok: false, message: "" },
      makeFormData({ clientSubmissionId: "V1StGXR8_Z5jdHi6B-myT" }),
    )
    expect(mockRegisterWorkerStock).toHaveBeenCalledWith(
      expect.objectContaining({ clientSubmissionId: "V1StGXR8_Z5jdHi6B-myT" }),
      expect.anything(),
      expect.anything(),
    )
    expect(res.ok).toBe(true)
    expect(res.message).toMatch(/ya estaba registrada/)
    // Un reintento resalta la entrega que ya existía, no una nueva.
    expect(res.data?.id).toBe("del-previa")
  })

  it("rejects worksite outside user scope", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession({ worksiteIds: ["ws-other"] }))
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(false)
    expect(res.message).toMatch(/acceso|faena/i)
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  /*
   * ENT-003 (auditoría 2026-09-14): esta prueba afirmaba lo contrario —usaba
   * −365 días y consagraba que *cualquier* fecha pasada llegaba al servicio—.
   * La retroactividad sigue existiendo, porque un comprobante en papel llega
   * tarde, pero ahora está acotada; la fecha de este caso queda dentro del
   * plazo, y el rechazo del año entero está en la prueba siguiente.
   */
  it("deja pasar al servicio una fecha retroactiva dentro del plazo", async () => {
    const backdate = addDaysToPlainDate(todayInChile(), -30)
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-1", replayed: false })
    const res = await registerWorkerDeliveryAction(
      { ok: false, message: "" },
      makeFormData({ deliveredAt: backdate }),
    )
    expect(res.ok).toBe(true)
    expect(mockRegisterWorkerStock).toHaveBeenCalledWith(
      expect.objectContaining({ deliveredAt: backdate }),
      expect.anything(),
      // GDI-002: tercer argumento — el colector del aviso de stock en tránsito.
      expect.objectContaining({ onInTransitWarning: expect.any(Function) }),
    )
  })

  /*
   * ENT-003: antes esto entraba sin más y quedaba fechado en un período ya
   * informado, acreditando allí la actividad N°62 del PDTP —que cuelga de esta
   * misma fecha—.
   */
  it("rechaza una fecha de entrega más antigua que el plazo de retroactividad", async () => {
    const tooOld = addDaysToPlainDate(todayInChile(), -(MAX_DELIVERY_BACKDATING_DAYS + 1))
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData({ deliveredAt: tooOld }))
    expect(res.ok).toBe(false)
    // Accionable: dice desde qué fecha se admite y qué hacer si es más vieja.
    expect(res.fieldErrors?.deliveredAt?.[0]).toContain(earliestDeliveryDate())
    expect(res.fieldErrors?.deliveredAt?.[0]).toContain("explica el desfase en las notas")
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  /** El límite es inclusivo: el día exacto del borde sigue siendo válido. */
  it("acepta la fecha exacta del borde de retroactividad", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-borde", replayed: false })
    const res = await registerWorkerDeliveryAction(
      { ok: false, message: "" },
      makeFormData({ deliveredAt: earliestDeliveryDate() }),
    )
    expect(res.ok).toBe(true)
  })

  // El `max` del selector es sólo UX: el rechazo real vive acá.
  it("rejects a future delivery date", async () => {
    const today = todayInChile()
    const deliveredAt = addDaysToPlainDate(today, 1)
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData({ deliveredAt }))
    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.deliveredAt).toBeDefined()
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  /* PER-09: sin firma de la persona que recibe la entrega se rechaza. */
  it("sin firma deja decidir al servicio, que la exige sólo si la entrega lleva EPP", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockRejectedValueOnce(new Error(SIGNATURE_MESSAGE))
    const fd = makeFormData()
    for (const key of ["method", "signerName", "unableReason"]) fd.delete(`firmaTrabajador.${key}`)
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, fd)
    expect(mockRegisterWorkerStock).toHaveBeenCalledWith(
      expect.objectContaining({ signature: null, requireSignature: true }),
      expect.anything(),
      expect.anything(),
    )
    expect(res.ok).toBe(false)
    expect(res.message).toBe(SIGNATURE_MESSAGE)
  })

  it("entrega la firma al servicio y le pide exigirla", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-1", replayed: false })
    await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(mockRegisterWorkerStock).toHaveBeenCalledWith(
      expect.objectContaining({
        signature: expect.objectContaining({ method: "no_pudo_firmar", signerName: "Andrea Rojas" }),
        requireSignature: true,
        initialLoad: false,
      }),
      expect.anything(),
      expect.anything(),
    )
  })

  /* FR-14: carga inicial. */
  it("la casilla «Carga inicial» no sirve a quien no gestiona EPP ni anula entregas", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData({ initialLoad: "on" }))
    expect(res.ok).toBe(false)
    expect(res.message).toMatch(/carga inicial/i)
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  it("una carga inicial con permiso pasa sin tope de 90 días y sin firma", async () => {
    const old = addDaysToPlainDate(todayInChile(), -400)
    mockAuthFn.mockResolvedValueOnce(makeSession({ permissions: ["deliveries:create", "prevention:epp:manage"] }))
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-carga", replayed: false })
    const fd = makeFormData({ initialLoad: "on", deliveredAt: old })
    for (const key of ["method", "signerName", "unableReason"]) fd.delete(`firmaTrabajador.${key}`)
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, fd)
    expect(res.ok).toBe(true)
    expect(res.message).toMatch(/carga inicial/i)
    expect(mockRegisterWorkerStock).toHaveBeenCalledWith(
      expect.objectContaining({ initialLoad: true, deliveredAt: old, signature: null }),
      expect.anything(),
      expect.anything(),
    )
  })

  it("una carga inicial tampoco puede fecharse en el futuro", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession({ permissions: ["deliveries:create", "deliveries:void"] }))
    const res = await registerWorkerDeliveryAction(
      { ok: false, message: "" },
      makeFormData({ initialLoad: "on", deliveredAt: addDaysToPlainDate(todayInChile(), 1) }),
    )
    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.deliveredAt).toBeDefined()
    expect(mockRegisterWorkerStock).not.toHaveBeenCalled()
  })

  it("agrega los avisos de certificación y capacitación al mensaje de éxito", async () => {
    mockAuthFn.mockResolvedValueOnce(makeSession())
    mockRegisterWorkerStock.mockResolvedValueOnce({ deliveryId: "del-1", replayed: false })
    mockAdvisories.mockResolvedValueOnce({
      uncertified: [{ productId: "prod-1", productName: "Casco" }],
      newFamilies: [{ familyId: "fam-1", familyName: "Casco" }],
      trainingPending: true,
    })
    const res = await registerWorkerDeliveryAction({ ok: false, message: "" }, makeFormData())
    expect(res.ok).toBe(true)
    expect(res.message).toContain("EPP sin certificación registrada: Casco")
    expect(res.message).toContain("Capacitación de EPP pendiente (art. 13 DS 44)")
  })
})
