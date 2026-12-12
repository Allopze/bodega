import { expect, type Locator, type Page } from "@playwright/test"

/**
 * Firmar en el navegador: el trazo del lienzo de `SignatureCapture`.
 *
 * Las firmas dejaron de ser un campo de texto con el nombre del firmante
 * (Tanda 1/3 del plan normativo, `components/prevention/signature-capture.tsx`):
 * ahora son prueba de presencia —se dibuja en pantalla, se sube el impreso
 * firmado o se declara por qué no pudo firmar—, y el nombre se escribe aparte.
 *
 * Un `fill` sobre un campo que ya no existe es lo que dejó veinte escenarios de
 * inspecciones en rojo esperando quince segundos un control que la pantalla no
 * pinta. Lo que sigue usa sólo lo que la persona usa: el campo «Nombre de quien
 * firma» y el lienzo, con un trazo de ratón de verdad.
 *
 * Nada de esto espera a que el trazo «se suba» a ojo: la firma se guarda sola
 * al terminar el trazo (`AUTOSAVE_DELAY_MS` + `POST /api/prevencion/firmas`) y
 * quien llama afirma el efecto observable —el resumen de la firma, los campos
 * ocultos o el botón de envío que se habilita—, que es lo que de verdad cambia.
 */

/**
 * El `fieldset` de una firma: su `legend` es el título («Firma: Prevencionista»).
 *
 * `exact: true` a propósito: el control segmentado de dentro se anuncia «Cómo firma: Firma:
 * <rol>» con `role="group"`, así que una búsqueda por subcadena devolvía dos nodos y
 * Playwright abortaba por strict mode.
 */
export function bloqueDeFirma(page: Page, titulo: string): Locator {
  return page.getByRole("group", { name: titulo, exact: true })
}

/**
 * Escribe el nombre de quien firma y traza en el lienzo.
 *
 * El trazo va de izquierda a derecha en una onda suave: cualquier movimiento
 * deja tinta (`pointermove` marca el lienzo como no vacío) y el `pointerup`
 * dispara `toBlob`, que es lo que sube la firma.
 */
export async function trazarFirma(page: Page, bloque: Locator, nombre?: string): Promise<void> {
  await expect(bloque).toBeVisible()
  if (nombre !== undefined) await bloque.getByLabel("Nombre de quien firma").fill(nombre)

  const lienzo = bloque.getByRole("img")
  /*
   * `hover()` antes de medir, y no sólo un `scrollIntoViewIfNeeded`: es la espera que ya
   * hace las comprobaciones de acción de Playwright —visible, estable y que el punto reciba
   * el puntero— y deja el lienzo libre de la barra pegada al pie del panel, que si no se
   * queda con el trazo. La caja se mide acto seguido, así que el trazo cae dentro.
   */
  await lienzo.hover()
  const caja = await lienzo.boundingBox()
  if (!caja) throw new Error("El lienzo de la firma no tiene caja: no hay dónde trazar.")

  const puntos = 10
  const x = (t: number) => caja.x + caja.width * (0.15 + 0.7 * t)
  const y = (t: number) => caja.y + caja.height * (0.65 - 0.3 * Math.cos(t * Math.PI * 2))
  await page.mouse.move(x(0), y(0))
  await page.mouse.down()
  for (let paso = 1; paso <= puntos; paso++) {
    await page.mouse.move(x(paso / puntos), y(paso / puntos))
  }
  await page.mouse.up()
}

/**
 * Firma una de las firmas que exige el acta de cierre de una inspección.
 *
 * El rol es el de la plantilla («prevencionista», «supervisor») y el título del
 * bloque lo pone `formatSignatureRole`; `SignatureCapture` lo rotula como
 * «Firma: <rol>». Cuando la firma quedó registrada, el bloque se reemplaza por
 * su resumen —«Nombre · Firma en pantalla» y «Cambiar firma»—, y ése es el
 * efecto que se espera antes de seguir.
 */
export async function firmarActaEnPantalla(page: Page, rol: string, nombre: string): Promise<void> {
  const titulo = rol.charAt(0).toUpperCase() + rol.slice(1).replace(/_/g, " ")
  await trazarFirma(page, bloqueDeFirma(page, `Firma: ${titulo}`), nombre)
  // La firma se sube sola al terminar el trazo; hasta que el servidor no la
  // recibe, el acta no tiene con qué mostrar el resumen.
  await expect(page.getByText(`${nombre} · Firma en pantalla`, { exact: true })).toBeVisible({ timeout: 60_000 })
}

/** Las dos firmas obligatorias del acta de la plantilla de extintores. */
export async function firmarActaCompleta(
  page: Page,
  firmas: { prevencionista: string; supervisor: string } = { prevencionista: "Admin E2E", supervisor: "Comprador E2E" },
): Promise<void> {
  await firmarActaEnPantalla(page, "prevencionista", firmas.prevencionista)
  await firmarActaEnPantalla(page, "supervisor", firmas.supervisor)
}
