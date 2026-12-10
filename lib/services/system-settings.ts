import { db, type DB, type Tx } from "@/db"
import { systemSettings } from "@/db/schema"
import { eq } from "drizzle-orm"
import { recordAudit } from "@/lib/audit"
import { logger } from "@/lib/logger"
import {
  PDF_DOCUMENT_LIST,
  parsePdfEngine,
  type PdfDocumentId,
  type PdfEngine,
} from "@/lib/pdf/engines"

export interface CompanyProfile {
  name:             string
  rut:              string
  businessActivity: string
  address:          string
  branchAddress:    string
  phone:            string
  email:            string
  website:          string
  /** N° de adherente a la mutualidad: encabezado RE-04 de la MIPER. */
  adherentNumber:   string
}

/** Persistent keys for advanced operational parameters (admin:ops_settings). */
export const OPS_SETTING_KEYS = {
  exportMaxRows:             "ops.export.max_rows",
  notificationRetentionDays: "ops.notifications.retention_days",
  feedbackAttachmentMaxMb:  "ops.feedback.attachment_max_mb",
  pdtpEvidenceMaxMb:         "ops.pdtp.evidence_max_mb",
  pdtpEvidenceRetentionDays: "ops.pdtp.evidence_retention_days",
  purchasingClpTolerance:    "ops.compras.clp_tolerance",
  repuestosQuotationThresholdClp: "ops.repuestos.quotation_threshold_clp",
  mantencionActionTypeRequired:   "ops.mantencion.ot_action_type_required",
  mantencionExcludeTestRows:      "ops.mantencion.import_exclude_test_rows",
  mantencionFindingWithoutOtDays: "ops.mantencion.finding_without_ot_days",
} as const

export const DEFAULT_OPS_SETTINGS = {
  exportMaxRows:              10_000,
  notificationRetentionDays:  90,
  feedbackAttachmentMaxMb:    20,
  pdtpEvidenceMaxMb:           25,
  pdtpEvidenceRetentionDays:  365,
  /**
   * Diferencia máxima en pesos para dar por coincidente un monto al conciliar
   * OC contra factura. El default es el ruido de redondeo: el CLP no tiene
   * decimales, así que cualquier diferencia mayor la produjo alguien.
   *
   * Se puede ampliar para un proveedor que prorratea flete, pero **no gobierna
   * el vínculo automático DTE↔factura**, que se queda en el peso de redondeo
   * (ver `money-tolerance.ts`): aflojar lo que nadie revisa es otra decisión.
   */
  purchasingClpTolerance:       1,
  /**
   * Monto (CLP) hasta el cual una solicitud de repuestos puede enviarse con una
   * sola cotización o sólo con precios estimados. Sobre él rige la regla de 3
   * cotizaciones o justificación. 0 = nunca se exime. $200.000 por decisión del
   * usuario el 2026-11-07.
   */
  repuestosQuotationThresholdClp: 200_000,
  /**
   * 1 = el tipo de acción (preventiva, correctiva, predictiva) es obligatorio
   * al crear una OT (R4, Trinorma 2026-11-21). Parte apagado para no cortar el
   * flujo de quien ya usa la OT; se enciende cuando el Jefe de Mantención lo
   * pida. Las OT anteriores quedan «No informado».
   */
  mantencionActionTypeRequired:   0,
  /**
   * 1 = el importador del consolidado deja fuera las filas marcadas como
   * posible prueba; 0 = las importa marcadas (`is_test`) y el tablero las
   * excluye igual. Por defecto se importan marcadas: se conservan sin contar.
   */
  mantencionExcludeTestRows:      0,
  /** Días tras un hallazgo «mal estado» sin OT ni ingreso a taller para contarlo como pendiente (R5). */
  mantencionFindingWithoutOtDays: 7,
} as const

export interface OperationalSettings {
  exportMaxRows:              number
  notificationRetentionDays:  number
  feedbackAttachmentMaxMb:    number
  pdtpEvidenceMaxMb:           number
  pdtpEvidenceRetentionDays:  number
  purchasingClpTolerance:     number
  repuestosQuotationThresholdClp: number
  mantencionActionTypeRequired:   number
  mantencionExcludeTestRows:      number
  mantencionFindingWithoutOtDays: number
}

const OPS_VALIDATION: Record<keyof OperationalSettings, { min: number; max: number }> = {
  exportMaxRows:              { min: 100,    max: 100_000 },
  notificationRetentionDays:  { min: 7,      max: 3650 },
  feedbackAttachmentMaxMb:    { min: 1,      max: 20 },
  pdtpEvidenceMaxMb:           { min: 1,      max: 100 },
  pdtpEvidenceRetentionDays:  { min: 30,     max: 3650 },
  purchasingClpTolerance:     { min: 0,      max: 100_000 },
  repuestosQuotationThresholdClp: { min: 0,  max: 50_000_000 },
  mantencionActionTypeRequired:   { min: 0,  max: 1 },
  mantencionExcludeTestRows:      { min: 0,  max: 1 },
  mantencionFindingWithoutOtDays: { min: 1,  max: 60 },
}

/**
 * `db` exposes both the relational query API and the core builder; a Drizzle
 * transaction reliably exposes the latter. Keeping `query` optional also
 * preserves the lightweight relational mocks used by older callers/tests.
 */
type SettingsClient = Pick<DB, "select" | "insert"> & Partial<Pick<DB, "query">>

async function readSystemSetting(
  key: string,
  client: SettingsClient = db,
): Promise<string | null> {
  try {
    if (client.query?.systemSettings?.findFirst) {
      const row = await client.query.systemSettings.findFirst({
        where: eq(systemSettings.key, key),
      })
      return row?.value ?? null
    }

    const [row] = await client
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, key))
      .limit(1)
    return row?.value ?? null
  } catch (err) {
    logger.error(`Error reading setting ${key}:`, err)
    return null
  }
}

function parseIntStrict(value: string | null | undefined, fallback: number): number {
  if (value === null || value === undefined) return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.trunc(n)
}

export async function getOperationalSettings(
  client: SettingsClient = db,
): Promise<OperationalSettings> {
  const stored = await Promise.all(
    (Object.keys(OPS_SETTING_KEYS) as Array<keyof OperationalSettings>).map((k) =>
      readSystemSetting(OPS_SETTING_KEYS[k], client),
    ),
  )
  const raw = Object.fromEntries(
    (Object.keys(OPS_SETTING_KEYS) as Array<keyof OperationalSettings>).map((k, i) => [k, stored[i]]),
  ) as Record<keyof OperationalSettings, string | null>

  const settings: OperationalSettings = {
    exportMaxRows:              parseIntStrict(raw.exportMaxRows,              DEFAULT_OPS_SETTINGS.exportMaxRows),
    notificationRetentionDays:  parseIntStrict(raw.notificationRetentionDays,  DEFAULT_OPS_SETTINGS.notificationRetentionDays),
    feedbackAttachmentMaxMb:    parseIntStrict(raw.feedbackAttachmentMaxMb,    DEFAULT_OPS_SETTINGS.feedbackAttachmentMaxMb),
    pdtpEvidenceMaxMb:           parseIntStrict(raw.pdtpEvidenceMaxMb,           DEFAULT_OPS_SETTINGS.pdtpEvidenceMaxMb),
    pdtpEvidenceRetentionDays:  parseIntStrict(raw.pdtpEvidenceRetentionDays,  DEFAULT_OPS_SETTINGS.pdtpEvidenceRetentionDays),
    purchasingClpTolerance:     parseIntStrict(raw.purchasingClpTolerance,     DEFAULT_OPS_SETTINGS.purchasingClpTolerance),
    repuestosQuotationThresholdClp: parseIntStrict(raw.repuestosQuotationThresholdClp, DEFAULT_OPS_SETTINGS.repuestosQuotationThresholdClp),
    mantencionActionTypeRequired:   parseIntStrict(raw.mantencionActionTypeRequired,   DEFAULT_OPS_SETTINGS.mantencionActionTypeRequired),
    mantencionExcludeTestRows:      parseIntStrict(raw.mantencionExcludeTestRows,      DEFAULT_OPS_SETTINGS.mantencionExcludeTestRows),
    mantencionFindingWithoutOtDays: parseIntStrict(raw.mantencionFindingWithoutOtDays, DEFAULT_OPS_SETTINGS.mantencionFindingWithoutOtDays),
  }

  for (const k of Object.keys(settings) as Array<keyof OperationalSettings>) {
    const range = OPS_VALIDATION[k]
    if (settings[k] < range.min) settings[k] = range.min
    if (settings[k] > range.max) settings[k] = range.max
  }
  return settings
}

/**
 * Un solo parámetro `ops.*` con su default y su rango, sin leer el bloque
 * entero. Es lo que necesitan los consumidores de verdad —una ruta de export,
 * la subida de evidencia, un cron—: leer diez claves para usar una es una
 * consulta por cada clave a cambio de nada.
 *
 * `readSystemSetting` ya degrada a `null` ante una base caída, así que una
 * lectura fallida deja el default y no tumba la ruta que lo consulta.
 */
async function getOpsNumber(
  key: keyof typeof OPS_VALIDATION,
  client: SettingsClient = db,
): Promise<number> {
  const range = OPS_VALIDATION[key]
  const raw = await readSystemSetting(OPS_SETTING_KEYS[key], client)
  const parsed = parseIntStrict(raw, DEFAULT_OPS_SETTINGS[key])
  if (parsed < range.min) return range.min
  if (parsed > range.max) return range.max
  return parsed
}

/**
 * `ops.export.max_rows`: tope de filas de un archivo exportado.
 *
 * Es la única fuente del tope para Reportes, Stock y Kardex (antes cada ruta
 * llevaba su propio `MAX_EXPORT_ROWS = 10_000`): cambiar el ajuste en
 * Parámetros operativos cambia lo que bajan los tres.
 */
export async function getExportMaxRows(client: SettingsClient = db): Promise<number> {
  return getOpsNumber("exportMaxRows", client)
}

/** `ops.pdtp.evidence_max_mb`: tamaño máximo de una evidencia PDTP, en MB. */
export async function getPdtpEvidenceMaxMb(client: SettingsClient = db): Promise<number> {
  return getOpsNumber("pdtpEvidenceMaxMb", client)
}

/** `ops.pdtp.evidence_retention_days`: días que se conserva una evidencia PDTP. */
export async function getPdtpEvidenceRetentionDays(client: SettingsClient = db): Promise<number> {
  return getOpsNumber("pdtpEvidenceRetentionDays", client)
}

/** `ops.notifications.retention_days`: días que se conserva una notificación leída. */
export async function getNotificationRetentionDays(client: SettingsClient = db): Promise<number> {
  return getOpsNumber("notificationRetentionDays", client)
}

export interface AuditActor {
  userId: string
  userEmail?: string
}

export async function updateOperationalSettings(
  input: unknown,
  actor: AuditActor,
  client: SettingsClient = db,
): Promise<OperationalSettings> {
  const partial = (input ?? {}) as Partial<Record<keyof OperationalSettings, unknown>>
  const merged: OperationalSettings = { ...(await getOperationalSettings(client)) }
  const changes: { key: string; before: number; after: number }[] = []

  for (const k of Object.keys(OPS_SETTING_KEYS) as Array<keyof OperationalSettings>) {
    const raw = partial[k]
    if (raw === undefined || raw === null) continue
    const candidate = Number(raw)
    if (!Number.isFinite(candidate)) {
      throw new Error(`El valor para ${k} no es un número válido`)
    }
    const range = OPS_VALIDATION[k]
    if (candidate < range.min || candidate > range.max) {
      throw new Error(
        `El valor para ${k} debe estar entre ${range.min} y ${range.max}`,
      )
    }
    const next = Math.trunc(candidate)
    if (next !== merged[k]) {
      changes.push({ key: k, before: merged[k], after: next })
      merged[k] = next
    }
  }

  if (changes.length === 0) {
    return merged
  }

  const now = new Date().toISOString()
  for (const change of changes) {
    await client
      .insert(systemSettings)
      .values({
        key: OPS_SETTING_KEYS[change.key as keyof OperationalSettings],
        value: String(change.after),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: String(change.after), updatedAt: now },
      })
  }

  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "operational_settings",
    entityId:   "batch",
    oldState:   Object.fromEntries(changes.map((c) => [c.key, c.before])),
    newState:   Object.fromEntries(changes.map((c) => [c.key, c.after])),
  }, client)

  return merged
}

/**
 * Qué motor arma cada documento PDF. El catálogo de documentos y la validación
 * viven en `lib/pdf/engines.ts`; aquí solo está la persistencia.
 */
export type PdfEngineSettings = Record<PdfDocumentId, PdfEngine>

export async function getPdfEngineSettings(
  client: SettingsClient = db,
): Promise<PdfEngineSettings> {
  const stored = await Promise.all(
    PDF_DOCUMENT_LIST.map((spec) => readSystemSetting(spec.settingKey, client)),
  )
  return Object.fromEntries(
    PDF_DOCUMENT_LIST.map((spec, i) => [
      spec.id,
      // Un valor corrupto o huérfano degrada al motor por defecto en silencio:
      // la opción segura es que el documento se siga generando.
      parsePdfEngine(spec.id, stored[i]) ?? spec.defaultEngine,
    ]),
  ) as PdfEngineSettings
}

/** Atajo para las rutas de PDF, que solo necesitan su propio documento. */
export async function getPdfEngineFor(
  doc: PdfDocumentId,
  client: SettingsClient = db,
): Promise<PdfEngine> {
  const spec = PDF_DOCUMENT_LIST.find((candidate) => candidate.id === doc)
  if (!spec) return "chromium"
  return parsePdfEngine(doc, await readSystemSetting(spec.settingKey, client)) ?? spec.defaultEngine
}

/** Valida el payload completo antes de abrir una transacción de ajustes. */
export function validatePdfEngineSettings(
  input: unknown,
): Partial<Record<PdfDocumentId, PdfEngine>> {
  const partial = (input ?? {}) as Partial<Record<PdfDocumentId, unknown>>
  const validated: Partial<Record<PdfDocumentId, PdfEngine>> = {}

  for (const spec of PDF_DOCUMENT_LIST) {
    const raw = partial[spec.id]
    if (raw === undefined || raw === null) continue
    const next = parsePdfEngine(spec.id, typeof raw === "string" ? raw : String(raw))
    if (!next) {
      throw new Error(`Motor de PDF no válido para ${spec.label}: ${String(raw)}`)
    }
    validated[spec.id] = next
  }

  return validated
}

export async function updatePdfEngineSettings(
  input: unknown,
  actor: AuditActor,
  client: SettingsClient = db,
): Promise<PdfEngineSettings> {
  const partial = validatePdfEngineSettings(input)
  const merged: PdfEngineSettings = { ...(await getPdfEngineSettings(client)) }
  const changes: { id: PdfDocumentId; settingKey: string; before: PdfEngine; after: PdfEngine }[] = []

  for (const spec of PDF_DOCUMENT_LIST) {
    const raw = partial[spec.id]
    if (raw === undefined || raw === null) continue
    const next = raw
    if (next !== merged[spec.id]) {
      changes.push({ id: spec.id, settingKey: spec.settingKey, before: merged[spec.id], after: next })
      merged[spec.id] = next
    }
  }

  if (changes.length === 0) {
    return merged
  }

  const now = new Date().toISOString()
  for (const change of changes) {
    await client
      .insert(systemSettings)
      .values({ key: change.settingKey, value: change.after, updatedAt: now })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: change.after, updatedAt: now },
      })
  }

  // `entityType` propio y no "operational_settings": la pantalla es la misma,
  // pero el grupo no. Así la auditoría puede responder quién cambió el motor de
  // PDF sin leer el diff de cada parámetro operativo.
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "pdf_engine_settings",
    entityId:   "batch",
    oldState:   Object.fromEntries(changes.map((c) => [c.id, c.before])),
    newState:   Object.fromEntries(changes.map((c) => [c.id, c.after])),
  }, client)

  return merged
}

export interface FleetAdminSettings {
  warningDays: number
}

/**
 * Estado operativo con el que nace todo equipo. No es un ajuste editable y no
 * sale de `system_settings`: un equipo nuevo entra a operar y el estado lo
 * cambia la OT en taller (decisión 2026-12-02). La clave
 * `fleet.default_vehicle_status` se retiró con el interface y el default: los
 * scripts de alta de una sola vez usan esta constante y no pueden crear un
 * equipo en mantención sin OT.
 */
export const NEW_VEHICLE_OPERATIONAL_STATUS = "operativo"

const DEFAULT_FLEET_ADMIN_SETTINGS: FleetAdminSettings = {
  warningDays: 30,
}

/**
 * Ajustes de Flota que sí se editan. El estado por defecto de un equipo no está
 * aquí: ver `NEW_VEHICLE_OPERATIONAL_STATUS`.
 */
export async function getFleetAdminSettings(client: SettingsClient = db): Promise<FleetAdminSettings> {
  const warnRaw = await readSystemSetting("fleet.document.warning_days", client)
  const warningParsed = parseIntStrict(warnRaw, DEFAULT_FLEET_ADMIN_SETTINGS.warningDays)
  return {
    warningDays: warningParsed >= 1 && warningParsed <= 365 ? warningParsed : DEFAULT_FLEET_ADMIN_SETTINGS.warningDays,
  }
}

/**
 * Tasas de IEC (CLP/litro) vigentes, para que un formulario pueda previsualizar
 * el mismo cálculo que `actions-module/loads.ts` hará en el servidor con
 * `autoCalc`. `null` = no configurada (calculateFuelAmounts la trata como 0).
 */
export async function getFuelIecRates(): Promise<{ iecFixedRate: number | null; iecVariableRate: number | null }> {
  const [fixedRaw, variableRaw] = await Promise.all([
    readSystemSetting("fuel:iec_fixed_rate"),
    readSystemSetting("fuel:iec_variable_rate"),
  ])
  return {
    iecFixedRate: fixedRaw != null ? Number(fixedRaw) : null,
    iecVariableRate: variableRaw != null ? Number(variableRaw) : null,
  }
}

/** Generic single-number system setting setter (validates min/max if provided). */
export async function updateSystemSettingNumber(input: {
  key: string
  value: number | string
  min?: number
  max?: number
}, client: SettingsClient = db): Promise<void> {
  if (typeof input.value === "number") {
    if (input.min !== undefined && input.value < input.min) {
      throw new Error(`El valor para ${input.key} debe ser ≥ ${input.min}`)
    }
    if (input.max !== undefined && input.max > 0 && input.value > input.max) {
      throw new Error(`El valor para ${input.key} debe ser ≤ ${input.max}`)
    }
  }
  const now = new Date().toISOString()
  await client
    .insert(systemSettings)
    .values({
      key: input.key,
      value: String(input.value),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: String(input.value), updatedAt: now },
    })
}

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  name:             "Servicios Industriales Chome Limitada",
  rut:              "78.023.530-6",
  businessActivity: "Servicios Industrial",
  address:          "Camino de Luna 91 Villa Portal del Sol - Panguipulli - Panguipulli - Chile",
  branchAddress:    "Pedro Aguirre Cerda 1156 Block 4to, Concepcion",
  phone:            "41-3251368",
  email:            "",
  website:          "",
  adherentNumber:   "",
}

const COMPANY_PROFILE_KEYS = {
  name:             "company_name",
  rut:              "company_rut",
  businessActivity: "company_business_activity",
  address:          "company_address",
  branchAddress:    "company_branch_address",
  phone:            "company_phone",
  email:            "company_email",
  website:          "company_website",
  adherentNumber:   "company_adherent_number",
} as const satisfies Record<keyof CompanyProfile, string>

/**
 * Get the configured maximum PDF file size upload limit in MB.
 * Defaults to 10 MB if not set or invalid.
 */
export async function getPdfMaxSizeMb(): Promise<number> {
  try {
    const setting = await db.query.systemSettings.findFirst({
      where: eq(systemSettings.key, "pdf_max_size_mb"),
    })
    if (setting) {
      const val = parseInt(setting.value, 10)
      if (!isNaN(val) && val > 0) {
        return val
      }
    }
  } catch (err) {
    logger.error("Error fetching pdf_max_size_mb setting, using default 10MB:", err)
  }
  return 10
}

/**
 * Get whether system emails are globally enabled.
 * Acts as a kill-switch: when false, no outbound email is sent.
 * Defaults to true when not set or invalid.
 */
export async function getEmailsEnabled(): Promise<boolean> {
  try {
    const setting = await db.query.systemSettings.findFirst({
      where: eq(systemSettings.key, "emails_enabled"),
    })
    if (setting) return setting.value !== "false"
  } catch (err) {
    logger.error("Error fetching emails_enabled setting, defaulting to enabled:", err)
  }
  return true
}

/**
 * Set whether system emails are globally enabled.
 * Updates the database and logs the action to the audit log.
 */
export async function setEmailsEnabled(
  value: boolean,
  userId: string,
  userEmail?: string,
): Promise<void> {
  const oldValue = await getEmailsEnabled()
  const valStr = value ? "true" : "false"

  await db
    .insert(systemSettings)
    .values({
      key: "emails_enabled",
      value: valStr,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: valStr,
        updatedAt: new Date().toISOString(),
      },
    })

  await recordAudit({
    userId,
    userEmail,
    action: "update",
    entityType: "system_setting",
    entityId: "emails_enabled",
    oldState: { value: oldValue },
    newState: { value },
  })
}

/** Perfil a partir de los valores ya leídos, con los mismos defaults para uno y otro lector. */
function profileFrom(byField: Partial<Record<keyof CompanyProfile, string>>): CompanyProfile {
  return {
    name:             cleanSetting(byField.name) || DEFAULT_COMPANY_PROFILE.name,
    rut:              cleanSetting(byField.rut) || DEFAULT_COMPANY_PROFILE.rut,
    businessActivity: cleanSetting(byField.businessActivity) || DEFAULT_COMPANY_PROFILE.businessActivity,
    address:          cleanSetting(byField.address) || DEFAULT_COMPANY_PROFILE.address,
    branchAddress:    cleanSetting(byField.branchAddress) || DEFAULT_COMPANY_PROFILE.branchAddress,
    phone:            cleanSetting(byField.phone) || DEFAULT_COMPANY_PROFILE.phone,
    email:            cleanSetting(byField.email) || DEFAULT_COMPANY_PROFILE.email,
    website:          cleanSetting(byField.website) || DEFAULT_COMPANY_PROFILE.website,
    adherentNumber:   cleanSetting(byField.adherentNumber),
  }
}

/**
 * Perfil de empresa configurado, usado en las órdenes de compra imprimibles y en
 * el encabezado RE-04 de la MIPER. Los campos vacíos caen a su default; el
 * nombre, a Chome.
 */
export async function getCompanyProfile(): Promise<CompanyProfile> {
  try {
    const fields = Object.keys(COMPANY_PROFILE_KEYS) as Array<keyof CompanyProfile>
    const rows = await Promise.all(
      fields.map((field) =>
        db.query.systemSettings.findFirst({
          where: eq(systemSettings.key, COMPANY_PROFILE_KEYS[field]),
        })
      )
    )
    return profileFrom(Object.fromEntries(fields.map((field, index) => [field, rows[index]?.value])))
  } catch (err) {
    logger.error("Error fetching company profile settings, using defaults:", err)
    return DEFAULT_COMPANY_PROFILE
  }
}

/**
 * El mismo perfil, leído por el cliente que se le pase. Quien ya está dentro de
 * una transacción —la MIPER al prellenar su encabezado— tiene que leer por ELLA:
 * `getCompanyProfile` usa la conexión global y en PGlite, de una sola conexión,
 * una consulta por fuera mientras la transacción está abierta se queda
 * esperando y cuelga.
 */
export async function getCompanyProfileWithClient(client: DB | Tx): Promise<CompanyProfile> {
  const fields = Object.keys(COMPANY_PROFILE_KEYS) as Array<keyof CompanyProfile>
  const rows = await Promise.all(
    fields.map((field) =>
      client.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, COMPANY_PROFILE_KEYS[field])).limit(1)
    )
  )
  return profileFrom(Object.fromEntries(fields.map((field, index) => [field, rows[index]?.[0]?.value])))
}

/**
 * Set the maximum PDF file size upload limit in MB.
 * Updates the database and logs the action to the audit log.
 */
export async function setPdfMaxSizeMb(
  value: number,
  userId: string,
  userEmail?: string,
): Promise<void> {
  const oldValue = await getPdfMaxSizeMb()
  const valStr = value.toString()

  await db
    .insert(systemSettings)
    .values({
      key: "pdf_max_size_mb",
      value: valStr,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: valStr,
        updatedAt: new Date().toISOString(),
      },
    })

  await recordAudit({
    userId,
    userEmail,
    action: "update",
    entityType: "system_setting",
    entityId: "pdf_max_size_mb",
    oldState: { value: oldValue },
    newState: { value },
  })
}

/**
 * Set the company profile used in printable purchase orders.
 */
export async function setCompanyProfile(
  profile: CompanyProfile,
  userId: string,
  userEmail?: string,
): Promise<void> {
  const oldValue = await getCompanyProfile()
  const normalized: CompanyProfile = {
    name:             cleanSetting(profile.name) || DEFAULT_COMPANY_PROFILE.name,
    rut:              cleanSetting(profile.rut),
    businessActivity: cleanSetting(profile.businessActivity),
    address:          cleanSetting(profile.address),
    branchAddress:    cleanSetting(profile.branchAddress),
    phone:            cleanSetting(profile.phone),
    email:            cleanSetting(profile.email),
    website:          cleanSetting(profile.website),
    adherentNumber:   cleanSetting(profile.adherentNumber),
  }

  const now = new Date().toISOString()

  await Promise.all(
    (Object.keys(COMPANY_PROFILE_KEYS) as Array<keyof CompanyProfile>).map((field) =>
      db
        .insert(systemSettings)
        .values({
          key:       COMPANY_PROFILE_KEYS[field],
          value:     normalized[field],
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: {
            value:     normalized[field],
            updatedAt: now,
          },
        })
    )
  )

  await recordAudit({
    userId,
    userEmail,
    action:     "update",
    entityType: "system_setting",
    entityId:   "company_profile",
    oldState:   { ...oldValue },
    newState:   { ...normalized },
  })
}

function cleanSetting(value: string | null | undefined): string {
  return (value ?? "").trim()
}

/* ── Perfil preventivo de la empresa (Tanda 2 del plan normativo) ─────────────
 * Datos que pide el DS 44 y que no tienen otra fuente en la plataforma: el
 * organismo administrador y la cotización adicional (categoría del experto,
 * art. 54), el representante legal (aprobación del programa, art. 8) y la
 * dotación declarada (umbrales de CPHS y Departamento, arts. 23 y 50). Claves
 * propias y no dentro de `CompanyProfile`: el formulario de Configuración
 * guarda ese perfil completo y pisaría estos valores con vacío. */

export const ADMIN_ORGANIZATIONS = ["achs", "mutual", "ist", "isl"] as const
export type AdminOrganization = (typeof ADMIN_ORGANIZATIONS)[number]

export const ADMIN_ORGANIZATION_LABEL: Record<AdminOrganization, string> = {
  achs:   "ACHS",
  mutual: "Mutual de Seguridad",
  ist:    "IST",
  isl:    "ISL",
}

export interface PreventionCompanyProfile {
  /** Organismo administrador del seguro de la Ley 16.744; null si no se ha declarado. */
  adminOrganization:          AdminOrganization | null
  /** Cotización adicional genérica en %, p. ej. "0,85"; vacío si no se ha declarado. */
  additionalContributionRate: string
  legalRepresentativeName:    string
  legalRepresentativeRut:     string
  /** Dotación total de la entidad declarada por Prevención; null si no se ha declarado. */
  headcountDeclared:          number | null
  /**
   * Teléfono de Prevención para el aviso inmediato ante un accidente grave o
   * fatal (enlace `tel:` de la tarjeta de emergencia); vacío si no se declaró.
   */
  preventionPhone:            string
}

const PREVENTION_COMPANY_PROFILE_KEYS = {
  adminOrganization:          "prevention_admin_organization",
  additionalContributionRate: "prevention_additional_contribution_rate",
  legalRepresentativeName:    "prevention_legal_representative_name",
  legalRepresentativeRut:     "prevention_legal_representative_rut",
  headcountDeclared:          "prevention_headcount_declared",
  preventionPhone:            "prevention_phone",
} as const satisfies Record<keyof PreventionCompanyProfile, string>

/** Sólo dígitos, espacios, `+`, guiones y paréntesis: lo que un `tel:` admite al marcar. */
function normalizePreventionPhone(value: string): string {
  const phone = value.trim()
  return /^[+()\d][\d ()+-]{5,19}$/.test(phone) ? phone : ""
}

function preventionProfileFrom(byField: Partial<Record<keyof PreventionCompanyProfile, string | null | undefined>>): PreventionCompanyProfile {
  const organization = cleanSetting(byField.adminOrganization)
  const headcount = Number.parseInt(cleanSetting(byField.headcountDeclared), 10)
  return {
    adminOrganization:          (ADMIN_ORGANIZATIONS as readonly string[]).includes(organization) ? organization as AdminOrganization : null,
    additionalContributionRate: cleanSetting(byField.additionalContributionRate),
    legalRepresentativeName:    cleanSetting(byField.legalRepresentativeName),
    legalRepresentativeRut:     cleanSetting(byField.legalRepresentativeRut),
    headcountDeclared:          Number.isInteger(headcount) && headcount >= 0 ? headcount : null,
    preventionPhone:            normalizePreventionPhone(cleanSetting(byField.preventionPhone)),
  }
}

/** Lee el perfil preventivo por el cliente dado (dentro de una transacción, por ella: ver `getCompanyProfileWithClient`). */
export async function getPreventionCompanyProfile(client: DB | Tx = db): Promise<PreventionCompanyProfile> {
  const fields = Object.keys(PREVENTION_COMPANY_PROFILE_KEYS) as Array<keyof PreventionCompanyProfile>
  const rows = await Promise.all(
    fields.map((field) =>
      client.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, PREVENTION_COMPANY_PROFILE_KEYS[field])).limit(1)
    )
  )
  return preventionProfileFrom(Object.fromEntries(fields.map((field, index) => [field, rows[index]?.[0]?.value])))
}

/** Guarda el perfil preventivo completo y deja auditoría con el antes y el después. */
export async function setPreventionCompanyProfile(
  /* `preventionPhone` opcional: quien guarda sin él (versiones anteriores del formulario) conserva el guardado. */
  profile: Omit<PreventionCompanyProfile, "preventionPhone"> & { preventionPhone?: string },
  actor: { userId: string; userEmail?: string },
  client: DB | Tx = db,
): Promise<PreventionCompanyProfile> {
  const oldValue = await getPreventionCompanyProfile(client)
  const normalized = preventionProfileFrom({
    adminOrganization:          profile.adminOrganization ?? "",
    additionalContributionRate: profile.additionalContributionRate,
    legalRepresentativeName:    profile.legalRepresentativeName,
    legalRepresentativeRut:     profile.legalRepresentativeRut,
    headcountDeclared:          profile.headcountDeclared == null ? "" : String(profile.headcountDeclared),
    preventionPhone:            profile.preventionPhone ?? oldValue.preventionPhone,
  })
  const stored: Record<keyof PreventionCompanyProfile, string> = {
    adminOrganization:          normalized.adminOrganization ?? "",
    additionalContributionRate: normalized.additionalContributionRate,
    legalRepresentativeName:    normalized.legalRepresentativeName,
    legalRepresentativeRut:     normalized.legalRepresentativeRut,
    headcountDeclared:          normalized.headcountDeclared == null ? "" : String(normalized.headcountDeclared),
    preventionPhone:            normalized.preventionPhone,
  }
  const now = new Date().toISOString()
  // En serie: dentro de una transacción el cliente es una sola conexión.
  for (const field of Object.keys(PREVENTION_COMPANY_PROFILE_KEYS) as Array<keyof PreventionCompanyProfile>) {
    await client
      .insert(systemSettings)
      .values({ key: PREVENTION_COMPANY_PROFILE_KEYS[field], value: stored[field], updatedAt: now })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value: stored[field], updatedAt: now } })
  }
  await recordAudit({
    userId:     actor.userId,
    userEmail:  actor.userEmail,
    action:     "update",
    entityType: "system_setting",
    entityId:   "prevention_company_profile",
    oldState:   { ...oldValue },
    newState:   { ...normalized },
  }, client)
  return normalized
}
