/**
 * Content-Security-Policy header builder.
 *
 * Extracted from proxy.ts so it can be unit-tested independently of
 * the Next.js request/response cycle.
 *
 * Audit S-09: the policy is intentionally split so the risk surface
 * of `'unsafe-inline'` is documented per directive:
 *   - `style-src-elem` (applies to <style> blocks): unsafe-inline is
 *     a backward-compat shim. Next.js emits hashed/nonced <style>
 *     elements but the runtime also serves un-hashed ones for hot
 *     reload and for some third-party Radix components.
 *   - `style-src-attr` (applies to style="..." attributes): unsafe-inline
 *     is required for React server-rendered `style={{...}}` props.
 *     The remaining residual risk is that any future code that
 *     interpolates user input into a style prop can lead to CSS
 *     exfiltration; tracked in AUDITORIA_COMPLETA.md.
 */
import { mapStyleConnectSrcOrigin, resolveMapStyleUrl } from "@/lib/maps/map-style"

export function createCspHeader(
  nonce: string,
  options: {
    isDev?: boolean
    mapStyleUrl?: string | null
    /**
     * Sólo el endpoint de archivos documentales se incrusta, y sólo en el propio
     * origen: la ficha del documento previsualiza su PDF con un `<iframe>`
     * (UIUX-64). El resto de la plataforma sigue con `'none'`.
     */
    frameAncestors?: "'none'" | "'self'"
  } = {},
): string {
  const isDev = options.isDev ?? process.env.NODE_ENV === "development"
  // El estilo del mapa de Monitoreo GPS (y sus tiles, glifos y sprites) se pide
  // por fetch: sin su origen en `connect-src` el mapa queda en blanco.
  const mapOrigin = mapStyleConnectSrcOrigin(
    "mapStyleUrl" in options ? options.mapStyleUrl ?? null : resolveMapStyleUrl(undefined, !isDev),
  )
  return [
    "default-src 'self'",
    // Next App Router inserta algunos chunks dinámicamente sin propagar el
    // nonce. `strict-dynamic` hace que Chromium ignore `'self'` y bloquea esas
    // transiciones legítimas. Se conserva el nonce para scripts inline y se
    // permite exclusivamente el mismo origen para los assets versionados.
    `script-src 'self' 'nonce-${nonce}'${
      isDev ? " 'unsafe-inline' 'unsafe-eval'" : ""
    }`,
    "style-src-elem 'self' 'unsafe-inline'",
    "style-src-attr 'unsafe-inline'",
    // Los avatares son iniciales locales desde que se retiró `api.dicebear.com`:
    // ya no hace falta habilitar un origen externo para pintar una imagen.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // El origen opcional del mapa va al final para que el prefijo de la
    // directiva no dependa de él.
    `connect-src 'self'${isDev ? " ws: wss:" : ""}${mapOrigin ? ` ${mapOrigin}` : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${options.frameAncestors ?? "'none'"}`,
  ].join("; ")
}
