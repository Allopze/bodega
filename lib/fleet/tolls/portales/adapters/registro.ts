import type { AdapterConcesionaria } from "./base"
import { AdapterGrupoCostanera } from "./grupo_costanera"
import { AdapterIsaVias } from "./isa_vias"
import { AdapterPortalOv } from "./portal_ov"
import { AdapterSurvias } from "./survias"
import { AdapterVallesBiobio } from "./valles_biobio"
import { AdapterVespucioNorte } from "./vespucio_norte"

export interface Portal {
  /** Clave del portal; la cuenta de Chome es la misma con el sufijo `_chome`. */
  clave: string
  nombre: string
  /** RUT con que la concesionaria emite sus facturas, tal como los trae el DTE. */
  ruts: readonly string[]
  /** Dominio desde el que el portal envía un código por correo en cada ingreso. */
  remitenteCodigo?: string
  crear: () => AdapterConcesionaria
}

/** Los diez portales que Chome consulta para cerrar un mes. */
export const PORTALES: readonly Portal[] = [
  // Familia `ov.*`: Costa Arauco pide un CAPTCHA y Puente Industrial, un código por correo.
  {
    clave: "costa_arauco",
    nombre: "Autopista Costa Arauco (Ruta 160)",
    ruts: ["76039865-9"],
    crear() {
      return new AdapterPortalOv({
        clave: this.clave,
        nombre: this.nombre,
        urlBase: "https://ov.costarauco.cl",
        plazasPorCodigo: { "01": "Chivilingo", "02": "Curanilahue" },
        ingresoVerificado: true,
      })
    },
  },
  {
    clave: "ruta_nahuelbuta",
    nombre: "Ruta Nahuelbuta",
    ruts: ["76882345-6"],
    crear() {
      return new AdapterPortalOv({ clave: this.clave, nombre: this.nombre, urlBase: "https://ov.rutanahuelbuta.cl" })
    },
  },
  {
    clave: "puente_industrial",
    nombre: "Puente Industrial Biobío",
    ruts: ["76427516-0"],
    remitenteCodigo: "puenteindustrial.cl",
    crear() {
      return new AdapterPortalOv({
        clave: this.clave,
        nombre: this.nombre,
        urlBase: "https://ov.puenteindustrial.cl",
        porConvenio: true,
      })
    },
  },
  // Grupo Costanera (`convenios.dll`): Cloudflare Turnstile al ingresar.
  {
    clave: "costanera_norte",
    nombre: "Costanera Norte",
    ruts: ["76496130-7"],
    crear() {
      return new AdapterGrupoCostanera({
        clave: this.clave,
        nombre: this.nombre,
        urlLogin: "https://www.costaneranorte.cl/sucursal_virtual/login.html",
      })
    },
  },
  {
    clave: "vespucio_sur",
    nombre: "Autopista Vespucio Sur",
    ruts: ["76052927-3"],
    crear() {
      return new AdapterGrupoCostanera({
        clave: this.clave,
        nombre: this.nombre,
        urlLogin: "https://oficina.vespuciosur.cl/sucursal_virtual/login.html",
      })
    },
  },
  // ISA Vías (Livewire).
  {
    clave: "ruta_sur",
    nombre: "Ruta Sur (Chillán–Collipulli)",
    ruts: ["77722758-0"],
    crear() {
      return new AdapterIsaVias({
        clave: this.clave,
        nombre: this.nombre,
        urlLogin: "https://oficina-virtual.rutasur.cl/",
        consultarAntesDeDescargar: false,
      })
    },
  },
  {
    clave: "ruta_maipo",
    nombre: "Ruta del Maipo (Santiago–Talca)",
    ruts: ["96875230-8"],
    crear() {
      return new AdapterIsaVias({
        clave: this.clave,
        nombre: this.nombre,
        urlLogin: "https://taginterurbano.rutamaipo.cl/",
        variante: "maipo",
      })
    },
  },
  {
    clave: "vespucio_norte",
    nombre: "Autopista Vespucio Norte",
    ruts: ["96992030-1", "76166816-1"],
    crear: () => new AdapterVespucioNorte(),
  },
  { clave: "valles_biobio", nombre: "Valles del Biobío", ruts: ["76172387-1"], crear: () => new AdapterVallesBiobio() },
  {
    clave: "survias",
    nombre: "Survías (Talca–Chillán)",
    ruts: ["77337752-9"],
    crear() {
      return new AdapterSurvias({
        clave: this.clave,
        nombre: this.nombre,
        urlLogin: "https://oficina-virtual.survias.cl/",
        selectorRut: "#rut_login",
        selectorClave: "#auth_home #password",
        selectorEnviar: '#auth_home button[type="submit"]:has-text("Ingresar")',
        formatoRut: "sinFormato",
      })
    },
  },
]

export const cuentaDe = (portal: Pick<Portal, "clave">) => `${portal.clave}_chome`

export function portalDeCuenta(cuentaId: string): Portal | undefined {
  return PORTALES.find((portal) => cuentaDe(portal) === cuentaId)
}
