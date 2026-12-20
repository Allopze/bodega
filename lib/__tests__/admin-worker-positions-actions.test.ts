import { beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())
const mockCreatePosition = vi.hoisted(() => vi.fn())
const mockUpdatePosition = vi.hoisted(() => vi.fn())
const mockAddAlias = vi.hoisted(() => vi.fn())
const mockRemoveAlias = vi.hoisted(() => vi.fn())
const mockReplaceCapabilities = vi.hoisted(() => vi.fn())
const mockMergePositions = vi.hoisted(() => vi.fn())
const mockCreateCapability = vi.hoisted(() => vi.fn())
const mockUpdateCapability = vi.hoisted(() => vi.fn())
const actualDomainError = vi.hoisted(() => class WorkerPositionDomainError extends Error {
  code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
    this.name = "WorkerPositionDomainError"
  }
})

vi.mock("@/lib/auth/can", () => ({ requirePermission: mockRequirePermission }))
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/services/worker-positions", () => ({
  createWorkerPosition: mockCreatePosition,
  updateWorkerPosition: mockUpdatePosition,
  addWorkerPositionAlias: mockAddAlias,
  removeWorkerPositionAlias: mockRemoveAlias,
  replaceWorkerPositionCapabilities: mockReplaceCapabilities,
  mergeWorkerPositions: mockMergePositions,
  createWorkerCapability: mockCreateCapability,
  updateWorkerCapability: mockUpdateCapability,
  WorkerPositionDomainError: actualDomainError,
}))

import {
  addWorkerPositionAliasAction,
  mergeWorkerPositionsAction,
  createWorkerPositionAction,
  reviewWorkerPositionAction,
  toggleWorkerPositionActiveAction,
  updateWorkerCapabilityAction,
  updateWorkerPositionAction,
} from "@/app/(app)/admin/cargos/actions"
import type { ActionState } from "@/lib/form-state"

const previous: ActionState = { ok: false }

function session() {
  return {
    user: {
      id: "user-1",
      email: "prevencion@test.cl",
      permissions: ["admin:worker_positions"],
    },
  }
}

describe("acciones del catálogo de cargos", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockRequirePermission.mockResolvedValue(session())
  })

  it("protege cada mutación con admin:worker_positions", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("forbidden"))
    const result = await createWorkerPositionAction(previous, new FormData())

    expect(result).toEqual({ ok: false, message: "Sin permisos para administrar cargos." })
    expect(mockCreatePosition).not.toHaveBeenCalled()
  })

  it("crea un cargo y sus capacidades en una sola acción visible", async () => {
    mockCreatePosition.mockResolvedValue({
      id: "pos-conductor",
      code: "CONDUCTOR",
      name: "Conductor",
      isActive: true,
      needsReview: false,
    })
    const form = new FormData()
    form.set("code", "CONDUCTOR")
    form.set("name", "Conductor")
    form.append("capabilityIds", "cap-drive")
    form.append("capabilityIds", "cap-equipment")

    const result = await createWorkerPositionAction(previous, form)

    // El id vuelve para que el catálogo resalte el cargo nuevo («Aquí quedó»).
    expect(result).toEqual({ ok: true, message: "Cargo Conductor creado.", data: { id: "pos-conductor" } })
    expect(mockCreatePosition).toHaveBeenCalledWith({
      code: "CONDUCTOR",
      name: "Conductor",
      isActive: true,
      needsReview: false,
      requiredLicenseClasses: [],
    })
    expect(mockReplaceCapabilities).toHaveBeenCalledWith({
      positionId: "pos-conductor",
      capabilityIds: ["cap-drive", "cap-equipment"],
      actorUserId: "user-1",
    })
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "worker_position",
      entityId: "pos-conductor",
    }))
  })

  it("crea el cargo con las clases de licencia que exige, leídas con getAll", async () => {
    mockCreatePosition.mockResolvedValue({
      id: "pos-camion", code: "CAMION", name: "Conductor de camión",
      isActive: true, needsReview: false, requiredLicenseClasses: ["A4", "A5"],
    })
    const form = new FormData()
    form.set("code", "CAMION")
    form.set("name", "Conductor de camión")
    // El formulario manda además un valor vacío como marca del campo.
    form.append("requiredLicenseClasses", "")
    form.append("requiredLicenseClasses", "A4")
    form.append("requiredLicenseClasses", "A5")
    form.append("requiredLicenseClasses", "A4")

    const result = await createWorkerPositionAction(previous, form)

    expect(result.ok).toBe(true)
    expect(mockCreatePosition).toHaveBeenCalledWith(expect.objectContaining({
      requiredLicenseClasses: ["A4", "A5"],
    }))
    // La auditoría deja dicho qué licencia exige el cargo desde el día uno.
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "worker_position",
      newState: expect.objectContaining({ requiredLicenseClasses: ["A4", "A5"] }),
    }))
  })

  describe("edición de las clases de licencia", () => {
    function editForm(extra?: (form: FormData) => void) {
      const form = new FormData()
      form.set("id", "pos-camion")
      form.set("code", "CAMION")
      form.set("name", "Conductor de camión")
      extra?.(form)
      return form
    }
    const updated = { id: "pos-camion", code: "CAMION", name: "Conductor de camión", isActive: true, needsReview: false }

    it("sin el campo en el formulario no toca las clases que ya tiene", async () => {
      mockUpdatePosition.mockResolvedValue(updated)

      await updateWorkerPositionAction(previous, editForm())

      expect(mockUpdatePosition).toHaveBeenCalledTimes(1)
      const [, input] = mockUpdatePosition.mock.calls[0] ?? []
      // `undefined` = ausente: el servicio no escribe la columna.
      expect(input.requiredLicenseClasses).toBeUndefined()
    })

    it("con el campo vacío las borra todas (marca presente, ninguna clase)", async () => {
      mockUpdatePosition.mockResolvedValue(updated)

      await updateWorkerPositionAction(previous, editForm((form) => form.append("requiredLicenseClasses", "")))

      expect(mockUpdatePosition).toHaveBeenCalledWith("pos-camion", expect.objectContaining({ requiredLicenseClasses: [] }))
    })

    it("con clases las reemplaza por las marcadas", async () => {
      mockUpdatePosition.mockResolvedValue(updated)

      await updateWorkerPositionAction(previous, editForm((form) => {
        form.append("requiredLicenseClasses", "")
        form.append("requiredLicenseClasses", "D")
      }))

      expect(mockUpdatePosition).toHaveBeenCalledWith("pos-camion", expect.objectContaining({ requiredLicenseClasses: ["D"] }))
    })

    it("revisar o desactivar un cargo no envía las clases y por tanto no las vacía", async () => {
      mockUpdatePosition.mockResolvedValue(updated)
      const review = new FormData()
      review.set("id", "pos-camion")
      review.set("code", "CAMION")
      review.set("name", "Conductor de camión")
      await reviewWorkerPositionAction(previous, review)

      const toggle = new FormData()
      toggle.set("id", "pos-camion")
      toggle.set("code", "CAMION")
      toggle.set("name", "Conductor de camión")
      toggle.set("activate", "false")
      await toggleWorkerPositionActiveAction(previous, toggle)

      for (const [, input] of mockUpdatePosition.mock.calls) {
        expect(input.requiredLicenseClasses).toBeUndefined()
      }
    })

    it("devuelve el rechazo del servicio cuando una clase no existe", async () => {
      mockUpdatePosition.mockRejectedValue(new actualDomainError("Clase de licencia no reconocida", "INVALID_INPUT"))

      const result = await updateWorkerPositionAction(previous, editForm((form) => form.append("requiredLicenseClasses", "Z")))

      expect(result).toEqual({ ok: false, message: "Clase de licencia no reconocida" })
    })
  })

  it("marca un cargo como revisado sin alterar su identidad", async () => {
    mockUpdatePosition.mockResolvedValue({
      id: "pos-operador",
      code: "OPERADOR",
      name: "Operador",
      isActive: true,
      needsReview: false,
    })
    const form = new FormData()
    form.set("id", "pos-operador")
    form.set("code", "OPERADOR")
    form.set("name", "Operador")

    const result = await reviewWorkerPositionAction(previous, form)

    expect(mockUpdatePosition).toHaveBeenCalledWith("pos-operador", {
      code: "OPERADOR",
      name: "Operador",
      isActive: true,
      needsReview: false,
    })
    expect(result.ok).toBe(true)
  })

  it("desactiva el cargo conservando trabajadores e historia", async () => {
    mockUpdatePosition.mockResolvedValue({
      id: "pos-operador",
      code: "OPERADOR",
      name: "Operador",
      isActive: false,
      needsReview: false,
    })
    const form = new FormData()
    form.set("id", "pos-operador")
    form.set("code", "OPERADOR")
    form.set("name", "Operador")
    form.set("activate", "false")

    const result = await toggleWorkerPositionActiveAction(previous, form)

    expect(mockUpdatePosition).toHaveBeenCalledWith("pos-operador", expect.objectContaining({ isActive: false }))
    expect(result.message).toBe("Cargo Operador desactivado.")
  })

  it("devuelve el mensaje del error de dominio en vez de uno genérico", async () => {
    // La envoltura distingue el error de dominio con `instanceof`: si el
    // servicio y las acciones dejan de compartir la clase, esto se cae.
    mockCreatePosition.mockRejectedValue(new actualDomainError("El código OPERADOR ya está en uso.", "CONFLICT"))
    const form = new FormData()
    form.set("code", "OPERADOR")
    form.set("name", "Operador")

    const result = await createWorkerPositionAction(previous, form)

    // Un choque de código se dice bajo el campo que lo causa y también como mensaje (menús sin campo).
    expect(result).toEqual({
      ok: false,
      message: "El código OPERADOR ya está en uso.",
      fieldErrors: { code: ["El código OPERADOR ya está en uso."] },
    })
  })

  it("marca código y nombre vacíos a la vez, cada uno bajo su campo", async () => {
    const result = await createWorkerPositionAction(previous, new FormData())

    expect(result.fieldErrors).toEqual({ code: ["Completa este campo"], name: ["Completa este campo"] })
    expect(mockCreatePosition).not.toHaveBeenCalled()
  })

  describe("D4: el código de un cargo o capacidad en uso no cambia", () => {
    const inUse = () => new actualDomainError("El código no se puede cambiar. Lo usan 4 trabajadores.", "IN_USE")

    it("editar el código de un cargo con trabajadores vuelve bajo el campo Código", async () => {
      mockUpdatePosition.mockRejectedValue(inUse())
      const form = new FormData()
      form.set("id", "pos-operador")
      form.set("code", "OTRO")
      form.set("name", "Operador")

      const result = await updateWorkerPositionAction(previous, form)

      expect(result.ok).toBe(false)
      expect(result.fieldErrors?.code?.[0]).toBe("El código no se puede cambiar. Lo usan 4 trabajadores.")
      expect(mockRecordAudit).not.toHaveBeenCalled()
    })

    it("activar o revisar con un código alterado también se rechaza, con el motivo en el mensaje", async () => {
      mockUpdatePosition.mockRejectedValue(inUse())
      const form = new FormData()
      form.set("id", "pos-operador")
      form.set("code", "ALTERADO")
      form.set("name", "Operador")
      form.set("activate", "false")

      const result = await toggleWorkerPositionActiveAction(previous, form)

      expect(result.ok).toBe(false)
      expect(result.message).toContain("no se puede cambiar")
    })

    it("editar el código de una capacidad en uso vuelve bajo el campo Código", async () => {
      mockUpdateCapability.mockRejectedValue(new actualDomainError("El código no se puede cambiar. La usan 2 cargos.", "IN_USE"))
      const form = new FormData()
      form.set("id", "cap-drive")
      form.set("code", "otro_codigo")
      form.set("name", "Conduce vehículos")

      const result = await updateWorkerCapabilityAction(previous, form)

      expect(result.ok).toBe(false)
      expect(result.fieldErrors?.code?.[0]).toBe("El código no se puede cambiar. La usan 2 cargos.")
    })
  })

  it("agrega un alias auditado al cargo canónico", async () => {
    mockAddAlias.mockResolvedValue({ id: "alias-1", alias: "Chofer", positionId: "pos-conductor" })
    const form = new FormData()
    form.set("positionId", "pos-conductor")
    form.set("alias", "Chofer")

    const result = await addWorkerPositionAliasAction(previous, form)

    expect(mockAddAlias).toHaveBeenCalledWith({
      positionId: "pos-conductor",
      alias: "Chofer",
      source: "manual",
      actorUserId: "user-1",
    })
    expect(result.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({ entityType: "worker_position_alias" }))
  })

  it("fusiona un cargo duplicado y audita a dónde fue a parar", async () => {
    mockMergePositions.mockResolvedValue({
      target: { id: "pos-conductor", code: "CONDUCTOR", name: "Conductor" },
      movedWorkers: 3,
      movedAliases: 1,
    })
    const form = new FormData()
    form.set("sourceId", "pos-chofer")
    form.set("targetId", "pos-conductor")

    const result = await mergeWorkerPositionsAction(previous, form)

    expect(mockMergePositions).toHaveBeenCalledWith({
      sourceId: "pos-chofer", targetId: "pos-conductor", actorUserId: "user-1",
    })
    expect(result).toMatchObject({ ok: true })
    expect(result.message).toContain("3 trabajadores movidos")
    // La auditoría tiene que dejar dicho a qué cargo fue a parar el duplicado:
    // es lo único que explica después por qué esa gente cambió de cargo.
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityId: "pos-chofer",
      newState: expect.objectContaining({ mergedInto: "pos-conductor", movedWorkers: 3 }),
    }))
  })

  it("exige elegir el cargo que se conserva", async () => {
    const form = new FormData()
    form.set("sourceId", "pos-chofer")

    const result = await mergeWorkerPositionsAction(previous, form)

    expect(result.fieldErrors?.targetId).toBeTruthy()
    expect(mockMergePositions).not.toHaveBeenCalled()
  })
})
