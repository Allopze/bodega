import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Regresión del 2026-12-21 y 2026-12-23: salió «Entel OnWay rechazó las
 * credenciales del GPS» y a los 5 minutos la misma cuenta leyó los 50 equipos.
 *
 * El cliente concluía rechazo por descarte: seguir en Auth0 al vencer el plazo
 * bastaba, aunque la clave ni se hubiera escrito. Lo que se fija: hay rechazo
 * sólo cuando la página lo dice.
 */
const PORTAL_HOME = "https://onway.enteldigital.cl/Home/Index/en"
const TRACKING = "https://onway.enteldigital.cl/OnlineTracking/Index/es"
const AUTH0 = "https://lw-fleet-entel-cl.us.auth0.com"

const mocks = vi.hoisted(() => ({
  url: "",
  landsOn: "",
  redirectsToAuth0: true,
  afterSubmit: "",
  pageText: "",
  submits: 0,
  /** Esperas del snapshot abiertas antes y después de enviar la clave. */
  waits: [] as { afterFill: boolean }[],
  filled: false,
  warn: vi.fn(),
}))

vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn, error: vi.fn(), info: vi.fn() } }))
vi.mock("./onway-profile", () => ({ restoreOnwayProfile: async () => false, saveOnwayProfile: async () => undefined }))
vi.mock("./onway-run-attempts", () => ({ readLatestOnwayRunAttempt: async () => undefined }))
vi.mock("./browser-reaper", () => ({
  listChromiumProcesses: () => [],
  processGroups: () => [],
  killProcessGroupsAndWait: async () => ({ survived: [] }),
}))

vi.mock("playwright", () => {
  const expired: ((error: Error) => void)[] = []
  const expireAll = () => { for (const reject of expired.splice(0)) reject(new Error("Timeout 45000ms exceeded")) }
  const page = {
    isClosed: () => false,
    url: () => mocks.url,
    goto: async () => {
      mocks.url = mocks.landsOn
      // El portal da por vivo el mapa y después redirige: nadie escribió la clave.
      if (mocks.landsOn === TRACKING) { mocks.url = TRACKING; setTimeout(() => { mocks.url = `${AUTH0}/u/login`; expireAll() }, 5) }
      return null
    },
    waitForResponse: () => {
      mocks.waits.push({ afterFill: mocks.filled })
      return new Promise((_, reject) => { expired.push(reject) })
    },
    waitForURL: async () => {
      if (!mocks.redirectsToAuth0) throw new Error("Timeout 45000ms exceeded")
      mocks.url = `${AUTH0}/u/login`
    },
    locator: (selector: string) => ({
      isVisible: async () => selector === "#smalAuth0ActionLogin" && mocks.url === PORTAL_HOME,
      waitFor: async () => undefined,
      count: async () => 0,
      innerText: async () => mocks.pageText,
      fill: async () => { mocks.filled = true },
      click: async () => {
        if (!selector.includes("submit")) return
        mocks.submits++
        mocks.url = mocks.afterSubmit
        expireAll()
      },
    }),
    close: async () => undefined,
  }
  return {
    chromium: {
      launchServer: async () => ({ wsEndpoint: () => "ws://127.0.0.1/onway", close: async () => undefined, kill: async () => undefined }),
      connect: async () => ({
        isConnected: () => true,
        close: async () => undefined,
        newContext: async () => ({ addInitScript: async () => undefined, pages: () => [page], newPage: async () => page }),
      }),
    },
  }
})

const { fetchOnwayTelemetry } = await import("./onway-client")
const LOGIN_FORM = "Welcome\nEmail address *\nPassword *\nReset password\nContinue"

beforeEach(() => {
  Object.assign(mocks, {
    url: "", landsOn: PORTAL_HOME, redirectsToAuth0: true, afterSubmit: `${AUTH0}/u/login?state=1`,
    pageText: LOGIN_FORM, submits: 0, waits: [], filled: false,
  })
  mocks.warn.mockClear()
})

function read() {
  return fetchOnwayTelemetry({ username: "operador@example.com", password: "x" }, { deadlineMs: 5_000 })
}

describe("inicio de sesión de OnWay que no termina", () => {
  it("si el portal no alcanza a llevar a Auth0 es una demora: la clave ni se escribió", async () => {
    mocks.redirectsToAuth0 = false

    await expect(read()).rejects.toMatchObject({ code: "ONWAY_PORTAL_TIMEOUT" })
    expect(mocks.submits).toBe(0)
  })

  it("si el portal redirige a Auth0 después de cargar tampoco hay rechazo: nadie envió la clave", async () => {
    mocks.landsOn = TRACKING

    await expect(read()).rejects.toMatchObject({ code: "ONWAY_PORTAL_TIMEOUT" })
    expect(mocks.submits).toBe(0)
  })

  it.each([
    ["Auth0 seguía canjeando la sesión", `${AUTH0}/authorize/resume?state=1`, ""],
    ["Auth0 muestra un error propio", `${AUTH0}/u/login?state=1`, "Oops!, something went wrong"],
    ["el formulario sigue ahí sin decir por qué", `${AUTH0}/u/login?state=1`, LOGIN_FORM],
  ])("clave enviada y %s: queda incompleto, no rechazado", async (_case, afterSubmit, pageText) => {
    Object.assign(mocks, { afterSubmit, pageText })

    await expect(read()).rejects.toMatchObject({ code: "ONWAY_LOGIN_INCOMPLETE" })
  })

  it("hay rechazo cuando la página lo dice", async () => {
    mocks.pageText = `${LOGIN_FORM}\nWrong email or password`

    await expect(read()).rejects.toMatchObject({ code: "ONWAY_AUTH_REJECTED" })
  })

  it("lo que mostró la página queda en el log, sin el correo de la cuenta", async () => {
    mocks.pageText = "La cuenta operador@example.com fue bloqueada"

    await expect(read()).rejects.toMatchObject({ code: "ONWAY_LOGIN_INCOMPLETE" })
    const logged = JSON.stringify(mocks.warn.mock.calls)
    expect(logged).toContain("fue bloqueada")
    expect(logged).not.toContain("operador@example.com")
  })

  it("el plazo del snapshot parte de nuevo al enviar la clave: abrir el portal no lo gasta", async () => {
    await expect(read()).rejects.toBeInstanceOf(Error)

    expect(mocks.waits).toEqual([{ afterFill: false }, { afterFill: true }])
  })
})
