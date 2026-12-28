import { defineConfig } from "vitest/config"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { pgliteTestFiles } from "./tests/pglite-files"
import { COVERAGE_EXCLUDE, COVERAGE_EXCLUDE_AFTER_REMAP, COVERAGE_INCLUDE } from "./vitest.coverage.shared"

const projectRoot = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@": projectRoot,
      "next/server": path.join(projectRoot, "node_modules/next/server.js"),
    },
  },
  test: {
    environment: "node",
    include:     ["**/*.test.ts", "**/*.test.tsx"],
    // Los worktrees de sesión (`.claude/worktrees/**` y `.worktrees/**`) son
    // copias completas del repo, con su propio `node_modules`. Sin excluirlos,
    // vitest corre cada test dos o tres veces y los de React fallan con
    // «Cannot read properties of null (reading 'useState')», porque se carga
    // una segunda copia de React desde el `node_modules` del worktree. Además
    // el resultado local deja de ser comparable con CI, donde el worktree no
    // existe: un archivo arreglado en esta rama seguía fallando por la copia de
    // otra rama.
    exclude:     [...pgliteTestFiles, "**/node_modules/**", ".next", ".tmp", ".claude/worktrees/**", ".worktrees/**", "referencia-resolver-onway/**", "peajes-scrapper/**"],
    setupFiles:  ["./components/__tests__/setup.ts"],
    env: {
      DATABASE_URL: "postgres:///bodega_test",
      // Aquí no hay base. Tras cada conexión fallida postgres.js espera más antes de la siguiente (hasta 20 s): una prueba
      // que llegaba a consultarla agotaba su límite sin que fallara ninguna comprobación (CI del 2026-12-28). Con 0 el
      // error llega al instante. No está en su README; `db-safety.test.ts` avisa si una versión deja de leerla.
      PGBACKOFF: "0",
      // Los lectores de peajes hacen pausas entre consultas al portal; en pruebas no hay portal que cuidar.
      PEAJES_RITMO: "0",
    },
    // En local Vitest 4 usaría CPU-1 workers (11 en este servidor). Tres
    // conservan paralelismo sin desplazar sshd, Next y Postgres. CI mantiene
    // su política propia; VITEST_MAX_WORKERS permite un override explícito.
    maxWorkers: process.env.CI ? undefined : 3,
    fileParallelism: true,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    server: { deps: { inline: ["next-auth"] } },
    // Sin `thresholds` a propósito: este proyecto no ejecuta las 53 suites
    // PGlite, así que su cifra aislada castiga a `lib/services/**` por lo que
    // cubre el otro proyecto. El umbral se aplica sobre la corrida combinada
    // (`npm run test:coverage:all`), que es la única cifra comparable
    // (H-12, AUDITORIA_BUGS_2026-08-05.md).
    coverage: {
      reporter: ["text", "lcov"],
      include: COVERAGE_INCLUDE,
      exclude: COVERAGE_EXCLUDE,
      excludeAfterRemap: COVERAGE_EXCLUDE_AFTER_REMAP,
    },
  },
})
