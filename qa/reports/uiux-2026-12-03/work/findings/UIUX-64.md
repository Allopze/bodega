# UIUX-64 — Vista previa de documentos SST: el iframe es del mismo origen pero `X-Frame-Options: DENY` y `frame-ancestors 'none'` lo bloquean, y queda una caja vacía de 448 px

Severidad: Medium · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3410-3431._

---

#### UIUX-64 — Vista previa de documentos SST: el iframe es del mismo origen pero `X-Frame-Options: DENY` y `frame-ancestors 'none'` lo bloquean, y queda una caja vacía de 448 px

**Severidad:** Medium

**Regla incumplida:** AGENTS.md §3 (Definition of Done: «no unexplained console/network errors»); estado visible del sistema (la pantalla promete una previsualización que nunca se pinta)

**Rutas afectadas:** `/prevencion/documentacion/[id]`

**Archivo y líneas:**
`app/(app)/prevencion/documentacion/[id]/document-detail-view.tsx:89-94` (`<iframe src={`/api/prevencion/documentacion/${doc.id}`} sandbox="" className="h-[28rem] w-full" />`); `next.config.ts:13` (`X-Frame-Options: DENY`); `lib/security/csp.ts:69` (`frame-ancestors 'none'`) aplicado a toda respuesta por `proxy.ts:10,67`; `lib/security/file-response.ts:34-36` (`UNTRUSTED_FILE_HEADERS` sólo trae `nosniff`); `app/api/prevencion/documentacion/[id]/route.ts:84-90`

**Evidencia:** [ejecución] administrador, escritorio y móvil, `/prevencion/documentacion/dev-sst-doc-00001`: consola `Framing 'http://127.0.0.1:3180/' violates the following Content Security Policy directive: "frame-ancestors 'none'". The request has been blocked.` y `requestfailed … net::ERR_BLOCKED_BY_RESPONSE` para `/api/prevencion/documentacion/dev-sst-doc-00001`; la respuesta (404 JSON, porque el clon no trae el archivo) lleva `X-Frame-Options: DENY` y `Content-Security-Policy: default-src 'self'; …`. La captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/prevencion__documentacion__id.jpg` muestra el marco de 703×448 px como una caja gris vacía, sin texto, y los botones «Ver / previsualizar» y «Descargar archivo» debajo. [sólo estático] la respuesta 200 de un archivo real comparte esas cabeceras (`X-Frame-Options` sale de `next.config.ts` y la CSP la fija el proxy en toda ruta `/api/*`); no se pudo comprobar con un PDF porque el clon no trae el almacenamiento de documentos: verificar con un archivo real.

**Impacto concreto:** en el detalle del documento el prevencionista ve un recuadro vacío donde debería estar el PDF, sin mensaje ni explicación; la causa es la política de seguridad, no los datos, de modo que ninguna previsualización se pinta. Los botones de abrir y descargar sí sirven, pero el recuadro parece una carga fallida.

**Corrección:** para `/api/prevencion/documentacion/:id` (y sólo esa ruta) emitir `frame-ancestors 'self'` y `X-Frame-Options: SAMEORIGIN`, manteniendo `sandbox` y `nosniff` (parámetro en `createCspHeader` y un `headers()` con `source` más específico que el global); que el recuadro muestre «No se pudo cargar la vista previa» cuando la solicitud previa falle; y una prueba que pida la ruta y compare cabeceras (hoy `lib/__tests__/csp.test.ts:40` fija `frame-ancestors 'none'` sin distinguir rutas incrustables).

**Novedad:** Nuevo

**Origen:** PRC-05
