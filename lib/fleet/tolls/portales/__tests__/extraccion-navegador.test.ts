import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser } from "patchright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { extraerTransitosPostLogin } from "../adapters/asistente_extraccion"
import type { ContextoScraping } from "../adapters/base"
import { conNavegador } from "./navegador"

/**
 * Pruebas de la extracción genérica con Chromium real sobre páginas HTML locales
 * (sin red): descargas múltiples, descargas en pestaña nueva y tablas paginadas.
 */
let browser: Browser
const carpetas: string[] = []

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
})
afterAll(async () => {
  await browser?.close()
  for (const c of carpetas) rmSync(c, { recursive: true, force: true })
})

async function crearContexto(html: string) {
  const dirDescargas = mkdtempSync(join(tmpdir(), "peajes-nav-"))
  carpetas.push(dirDescargas)
  const browserContext = await browser.newContext({ acceptDownloads: true })
  const page = await browserContext.newPage()
  await page.setContent(html)
  const logs: string[] = []
  const avisos: string[] = []
  const ctx: ContextoScraping = {
    cuenta: { id: "cta", concesionaria: "portal", nombre: "Prueba" },
    page,
    browserContext,
    dirDescargas,
    sesion: {},
    log: (m) => logs.push(m),
    advertir: (m) => avisos.push(m),
    guardarEvidencia: async () => null,
  }
  return { ctx, logs, avisos, cerrar: () => browserContext.close() }
}

const csv = (filas: string[]) =>
  `data:text/csv;charset=utf-8,${encodeURIComponent(["Patente;Fecha;Pórtico;Monto", ...filas].join("\n"))}`

describe.skipIf(!conNavegador)("extracción genérica post-login (Chromium real)", () => {
  it("descarga TODOS los archivos de detalle (uno por factura) y une los solapes sin duplicar", async () => {
    const html = `
      <a download="factura1.csv" href="${csv(["JGZH29;14/10/2026 10:00;P1;3100"])}">Descargar detalle</a>
      <a download="factura2.csv" href="${csv(["VPTR69;15/10/2026 11:00;P2;2000"])}">Descargar detalle</a>
      <a download="todo.csv" href="${csv(["JGZH29;14/10/2026 10:00;P1;3100", "VPTR69;15/10/2026 11:00;P2;2000"])}">Exportar CSV</a>`
    const { ctx, avisos, cerrar } = await crearContexto(html)
    try {
      const res = await extraerTransitosPostLogin(ctx, "2026-10-01", "2026-10-31", {
        textosBotonDescarga: /descargar\s+detalle|exportar\s+csv/i,
      })
      expect(res.map((t) => t.patente).sort()).toEqual(["JGZH29", "VPTR69"])
      expect(avisos).toEqual([])
    } finally {
      await cerrar()
    }
  })

  it("captura descargas que el portal abre en una pestaña nueva", async () => {
    const html = `<a href="#" id="abrir">Descargar detalle</a>
      <script>
        document.getElementById("abrir").addEventListener("click", (e) => {
          e.preventDefault();
          const w = window.open("about:blank");
          const a = w.document.createElement("a");
          a.download = "popup.csv";
          a.href = ${JSON.stringify(csv(["JGZH29;20/10/2026 08:00;P9;4100"]))};
          w.document.body.appendChild(a);
          a.click();
        });
      </script>`
    const { ctx, cerrar } = await crearContexto(html)
    try {
      const res = await extraerTransitosPostLogin(ctx, "2026-10-01", "2026-10-31", { textosBotonDescarga: /descargar\s+detalle/i })
      expect(res).toHaveLength(1)
      expect(res[0]).toMatchObject({ patente: "JGZH29", monto: 4100, puntoCobro: "P9" })
    } finally {
      await cerrar()
    }
  })

  it("aplica fechas en inputs ocultos y descarga el CSV del portal (convenios.dll)", async () => {
    const html = `
      <input type="hidden" id="FechaDesde" name="FechaDesde" value="04/11/2026" />
      <input type="hidden" id="FechaHasta" name="FechaHasta" value="04/11/2026" />
      <div id="divFechaDesde">04/11/2026</div>
      <div id="divFechaHasta">04/11/2026</div>
      <a id="filtrar" href="javascript:void(0)">Filtrar</a>
      <a id="csv" download="consumos.csv" href="data:text/csv;charset=utf-8,">» CSV</a>
      <script>
        document.getElementById("filtrar").addEventListener("click", () => {
          const desde = document.getElementById("FechaDesde").value;
          const hasta = document.getElementById("FechaHasta").value;
          const filas = desde === "01/10/2026" && hasta === "31/10/2026"
            ? ["JGZH29;14/10/2026 10:00;P1;3100", "VPTR69;15/10/2026 11:00;P2;2000"]
            : [];
          document.getElementById("csv").href =
            "data:text/csv;charset=utf-8," +
            encodeURIComponent(["Patente;Fecha;Pórtico;Monto", ...filas].join("\\n"));
        });
      </script>`
    const { ctx, cerrar } = await crearContexto(html)
    try {
      const res = await extraerTransitosPostLogin(ctx, "2026-10-01", "2026-10-31")
      expect(res).toHaveLength(2)
      expect(res.reduce((s, t) => s + t.monto, 0)).toBe(5100)
      expect(await ctx.page.locator("#divFechaDesde").textContent()).toBe("01/10/2026")
      expect(await ctx.page.locator("#divFechaHasta").textContent()).toBe("31/10/2026")
    } finally {
      await cerrar()
    }
  })

  it("lee una tabla paginada completa e ignora la tabla de resumen sin pórtico", async () => {
    const html = `
      <table id="resumen"><tr><th>Patente</th><th>Fecha</th><th>Total</th></tr>
        <tr><td>JGZH29</td><td>31/10/2026</td><td>$ 99.999</td></tr></table>
      <table id="detalle"><thead><tr><th>Patente</th><th>Fecha</th><th>Pórtico</th><th>Monto</th></tr></thead><tbody></tbody></table>
      <ul class="pagination"><li id="li-sig"><a href="#" id="sig">Siguiente</a></li></ul>
      <script>
        const paginas = [
          [["JGZH29","01/10/2026 08:00","P1","$ 1.000"],["JGZH29","02/10/2026 08:00","P1","$ 1.000"]],
          [["VPTR69","03/10/2026 09:00","P2","$ 2.000"]],
        ];
        let actual = 0;
        const pintar = () => {
          document.querySelector("#detalle tbody").innerHTML = paginas[actual]
            .map((f) => "<tr>" + f.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("");
          document.getElementById("li-sig").className = actual === paginas.length - 1 ? "disabled" : "";
        };
        document.getElementById("sig").addEventListener("click", (e) => {
          e.preventDefault();
          if (actual < paginas.length - 1) { actual++; pintar(); }
        });
        pintar();
      </script>`
    const { ctx, cerrar } = await crearContexto(html)
    try {
      const res = await extraerTransitosPostLogin(ctx, "2026-10-01", "2026-10-31")
      expect(res).toHaveLength(3)
      expect(res.reduce((s, t) => s + t.monto, 0)).toBe(4000)
    } finally {
      await cerrar()
    }
  })
})

it.skipIf(!conNavegador)("conserva el contrato aunque el selector tenga opciones numéricas", async () => {
  const {ctx,avisos,cerrar} = await crearContexto(`
    <input type="date"><input type="date">
    <select id="convenioID" onchange="document.getElementById('monto').textContent='2900'">
      <option value="101">101</option><option value="202">202</option>
    </select>
    <table><tr><th>Patente</th><th>Fecha</th><th>Pórtico</th><th>Monto</th></tr>
      <tr><td>JGZH29</td><td>14/10/2026 10:00</td><td>P1</td><td id="monto">1200</td></tr></table>`)
  try {
    const res = await extraerTransitosPostLogin({...ctx,registrarFuente:()=>{}},"2026-10-01","2026-10-31",
      {consultarAntesDeDescargar:false,textosMenuTransitos:[]})
    expect(await ctx.page.locator("#convenioID").inputValue()).toBe("101")
    expect(avisos).toEqual([])
    expect(res.map(t=>t.monto)).toEqual([1200])
  } finally {await cerrar()}
})
