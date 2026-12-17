import { describe, it, expect, vi, beforeEach } from "vitest"

const mockFindWorkerByRut = vi.hoisted(() => vi.fn())
const mockCreatePpaSubmission = vi.hoisted(() => vi.fn())
const mockConsumeFixedWindowLimit = vi.hoisted(() => vi.fn())
const mockHeaders = vi.hoisted(() => vi.fn())
const mockVerifyLink = vi.hoisted(() => vi.fn())
const mockLogger = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }))

vi.mock("@/lib/services/ppa", () => ({
  findWorkerByRut: mockFindWorkerByRut,
  createPpaSubmission: mockCreatePpaSubmission,
  verifyPpaWorksiteAccessToken: mockVerifyLink,
}))

vi.mock("@/lib/services/rate-limit", () => ({
  consumeFixedWindowLimit: mockConsumeFixedWindowLimit,
}))

vi.mock("next/headers", () => ({
  headers: mockHeaders,
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

// isRouteOperational falla cerrado (devuelve false) si no puede leer
// system_settings; sin este mock golpea un @/db real inexistente en este test
// y todas las llamadas se leen como "módulo inactivo".
vi.mock("@/lib/services/module-toggles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/module-toggles")>()),
  isRouteOperational: vi.fn(async () => true),
}))

vi.mock("@/lib/logger", () => ({ logger: mockLogger }))

// El piso de latencia (120 ms por consulta) sólo hace lento el barrido de cuotas de abajo; no es lo que se prueba acá.
vi.mock("@/lib/security/public-identity-lookup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/security/public-identity-lookup")>()),
  settleUniformIdentityLookupLatency: vi.fn(async () => {}),
}))

import { findWorkerByRutAction, submitPpaAction } from "@/app/(public)/ppa/actions"
import { PUBLIC_IDENTITY_LOOKUP_UNIFORM_MESSAGE } from "@/lib/security/public-identity-lookup"

describe("findWorkerByRutAction", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockHeaders.mockResolvedValue({
      get: (key: string) => (key === "cf-connecting-ip" ? "203.0.113.1" : null),
    })
    mockConsumeFixedWindowLimit.mockResolvedValue({ allowed: true, remaining: 29 })
  })

  it("retorna error si el RUT no está presente", async () => {
    const res = await findWorkerByRutAction("")
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Ingresa tu RUT")
  })

  it("retorna error si el RUT es inválido", async () => {
    const res = await findWorkerByRutAction("123-abc")
    expect(res.ok).toBe(false)
    expect(res.message).toContain("RUT inválido")
  })

  /*
   * PPA-002 (auditoría 2026-09-14). Esta prueba afirmaba lo contrario: exigía
   * el texto "No se encontró ningún trabajador" y que `recordFailure` se
   * llamara sólo en esa rama. Consagraba justo el defecto —una respuesta
   * distinguible que confirma la pertenencia a la faena, y un contador que
   * únicamente castigaba los fallos—, así que se invirtió.
   */
  it("PPA-002: el RUT ausente devuelve el mensaje uniforme, sin decir que no hay trabajador", async () => {
    mockFindWorkerByRut.mockResolvedValueOnce(null)
    const res = await findWorkerByRutAction("12345678-5") // RUT válido
    expect(res.ok).toBe(false)
    expect(res.message).toBe(PUBLIC_IDENTITY_LOOKUP_UNIFORM_MESSAGE)
    expect(res.message).not.toContain("No se encontró")
    expect(res.message).not.toContain("trabajador")
  })

  it("PPA-002: acertar el RUT consume la misma cuota que fallarlo (antes los aciertos eran gratis)", async () => {
    mockFindWorkerByRut.mockResolvedValueOnce({
      id: "work-1", firstName: "Juan", lastName: "Pérez", worksiteId: "ws-1",
    })
    await findWorkerByRutAction("12345678-5")
    expect(mockConsumeFixedWindowLimit).toHaveBeenCalledTimes(1)

    mockFindWorkerByRut.mockResolvedValueOnce(null)
    await findWorkerByRutAction("12345678-5")
    expect(mockConsumeFixedWindowLimit).toHaveBeenCalledTimes(2)

    for (const [key] of mockConsumeFixedWindowLimit.mock.calls) {
      expect(key).toBe("ppa-lookup:203.0.113.1")
    }
  })

  it("bloquea si se agota la cuota de lookup", async () => {
    mockConsumeFixedWindowLimit.mockResolvedValueOnce({ allowed: false, remaining: 0 })
    const res = await findWorkerByRutAction("12345678-5")
    expect(res.ok).toBe(false)
    expect(res.message).toContain("Demasiadas consultas")
    expect(mockFindWorkerByRut).not.toHaveBeenCalled()
  })

  it("retorna el trabajador si existe, con PII minimizado", async () => {
    mockFindWorkerByRut.mockResolvedValueOnce({
      id: "work-1",
      firstName: "Juan",
      lastName: "Pérez",
      rut: "12345678-5",
      position: "Operador",
      worksiteId: "ws-1",
      worksiteName: "Obra Central",
    })
    const res = await findWorkerByRutAction("12345678-5")
    expect(res.ok).toBe(true)
    // PII minimizado: nombre enmascarado (primer nombre + inicial apellido),
    // sin RUT, sin cargo, sin nombre de faena (el cliente lo infiere de la
    // lista pública de worksites usando worksiteId — ver resolvedWorksiteName
    // en ppa-form.hooks.ts). Solo id y worksiteId, que el flujo necesita
    // para preseleccionar la faena.
    expect(res.worker).toEqual({
      id: "work-1",
      name: "Juan P.",
      rut: null,
      position: null,
      worksiteId: "ws-1",
    })
  })
})

describe("submitPpaAction - Rate Limiting", () => {
  /**
   * Doble en memoria de `consumeFixedWindowLimit` con su misma semántica
   * (contador por clave, `allowed` mientras no supere `maxAttempts`). Lo que se
   * verifica acá es la DERIVACIÓN DE CLAVES de la acción — que exista una cuota
   * que el cliente no pueda rotar—, no el SQL del limitador, que ya cubre
   * `rate-limit-concurrency-postgres.test.ts`.
   */
  const quotaCounters = new Map<string, number>()

  beforeEach(() => {
    vi.resetAllMocks()
    quotaCounters.clear()
    mockHeaders.mockResolvedValue({
      get: (key: string) => (key === "cf-connecting-ip" ? "203.0.113.1" : null),
    })
    mockConsumeFixedWindowLimit.mockImplementation(
      async (key: string, { maxAttempts }: { maxAttempts: number }) => {
        const count = (quotaCounters.get(key) ?? 0) + 1
        quotaCounters.set(key, count)
        return { allowed: count <= maxAttempts, remaining: Math.max(0, maxAttempts - count) }
      },
    )
    mockCreatePpaSubmission.mockResolvedValue({
      token: "tok-1",
      submission: { resultado: "aprobado_auto" },
    })
  })

  const baseInput = {
    worksiteId: "ws-1",
    workerName: "Juan Pérez",
    workerRut: "12345678-5",
    tipoTrabajo: "conductor_batea",
    cambioPlanificado: "no" as const,
    peligroNoControlado: "no" as const,
    controles: ["epp", "herramientas"],
    seguroComenzar: "si" as const,
    complementarias: {},
  }

  it("bloquea el envío cuando la cuota de identidad se agota", async () => {
    // La cuota de identidad es la primera que se agota para un mismo trabajador.
    for (let i = 0; i < 5; i++) expect((await submitPpaAction(baseInput)).ok).toBe(true)

    const res = await submitPpaAction(baseInput)
    expect(res.ok).toBe(false)
    expect(res.message).toContain("demasiados formularios")
    expect(mockCreatePpaSubmission).toHaveBeenCalledTimes(5)
  })

  it("permite el envío y consume ambas cuotas cuando no está bloqueado", async () => {
    const res = await submitPpaAction(baseInput)
    expect(res.ok).toBe(true)
    expect(mockConsumeFixedWindowLimit).toHaveBeenCalledWith("ppa-ip:203.0.113.1", expect.any(Object))
    expect(mockConsumeFixedWindowLimit).toHaveBeenCalledWith("ppa:12345678-5", expect.any(Object))
    expect(mockCreatePpaSubmission).toHaveBeenCalled()
  })

  it("escopa la cuota de identidad por workerId cuando está presente (UX-01)", async () => {
    const res = await submitPpaAction({ ...baseInput, workerId: "work-42" })
    expect(res.ok).toBe(true)
    // Identidad estable (workerId) → distintos trabajadores tras un NAT no colisionan.
    expect(mockConsumeFixedWindowLimit).toHaveBeenCalledWith("ppa:work-42", expect.any(Object))
  })

  it("S-PPA-01: rotar workerId no da envíos ilimitados — topa la cuota por IP", async () => {
    const results: boolean[] = []
    for (let i = 0; i < 40; i++) {
      // Identidad nueva en cada iteración: la cuota de identidad nunca se agota.
      results.push((await submitPpaAction({ ...baseInput, workerId: `rotado-${i}` })).ok)
    }

    expect(results.filter(Boolean)).toHaveLength(30) // umbral por IP
    expect(mockCreatePpaSubmission).toHaveBeenCalledTimes(30)
    const last = await submitPpaAction({ ...baseInput, workerId: "rotado-final" })
    expect(last.ok).toBe(false)
    expect(last.message).toContain("desde esta conexión")
  })

  it("S-PPA-01: dos trabajadores distintos tras la misma IP (NAT de faena) siguen enviando", async () => {
    const primero = await submitPpaAction({ ...baseInput, workerId: "work-1" })
    const segundo = await submitPpaAction({ ...baseInput, workerId: "work-2", workerName: "Ana Soto" })

    expect(primero.ok).toBe(true)
    expect(segundo.ok).toBe(true)
    // Y el segundo tampoco arrastra el contador del primero: cuotas separadas.
    expect(quotaCounters.get("ppa:work-1")).toBe(1)
    expect(quotaCounters.get("ppa:work-2")).toBe(1)
    expect(quotaCounters.get("ppa-ip:203.0.113.1")).toBe(2)
  })

  it("sin RUT ni id (identificación manual) no hay cuota por persona: ya no cae a la IP con 5 cada 15 min", async () => {
    const manual = { ...baseInput, workerRut: "" }
    for (let i = 0; i < 7; i++) expect((await submitPpaAction(manual)).ok).toBe(true)
    expect(mockCreatePpaSubmission).toHaveBeenCalledTimes(7)
    expect([...quotaCounters.keys()].filter((key) => key.startsWith("ppa:"))).toEqual([])
    // La cuota por IP sigue contando cada envío: es la que el cliente no puede rotar.
    expect(quotaCounters.get("ppa-ip:203.0.113.1")).toBe(7)
  })

  it("S-PPA-01: rechaza un RUT sin dígito verificador válido antes de tocar la base", async () => {
    const res = await submitPpaAction({ ...baseInput, workerRut: "12345678-9" })
    expect(res.ok).toBe(false)
    expect(res.fieldErrors?.workerRut).toBeDefined()
    expect(mockCreatePpaSubmission).not.toHaveBeenCalled()
    // La cuota por IP igual se consumió: un payload basura repetido también es
    // escritura no autenticada.
    expect(quotaCounters.get("ppa-ip:203.0.113.1")).toBe(1)
  })
})

/**
 * PPA-6 (F23): una faena entera sale por una sola IP y a la hora de entrada todos envían a la vez. La cuota por IP sube
 * SÓLO para quien trae un enlace de faena que el servidor verificó, hay un techo por faena que una IP nueva no esquiva, y
 * cada rechazo por cuota dice cuánto esperar y qué hacer mientras. Sin enlace rige la cuota estrecha de siempre.
 */
describe("PPA-6: cuotas por IP con y sin enlace de faena", () => {
  const LINK = "a".repeat(64)
  const counters = new Map<string, number>()
  const calls = () => mockConsumeFixedWindowLimit.mock.calls as Array<[string, { maxAttempts: number; lockMs: number }]>

  beforeEach(() => {
    vi.resetAllMocks()
    counters.clear()
    mockHeaders.mockResolvedValue({ get: (key: string) => (key === "cf-connecting-ip" ? "203.0.113.1" : null) })
    mockConsumeFixedWindowLimit.mockImplementation(async (key: string, { maxAttempts }: { maxAttempts: number }) => {
      const count = (counters.get(key) ?? 0) + 1
      counters.set(key, count)
      return { allowed: count <= maxAttempts, remaining: Math.max(0, maxAttempts - count) }
    })
    // Sólo el enlace de ws-1 está verificado (la derivación HMAC real la cubre worksite-access-token.test).
    mockVerifyLink.mockImplementation((worksiteId: string, token: unknown) => worksiteId === "ws-1" && token === LINK)
    mockCreatePpaSubmission.mockResolvedValue({ token: "tok-1", submission: { resultado: "aprobado_auto" } })
  })

  const base = {
    worksiteId: "ws-1",
    accessToken: LINK,
    workerName: "Juan Pérez",
    tipoTrabajo: "conductor_batea",
    cambioPlanificado: "no" as const,
    peligroNoControlado: "no" as const,
    controles: ["epp", "herramientas"],
    seguroComenzar: "si" as const,
    complementarias: {},
  }

  it("con enlace verificado usa `ppa-ip-token:ip` y el techo de la faena, no la cuota estrecha", async () => {
    expect((await submitPpaAction({ ...base, workerId: "w-1" })).ok).toBe(true)
    const keys = calls().map(([key]) => key)
    expect(keys).toContain("ppa-ip-token:203.0.113.1")
    expect(keys).toContain("ppa-worksite:ws-1")
    expect(keys).not.toContain("ppa-ip:203.0.113.1")
  })

  it("una faena entera detrás de una IP sigue enviando con enlace (más de 30 en la ventana) y sin él topa en 30", async () => {
    let linked = 0
    for (let i = 0; i < 100; i++) if ((await submitPpaAction({ ...base, workerId: `w-${i}` })).ok) linked++
    expect(linked).toBe(100)

    counters.clear()
    const { accessToken: _omit, ...noLink } = base
    void _omit
    let narrow = 0
    for (let i = 0; i < 40; i++) if ((await submitPpaAction({ ...noLink, workerId: `n-${i}` })).ok) narrow++
    expect(narrow).toBe(30)
  })

  it("un enlace de OTRA faena, o inventado, no sube la cuota: cae a la estrecha", async () => {
    await submitPpaAction({ ...base, worksiteId: "ws-2", workerId: "w-1" })
    await submitPpaAction({ ...base, accessToken: "b".repeat(64), workerId: "w-2" })
    const keys = calls().map(([key]) => key)
    expect(keys.filter((k) => k === "ppa-ip:203.0.113.1")).toHaveLength(2)
    expect(keys.some((k) => k.startsWith("ppa-ip-token:") || k.startsWith("ppa-worksite:"))).toBe(false)
  })

  it("sin AUTH_SECRET (el verificador lanza) no rompe la acción: rige la cuota estrecha", async () => {
    mockVerifyLink.mockImplementation(() => { throw new Error("AUTH_SECRET no configurado") })
    expect((await submitPpaAction({ ...base, workerId: "w-1" })).ok).toBe(true)
    expect(calls().map(([key]) => key)).toContain("ppa-ip:203.0.113.1")
  })

  it("el techo por faena frena aunque se roten las IP, y tiene su propio mensaje con salida", async () => {
    // Una IP distinta en cada envío: la cuota por IP nunca se agota, el techo de la faena sí.
    let hits = 0
    let last: Awaited<ReturnType<typeof submitPpaAction>> | undefined
    for (let i = 0; i < 400; i++) {
      mockHeaders.mockResolvedValue({ get: (key: string) => (key === "cf-connecting-ip" ? `203.0.113.${(i % 250) + 1}` : null) })
      last = await submitPpaAction({ ...base, workerId: `w-${i}` })
      if (last.ok) hits++
    }
    expect(hits).toBe(300)
    expect(last?.ok).toBe(false)
    expect(last?.message).toContain("límite de envíos de tu faena")
    expect(last?.message).toContain("5 minutos")
    expect(last?.message).toContain("avisa a tu supervisor")
    expect(last?.retryable).toBe(true)
    expect(mockLogger.warn).toHaveBeenCalledWith("[ppa] cuota pública agotada", expect.objectContaining({ surface: "submit", quota: "worksite", worksiteId: "ws-1" }))
  })

  it("agotada la cuota por IP con enlace: espera y salida, reintentable, y deja rastro con IP y faena", async () => {
    for (let i = 0; i < 150; i++) await submitPpaAction({ ...base, workerId: `w-${i}` })
    const res = await submitPpaAction({ ...base, workerId: "w-final" })
    expect(res.ok).toBe(false)
    expect(res.message).toContain("desde esta conexión")
    expect(res.message).toContain("5 minutos")
    expect(res.message).toContain("avisa a tu supervisor")
    expect(res.retryable).toBe(true)
    expect(mockCreatePpaSubmission).toHaveBeenCalledTimes(150)
    expect(mockLogger.warn).toHaveBeenCalledWith("[ppa] cuota pública agotada", { surface: "submit", quota: "ip-token", ip: "203.0.113.1", worksiteId: "ws-1" })
  })

  it("agotada la cuota estrecha (sin enlace): el mensaje manda al enlace o QR de la faena", async () => {
    const { accessToken: _omit, ...noLink } = base
    void _omit
    for (let i = 0; i < 30; i++) await submitPpaAction({ ...noLink, workerId: `n-${i}` })
    const res = await submitPpaAction({ ...noLink, workerId: "n-final" })
    expect(res.ok).toBe(false)
    expect(res.message).toContain("desde esta conexión")
    expect(res.message).toContain("enlace o el QR de tu faena")
    expect(res.retryable).toBe(true)
    expect(mockLogger.warn).toHaveBeenCalledWith("[ppa] cuota pública agotada", expect.objectContaining({ surface: "submit", quota: "ip" }))
  })

  it("la cuota por trabajador también es reintentable y trae salida; un rechazo de validación no lo es", async () => {
    for (let i = 0; i < 5; i++) await submitPpaAction({ ...base, workerId: "w-mismo" })
    const limited = await submitPpaAction({ ...base, workerId: "w-mismo" })
    expect(limited.ok).toBe(false)
    expect(limited.message).toContain("demasiados formularios")
    expect(limited.message).toContain("avisa a tu supervisor")
    expect(limited.retryable).toBe(true)

    const invalid = await submitPpaAction({ ...base, workerId: "w-otro", workerName: "" })
    expect(invalid.ok).toBe(false)
    expect(invalid.retryable).toBeUndefined()
  })

  it("con enlace, una faena entera que se identifica a mano (sin RUT) desde una conexión sigue enviando; limitan la IP y la faena", async () => {
    let sent = 0
    for (let i = 0; i < 20; i++) if ((await submitPpaAction({ ...base, workerName: `Trabajador ${i}` })).ok) sent++
    expect(sent).toBe(20)
    const keys = calls().map(([key]) => key)
    expect(keys.some((key) => key.startsWith("ppa:"))).toBe(false)
    expect(keys.filter((key) => key === "ppa-ip-token:203.0.113.1")).toHaveLength(20)
    expect(keys.filter((key) => key === "ppa-worksite:ws-1")).toHaveLength(20)
  })

  describe("consulta por RUT", () => {
    beforeEach(() => {
      mockFindWorkerByRut.mockResolvedValue({ id: "work-1", firstName: "Juan", lastName: "Pérez", worksiteId: "ws-1" })
    })

    it("con enlace verificado cuenta por IP y faena, con un techo para la faena entera", async () => {
      const res = await findWorkerByRutAction("12345678-5", { worksiteId: "ws-1", accessToken: LINK })
      expect(res.ok).toBe(true)
      const keys = calls().map(([key]) => key)
      expect(keys).toEqual(["ppa-lookup-faena:203.0.113.1:ws-1", "ppa-lookup-worksite:ws-1"])
    })

    it("con enlace admite más de 30 consultas por IP; sin enlace, 30", async () => {
      let linked = 0
      for (let i = 0; i < 60; i++) {
        if ((await findWorkerByRutAction("12345678-5", { worksiteId: "ws-1", accessToken: LINK })).ok) linked++
      }
      expect(linked).toBe(60)
      let narrow = 0
      for (let i = 0; i < 40; i++) if ((await findWorkerByRutAction("12345678-5")).ok) narrow++
      expect(narrow).toBe(30)
    })

    it("un enlace que el servidor no reconoce no cambia nada: cuota estrecha por IP", async () => {
      await findWorkerByRutAction("12345678-5", { worksiteId: "ws-1", accessToken: "b".repeat(64) })
      await findWorkerByRutAction("12345678-5", { worksiteId: "ws-2", accessToken: LINK })
      expect(calls().map(([key]) => key)).toEqual(["ppa-lookup:203.0.113.1", "ppa-lookup:203.0.113.1"])
    })

    it("cuota agotada: dice cuánto esperar y qué hacer, y no revela nada del RUT (mismo mensaje acierte o falle)", async () => {
      for (let i = 0; i < 30; i++) await findWorkerByRutAction("12345678-5")
      const res = await findWorkerByRutAction("12345678-5")
      expect(res.ok).toBe(false)
      expect(res.message).toContain("Demasiadas consultas desde esta conexión")
      expect(res.message).toContain("15 minutos")
      expect(res.message).toContain("enlace o el QR de tu faena")
      expect(mockLogger.warn).toHaveBeenCalledWith("[ppa] cuota pública agotada", { surface: "lookup", quota: "ip", ip: "203.0.113.1", worksiteId: undefined })

      // Con enlace, el aviso ya no manda a buscar el enlace: ya lo tiene.
      for (let i = 0; i < 120; i++) await findWorkerByRutAction("12345678-5", { worksiteId: "ws-1", accessToken: LINK })
      const linked = await findWorkerByRutAction("12345678-5", { worksiteId: "ws-1", accessToken: LINK })
      expect(linked.ok).toBe(false)
      expect(linked.message).toContain("15 minutos")
      expect(linked.message).toContain("avisa a tu supervisor")
      expect(linked.message).not.toContain("enlace o el QR")
      expect(mockLogger.warn).toHaveBeenCalledWith("[ppa] cuota pública agotada", { surface: "lookup", quota: "ip-worksite", ip: "203.0.113.1", worksiteId: "ws-1" })
    })
  })
})
