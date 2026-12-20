import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Tipo y alias de faena (Trinorma): permiso `admin:worksites` y faena dentro del alcance en el servidor.
 * La lógica de negocio (alias conflictivos, auditoría) la cubre `trinorma-maestros-pglite.test.ts`.
 */

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  canAccessWorksite: vi.fn(),
  setKind: vi.fn(),
  addAlias: vi.fn(),
  removeAlias: vi.fn(),
  createTx: vi.fn(),
  resolveScope: vi.fn(),
  findWorksite: vi.fn(),
  dbWhere: vi.fn(),
  dbSet: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/db", () => ({
  db: {
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({}),
    query: { worksites: { findFirst: mocks.findWorksite } },
    update: () => ({ set: (values: unknown) => { mocks.dbSet(values); return { where: mocks.dbWhere } } }),
  },
}))
vi.mock("@/lib/auth/can", () => ({ requirePermission: mocks.requirePermission, canAccessWorksite: mocks.canAccessWorksite, can: vi.fn(() => true) }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: mocks.resolveScope }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("@/lib/services/worksite-lifecycle", () => ({ setWorksiteActive: vi.fn() }))
vi.mock("@/lib/services/worksite-create", () => ({ createWorksiteTx: mocks.createTx }))
vi.mock("@/lib/services/worksite-kind", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/worksite-kind")>()), setWorksiteKindTx: mocks.setKind }))
vi.mock("@/lib/services/worksite-aliases", () => ({ addWorksiteAliasTx: mocks.addAlias, removeWorksiteAliasTx: mocks.removeAlias }))

const { setWorksiteKindAction, addWorksiteAliasAction, removeWorksiteAliasAction, createWorksite, updateWorksite } = await import("./actions")

const SESSION = { user: { id: "u-1", email: "a@chome.test" } }
const prev = { ok: false } as const
function form(entries: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

const CASES = [
  { name: "setWorksiteKindAction", run: () => setWorksiteKindAction(prev, form({ id: "w-a", kind: "deposito" })), service: mocks.setKind },
  { name: "addWorksiteAliasAction", run: () => addWorksiteAliasAction(prev, form({ id: "w-a", alias: "Fundo" })), service: mocks.addAlias },
  { name: "removeWorksiteAliasAction", run: () => removeWorksiteAliasAction(prev, form({ id: "w-a", aliasId: "al-1" })), service: mocks.removeAlias },
]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requirePermission.mockResolvedValue(SESSION)
  mocks.canAccessWorksite.mockReturnValue(true)
  mocks.resolveScope.mockReturnValue({ mode: "some", ids: ["w-a"] })
  mocks.setKind.mockResolvedValue({ ok: true, changed: true, message: "Tipo cambiado." })
  mocks.addAlias.mockResolvedValue({ ok: true, message: "Alias agregado.", data: { id: "al-1" } })
  mocks.removeAlias.mockResolvedValue({ ok: true, message: "Alias quitado.", data: undefined })
})

describe.each(CASES)("$name", ({ run, service }) => {
  it("sin el permiso admin:worksites rechaza y no escribe", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("Forbidden"))
    expect(await run()).toEqual({ ok: false, message: "Sin permisos" })
    expect(service).not.toHaveBeenCalled()
  })

  it("con una faena fuera del alcance de la sesión rechaza y no escribe", async () => {
    mocks.canAccessWorksite.mockReturnValue(false)
    expect(await run()).toEqual({ ok: false, message: "No tienes acceso a esta faena" })
    expect(service).not.toHaveBeenCalled()
  })

  it("con permiso y alcance escribe y devuelve el mensaje del servicio", async () => {
    const result = await run()
    expect(result.ok).toBe(true)
    expect(service).toHaveBeenCalledTimes(1)
  })
})

describe("validaciones propias", () => {
  it("rechaza un tipo de faena inválido sin llamar al servicio", async () => {
    const result = await setWorksiteKindAction(prev, form({ id: "w-a", kind: "inventado" }))
    expect(result.ok).toBe(false)
    expect(mocks.setKind).not.toHaveBeenCalled()
  })

  it("el rechazo del alias (conflicto) vuelve como error del campo", async () => {
    mocks.addAlias.mockResolvedValue({ ok: false, message: "«Fundo» ya es alias de la faena X." })
    const result = await addWorksiteAliasAction(prev, form({ id: "w-a", alias: "Fundo" }))
    expect(result).toMatchObject({ ok: false, message: "«Fundo» ya es alias de la faena X.", fieldErrors: { alias: ["«Fundo» ya es alias de la faena X."] } })
  })
})

describe("createWorksite: el código «se genera solo»", () => {
  beforeEach(() => {
    mocks.resolveScope.mockReturnValue({ mode: "all" })
    mocks.createTx.mockResolvedValue({ id: "w-new" })
  })

  it("si el código llega vacío se completa con el del nombre", async () => {
    const result = await createWorksite(prev, form({ name: "Faena Norte", code: "" }))
    expect(result.ok).toBe(true)
    expect(mocks.createTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "Faena Norte", code: "FAENA-NORTE" }), expect.anything())
  })

  it("si la persona lo escribió, se respeta (en mayúsculas)", async () => {
    await createWorksite(prev, form({ name: "Faena Norte", code: "fn-01" }))
    expect(mocks.createTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ code: "FN-01" }), expect.anything())
  })

  it("un nombre que no da código deja el error en el campo Código", async () => {
    const result = await createWorksite(prev, form({ name: "---", code: "" }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.code?.[0]).toBeTruthy()
    expect(mocks.createTx).not.toHaveBeenCalled()
  })
})

describe("región y comuna de la faena", () => {
  beforeEach(() => {
    mocks.resolveScope.mockReturnValue({ mode: "all" })
    mocks.createTx.mockResolvedValue({ id: "w-new" })
  })

  it("al crear acepta una región de la lista y recorta la comuna", async () => {
    const result = await createWorksite(prev, form({ name: "Faena Norte", code: "FN", region: "Biobío", commune: "  Cabrero  " }))
    expect(result.ok).toBe(true)
    expect(mocks.createTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ region: "Biobío", commune: "Cabrero" }), expect.anything())
  })

  it("al crear, una región vacía o una comuna de puros espacios quedan sin valor", async () => {
    await createWorksite(prev, form({ name: "Faena Norte", code: "FN", region: "", commune: "   " }))
    expect(mocks.createTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ region: undefined, commune: undefined }), expect.anything())
  })

  it("al crear rechaza una región que no es de la lista, en el campo Región", async () => {
    const result = await createWorksite(prev, form({ name: "Faena Norte", code: "FN", region: "Biobio" }))
    expect(result).toMatchObject({ ok: false, fieldErrors: { region: ["Elige una región de la lista."] } })
    expect(mocks.createTx).not.toHaveBeenCalled()
    // Una faena nueva no tiene «valor anterior»: no se consulta la base para decidirlo.
    expect(mocks.findWorksite).not.toHaveBeenCalled()
  })

  it("el error de la región llega junto con los del resto del formulario", async () => {
    const result = await createWorksite(prev, form({ name: "A", code: "FN", region: "Otra" }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.name?.[0]).toBeTruthy()
    expect(result.fieldErrors?.region).toEqual(["Elige una región de la lista."])
  })

  describe("al editar", () => {
    const stored = { id: "w-a", name: "Faena Norte", code: "FN", region: "VIII Región" }
    beforeEach(() => {
      mocks.findWorksite.mockResolvedValue(stored)
      mocks.dbWhere.mockResolvedValue(undefined)
    })
    const edit = (entries: Record<string, string>) => updateWorksite(prev, form({ id: "w-a", name: "Faena Norte", code: "FN", ...entries }))

    it("una región antigua fuera de la lista se conserva si no se cambia", async () => {
      const result = await edit({ region: "VIII Región", commune: " Los Ángeles " })
      expect(result.ok).toBe(true)
      expect(mocks.dbSet).toHaveBeenCalledWith(expect.objectContaining({ region: "VIII Región", commune: "Los Ángeles" }))
    })

    it("cambiarla por otra región de la lista se acepta", async () => {
      const result = await edit({ region: "Biobío" })
      expect(result.ok).toBe(true)
      expect(mocks.dbSet).toHaveBeenCalledWith(expect.objectContaining({ region: "Biobío" }))
    })

    it("cambiarla por un texto distinto que tampoco es de la lista se rechaza", async () => {
      const result = await edit({ region: "Octava" })
      expect(result).toMatchObject({ ok: false, fieldErrors: { region: ["Elige una región de la lista."] } })
      expect(mocks.dbSet).not.toHaveBeenCalled()
    })

    it("«Sin región» la borra: es un dato opcional", async () => {
      const result = await edit({ region: "" })
      expect(result.ok).toBe(true)
      expect(mocks.dbSet).toHaveBeenCalledWith(expect.objectContaining({ region: null }))
    })
  })
})
