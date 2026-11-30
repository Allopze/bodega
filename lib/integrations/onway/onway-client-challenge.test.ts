import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Ciclo de vida de la vista asistida contra un Chromium simulado: el portal
 * manda a Auth0, Auth0 muestra un CAPTCHA, y la persona lo resuelve (la página
 * llega a la app de seguimiento), lo cancela o lo deja vencer.
 *
 * Fija lo que agregó la revisión del 2026-11-30:
 * - la etapa de la apertura que lee la vista («esperando», «abriendo»…);
 * - la cuota se cobra justo antes de abrir el portal (`beforeOpen`);
 * - el desenlace queda auditado, no sólo la apertura;
 * - un movimiento del mouse no consulta la página; un clic sí.
 */
const PORTAL_HOME = "https://onway.enteldigital.cl/Home/Index/en"
const AUTH0_LOGIN = "https://lw-fleet-entel-cl.us.auth0.com/u/login?state=abc"
const TRACKING = "https://onway.enteldigital.cl/OnlineTracking/Index/es"

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  launches: 0,
  url: "",
  phaseAt: {} as Record<string, string | null>,
  phaseProbe: null as null | (() => string | null),
  mouse: [] as string[],
  keyboard: [] as string[],
}))

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("./onway-challenge-audit", () => ({
  auditOnwayChallengeOutcome: (...args: unknown[]) => Reflect.apply(mocks.audit, null, args),
}))
vi.mock("./onway-profile", () => ({ restoreOnwayProfile: async () => false, saveOnwayProfile: async () => undefined }))
vi.mock("./onway-run-attempts", () => ({ readLatestOnwayRunAttempt: async () => undefined }))
vi.mock("./browser-reaper", () => ({
  listChromiumProcesses: () => [],
  processGroups: () => [],
  killProcessGroupsAndWait: async () => ({ survived: [] }),
}))

vi.mock("playwright", () => {
  const onAuth0 = () => mocks.url.startsWith("https://lw-fleet-entel-cl.us.auth0.com")
  const locator = (selector: string) => ({
    waitFor: async () => undefined,
    isVisible: async () => {
      if (selector === "#smalAuth0ActionLogin") return mocks.url.startsWith(PORTAL_HOME)
      if (selector.startsWith("input[name=")) return onAuth0()
      return false
    },
    click: async () => {
      if (selector === "#smalAuth0ActionLogin") mocks.url = AUTH0_LOGIN
      if (selector === 'button[type="submit"]') mocks.phaseAt.submit = mocks.phaseProbe?.() ?? null
    },
    inputValue: async () => "",
    fill: async () => undefined,
    // Auth0 pinta el widget del CAPTCHA (no hay campo OTP).
    count: async () => (selector.includes("captcha") && onAuth0() ? 1 : 0),
  })
  const page = {
    isClosed: () => false,
    url: () => mocks.url,
    goto: async () => {
      mocks.phaseAt.goto = mocks.phaseProbe?.() ?? null
      mocks.url = PORTAL_HOME
      return null
    },
    waitForURL: async (predicate: (url: URL) => boolean) => {
      if (!predicate(new URL(mocks.url))) throw new Error("timeout")
    },
    locator,
    viewportSize: () => ({ width: 1_280, height: 720 }),
    route: async () => undefined,
    unroute: async () => undefined,
    screenshot: async () => Buffer.from("jpeg"),
    mouse: {
      move: async (x: number, y: number) => { mocks.mouse.push(`move:${x},${y}`) },
      down: async () => { mocks.mouse.push("down") },
      up: async () => { mocks.mouse.push("up") },
    },
    keyboard: {
      type: async (text: string) => { mocks.keyboard.push(`type:${text}`) },
      press: async (key: string) => { mocks.keyboard.push(`press:${key}`) },
    },
    close: async () => undefined,
  }
  return {
    chromium: {
      launchServer: async () => {
        mocks.launches++
        return { wsEndpoint: () => "ws://127.0.0.1/onway", close: async () => undefined, kill: async () => undefined }
      },
      connect: async () => ({
        isConnected: () => true,
        close: async () => undefined,
        newContext: async () => ({
          addInitScript: async () => undefined,
          pages: () => [page],
          newPage: async () => page,
        }),
      }),
    },
  }
})

const credentials = { username: "operador@example.com", password: "x" }
const {
  cancelOnwayChallenge,
  getOnwayChallengeStatus,
  getOnwayInteractiveAuthStartPhase,
  readOnwayChallengeFrame,
  sendOnwayChallengeInput,
  startOnwayInteractiveAuthentication,
} = await import("./onway-client")

async function openChallenge(userId = "user-1") {
  const result = await startOnwayInteractiveAuthentication(credentials, userId)
  if (result.status !== "awaiting") throw new Error(`se esperaba una vista, llegó ${result.status}`)
  return result.challenge
}

afterEach(() => {
  vi.restoreAllMocks()
  mocks.audit.mockReset()
  mocks.phaseProbe = null
  mocks.phaseAt = {}
  mocks.mouse = []
  mocks.keyboard = []
})

describe("apertura de la vista asistida de OnWay", () => {
  it("dice en qué etapa va sólo a quien la pidió, y la suelta al terminar", async () => {
    mocks.phaseProbe = () => getOnwayInteractiveAuthStartPhase("user-1")
    let otherUserSaw: string | null = "sin leer"
    const challenge = await startOnwayInteractiveAuthentication(credentials, "user-1", {
      beforeOpen: async () => { otherUserSaw = getOnwayInteractiveAuthStartPhase("user-2") },
    })

    expect(challenge.status).toBe("awaiting")
    expect(mocks.phaseAt).toEqual({ goto: "opening", submit: "submitting" })
    expect(otherUserSaw).toBeNull()
    expect(getOnwayInteractiveAuthStartPhase("user-1")).toBeNull()

    if (challenge.status === "awaiting") await cancelOnwayChallenge(challenge.challenge.id, "user-1")
  })

  it("la cuota se cobra antes de abrir el portal: si se agotó, no se lanza ningún navegador", async () => {
    const launchesBefore = mocks.launches
    const quotaError = new Error("cuota agotada")
    await expect(startOnwayInteractiveAuthentication(credentials, "user-1", {
      beforeOpen: async () => { throw quotaError },
    })).rejects.toBe(quotaError)

    expect(mocks.launches).toBe(launchesBefore)
    expect(getOnwayInteractiveAuthStartPhase("user-1")).toBeNull()
  })

  it("reabrir la propia vista no vuelve a cobrar la cuota", async () => {
    const first = await openChallenge()
    const beforeOpen = vi.fn(async () => undefined)
    const again = await startOnwayInteractiveAuthentication(credentials, "user-1", { beforeOpen })

    expect(again).toEqual({ status: "awaiting", challenge: first })
    expect(beforeOpen).not.toHaveBeenCalled()
    await cancelOnwayChallenge(first.id, "user-1")
  })
})

describe("entradas de la vista asistida", () => {
  it("un movimiento no consulta la página; el clic siguiente detecta la sesión y audita la resolución", async () => {
    const challenge = await openChallenge()

    // La persona resolvió el CAPTCHA: el portal ya está en la app de seguimiento.
    mocks.url = TRACKING
    await sendOnwayChallengeInput(challenge.id, "user-1", { kind: "move", x: 0.5, y: 0.5 })
    expect(mocks.mouse).toEqual(["move:640,360"])
    expect(mocks.audit).not.toHaveBeenCalled()

    await expect(sendOnwayChallengeInput(challenge.id, "user-1", { kind: "down", x: 0.5, y: 0.5 }))
      .rejects.toMatchObject({ code: "ONWAY_CHALLENGE_SOLVED" })
    expect(mocks.audit).toHaveBeenCalledTimes(1)
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      challengeId: challenge.id,
      outcome: "solved",
      durationMs: expect.any(Number),
    }))
    expect((await getOnwayChallengeStatus(challenge.id, "user-1")).status).toBe("solved")
  })

  it("el texto y las teclas llegan al teclado del navegador del servidor", async () => {
    const challenge = await openChallenge()
    await sendOnwayChallengeInput(challenge.id, "user-1", { kind: "text", text: "123456" })
    await sendOnwayChallengeInput(challenge.id, "user-1", { kind: "key", key: "Enter" })

    expect(mocks.keyboard).toEqual(["type:123456", "press:Enter"])
    await cancelOnwayChallenge(challenge.id, "user-1")
  })
})

describe("desenlace auditado", () => {
  it("cancelar deja una fila con el desenlace y la duración", async () => {
    const challenge = await openChallenge()
    const status = await cancelOnwayChallenge(challenge.id, "user-1")

    expect(status.status).toBe("cancelled")
    expect(mocks.audit).toHaveBeenCalledTimes(1)
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ challengeId: challenge.id, outcome: "cancelled" }))
  })

  it("una vista vencida se audita como vencida aunque sólo se pidan imágenes", async () => {
    const challenge = await openChallenge()
    vi.spyOn(Date, "now").mockReturnValue(challenge.expiresAt + 1)

    await expect(readOnwayChallengeFrame(challenge.id, "user-1")).rejects.toMatchObject({ code: "ONWAY_CHALLENGE_EXPIRED" })
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ challengeId: challenge.id, outcome: "expired" }))
  })

  it("otra persona no puede tocar la vista ni dispara auditoría", async () => {
    const challenge = await openChallenge()
    await expect(sendOnwayChallengeInput(challenge.id, "user-2", { kind: "text", text: "1" }))
      .rejects.toMatchObject({ code: "ONWAY_CHALLENGE_FORBIDDEN" })
    expect(mocks.keyboard).toEqual([])
    expect(mocks.audit).not.toHaveBeenCalled()
    await cancelOnwayChallenge(challenge.id, "user-1")
  })
})
