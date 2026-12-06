/**
 * components/admin/dte-labels.ts — Causa y acción de una corrida DTE.
 *
 * UIUX-33 (SCN-39): el historial de /admin/dte imprimía el código del error
 * (`DTE_TIMEOUT: El portal DTE no respondió…`). El código es del programador: el
 * administrador necesita la causa en palabras y qué hacer. El código queda en el
 * `title`, para quien tenga que reportarlo.
 */

export interface DteFailureLabel {
  /** Causa en español. */
  summary: string
  /** Qué hacer. */
  action: string
}

const DTE_FAILURE_LABELS: Record<string, DteFailureLabel> = {
  DTE_TIMEOUT: { summary: "El portal DTE no respondió a tiempo.", action: "Vuelve a intentar la sincronización en unos minutos." },
  DTE_AUTH_FAILED: { summary: "El portal DTE rechazó las credenciales.", action: "Revisa la configuración de credenciales antes de reintentar." },
  DTE_NOT_FOUND: { summary: "El portal no encontró el documento o el período.", action: "Verifica el período solicitado y vuelve a intentar." },
  DTE_PARSE_FAILED: { summary: "La respuesta del portal no se pudo interpretar.", action: "Reintenta; si persiste, revisa si el portal cambió su formato." },
  DTE_RATE_LIMITED: { summary: "El portal limitó temporalmente la consulta.", action: "Espera unos minutos antes de reintentar." },
  DTE_NETWORK_ERROR: { summary: "No se pudo conectar con el portal DTE.", action: "Revisa la conectividad del servidor y reintenta." },
  DTE_INVALID_RESPONSE: { summary: "El portal respondió en un formato no esperado.", action: "Reintenta y, si persiste, reporta el caso." },
  DTE_UNKNOWN: { summary: "El portal DTE devolvió un error sin clasificar.", action: "Reintenta y revisa los registros del servidor." },
  DTE_UNEXPECTED: { summary: "La sincronización falló de forma inesperada.", action: "Reintenta y revisa los registros del servidor." },
  DTE_SETTINGS_INVALID: { summary: "La configuración del portal requiere revisión.", action: "Revisa la configuración de DTE." },
  DTE_SECRET_REDACTED: { summary: "La operación falló por un problema de credenciales.", action: "Revisa la configuración de credenciales del portal." },
  DTE_PORTAL_STARTS_PAUSED: { summary: "La sincronización está pausada por un cambio de credenciales.", action: "Vuelve a activarla cuando el cambio esté confirmado." },
  DTE_PORTAL_TOO_MANY_OPERATIONS: { summary: "Hay demasiadas operaciones DTE simultáneas.", action: "Espera unos minutos y reintenta." },
  DTE_RECONCILIATION_PENDING: { summary: "La conciliación del período quedó pendiente.", action: "Revisa las coincidencias ambiguas y las diferencias de monto en Compras." },
  DTE_RECONCILIATION_FAILED: { summary: "La conciliación posterior no se pudo completar.", action: "Reintenta la conciliación del período." },
  DTE_RECONCILIATION_INFO: { summary: "Conciliación informativa.", action: "No requiere acción: es un antecedente del período." },
}

/**
 * Separa `CODIGO: detalle` en sus dos partes y devuelve la etiqueta legible.
 * Sin código reconocible —un texto ya redactado, por ejemplo— se devuelve tal
 * cual, porque ya está en español y no hay nada que descifrar.
 */
export function parseDteFailure(raw: string | null): { code: string | null; label: DteFailureLabel } | null {
  if (!raw) return null
  const match = /^([A-Z][A-Z0-9_]{3,}):\s*([\s\S]*)$/.exec(raw.trim())
  if (!match) return { code: null, label: { summary: raw, action: "" } }
  const [, code, detail] = match
  const known = DTE_FAILURE_LABELS[code!]
  if (known) return { code: code!, label: { summary: detail?.trim() ? `${known.summary} ${detail.trim()}` : known.summary, action: known.action } }
  return { code: code!, label: { summary: detail?.trim() ? detail.trim() : raw, action: "" } }
}
