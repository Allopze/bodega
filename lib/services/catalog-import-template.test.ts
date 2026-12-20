import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import ExcelJS from "exceljs"
import { parseFleetXlsx } from "@/lib/combustibles/fleet-xlsx-import"
import { parseCatalogWorkbook } from "./catalog-import"
import {
  FLEET_VEHICLE_IMPORT_TEMPLATE,
  PRODUCT_IMPORT_TEMPLATE,
  SUPPLIER_IMPORT_TEMPLATE,
  WORKER_IMPORT_TEMPLATE,
  buildImportTemplateBase64,
  type ImportTemplateSpec,
} from "./catalog-import-template"

const ALL: Array<[string, ImportTemplateSpec]> = [
  ["proveedores", SUPPLIER_IMPORT_TEMPLATE],
  ["productos", PRODUCT_IMPORT_TEMPLATE],
  ["trabajadores", WORKER_IMPORT_TEMPLATE],
  ["vehículos", FLEET_VEHICLE_IMPORT_TEMPLATE],
]

async function load(spec: ImportTemplateSpec) {
  const bytes = Buffer.from(await buildImportTemplateBase64(spec), "base64")
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(bytes as never)
  return { bytes, workbook }
}

const headersOf = (spec: ImportTemplateSpec) => spec.columns.map((column) => column.header)

describe("plantillas de importación de catálogos", () => {
  it.each(ALL)("%s: los encabezados van en la primera hoja, que es la que lee el importador", async (_name, spec) => {
    const { workbook } = await load(spec)
    const first = workbook.worksheets[0]!
    expect(first.name).toBe(spec.sheet)
    expect((first.getRow(1).values as unknown[]).slice(1).map(String)).toEqual(headersOf(spec))
    expect(first.rowCount).toBe(1)
  })

  it.each(ALL)("%s: la hoja «Instrucciones» describe todas las columnas y dice cuáles son obligatorias", async (_name, spec) => {
    const { workbook } = await load(spec)
    const guide = workbook.getWorksheet("Instrucciones")!
    const required = new Map<string, string>()
    guide.eachRow((row, index) => {
      if (index > 1 && row.getCell(1).value) required.set(String(row.getCell(1).value), String(row.getCell(2).value ?? ""))
    })
    for (const column of spec.columns) expect(required.get(column.header)).toBe(column.required ? "Sí" : "No")
  })

  it.each(ALL)("%s: cada columna trae una ayuda en español y nada de jerga técnica", (_name, spec) => {
    for (const column of spec.columns) {
      expect(column.help.trim().length).toBeGreaterThan(3)
      expect(column.help).not.toMatch(/\b(null|undefined|slug|snake_case|FormData)\b/i)
    }
  })

  describe("proveedores, productos y trabajadores: el lector genérico de catálogos", () => {
    it.each(ALL.slice(0, 3))("%s: la plantilla vacía se lee sin errores y con las mismas columnas", async (_name, spec) => {
      const { bytes } = await load(spec)
      const parsed = await parseCatalogWorkbook(bytes)
      expect(parsed.ok).toBe(true)
      expect(parsed.headers).toEqual(headersOf(spec))
      expect(parsed.rows).toEqual([])
    })

    it("con ID la fila actualiza y sin ID crea", async () => {
      const { workbook } = await load(SUPPLIER_IMPORT_TEMPLATE)
      const sheet = workbook.worksheets[0]!
      sheet.addRow(["sup-1", "Ferretería Norte"])
      sheet.addRow(["", "Distribuidora Sur"])
      const bytes = Buffer.from(await workbook.xlsx.writeBuffer())

      const parsed = await parseCatalogWorkbook(bytes)
      expect(parsed.rows.map((row) => row.decision)).toEqual(["update", "create"])
    })

    /**
     * Las columnas que lee cada acción están en su código, no en una constante
     * compartida: si alguien agrega o renombra una clave en el importador, la
     * plantilla tiene que seguirlo. Se comparan las claves `v["…"]` de la acción
     * con las columnas de la plantilla (la columna ID la usa el lector genérico).
     */
    const ACTIONS: Array<[string, ImportTemplateSpec, string, string]> = [
      ["proveedores", SUPPLIER_IMPORT_TEMPLATE, "app/(app)/admin/proveedores/actions.ts", "importSuppliersFromXlsx"],
      ["productos", PRODUCT_IMPORT_TEMPLATE, "app/(app)/admin/productos/actions/imports.ts", "importProductsFromXlsx"],
      ["trabajadores", WORKER_IMPORT_TEMPLATE, "app/(app)/admin/trabajadores/actions.ts", "importWorkersFromXlsx"],
    ]
    // Sin tilde: el importador de trabajadores acepta las dos grafías de «Código cargo».
    const ACCEPTED_ALIASES = new Set(["Codigo cargo"])

    it.each(ACTIONS)("%s: la plantilla tiene exactamente las columnas que lee la acción de importar", (_name, spec, file, fn) => {
      const source = readFileSync(path.join(process.cwd(), file), "utf8")
      const start = source.indexOf(`export async function ${fn}(`)
      expect(start).toBeGreaterThan(-1)
      const body = source.slice(start, source.indexOf("\n}\n", start))
      const read = new Set([...body.matchAll(/(?:\bv|\.values)\["([^"]+)"\]/g)].map((match) => match[1]!))

      const templateColumns = headersOf(spec).filter((header) => header !== "ID")
      expect([...read].filter((key) => !ACCEPTED_ALIASES.has(key)).sort()).toEqual([...templateColumns].sort())
    })
  })

  describe("vehículos: el lector de la planilla de flota", () => {
    it("la plantilla vacía pasa la comprobación de encabezados", async () => {
      const { bytes } = await load(FLEET_VEHICLE_IMPORT_TEMPLATE)
      const parsed = await parseFleetXlsx(bytes)
      expect(parsed.errors).toEqual([])
      expect(parsed.rows).toEqual([])
    })

    it("una fila completa se lee con cada dato en su columna", async () => {
      const { workbook } = await load(FLEET_VEHICLE_IMPORT_TEMPLATE)
      workbook.worksheets[0]!.addRow(["CAM-12", "ab-12-34", "Faena Norte", "Camión 3/4", "Hino", "500", 2021])
      const bytes = Buffer.from(await workbook.xlsx.writeBuffer())

      const parsed = await parseFleetXlsx(bytes)
      expect(parsed.errors).toEqual([])
      expect(parsed.rows).toEqual([
        expect.objectContaining({ code: "CAM-12", plate: "AB-12-34", worksiteName: "Faena Norte", type: "camion_3_4", brand: "Hino", model: "500", year: 2021 }),
      ])
    })

    it("el encabezado del código va sin tilde: el lector compara sin normalizar tildes", async () => {
      expect(headersOf(FLEET_VEHICLE_IMPORT_TEMPLATE)[0]).toBe("Codigo")

      const withAccent = new ExcelJS.Workbook()
      const sheet = withAccent.addWorksheet("Vehículos")
      sheet.addRow(["Código", "Patente", "Faena", "Tipo", "Marca", "Modelo", "Año"])
      const parsed = await parseFleetXlsx(Buffer.from(await withAccent.xlsx.writeBuffer()))
      expect(parsed.errors[0]?.message).toContain("CODIGO")
    })

    it("los tipos de la ayuda son los que el lector reconoce", () => {
      const help = FLEET_VEHICLE_IMPORT_TEMPLATE.columns.find((column) => column.header === "Tipo")!.help
      for (const type of ["Camión", "Camioneta", "Station wagon", "Camión 3/4"]) expect(help).toContain(type)
    })
  })
})
