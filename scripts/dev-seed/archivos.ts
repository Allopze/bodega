import { chown, mkdir, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import ExcelJS from "exceljs"
import sharp from "sharp"
import { resolveStorageDir } from "../../lib/storage/config"
import type { SeedContext, SeedResult } from "./shared"

/** Dónde se guarda cada ruta y la única carpeta desde la que la plataforma la sirve (`lib/storage/config.ts`). */
const FILES: readonly (readonly [table: string, column: string, folder: string])[] = [
  ["fleet_vehicle_documents", "file_path", "flota"],
  ["purchase_order_invoices", "file_path", "purchase-orders"],
  ["repuesto_quotations", "file_path", "repuestos"],
  ["service_quotations", "file_path", "servicios"],
  ["client_reports", "file_path", "client-reports"],
  ["dte_documents", "pdf_path", "dte"],
  ["dte_documents", "xml_path", "dte"],
  ["fuel_tae_evidence", "file_path", "fuel-tae"],
  ["fuel_tae_import_batches", "file_path", "imports"],
  ["fuel_operation_batches", "archivo_path", "imports"],
  ["mant_record_photos", "storage_key", "mantencion"],
  ["sst_document_versions", "file_path", "sst-documents"],
  ["sst_document_distribution_targets", "exemption_evidence_path", "riohs-evidence"],
  ["pdtp_executions", "evidence_url", "pdtp-evidence"],
  ["pdtp_evidence_uploads", "path", "pdtp-evidence"],
  ["pdtp_annual_evaluations", "signed_backup_path", "pdtp-eval-evidence"],
  ["prevention_campaigns", "evidence_url", "campaign-evidence"],
  ["prevention_committee_elections", "minutes_path", "cphs-evidence"],
  ["prevention_committee_meetings", "minutes_path", "cphs-evidence"],
  ["prevention_committee_members", "orientation_course_path", "cphs-evidence"],
  ["prevention_emergency_drill_evidence", "storage_path", "prevention-drill-evidence"],
  ["prevention_training_occurrence_evidence", "storage_path", "prevention-training-evidence"],
  ["prevention_grd_committees", "evidence_url", "cgrd-evidence"],
  ["prevention_grd_meetings", "evidence_url", "cgrd-evidence"],
  ["prevention_hazardous_substances", "sds_path", "substances-evidence"],
  ["prevention_sludge_generators", "authorization_path", "substances-evidence"],
  ["prevention_waste_records", "evidence_path", "substances-evidence"],
  ["prevention_inspection_answer_evidence", "path", "inspection-evidence"],
  ["prevention_inspection_finding_evidence", "path", "inspection-evidence"],
  ["prevention_inspection_run_documents", "path", "inspection-evidence"],
  ["prevention_inspection_intake_pages", "path", "inspection-evidence"],
  ["prevention_lifting_accessories", "certificate_path", "lifting-evidence"],
  ["prevention_karin_channel_notices", "evidence_path", "karin-evidence"],
  ["prevention_signatures", "paper_evidence_path", "signature-evidence"],
  ["prevention_risk_map_layouts", "image_path", "risk-map"],
]

/** Rutas que sólo escribe la siembra: `dev/…`, `/demo/…` o `<carpeta>/dev-…`. */
const SEEDED = "^/?(dev|demo)/|^[a-z-]+/(.*/)?dev-"

/** Una página con el nombre del archivo, para reconocerlo al abrirlo. */
function samplePdf(name: string): Buffer {
  const lines = ["Documento de muestra", name, "Datos inventados del ambiente de desarrollo."]
  const text = lines.map((line, index) => `BT /F1 ${index === 0 ? 20 : 12} Tf 72 ${700 - index * 28} Td (${line.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n")
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ]
  let body = "%PDF-1.4\n"
  const offsets = objects.map((object, index) => {
    const start = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return `${String(start).padStart(10, "0")} 00000 n \n`
  })
  const table = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(body, "latin1")
}

async function sampleWorkbook(name: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.addWorksheet("Muestra").addRows([["Archivo de muestra"], [name], ["Datos inventados del ambiente de desarrollo."]])
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

/** Sin texto: la imagen del servidor no trae tipografías. */
const PICTURE = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720">
  <rect width="960" height="720" fill="#d5dce3"/><circle cx="700" cy="200" r="62" fill="#f3f5f7"/>
  <path d="M0 720 330 300l190 240 110-130 330 310z" fill="#8a9aa9"/></svg>`)

/** Planta de una faena: bosque, acopio, taller, estanques, oficina y caminos. El mapa de riesgos pone encima sus marcadores. */
const PLAN = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750">
  <defs><pattern id="b" width="46" height="46" patternUnits="userSpaceOnUse"><circle cx="13" cy="14" r="10" fill="#b4c7a6"/><circle cx="35" cy="36" r="8" fill="#bfd0b2"/></pattern></defs>
  <rect width="1200" height="750" fill="#eceee6"/><path d="M0 0h300l-40 190-90 120 20 220-70 220H0z" fill="#d3dfca"/><path d="M0 0h300l-40 190-90 120 20 220-70 220H0z" fill="url(#b)"/>
  <g fill="none" stroke-linejoin="round"><path d="M190 420h1010M560 420V0M690 420v330" stroke="#c9cbc4" stroke-width="66"/><path d="M190 420h1010M560 420V0M690 420v330" stroke="#fbfbf8" stroke-width="58"/><path d="M190 420h1010M560 420V0M690 420v330" stroke="#d9dbd3" stroke-width="3" stroke-dasharray="22 18"/></g>
  <rect x="290" y="120" width="200" height="230" fill="#e2d6bd"/><path d="M305 145h170M305 175h170M305 205h170M305 235h170M305 265h170M305 295h170M305 325h170" stroke="#b99a6b" stroke-width="16" stroke-linecap="round"/>
  <g stroke="#8f9aa5" stroke-width="3"><path d="M690 110h330v210H690z" fill="#c8d0d8"/><path d="M690 215h330M800 110v210M910 110v210" fill="none"/><path d="M760 520h170v130H760zM300 520h230v110H300z" fill="#d6dce2"/></g>
  <rect x="960" y="480" width="200" height="180" fill="#dfe3e6" stroke="#8f9aa5" stroke-width="3" stroke-dasharray="10 7"/><circle cx="1015" cy="545" r="38" fill="#b3bec8"/><circle cx="1105" cy="545" r="38" fill="#b3bec8"/>
  <path d="M1070 130v170M1100 130v170M1130 130v170M1160 130v170" stroke="#fbfbf8" stroke-width="5"/><rect x="590" y="560" width="54" height="54" rx="6" fill="#5b9a73"/><path d="M617 572v30M602 587h30" stroke="#fff" stroke-width="7"/></svg>`)

type Sample = (name: string) => Buffer | Promise<Buffer>

function sampleFiles(): Record<string, Sample> {
  let jpg: Promise<Buffer> | undefined
  return {
    ".pdf": samplePdf,
    ".xlsx": sampleWorkbook,
    ".xml": (name) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<Muestra archivo="${name}"/>\n`),
    ".jpg": () => (jpg ??= sharp(PICTURE).jpeg({ quality: 60 }).toBuffer()),
  }
}

/** Deja la ruta de cada archivo sembrado en la carpeta de su módulo. */
async function fixPaths(sql: SeedContext["sql"]): Promise<number> {
  let fixed = 0
  for (const [table, column, folder] of FILES) {
    const name = sql`regexp_replace(regexp_replace(${sql(column)}, '^.*/', ''), '[^A-Za-z0-9._-]+', '-', 'g')`
    fixed += (await sql`
      update ${sql(table)} set ${sql(column)} = ${`storage/${folder}/`} || case when ${name} ~ '^(dev|demo)-' then '' else 'dev-' end || ${name}
      where ${sql(column)} ~ ${SEEDED} and ${sql(column)} not like ${`storage/${folder}/%`}
      returning 1
    `).length
  }
  // Una foto de mantención sólo se sirve si su id es un UUID.
  fixed += (await sql`update mant_record_photos set id = md5(id)::uuid::text where id like 'dev-mant-photo-%' returning 1`).length
  return fixed
}

/** Escribe lo que falte, sin pisar nada, y a nombre del dueño de la carpeta: en Docker la siembra corre como root. */
async function writeMissing(sql: SeedContext["sql"], root: string): Promise<{ written: number; unknown: string[] }> {
  const owner = await stat(root)
  const samples = sampleFiles()
  const plan: Sample = () => sharp(PLAN).jpeg({ quality: 80 }).toBuffer()
  const unknown = new Set<string>()
  let written = 0
  for (const [table, column, folder] of FILES) {
    const rows = await sql<{ name: string }[]>`
      select distinct substr(${sql(column)}, ${`storage/${folder}/`.length + 1}::int) as name from ${sql(table)}
      where ${sql(column)} ~ ${`^storage/${folder}/(dev|demo)-[^/]+$`}
    `
    const directory = path.join(root, folder)
    if (rows.length > 0 && await mkdir(directory, { recursive: true })) await chown(directory, owner.uid, owner.gid)
    for (const { name } of rows) {
      const sample = folder === "risk-map" ? plan : samples[path.extname(name).toLowerCase()]
      if (!sample) {
        unknown.add(path.extname(name))
        continue
      }
      const file = path.join(directory, name)
      if (await stat(file).catch(() => null)) continue
      await writeFile(file, await sample(name), { flag: "wx" })
      await chown(file, owner.uid, owner.gid)
      written++
    }
  }
  return { written, unknown: [...unknown] }
}

/**
 * Pone un archivo de muestra detrás de cada documento y foto sembrados. Los demás módulos anotan la ruta, pero nadie
 * escribía el archivo y la descarga terminaba en error. Va al final: recorre las filas que dejaron todos.
 */
export async function seedArchivos({ sql, apply }: SeedContext): Promise<SeedResult> {
  if (!apply) return { domain: "archivos", inserted: 0, skipped: 0, notes: ["Planificado."] }
  const fixed = await fixPaths(sql)
  const root = resolveStorageDir()
  if (!await stat(root).catch(() => null)) {
    return { domain: "archivos", inserted: fixed, skipped: 0, notes: [`${fixed} rutas corregidas; no existe ${root}, así que no se escribieron archivos.`] }
  }
  const { written, unknown } = await writeMissing(sql, root)
  return {
    domain: "archivos",
    inserted: fixed + written,
    skipped: 0,
    notes: [
      `${fixed} rutas corregidas y ${written} archivos de muestra escritos en ${root}.`,
      ...(unknown.length > 0 ? [`Sin muestra para: ${unknown.join(", ")}.`] : []),
    ],
  }
}
