/**
 * Utilidades para leer montos y fechas tal como los muestran los portales
 * chilenos ("$1.250", "1.250,00", "28/10/2026 14:35").
 */

/**
 * Interpreta montos en CLP tal como los exportan los portales (CLP se redondea a entero):
 *   "$ 1.250" → 1250 · "1.250.000" → 1250000 · "1.250,50" → 1251
 *   "13100.5" → 13101 · "13100.00" → 13100 · "1,250.50" → 1251 · 1250 → 1250
 *
 * Regla del separador decimal: si aparecen ambos (`.` y `,`), el último es el decimal.
 * Si aparece uno solo, es decimal únicamente cuando aparece una vez y lo siguen 1 o 2
 * dígitos (los separadores de miles siempre agrupan de a 3 dígitos).
 */
export function parsearMontoCLP(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isSafeInteger(Math.round(raw)) ? Math.round(raw) : null
  if (typeof raw !== "string") return null
  // Aceptar signo o paréntesis sólo en los extremos, nunca entre dígitos.
  const limpio = raw.trim().replace(/^(?:CLP|\$)\s*|\s*CLP$/gi, "")
  const signo = /^(?:\(([^()]+)\)|-([^-]+)|([^-]+)-)$/.exec(limpio)
  const s = (signo?.[1] ?? signo?.[2] ?? signo?.[3] ?? limpio).trim().replace(/^(?:CLP|\$)\s*/i, "")
  const valido = /^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,3}(?:[ \u00a0]\d{3})+(?:[.,]\d{1,2})?)$/
  if (!valido.test(s)) return null
  const normalizado = s.replace(/[.,\s](?=\d{3}(?:[.,\s]|$))/g, "").replace(",", ".")
  const monto = Math.round(Number(normalizado) * (signo ? -1 : 1))
  return Number.isSafeInteger(monto) ? monto : null
}

/**
 * Interpreta una fecha (y hora opcional) en formato chileno dd/mm/aaaa [hh:mm[:ss]].
 * Acepta también ISO, Date y números seriales de Excel. Devuelve fecha local
 * (sin zona) en formato "AAAA-MM-DDTHH:mm:ss", o null si no se reconoce.
 */
export function parsearFechaHora(raw: unknown, horaAparte?: unknown): string | null {
  let base: string | null = null
  if (raw instanceof Date) {
    base = fechaLocalIso(raw)
  } else if (typeof raw === "number") {
    // Serial de Excel (días desde 1899-12-30), interpretado como hora local
    if (!Number.isFinite(raw)) return null
    const ms = Math.round((raw - 25569) * 86400 * 1000)
    const d = new Date(ms)
    base = fechaUtcIso(d)
  } else if (typeof raw === "string") {
    const s = raw.trim()
    if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      const civil = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:Z|[+-]\d{2}:?\d{2})$/i.exec(s)
      if (!civil || !parsearFechaHora(civil[1])) return null
      const instante = new Date(s)
      if (Number.isNaN(instante.getTime())) return null
      return new Intl.DateTimeFormat("sv-SE", {timeZone: "America/Santiago", year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"}).format(instante).replace(" ", "T")
    }
    const cl = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?![\d])(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AP]\.?\s?M\.?)?)?$/i.exec(s)
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AP]\.?\s?M\.?)?)?$/i.exec(s)
    if ((cl?.[7] && !hora12Valida(cl[4])) || (iso?.[7] && !hora12Valida(iso[4]))) return null
    if (cl) {
      const anio = cl[3]!.length === 2 ? `20${cl[3]}` : cl[3]!
      base = armar(anio, cl[2]!, cl[1]!, ajustar12h(cl[4], cl[7]), cl[5], cl[6])
    } else if (iso) {
      base = armar(iso[1]!, iso[2]!, iso[3]!, ajustar12h(iso[4], iso[7]), iso[5], iso[6])
    }
  }
  if (!base || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(base)) return null
  if (horaAparte !== undefined && horaAparte !== null && horaAparte !== "") {
    const hora = parsearHora(horaAparte)
    if (!hora) return null
    base = `${base.slice(0, 10)}T${hora}`
  }
  return base
}

function parsearHora(raw: unknown): string | null {
  if (raw instanceof Date) return fechaLocalIso(raw).slice(11)
  if (typeof raw === "number") {
    // Fracción de día de Excel
    if (!Number.isFinite(raw) || raw < 0 || raw >= 1) return null
    const total = Math.round(raw * 86400)
    if (total >= 86400) return null
    return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map(dos).join(":")
  }
  const m = /^(?:1899-12-30T)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AP]\.?\s?M\.?)?$/i.exec(String(raw).trim())
  if (!m) return null
  if (m[4] && !hora12Valida(m[1])) return null
  const hh = ajustar12h(m[1], m[4])
  if (Number(hh) > 23 || Number(m[2]) > 59 || Number(m[3] ?? 0) > 59) return null
  return `${dos(hh!)}:${m[2]}:${dos(m[3] ?? "0")}`
}

function hora12Valida(hh?: string): boolean {
  return Number(hh) >= 1 && Number(hh) <= 12
}

/** Convierte una hora en formato 12 h ("02" + "PM") a 24 h ("14"). */
function ajustar12h(hh: string | undefined, meridiano: string | undefined): string | undefined {
  if (hh === undefined || !meridiano) return hh
  const h = Number(hh) % 12
  return String(/^p/i.test(meridiano) ? h + 12 : h)
}

function armar(a: string, m: string, d: string, hh?: string, mi?: string, ss?: string): string | null {
  const anio = Number(a), mes = Number(m), dia = Number(d)
  if (mes < 1 || mes > 12 || dia < 1) return null
  // Validar fecha de calendario real (rechaza 31/02, 31/04, etc.)
  if (dia > new Date(Date.UTC(anio, mes, 0)).getUTCDate()) return null
  const h = Number(hh ?? 0), mi2 = Number(mi ?? 0), s = Number(ss ?? 0)
  if (h > 23 || mi2 > 59 || s > 59) return null
  return `${anio}-${dos(mes)}-${dos(dia)}T${dos(h)}:${dos(mi2)}:${dos(s)}`
}

function dos(v: string | number): string {
  return String(v).padStart(2, "0")
}

export function fechaLocalIso(d: Date): string {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`
}

/** Día civil de la operación de peajes, incluso cuando el equipo se ejecuta en UTC. */
export function fechaEnChile(instante = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instante)
}

/** ExcelJS construye objetos `Date` con los componentes de celda en UTC (sin zona horaria). */
export function fechaUtcIso(d: Date): string {
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}T${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}`
}

/**
 * Divide un rango ISO en tramos de hasta `maxDias` días inclusive.
 * Portales como ISA Vías rechazan consultas de más de 30 días.
 */
export function dividirRangoFechas(
  desde: string,
  hasta: string,
  maxDias = 30,
): { desde: string; hasta: string }[] {
  const inicio = new Date(`${desde}T00:00:00`)
  const fin = new Date(`${hasta}T00:00:00`)
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime()) || inicio > fin || maxDias < 1) {
    return [{ desde, hasta }]
  }

  const dia = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`
  const tramos: { desde: string; hasta: string }[] = []
  let cursor = inicio
  while (cursor <= fin) {
    const finTramo = new Date(cursor)
    finTramo.setDate(finTramo.getDate() + maxDias - 1)
    const finReal = finTramo > fin ? fin : finTramo
    tramos.push({ desde: dia(cursor), hasta: dia(finReal) })
    cursor = new Date(finReal)
    cursor.setDate(cursor.getDate() + 1)
  }
  return tramos
}

/** Suma días a una fecha civil `AAAA-MM-DD`. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** "2026-10" → { desde: "2026-10-01", hasta: "2026-10-31" } */
export function rangoDeMes(periodo: string): { desde: string; hasta: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(periodo)
  if (!m) throw new Error(`Periodo inválido "${periodo}". Usa el formato AAAA-MM.`)
  const anio = Number(m[1]), mes = Number(m[2])
  if (mes < 1 || mes > 12) throw new Error(`Mes inválido en "${periodo}".`)
  const ultimo = new Date(anio, mes, 0).getDate()
  return { desde: `${m[1]}-${m[2]}-01`, hasta: `${m[1]}-${m[2]}-${dos(ultimo)}` }
}

