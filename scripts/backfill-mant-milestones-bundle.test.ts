import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { expect, it } from "vitest"

it("carga el bundle de Docker y genera el informe Excel en Node ESM", () => {
  const dockerfile = readFileSync("Dockerfile", "utf8")
  const build = dockerfile.match(/RUN [\s\S]*?\n(?=\n|$)/g)?.find((step) =>
    step.includes("scripts/backfill-mant-milestones.ts"),
  )
  expect(build).toBeDefined()

  // Bajo el repositorio, para que los paquetes externalizados resuelvan desde node_modules.
  const dir = mkdtempSync(path.join(process.cwd(), ".tmp-milestones-test-"))
  try {
    const command = build!.replace(/^RUN /, "").replace("--outdir=/tmp/fuel", `--outdir=${dir}`)
    const bundled = spawnSync("sh", ["-c", command], { encoding: "utf8" })
    expect(bundled.stderr, bundled.stderr).not.toContain("ERROR")
    expect(bundled.status, bundled.stderr).toBe(0)

    const bundleUrl = pathToFileURL(path.join(dir, "backfill-mant-milestones.mjs")).href
    const program = `
      const url = process.argv[1];
      process.argv[1] = 'test-import';
      const { buildReportWorkbook } = await import(url);
      const report = {
        modo: 'ensayo', equipos: 0,
        preventivas: { total: 0, porBase: {}, porRevision: {}, escritas: 0 },
        declaradas: { total: 0, conHito: 0, fijadasAhora: 0, porConfirmar: 0 },
        estados: { cambianEstado: 0, cambianProxima: 0 }, sinFila: 0,
      };
      const workbook = await buildReportWorkbook(report);
      const bytes = await workbook.xlsx.writeBuffer();
      if (bytes.length < 100 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw Error('Informe XLSX inválido');
    `
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", program, bundleUrl], {
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "postgres://test:test@127.0.0.1:1/test" },
    })
    expect(run.status, run.stderr).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 20_000)
