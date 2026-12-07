# UIUX-223 — Las puentes `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` redirigen desde dentro de un `loading.tsx`: 200 + meta-refresh y un esqueleto con título equivocado

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7283-7304._

---

#### UIUX-223 — Las puentes `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` redirigen desde dentro de un `loading.tsx`: 200 + meta-refresh y un esqueleto con título equivocado

**Severidad:** Low

**Regla incumplida:** Checklist «loading feedback»; el propio contrato del módulo (`app/(app)/combustibles/panel-loading.tsx` explica por qué un `loading.tsx` bajo una puente impide el 308 real)

**Rutas afectadas:** `/combustibles/vehiculos`, `/combustibles/proveedores-combustible`

**Archivo y líneas:**
`app/(app)/combustibles/vehiculos/page.tsx:1-5` y `app/(app)/combustibles/vehiculos/loading.tsx:1-14`; `app/(app)/combustibles/proveedores-combustible/page.tsx:1-5` y `…/loading.tsx:1-14`

**Evidencia:** [ejecución parcial] en `crawl.ndjson` la fila de `/combustibles/vehiculos` termina con `finalUrl: /combustibles/vehiculos`, `redirected: false` y sin título (la captura quedó en el esqueleto), mientras `/combustibles/proveedores-combustible` figura con `status: 200` y destino `/admin/flota-catalogos/proveedores-combustible` (no un 307). Next documenta que `redirect()` en un contexto de streaming «insertará una meta tag para emitir la redirección en el cliente» (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md:12`); las demás puentes del módulo (`analisis`, `facturas`, `nueva`…) no tienen `loading.tsx` (comprobado con `find … -name loading.tsx`: sólo estas dos carpetas puente lo tienen). Mientras llega la redirección el usuario ve un esqueleto titulado «Vehículos de combustible» / «Proveedores de combustible» con migas «Combustibles › Vehículos» (nombre que no existe en el menú).

**Impacto concreto:** marcadores y enlaces viejos hacen un parpadeo de pantalla falsa; según la documentación de Next, un cliente sin JS o un rastreador recibe un 200 con una meta-etiqueta en vez de una redirección HTTP.

**Corrección:** borrar ambos `loading.tsx` (la redirección no consulta datos) y dejar `redirect()` sin Suspense; las pantallas reales ya viven bajo `/admin/flota-catalogos/*` con su propio `loading.tsx`.

**Novedad:** Nuevo

**Origen:** CMB2-23
