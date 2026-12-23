export interface RutDesglosado {
  /** Solo dígitos del cuerpo: "78023530" */
  cuerpo: string
  /** Dígito verificador en mayúscula: "6" o "K" */
  dv: string
  /** Sin puntos ni guion: "780235306" */
  sinFormato: string
  /** Sin puntos, con guion: "78023530-6" */
  conGuion: string
  /** Con puntos y guion: "78.023.530-6" */
  conPuntosYGuion: string
}

export function esEmail(usuario: string): boolean {
  return usuario.includes("@")
}

/**
 * Desglosa un RUT chileno desde cualquier representación ("78.023.530-6", "780235306", "78023530-6").
 * Devuelve `null` si el texto es un correo electrónico o no parece un RUT.
 */
export function desglosarRut(raw: string): RutDesglosado | null {
  if (esEmail(raw)) return null
  const limpio = raw.toUpperCase().replace(/[^0-9K]/g, "")
  if (limpio.length < 7 || limpio.length > 10) return null
  const cuerpo = limpio.slice(0, -1).replace(/^0+/, "") || "0"
  const dv = limpio.slice(-1)
  if (!/^\d+$/.test(cuerpo) || !/^[\dK]$/.test(dv)) return null

  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return {
    cuerpo,
    dv,
    sinFormato: `${cuerpo}${dv}`,
    conGuion: `${cuerpo}-${dv}`,
    conPuntosYGuion: `${conPuntos}-${dv}`,
  }
}

