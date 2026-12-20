/**
 * Plantillas descargables de los importadores que abre `CatalogImportPanel`
 * (proveedores, productos, trabajadores y vehículos).
 *
 * Cada plantilla trae EXACTAMENTE las columnas que lee el importador de su
 * pantalla, en la primera hoja (los parsers sólo leen esa), más una hoja
 * «Instrucciones» que explica cada columna. Las columnas salen del código de
 * cada importador, no de lo que exporta la pantalla:
 *
 * - proveedores, productos y trabajadores: `parseCatalogWorkbook`
 *   (`lib/services/catalog-import.ts`) y las claves que lee cada acción
 *   (`app/(app)/admin/{proveedores,productos/actions,trabajadores}`). La columna
 *   «ID» decide si la fila crea o actualiza.
 * - vehículos: `parseFleetXlsx` (`lib/combustibles/fleet-xlsx-import.ts`), que
 *   pide siete encabezados y los compara en minúsculas pero CON tilde: por eso
 *   la columna es «Codigo» y no «Código».
 *
 * `catalog-import-template.test.ts` lee cada plantilla con el parser real.
 */
import ExcelJS from "exceljs"
import { FUEL_VEHICLE_TYPE_LABELS } from "@/lib/combustibles/validation"
import { PRODUCT_UNIT_CODES } from "@/lib/products/units"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"

export interface ImportTemplateColumn {
  header: string
  required: boolean
  width: number
  help: string
}

export interface ImportTemplateSpec {
  /** Nombre de la hoja de datos: la primera, la que lee el importador. */
  sheet: string
  filename: string
  columns: ImportTemplateColumn[]
  notes: string[]
}

const ID_HELP = "Déjalo vacío para crear uno nuevo. Para actualizar uno que ya existe, escribe su ID: sale del listado actual."

export const SUPPLIER_IMPORT_TEMPLATE: ImportTemplateSpec = {
  sheet: "Proveedores",
  filename: "plantilla-importar-proveedores.xlsx",
  columns: [
    { header: "ID", required: false, width: 30, help: ID_HELP },
    { header: "Nombre", required: true, width: 32, help: "Razón social del proveedor. Sin nombre, la fila se omite." },
    { header: "RUT", required: false, width: 14, help: "RUT del proveedor (ej. 76.123.456-7)." },
    { header: "Giro", required: false, width: 24, help: "Giro o actividad del proveedor." },
    { header: "Contacto", required: false, width: 22, help: "Nombre de la persona de contacto." },
    { header: "Email", required: false, width: 26, help: "Correo de contacto." },
    { header: "Teléfono", required: false, width: 16, help: "Teléfono de contacto." },
    { header: "Dirección", required: false, width: 30, help: "Dirección del proveedor." },
    { header: "Comuna", required: false, width: 16, help: "Comuna." },
    { header: "Ciudad", required: false, width: 16, help: "Ciudad." },
    { header: "Cond. pago", required: false, width: 16, help: "Condiciones de pago (ej. 30 días)." },
    { header: "Activo", required: false, width: 10, help: "Sí o No. Cualquier valor distinto de «No» deja al proveedor activo." },
    { header: "Notas", required: false, width: 30, help: "Notas internas." },
  ],
  notes: [
    "Una fila por proveedor. No cambies los nombres de las columnas ni muevas esta hoja: el importador lee la primera.",
    "La fila que trae el ID de un proveedor que ya existe lo actualiza, y las celdas vacías borran ese dato. La que no trae ID crea un proveedor nuevo.",
    "Una fila sin nombre se omite y el resumen del importador la cuenta como omitida.",
    "Para corregir lo que ya hay, descarga el listado actual desde el panel de importación: trae los ID.",
  ],
}

export const PRODUCT_IMPORT_TEMPLATE: ImportTemplateSpec = {
  sheet: "Productos",
  filename: "plantilla-importar-productos.xlsx",
  columns: [
    { header: "ID", required: false, width: 30, help: ID_HELP },
    { header: "Nombre", required: true, width: 36, help: "Nombre del producto. Sin nombre, la fila se omite." },
    { header: "Categoría", required: true, width: 28, help: "Nombre de la categoría. Si no existe, se crea. No uses la categoría «Repuestos»: los repuestos se crean en Mantención." },
    { header: "Descripción", required: false, width: 36, help: "Descripción del producto." },
    { header: "Unidad", required: true, width: 12, help: `Una de: ${PRODUCT_UNIT_CODES.join(", ")}. Escríbela tal cual, en minúscula.` },
    { header: "EPP", required: false, width: 8, help: "Escribe «Sí» (con tilde) si es un elemento de protección personal. Cualquier otro valor lo deja en No." },
    { header: "Prevención", required: false, width: 12, help: "Escribe «Sí» (con tilde) si lo gestiona Prevención. Cualquier otro valor lo deja en No." },
    { header: "Precio ref.", required: false, width: 12, help: "Precio de referencia: un número sin signo $ ni puntos de miles (ej. 1250). Vacío, queda sin precio." },
    { header: "Activo", required: false, width: 10, help: "Sí o No. Cualquier valor distinto de «No» deja al producto activo." },
  ],
  notes: [
    "Una fila por producto. No cambies los nombres de las columnas ni muevas esta hoja: el importador lee la primera.",
    "Se aplica de inmediato, sin pantalla de revisión.",
    "La fila que trae el ID de un producto que ya existe lo actualiza, y las celdas vacías borran la descripción y el precio. La que no trae ID crea un producto nuevo.",
    "El SKU lo asigna la plataforma al crear: este archivo no lo lee.",
    "Los repuestos no se importan aquí: se editan en Mantención.",
    "Para corregir lo que ya hay, descarga el listado actual desde el panel de importación: trae los ID.",
  ],
}

export const WORKER_IMPORT_TEMPLATE: ImportTemplateSpec = {
  sheet: "Trabajadores",
  filename: "plantilla-importar-trabajadores.xlsx",
  columns: [
    { header: "ID", required: false, width: 30, help: ID_HELP },
    { header: "RUT", required: false, width: 14, help: "RUT del trabajador (ej. 12.345.678-5)." },
    { header: "Nombre", required: true, width: 20, help: "Nombre del trabajador. Sin nombre, la fila se omite." },
    { header: "Apellido", required: true, width: 22, help: "Apellido del trabajador." },
    { header: "Cargo", required: false, width: 28, help: "Nombre del cargo. Si no existe, se crea marcado como pendiente de revisión. Sin cargo ni código, queda «Sin clasificar»." },
    { header: "Código cargo", required: false, width: 16, help: "Código del cargo. Si ya existe, manda sobre el nombre." },
    { header: "Supervisor", required: false, width: 22, help: "Nombre de su supervisor." },
    { header: "Prevencionista", required: false, width: 22, help: "Nombre de su prevencionista." },
    { header: "Faena", required: false, width: 24, help: "Nombre de la faena, tal como está en la plataforma y dentro de tu alcance. Obligatoria al crear; en un trabajador que ya existe no se lee." },
    { header: "Activo", required: false, width: 10, help: "Sí o No. Cualquier valor distinto de «No» deja al trabajador activo." },
  ],
  notes: [
    "Una fila por trabajador. No cambies los nombres de las columnas ni muevas esta hoja: el importador lee la primera.",
    "La fila que trae el ID de un trabajador que ya existe lo actualiza, y las celdas vacías borran ese dato. Su faena no cambia con esta planilla.",
    "La fila que no trae ID crea un trabajador nuevo: ahí la faena es obligatoria.",
    "El cargo se busca primero por «Código cargo» y después por «Cargo».",
    "Para corregir lo que ya hay, descarga el listado actual desde el panel de importación: trae los ID.",
  ],
}

export const FLEET_VEHICLE_IMPORT_TEMPLATE: ImportTemplateSpec = {
  sheet: "Vehículos",
  filename: "plantilla-importar-vehiculos.xlsx",
  columns: [
    { header: "Codigo", required: false, width: 14, help: "Código interno del equipo (ej. CAM-12). Opcional, pero la columna tiene que estar. El encabezado va sin tilde." },
    { header: "Patente", required: true, width: 14, help: "Patente del equipo, escrita igual que en la plataforma, con sus guiones si los tiene (ej. AB-12-34). No distingue mayúsculas. Si ya existe, la fila actualiza ese equipo; si no, lo crea." },
    { header: "Faena", required: true, width: 26, help: "Nombre de la faena, tal como está en la plataforma y dentro de tu alcance. No mueve un equipo que ya existe: para cambiarlo de faena usa «Trasladar equipos»." },
    { header: "Tipo", required: true, width: 18, help: `Uno de: ${Object.values(FUEL_VEHICLE_TYPE_LABELS).join(", ")}. Si escribes otro, se crea un tipo nuevo que un administrador tiene que revisar.` },
    { header: "Marca", required: false, width: 16, help: "Marca del equipo. En un equipo de Mantención se conserva la marca de su lista." },
    { header: "Modelo", required: false, width: 18, help: "Modelo del equipo." },
    { header: "Año", required: false, width: 8, help: "Año de fabricación, entre 1990 y 2030. Fuera de ese rango se ignora y el resumen lo avisa." },
  ],
  notes: [
    "Una fila por equipo. El archivo tiene que traer las siete columnas, aunque alguna vaya vacía; no cambies sus nombres ni muevas esta hoja.",
    "La patente es la llave: la fila con una patente que ya existe actualiza código, tipo, marca, modelo y año; la que no, crea el equipo.",
    "En un equipo de Mantención se aplican sus reglas: la fila que las rompa se omite y el resumen dice por qué.",
    "No puede haber dos filas con la misma patente en el mismo archivo.",
  ],
}

/** Libro con la hoja de datos (sólo encabezados) y la hoja «Instrucciones». */
export async function buildImportTemplateBase64(spec: ImportTemplateSpec): Promise<string> {
  const workbook = new ExcelJS.Workbook()
  const data = workbook.addWorksheet(spec.sheet)
  data.columns = spec.columns.map((column) => ({ header: column.header, key: column.header, width: column.width }))
  data.getRow(1).font = { bold: true }
  data.views = [{ state: "frozen", ySplit: 1 }]

  const guide = workbook.addWorksheet("Instrucciones")
  guide.columns = [
    { header: "Columna", key: "column", width: 26 },
    { header: "¿Obligatoria?", key: "required", width: 14 },
    { header: "Qué poner", key: "help", width: 110 },
  ]
  guide.getRow(1).font = { bold: true }
  for (const column of spec.columns) {
    guide.addRow({ column: column.header, required: column.required ? "Sí" : "No", help: column.help })
  }
  guide.addRow({})
  for (const note of spec.notes) guide.addRow({ column: "Nota", help: note })
  guide.getColumn("help").alignment = { wrapText: true, vertical: "top" }
  return xlsxToBase64(workbook)
}
