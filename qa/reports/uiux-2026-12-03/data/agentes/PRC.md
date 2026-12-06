# PRC — Hallazgos del agente principal a partir del rastreo de ejecución

### PRC-01 — Regularización documental muestra el código interno de cada hallazgo (`ACK_WITHOUT_DISTRIBUTION`) bajo el título del documento
Severidad: Low
Regla: A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»); DESIGN.md §Tipografía («mono sólo para datos, nunca rótulos»)
Rutas: `/prevencion/documentacion/regularizacion`
Archivo: `app/(app)/prevencion/documentacion/regularizacion/document-integrity-workbench.tsx:201` (`<p className="mt-1 font-mono text-2xs …">{finding.code}</p>`); catálogo de códigos en `lib/services/prevention-documents/integrity.ts:22-30` (`ACK_WITHOUT_DISTRIBUTION`, `SENSITIVE_AUDIENCE_INCOMPATIBLE`, `LINK_TARGET_SCOPE_MISMATCH`…)
Evidencia: [ejecución] `crawl.ndjson`, admin escritorio, `rawEnums` de `/prevencion/documentacion/regularizacion`: 7 celdas `p.mt-1.font-mono` con el texto `ACK_WITHOUT_DISTRIBUTION`; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/prevencion__documentacion__regularizacion.jpg`.
```
integrity.ts:317  findings.push(finding(doc, "ACK_WITHOUT_DISTRIBUTION", "critico", current.id,
                    "El documento exige acuse, pero la versión vigente no tiene destinatarios nominados.", …
workbench.tsx:201 <p className="mt-1 font-mono text-2xs …">{finding.code}</p>
```
Impacto: la columna del documento mezcla el título con un identificador en inglés y mayúsculas que el prevencionista no puede interpretar; la frase en español ya está en la columna «Detalle», de modo que el código sólo agrega ruido. Es la única pantalla de Prevención que muestra el código de una regla de integridad.
Corrección: quitar el `<p>` del código de la celda (dejarlo en el `title` de la fila o en el detalle expandido para soporte) o mapearlo a una etiqueta corta en español en `integrity.ts` (`{ code, label }`).
Novedad: Nuevo

### PRC-03 — Estado de cuenta de combustible: la tabla de pagos no tiene envoltorio de scroll y la página entera se desplaza 29 px en el teléfono
Severidad: Medium
Regla: WCAG 1.4.10 Reflow (AA: sin scroll horizontal de la página a 320–390 px); TB6 (lista sin tarjeta móvil); `components/ui/table.tsx:100-111` documenta que el recorte lo aporta `TableRoot`/`TableRegion` (auditoría 2026-07-24, A-7: «676px de scroll horizontal en un viewport de 390px»)
Rutas: `/combustibles/pagos/estados/[id]`
Archivo: `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:87-110` (`<Card>` → `<CardContent>` → `<Table>` sin `TableRoot`, columnas Fecha / Monto / Método / Comprobante); `components/ui/table.tsx:88-117` (el `overflow-x-auto` vive en `TableRegion`, no en `Table`)
Evidencia: [ejecución] sonda a 390×844 como administrador en `/combustibles/pagos/estados/dev-fuel-stmt-00006`: `main.scrollWidth = 419` sobre `clientWidth = 390` con `overflow-x: visible`; el elemento más externo que pasa el borde es `table.w-full.caption-bottom` de 382 px (`right = 419`), hijo directo de `div.px-5.pb-5`. El rastreo lo guardó como `wellOverflowX = 29` en `crawl.ndjson`.
Impacto: al arrastrar con el dedo toda la pantalla del estado de cuenta se mueve de lado y la columna «Comprobante» queda cortada contra el borde, justo donde quien paga necesita leer el número de transferencia; no hay tarjeta móvil de pagos.
Corrección: envolver la tabla con `TableRoot framed={false}` (da recorte, región enfocable y radio) o reemplazarla por `DataTable` con `renderMobileCard` (fecha + monto + método/comprobante). Una prueba que falle cuando un `<Table>` no descienda de `TableRoot`/`DataTable` evita el resto (hay ≥ 30 usos con envoltorio local, ver PV2-07).
Novedad: Nuevo

### PRC-04 — `SectionCard`: la descripción no parte palabras y un nombre de archivo largo desborda la página 55 px (`/mantencion/registros/historicos/[id]`)
Severidad: Medium
Regla: WCAG 1.4.10 Reflow (AA); AGENTS.md §3 (UI-visible: sin defectos en el recorrido del usuario)
Rutas: `/mantencion/registros/historicos/[id]` (todo detalle del Historial anterior: cada registro importado trae `sourceFile`)
Archivo: `components/mantencion/jefatura/shared/section-card.tsx:25-27` (`<div className="min-w-0"><h2 …/>{description && <p className="mt-0.5 text-sub">{description}</p>}`, sin `break-words` ni `overflow-wrap`); `app/(app)/mantencion/registros/historicos/[id]/page.tsx:162` (`description={`Archivo «${row.sourceFile}»`}`)
Evidencia: [ejecución] sonda a 390×844 como administrador: `main.scrollWidth = 445` sobre `clientWidth = 390`; el `p.mt-0.5.text-sub` con «Archivo «CONSOLIDADO_CHOME_COMBUSTIBLE_MANTENCION_INSPECCION.xlsx»» mide `scrollWidth = 408` en `clientWidth = 316`: es una sola palabra de 63 caracteres con guiones bajos, sin puntos de corte. El rastreo lo midió como `wellOverflowX = 55`.
Impacto: en el teléfono la ficha de un trabajo histórico se desplaza 55 px hacia un lado: el título y los botones de la cabecera quedan parcialmente fuera de la pantalla y el usuario cree que la página está rota. Ocurre en todas las fichas del historial importado, no sólo en ésta.
Corrección: en `SectionCard` aplicar `break-words [overflow-wrap:anywhere]` a la descripción (capa compartida: cierra el caso para cualquier folio o nombre largo que alguien ponga ahí) y mostrar «Origen» como un dato con etiqueta, no como una bajada de tarjeta.
Novedad: Nuevo

### PRC-05 — Vista previa de documentos SST: el iframe es del mismo origen pero `X-Frame-Options: DENY` y `frame-ancestors 'none'` lo bloquean, y queda una caja vacía de 448 px
Severidad: Medium
Regla: AGENTS.md §3 (Definition of Done: «no unexplained console/network errors»); estado visible del sistema (la pantalla promete una previsualización que nunca se pinta)
Rutas: `/prevencion/documentacion/[id]`
Archivo: `app/(app)/prevencion/documentacion/[id]/document-detail-view.tsx:89-94` (`<iframe src={`/api/prevencion/documentacion/${doc.id}`} sandbox="" className="h-[28rem] w-full" />`); `next.config.ts:13` (`X-Frame-Options: DENY`); `lib/security/csp.ts:69` (`frame-ancestors 'none'`) aplicado a toda respuesta por `proxy.ts:10,67`; `lib/security/file-response.ts:34-36` (`UNTRUSTED_FILE_HEADERS` sólo trae `nosniff`); `app/api/prevencion/documentacion/[id]/route.ts:84-90`
Evidencia: [ejecución] administrador, escritorio y móvil, `/prevencion/documentacion/dev-sst-doc-00001`: consola `Framing 'http://127.0.0.1:3180/' violates the following Content Security Policy directive: "frame-ancestors 'none'". The request has been blocked.` y `requestfailed … net::ERR_BLOCKED_BY_RESPONSE` para `/api/prevencion/documentacion/dev-sst-doc-00001`; la respuesta (404 JSON, porque el clon no trae el archivo) lleva `X-Frame-Options: DENY` y `Content-Security-Policy: default-src 'self'; …`. La captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/prevencion__documentacion__id.jpg` muestra el marco de 703×448 px como una caja gris vacía, sin texto, y los botones «Ver / previsualizar» y «Descargar archivo» debajo. [sólo estático] la respuesta 200 de un archivo real comparte esas cabeceras (`X-Frame-Options` sale de `next.config.ts` y la CSP la fija el proxy en toda ruta `/api/*`); no se pudo comprobar con un PDF porque el clon no trae el almacenamiento de documentos: verificar con un archivo real.
Impacto: en el detalle del documento el prevencionista ve un recuadro vacío donde debería estar el PDF, sin mensaje ni explicación; la causa es la política de seguridad, no los datos, de modo que ninguna previsualización se pinta. Los botones de abrir y descargar sí sirven, pero el recuadro parece una carga fallida.
Corrección: para `/api/prevencion/documentacion/:id` (y sólo esa ruta) emitir `frame-ancestors 'self'` y `X-Frame-Options: SAMEORIGIN`, manteniendo `sandbox` y `nosniff` (parámetro en `createCspHeader` y un `headers()` con `source` más específico que el global); que el recuadro muestre «No se pudo cargar la vista previa» cuando la solicitud previa falle; y una prueba que pida la ruta y compare cabeceras (hoy `lib/__tests__/csp.test.ts:40` fija `frame-ancestors 'none'` sin distinguir rutas incrustables).
Novedad: Nuevo

### PRC-06 — Factura: el bloque de montos pone `<dt>/<dd>` dentro de un `<div>` (axe `dlitem`, serious, 8 nodos)
Severidad: Low
Regla: WCAG 1.3.1 Información y relaciones (A); checklist de accesibilidad de `app/(app)/AGENTS.md`
Rutas: `/facturacion/facturas/[id]`
Archivo: `app/(app)/facturacion/facturas/[id]/page.tsx:143` (`<div className="mt-4 grid … sm:grid-cols-4">` que contiene los `<Amount>`); `:508-520` (`Amount` devuelve `<div><dt/><dd/></div>`); el bloque de detalle de la línea 127 sí es un `<dl>`
Evidencia: [ejecución] axe en escritorio y móvil sobre `/facturacion/facturas/[id]`: `dlitem` (serious), 8 nodos, objetivos `.sm\:grid-cols-4 > div:nth-child(1) > dt` y `… > .tabular-nums`.
Impacto: el lector de pantalla no anuncia una lista de definiciones ni asocia cada etiqueta con su monto: justo las cifras de la factura son lo que el contador necesita oír completas.
Corrección: cambiar el `<div>` de la línea 143 por `<dl>` (los `<div>` hijos con `dt`/`dd` son válidos dentro de `dl`) y cubrir la ruta con una prueba axe que incluya `dlitem`.
Novedad: Nuevo

### PRC-07 — Los desplegables `<summary>` hechos a mano miden 16–32 px de alto: 25 rutas móviles con el cabezal de «Avanzado» o «Ver más» bajo 44 px, 17 de ellas bajo 24 px
Severidad: Medium
Regla: blanco táctil ≥ 44 px en móvil (criterio de la auditoría; PRI-10 y PRI-11 lo tratan para otros controles); WCAG 2.2 · 2.5.8 Tamaño del objetivo, mínimo (AA, 24 px) en las 17 rutas con alto < 24 px; AGENTS.md «Reuse Before Creating» (no existe un primitivo de desplegable en `components/ui/`)
Rutas: `/admin/productos/nuevo`, `/admin/productos/[id]`, `/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/anomalias`, `/combustibles/anomalias/reglas`, `/combustibles/ajustes/reglas`, `/combustibles/consumo/motor-en-vacio`, `/combustibles/control/ralenti`, `/combustibles/cuadratura/sellos`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/mantencion/pautas/[id]`, `/mantencion/registros/historicos/[id]`, `/prevencion/capa/[id]`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/configuracion`, `/prevencion/miper`, `/prevencion/pdtp/[programId]`, `/prevencion/pdtp/[programId]/editar`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/pdtp/actividades`, `/prevencion/ppa/[id]`, `/ti/integraciones`
Archivo: `app/(app)/admin/productos/product-form.tsx:731` (`<summary className="cursor-pointer text-sm font-medium …">Atributos avanzados`); `app/(app)/combustibles/revisar/page.tsx:323` (`<summary className="cursor-pointer text-sm font-medium …">Casos por semana y por regla</summary>`); `components/ui/onboarding-hint.tsx:54` (el único con relleno propio, `py-2`). `grep -rn "<summary" app components` da 103 usos en 81 archivos y sólo 28 declaran `min-h-11`, `min-h-12` o `h-11` en la línea del elemento; `components/ui/` no tiene un primitivo de desplegable.
Evidencia: [ejecución] 390×844, administrador y supervisor de faena: 48 nodos `summary` por debajo de 44 px en 25 rutas (se excluyó el control de atribución de MapLibre, que es de un tercero). Alto medido: 292×19 «Atributos avanzados» (`/admin/productos/nuevo`, `/admin/productos/[id]`); 324×19 «Casos por semana y por regla» (`/combustibles/anomalias`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/capa/[id]`); 358×16 «Ejecución por faena (6)» (`/prevencion/pdtp/actividades`); 324×16 «Agregar vínculo» (`/facturacion/facturas/[id]`); 356×32 y 356×43 «Revisión y aprobación» y «Por equipo y mes» (`/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/consumo/motor-en-vacio`). Sondeo de 25 rutas, no muestreo: es el recuento del rastreo.
Impacto: en el teléfono el encabezado de un desplegable es una franja de texto de 16–19 px de alto: el pulgar la falla, y en PDTP, Incidentes y PPA son pantallas que se usan en terreno. Cada pantalla además dibuja su propio triángulo, o ninguno, así que no se reconoce como botón.
Corrección: crear `Disclosure` en `components/ui/` (envuelve `<details>`/`<summary>`, `min-h-11` en móvil, marcador/chevron propio como el de `onboarding-hint.tsx:54`, anillo de foco) y migrar los 103 usos; una regla `no-restricted-syntax` de ESLint contra `<summary` fuera de ese componente evita que vuelva a pasar.
Novedad: Nuevo

### PRC-02 — Ajustes de Combustibles: en el teléfono la pestaña activa queda fuera de la pantalla en 7 de las 10 franjas medidas (la franja abre siempre en 0 y cada pestaña mide ~200 px)
Severidad: Low
Regla: visibilidad del estado del sistema (Nielsen 1) y «¿dónde estoy?» (Krug); `components/ui/tabs.tsx:21-26` ya resuelve este caso con `scrollIntoView` y `AjustesNav` no lo usa
Rutas: `/combustibles/ajustes/familias`, `/combustibles/ajustes/integraciones`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/umbrales`, `/combustibles/anomalias/reglas`
Archivo: `app/(app)/combustibles/ajustes/settings-nav.tsx:23-24` (`<nav className="-mx-4 overflow-x-auto …"><ul className="flex min-w-max gap-1 …">`), `:26-31` (calcula `active` y pone `aria-current`, pero nada desplaza la franja), `:40` y `:45` (la etiqueta y la pista de cada pestaña van en `whitespace-nowrap`, así que cada una mide unos 200 px)
Evidencia: [ejecución] 390×844, administrador, cada URL abierta directamente: la franja tiene 8 pestañas, `scrollWidth` 1492–1496 sobre `clientWidth` 390 y `scrollLeft = 0`. Borde izquierdo de la pestaña activa: «Puntos de carga y QR» 1004 px, «Integraciones» 1175 px, «Reglas de detección» 867 px, «Umbrales de revisión» 664 px, «Familias de equipos» 446 px y «Medios de suministro» 247–442 px (cortada); sólo «Mandantes y tolerancias» (16–243 px) se ve. Medido en dos pasadas independientes (la segunda, sobre 64 rutas de módulos con franja): 7 de 10 franjas «Secciones de ajustes» con la activa oculta; las 10 franjas de «Vistas de cuadratura» (`SectionNav`) tienen la activa a la vista. La franja no cambia de posición al navegar dentro de Ajustes, así que el defecto aparece al entrar por una URL directa, al recargar o al volver desde otra sección.
Impacto: la persona que llega a «Integraciones» o «Puntos de carga» desde un enlace ve una franja de pestañas donde ninguna aparece marcada y no sabe que hay otras siete ni cuál es la suya; el título de la página la orienta en parte, por eso la severidad es baja.
Corrección: en `settings-nav.tsx` revelar el enlace activo con el mismo patrón de `components/ui/tabs.tsx:21-26` (efecto con `ref` y `scrollIntoView({ block: "nearest", inline: "center" })`, con la guarda para jsdom), extraído a un hook compartido para que `SectionNav` lo reutilice si algún día se desborda; y ocultar la pista en móvil (`hidden md:block`) para que la franja baje de ~1490 a ~700 px.
Novedad: Nuevo
