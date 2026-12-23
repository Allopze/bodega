/**
 * Texto de un error apto para registros, informes y pantalla. Playwright agrega al mensaje un
 * "Call log" con las cabeceras de la petición, incluidas las cookies de la sesión del portal.
 */
export function mensajeError(err: unknown): string {
  const texto = err instanceof Error ? err.message : String(err)
  return texto
    .split(/\s*Call log:/i)[0]!
    .replace(/\b([\w-]*(?:cookie|authorization|api-key|token)[\w-]*\s*:)[^\n]*/gi, "$1 [oculto]")
    .trim()
}

/**
 * Lo mismo, para quien mira la pantalla. Los lectores ya explican sus fallas en español; las del
 * navegador llegan como «page.goto: net::ERR_…» o «locator.click: Timeout…» y sólo sirven en el registro.
 */
export function motivoLegible(err: unknown): string {
  const texto = mensajeError(err)
  if (/net::ERR_|NS_ERROR_/.test(texto)) return "No se pudo abrir la página del portal. Puede estar caído: reintenta más tarde."
  if (/\bTimeout \d+ ?ms exceeded/i.test(texto)) return "El portal no respondió a tiempo o cambió su página. Reintenta; si se repite, avisa a TI."
  if (/^[a-z]+\.[$\w]+: /i.test(texto)) return "El portal mostró algo que la consulta no reconoce. Reintenta; si se repite, avisa a TI."
  return texto
}
