import { describe, expect, it, vi } from "vitest"

const { runCronJob } = await import("../cron-runner.mjs")

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } })
}

describe("cron runner", () => {
  it("rejects the retired Aramco job without making a request", async () => {
    const fetchImpl = vi.fn()
    expect(await runCronJob("fuel-aramco-sync", { secret: "test-secret", fetchImpl, log: vi.fn() })).toBe(1)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("does not call the retired maintenance reminders job", async () => {
    const fetchImpl = vi.fn()
    const exitCode = await runCronJob("maintenance-reminders", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl,
    })

    expect(exitCode).toBe(1)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("maps the shared sync contract to the documented exit codes", async () => {
    const log = vi.fn()
    const conflict = await runCronJob("dte", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(409, { ok: false, outcome: "conflict", code: "DTE_CRON_ACTIVE_RUN" })),
    })
    const partial = await runCronJob("sales", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(503, { ok: false, outcome: "partial", code: "DTE_CRON_PARTIAL" })),
    })
    expect(conflict).toBe(2)
    expect(partial).toBe(1)
  })

  it("keeps a degraded health result live but rejects a redirect or malformed payload", async () => {
    const log = vi.fn()
    const health = await runCronJob("health", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "degraded", code: "DTE_HEALTH_DEGRADED", status: "degraded" })),
    })
    const redirect = await runCronJob("dte", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(new Response("redirect", { status: 302 })),
    })
    expect(health).toBe(0)
    expect(redirect).toBe(1)
  })

  it("does not print its bearer token or a raw response", async () => {
    const log = vi.fn()
    const secret = "bearer-token-must-never-appear"
    await runCronJob("dte", {
      secret,
      log,
      fetchImpl: vi.fn().mockResolvedValue(new Response(`bad ${secret}`, { status: 503 })),
    })
    expect(log.mock.calls.flat().join(" ")).not.toContain(secret)
  })

  it("rejects a syntactically JSON response whose outcome and code disagree", async () => {
    const log = vi.fn()

    const exitCode = await runCronJob("dte", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, {
        ok: true,
        outcome: "success",
        code: "DTE_CRON_PARTIAL",
      })),
    })

    expect(exitCode).toBe(1)
    expect(log).toHaveBeenCalledWith(expect.stringContaining("DTE_CRON_RUNNER_CONTRACT"))
  })

  // CO-029/CO-039: los crons de Combustibles usan su propio prefijo
  // (FUEL_CRON_*) — el runner no debe exigirles fingir ser jobs DTE.
  it("accepts the FUEL_CRON_ prefix for combustibles jobs", async () => {
    const log = vi.fn()
    const success = await runCronJob("fuel-anomaly-detection", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "success", code: "FUEL_CRON_SUCCESS" })),
    })
    const partial = await runCronJob("fuel-copec-sync", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(503, { ok: false, outcome: "partial", code: "FUEL_CRON_PARTIAL" })),
    })
    expect(success).toBe(0)
    expect(partial).toBe(1)
  })

  // Documentos generados → Cloudreve: éxito, apagado (200) y falla (503).
  it("accepts the GENDOCS_CRON_ contract for the generated documents archive", async () => {
    const run = (status: number, body: Record<string, unknown>) => runCronJob("generated-documents-archive", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(status, body)),
    })
    expect(await run(200, { ok: true, outcome: "success", code: "GENDOCS_CRON_SUCCESS" })).toBe(0)
    expect(await run(200, { ok: true, outcome: "disabled", code: "GENDOCS_CRON_DISABLED" })).toBe(0)
    expect(await run(503, { ok: false, outcome: "failed", code: "GENDOCS_CRON_FAILED" })).toBe(1)
  })

  it("accepts the dedicated Fleet GPS contract for OnWay", async () => {
    const success = await runCronJob("fleet-onway-sync", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, {
        ok: true,
        outcome: "success",
        code: "FLEET_GPS_CRON_SUCCESS",
      })),
    })
    expect(success).toBe(0)
  })

  // Informe diario de flota: contrato sync estándar con prefijo propio.
  it("accepts the FLEET_DAILY_REPORT_ contract for the fleet daily report", async () => {
    const run = (status: number, body: Record<string, unknown>) => runCronJob("fleet-daily-report", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(status, body)),
    })
    expect(await run(200, { ok: true, outcome: "success", code: "FLEET_DAILY_REPORT_SUCCESS" })).toBe(0)
    expect(await run(200, { ok: true, outcome: "disabled", code: "FLEET_DAILY_REPORT_DISABLED" })).toBe(0)
    expect(await run(503, { ok: false, outcome: "failed", code: "FLEET_DAILY_REPORT_FAILED" })).toBe(1)
  })

  it("accepts the TALANA_CRON_ contract and calls Talana with the Bearer only", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, {
      ok: true,
      outcome: "success",
      code: "TALANA_CRON_SUCCESS",
    }))
    const success = await runCronJob("talana-workers-sync", {
      secret: "cron-secret",
      internalSecret: "must-not-be-sent",
      log: vi.fn(),
      fetchImpl,
    })
    expect(success).toBe(0)
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://app:3000/api/cron/talana-workers-sync",
      expect.objectContaining({ headers: { Authorization: "Bearer cron-secret", Accept: "application/json" } }),
    )
    // Un blocked/partial del orquestador es degradación visible, no éxito.
    const degraded = await runCronJob("talana-workers-sync", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(503, { ok: false, outcome: "partial", code: "TALANA_CRON_PARTIAL" })),
    })
    expect(degraded).toBe(1)
    // Un payload con el prefijo de otro contrato no se acepta.
    const wrongPrefix = await runCronJob("talana-workers-sync", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "success", code: "DTE_CRON_SUCCESS" })),
    })
    expect(wrongPrefix).toBe(1)
  })

  it("accepts the RRHH_CRON_ contract for both Recursos Humanos jobs", async () => {
    for (const job of ["rrhh-diario", "rrhh-comprobantes"]) {
      const run = (status: number, body: Record<string, unknown>) => runCronJob(job, {
        secret: "cron-secret", log: vi.fn(), fetchImpl: vi.fn().mockResolvedValue(jsonResponse(status, body)),
      })
      expect(await run(200, { ok: true, outcome: "success", code: "RRHH_CRON_SUCCESS" })).toBe(0)
      expect(await run(200, { ok: true, outcome: "disabled", code: "RRHH_CRON_DISABLED" })).toBe(0)
      expect(await run(503, { ok: false, outcome: "partial", code: "RRHH_CRON_PARTIAL" })).toBe(1)
      expect(await run(200, { ok: true, outcome: "success", code: "TALANA_CRON_SUCCESS" })).toBe(1)
    }
  })

  it("sends the second secret only to Fleet GPS jobs", async () => {
    const gpsFetch = vi.fn().mockResolvedValue(jsonResponse(200, {
      ok: true,
      outcome: "success",
      code: "FLEET_GPS_CRON_SUCCESS",
    }))
    await runCronJob("fleet-onway-sync", {
      secret: "cron-secret",
      internalSecret: "fleet-secret",
      log: vi.fn(),
      fetchImpl: gpsFetch,
    })
    expect(gpsFetch.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer cron-secret",
      "X-Fleet-Gps-Cron-Secret": "fleet-secret",
    })

    const regularFetch = vi.fn().mockResolvedValue(jsonResponse(200, {
      ok: true,
      outcome: "success",
      code: "DTE_CRON_SUCCESS",
    }))
    await runCronJob("dte", {
      secret: "cron-secret",
      internalSecret: "must-not-be-sent",
      log: vi.fn(),
      fetchImpl: regularFetch,
    })
    expect(regularFetch.mock.calls[0]?.[1]?.headers).not.toHaveProperty("X-Fleet-Gps-Cron-Secret")
  })

  it("sends the fuel internal secret to the Copec and VisionLink jobs", async () => {
    for (const job of ["fuel-copec-sync", "fuel-visionlink-sync"]) {
      const fuelFetch = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "success", code: "FUEL_CRON_SUCCESS" }))
      await runCronJob(job, { secret: "cron-secret", internalSecret: "fuel-secret", log: vi.fn(), fetchImpl: fuelFetch })
      expect(fuelFetch.mock.calls[0]?.[1]?.headers).toMatchObject({
        Authorization: "Bearer cron-secret",
        "X-Fuel-Cron-Secret": "fuel-secret",
      })
    }
    // La detección de anomalías no entra a ningún portal: sólo Bearer.
    const anomalyFetch = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "success", code: "FUEL_CRON_SUCCESS" }))
    await runCronJob("fuel-anomaly-detection", { secret: "cron-secret", internalSecret: "must-not-be-sent", log: vi.fn(), fetchImpl: anomalyFetch })
    expect(anomalyFetch.mock.calls[0]?.[1]?.headers).not.toHaveProperty("X-Fuel-Cron-Secret")
  })

  it("maps a rate-limited response to a failed runner exit without accepting it as provider failure", async () => {
    const exitCode = await runCronJob("fuel-copec-sync", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(429, { ok: false, outcome: "rate_limited", code: "FUEL_CRON_RATE_LIMITED" })),
    })
    expect(exitCode).toBe(1)
  })

  it("rejects a combustibles job whose payload wears the DTE prefix instead of its own", async () => {
    const log = vi.fn()
    const exitCode = await runCronJob("fuel-statement-notifications", {
      secret: "cron-secret",
      log,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, outcome: "success", code: "DTE_CRON_SUCCESS" })),
    })
    expect(exitCode).toBe(1)
    expect(log).toHaveBeenCalledWith(expect.stringContaining("DTE_CRON_RUNNER_CONTRACT"))
  })

  it("accepts the FEEDBACK_CRON_ contract for ticket SLA reminders", async () => {
    const exitCode = await runCronJob("feedback-sla-reminders", {
      secret: "cron-secret",
      log: vi.fn(),
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse(200, {
        ok: true,
        outcome: "success",
        code: "FEEDBACK_CRON_SUCCESS",
      })),
    })

    expect(exitCode).toBe(0)
  })
})

/* Cada ruta que llama el runner declara `ok` en sus respuestas. */
describe("rutas de cron que llama el runner", () => {
  it("toda respuesta con `outcome` declara también `ok`", async () => {
    const { readFileSync } = await import("node:fs")
    const path = await import("node:path")
    const root = path.resolve(__dirname, "../..")
    const runner = readFileSync(path.join(root, "scripts/cron-runner.mjs"), "utf8")
    const routes = [...runner.matchAll(/url: "http:\/\/app:3000\/api\/cron\/([a-z0-9-]+)"/g)].map((match) => match[1]!)
    expect(routes.length).toBeGreaterThan(10)

    const missing: string[] = []
    for (const route of routes) {
      const source = readFileSync(path.join(root, "app/api/cron", route, "route.ts"), "utf8")
      for (const literal of source.matchAll(/NextResponse\.json\(\s*\{([^}]*)\}/g)) {
        const body = literal[1]!
        if (/\boutcome\s*:/.test(body) && !/\bok\s*:/.test(body)) missing.push(`${route}: {${body.trim().slice(0, 60)}…}`)
      }
    }
    expect(missing).toEqual([])
  })
})
