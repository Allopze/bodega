/**
 * Talana de mentira para las pruebas: responde como la API, con lo que el módulo no puede guardar mezclado en cada fila.
 * Todo inventado. Cada dato sensible lleva la marca `SENSIBLE`, así basta buscarla para saber si algo se filtró.
 */
import { vi } from "vitest"
import { createTalanaHrClient } from "../hr-client"

type Raw = Record<string, unknown>

export interface FakePerson { id: number; rut: string; phone?: string; email?: string | null; details?: Raw }

export const rawPerson = ({ id, rut, email = `persona${id}@correo.test`, phone = "+56911112222", details = {} }: FakePerson): Raw => ({
  id, rut, nombre: "Nombre", apellidoPaterno: "Apellido", apellidoMaterno: null, sexo: "F", fechaNacimiento: "1985-06-20",
  nacionalidad: { id: 1, nombre: "Chilena" }, email: "SENSIBLE-usuario-talana@correo.test",
  grupoSanguineo: "SENSIBLE-sangre", alergias: ["SENSIBLE-alergia"], discapacidades: "SENSIBLE-discapacidad",
  enfermedadesCronicas: "SENSIBLE-enfermedad", medicamentos: "SENSIBLE-medicamento", contactoEmergencia: { nombre: "SENSIBLE-emergencia" },
  detalles: [
    { validoDesde: "2015-01-01", emailPersonal: "anterior@correo.test", celular: "+56900000000", direccionComuna: 131 },
    {
      validoDesde: "2024-01-01", emailPersonal: email, celular: phone, telefono: null, direccionCalle: "Los Aromos",
      direccionNumero: 120, direccionDepartamento: null, direccionComuna: 87, direccionCiudad: 12, banco: "SENSIBLE-banco", ...details,
    },
  ],
})

export const rawContract = (id: number, personId: number, rut: string, extra: Raw = {}): Raw => ({
  id, empleado: personId, empleadoDetails: { id: personId, rut, nombre: "Nombre", estadoCivil: "SENSIBLE-civil" },
  tipoContratoDetails: { id: 1, nombre: "Indefinido" }, empleadorRazonSocial: { rut: "76111111-6", razonSocial: "Empresa de prueba" },
  cargo: "Operador", fechaContratacion: "2022-02-01", desde: "2022-02-01", hasta: null, finiquitado: false, activo: true,
  sucursal: { id: 1, nombre: "Sucursal" }, centroCosto: { id: 2, codigo: "B", nombre: "Biodiversa" }, jornada: { id: 3, nombre: "Turno 7x7" },
  jefe: null, documentoEsContratoOAnexo: "contrato", vacacionesReconocidoDesde: null, mesesImponiblesreconocidos: 0,
  sueldoBase: "SENSIBLE-sueldo", cuentaBancaria: "SENSIBLE-cuenta", afp: { nombre: "SENSIBLE-afp" }, isapre: { nombre: "SENSIBLE-isapre" },
  ...extra,
})

const person = (personId: number, rut: string) => ({ id: personId, rut, nombre: "Nombre", prevision: "SENSIBLE-prevision" })

export const rawVacation = (id: number, personId: number, rut: string, from: string, to: string, days: number, extra: Raw = {}): Raw => ({
  id, empleado: person(personId, rut), vacacionesDesde: from, vacacionesHasta: to, vacacionesRetorno: to, numeroDias: days, mediosDias: false,
  fechaAprobacion: "2026-11-20T10:00:00-03:00", fechaCreacion: "2026-11-19", tipoVacaciones: "normales", ...extra,
})

export const rawAbsence = (id: number, personId: number, rut: string, from: string, to: string, days: number, extra: Raw = {}): Raw => ({
  id, empleado: person(personId, rut), fechaDesde: from, fechaHasta: to, fechaRetorno: to, numeroDias: days, mediosDias: false, jornada: "M",
  tipoAusencia: "licencia medica", motivo: "SENSIBLE-diagnostico", motivo__codigo: "SENSIBLE-codigo", aprobada: true, estado: "Aprobada",
  fechaAprobacion: "2026-11-20", fechaCreacion: "2026-11-19", ...extra,
})

export const rawPermit = (id: number, personId: number, rut: string, day: string, extra: Raw = {}): Raw =>
  rawAbsence(id, personId, rut, day, day, 1, { tipoAusencia: "permiso con goce", motivo: "Trámite personal", motivo__codigo: "tramite", ...extra })

export const rawBalance = (personId: number, rut: string, normal: number, progressive = 0, asOf = "2026-12-01", extra: Raw = {}): Raw => ({
  empleado_id: personId, rut, nombre: "Nombre", fecha_corte: asOf, error: null,
  saldo: { diasNormales: normal, diasProgresivos: progressive, diasRestantes: normal + progressive, diasZonaExtrema: 0 }, ...extra,
})

export class FakeTalana {
  people: Raw[] = []
  contracts: Raw[] = []
  vacations: Raw[] = []
  absences: Raw[] = []
  balances: Raw[] = []
  /** Comprobante de cada vacación; sin él, 404. */
  receipts = new Map<number, Buffer | number>()
  /** Cambia la respuesta de una ruta: para listas cortadas y errores. */
  override: ((path: string) => Response | undefined) | null = null

  readonly fetch = vi.fn<typeof fetch>(async (input, init) => {
    // Como la de verdad: sólo ofrece JSON, así que a quien le pide «application/pdf» le contesta 406, también en un comprobante.
    if (!/\*\/\*|application\/json/.test(new Headers(init?.headers).get("accept") ?? "*/*")) return new Response("SENSIBLE-error", { status: 406 })
    const { pathname, search } = new URL(String(input))
    const path = pathname.replace("/es/api", "")
    const changed = this.override?.(path + search)
    if (changed) return changed
    const receipt = /^\/vacacionesSolicitud\/(\d+)\/documento\/$/.exec(path)
    if (receipt) {
      const file = this.receipts.get(Number(receipt[1])) ?? 404
      return typeof file === "number" ? new Response("SENSIBLE-error", { status: file }) : new Response(new Uint8Array(file))
    }
    const lists: Record<string, unknown> = {
      "/persona/": this.people,
      "/contrato-paginado/": { count: this.contracts.length, next: null, results: this.contracts },
      "/vacations-resumed/": this.vacations,
      "/absentism-resumed/": this.absences,
      "/saldo-vacaciones-empresa/": this.balances,
    }
    return path in lists ? Response.json(lists[path]) : new Response("SENSIBLE-error", { status: 404 })
  })

  client() {
    return createTalanaHrClient({ token: "tok", fetchImpl: this.fetch, sleep: async () => {}, spacingMs: 0 })
  }
}
