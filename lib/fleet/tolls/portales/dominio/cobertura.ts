import { parsearFechaHora } from "./formatos"
import type { Transito } from "./modelos"

export interface FuentePeaje {
  nombre: string
  desde: string
  hasta: string
  filas: number
  descartadas: number
  monto: number
  /** Referencia al detalle oficial, al archivo o al mensaje explícito de la consulta. */
  respaldo: string
  acreditaPeriodo?: boolean
  ceroExplicito?: boolean
  /** El portal dice que no hay movimientos sin repetir el período: vale solo si el facturador también está en cero. */
  ceroPorConfirmar?: boolean
  /** Folios que el portal muestra como emitidos. El facturador debe tenerlos para confirmar el cero. */
  documentosPortal?: string[]
  /** Folio que el portal muestra sin detalle de pasadas: solo se explica si el facturador dice que no cobra peajes. */
  facturaSinDetalle?: string
  filasLeidas?: number
  montoComparado?: number
  cuadratura?: "cuadra" | "descuadre" | "detalle_oficial"
  montoPortal?: number
}

export interface ControlCobertura {
  unidad: string
  esperados: number
  consultados: number
}

/** Cobro de más: una pasada que la misma factura oficial incluye otra vez. No suma al detalle ni al total. */
export interface CobroRepetido {
  patente: string
  fechaHora: string
  puntoCobro: string
  monto: number
  documento: string
}

export type Cobertura = "completa" | "sin_movimientos_confirmado" | "incompleta" | "fallida"

/** Lo que dejó una consulta a un portal, antes de guardarse como lote. */
export interface IntentoCuenta {
  cuentaId: string
  /** Día en Chile al consultar. Un mes solo queda cerrado si se consultó después de que terminó. */
  consultadaEl: string
  cobertura: Cobertura
  fuentes: FuentePeaje[]
  avisos: string[]
  transitos: Transito[]
  cobrosRepetidos: CobroRepetido[]
}

/** Verifica continuidad de los días cubiertos, también en los portales que dividen el mes. */
export function cubrePeriodo(fuentes: FuentePeaje[], desde: string, hasta: string): boolean {
  let siguiente = desde
  for (const f of [...fuentes].sort((a,b) => a.desde.localeCompare(b.desde))) {
    if (f.acreditaPeriodo === false || !f.respaldo || f.descartadas || f.hasta < siguiente || f.desde > f.hasta) continue
    if (!parsearFechaHora(f.desde) || !parsearFechaHora(f.hasta)) continue
    if (f.desde > siguiente) return false
    if (f.hasta >= hasta) return true
    const dia = new Date(f.hasta + "T00:00:00Z")
    dia.setUTCDate(dia.getUTCDate() + 1)
    siguiente = dia.toISOString().slice(0,10)
  }
  return false
}
