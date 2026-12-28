import { defineConfig, devices } from "@playwright/test"
import { resolveE2eDatabaseUrl } from "./e2e/environment"

const port = 3100
const configuredLocalWorkers = Number.parseInt(process.env.PLAYWRIGHT_WORKERS ?? "1", 10)
const localWorkers = Number.isSafeInteger(configuredLocalWorkers) && configuredLocalWorkers > 0
  ? configuredLocalWorkers
  : 1
// El setup borra y reconstruye el esquema: sólo una URL E2E explícita puede
// activar el webServer. `DATABASE_URL` puede apuntar a desarrollo o producción
// y jamás se usa como fallback destructivo.
const databaseUrl = resolveE2eDatabaseUrl()
if (databaseUrl?.startsWith("postgres:///")) {
  // postgres-js uses TCP for a hostless URL unless PGHOST is explicit; psql
  // and the E2E server use the local socket in this development setup.
  process.env.PGHOST ??= "/var/run/postgresql"
}

/**
 * Flujos que se usan en terreno, con el teléfono en la mano.
 *
 * La lista se acotó tras la primera corrida real en WebKit, que dejó 12 fallos,
 * **ninguno de los cuales era un defecto de la aplicación en Safari**.
 *
 * `worker-delivery-flow` volvió al alcance: sus aserciones usaban
 * `getByRole("row")` y a 390 px `DataTable` muestra tarjetas, no filas — el
 * contrato de TASK-UI-004 funcionando. Ahora localizan con `listRecord`, que
 * resuelve en ambas representaciones.
 *
 * `ppa-offline` sigue fuera: prueba fontanería de Service Worker, IndexedDB y
 * permisos de notificación con `context.grantPermissions(["notifications"])` y
 * un `Object.defineProperty(Notification, …)` que WebKit no expone.
 *
 * Pero sus escenarios de **formulario** sí pasaban en Safari y quedaban fuera
 * sólo por compartir archivo con los de plumbing. Viven ahora en
 * `ppa-formulario.spec.ts` y entran aquí: verificación de RUT y progresión por
 * pasos se certifican en WebKit, y lo que queda sin certificar es exactamente
 * lo que el motor no puede ejecutar, ni un escenario más.
 */
const MOBILE_FIELD_FLOWS = /(ppa-flow|ppa-formulario|tae-public-flow|print-mobile|delivery-print|worker-delivery-flow|reflow-anchos|rrhh-telefono)\.spec\.ts/

export default defineConfig({
  testDir: "./e2e",
  // `e2e/` también aloja pruebas unitarias del propio harness, que corren en
  // Vitest. Sin este filtro Playwright intenta cargarlas, muere al importar
  // Vitest desde CommonJS y termina con "0 tests in 0 files" y salida 0: la
  // suite completa quedaba verde sin ejecutar un solo escenario.
  testMatch: "**/*.spec.ts",
  timeout: 150_000,
  fullyParallel: false,
  // 1 retry in CI absorbs transient runner flakiness (resource contention,
  // not app bugs — a real bug fails consistently across retries too);
  // local runs stay at 0 so a real failure is never hidden while iterating.
  retries: process.env.CI ? 1 : 0,
  // 1 worker en CI y 1 por defecto en el servidor local. Con la suite ya
  // shardeada en 6 runners, un worker por shard SIGUE dando más paralelismo
  // total que el job único
  // original (4 tests concurrentes contra 2), y a cambio cada test deja de
  // competir por CPU con un segundo navegador, el servidor Next y Postgres en la
  // misma VM de 4 núcleos. Esa contención es la causa de fondo de las fallas que
  // sólo ocurren en CI: clics que llegan antes de que React hidrate y
  // presupuestos de latencia que se pasan por ruido de hardware, no por la app.
  // PLAYWRIGHT_WORKERS permite elevarlo explícitamente fuera del servidor
  // compartido cuando el equipo tenga recursos dedicados.
  workers: process.env.CI ? 1 : localWorkers,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    // Sin esto Playwright usa su default —esperar indefinidamente— y una acción sobre
    // un locator que ya no resuelve cuelga hasta agotar los 150 s del test. Así se veían
    // los 20 timeouts de la familia inspecciones: el `<SelectItem>` de plantillas ganó un
    // prefijo de tipo y los specs lo buscaban con una regex anclada, pero en vez de un
    // fallo legible de "el locator no resolvió" daba un timeout mudo. Son 20 × 150 s ≈ 50
    // minutos de reloj muerto en la corrida completa.
    //
    // 15 s es holgado para cualquier interacción real de esta app y convierte un selector
    // vencido en un fallo rápido que nombra el locator. El presupuesto de los flujos
    // lentos sigue viviendo en `timeout` y en los `test.setTimeout` de cada spec.
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  webServer: databaseUrl
    ? {
        command: `E2E_DATABASE_URL=${databaseUrl} E2E_ALLOW_DESTRUCTIVE_RESET=true E2E_PORT=${port} bash e2e/start-server.sh`,
        url: `http://localhost:${port}/login`,
        reuseExistingServer: true,
        // start-server.sh runs db setup THEN a full `npm run build` THEN starts
        // the server. On the shared local host, setup plus the production
        // build can exceed five minutes even though both steps eventually
        // complete; leave enough margin without changing the per-test budget.
        timeout: 600_000,
      }
    : undefined,
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    /*
     * Navegadores móviles reales (TASK-UI-008, 013, 016).
     *
     * La auditoría pedía certificar Safari y Chrome móvil, y la configuración
     * sólo declaraba Desktop Chrome: no era que faltara ejecutar la prueba,
     * era que no había con qué ejecutarla. Estos dos proyectos **no** corren en
     * la suite por defecto —duplicar escenarios en tres motores la haría
     * inviable, y §3.1 ya documenta que el paralelismo actual va justo—. Se
     * activan con una variable, porque Playwright no tiene proyectos opcionales
     * y un `--project` sobre un proyecto no declarado falla:
     *
     *   E2E_MOBILE_BROWSERS=1 npx playwright test --project=mobile-safari
     *   E2E_MOBILE_BROWSERS=1 npx playwright test --project=mobile-chrome
     *
     * Requiere `npx playwright install webkit` la primera vez: CI sólo instala
     * chromium.
     *
     * El alcance son los flujos de terreno, que es donde el navegador móvil
     * decide: PPA, TAE público, entregas, impresión, reflow y las vacaciones
     * y permisos de cada persona.
     */
    ...(process.env.E2E_MOBILE_BROWSERS === "1"
      ? [
          {
            name: "mobile-safari",
            use: { ...devices["iPhone 13"] },
            testMatch: MOBILE_FIELD_FLOWS,
          },
          {
            name: "mobile-chrome",
            use: { ...devices["Pixel 7"] },
            testMatch: MOBILE_FIELD_FLOWS,
          },
        ]
      : []),
  ],
})
