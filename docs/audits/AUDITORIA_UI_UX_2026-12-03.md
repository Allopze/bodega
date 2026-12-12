# Auditoría UI/UX de la plataforma Chome — 2026-12-03

- **Commit y rama:** `51aa0747c` en `fix/ci-verde` (HEAD al empezar; el árbol tenía sólo los tres `AGENTS.md` modificados por `next dev`). Durante la auditoría `HEAD` avanzó a `02e5e3cd0`; entre ambos cambian los tres `AGENTS.md`, el workflow de CI y ocho archivos de prueba, y ninguno de los demás se cita aquí. Las citas de líneas a los `AGENTS.md` son del árbol de trabajo que se auditó (con esas modificaciones sin confirmar); hoy `app/(app)/AGENTS.md` tiene 253 líneas en `HEAD`, las mismas que entonces. Auditoría **de sólo lectura**: ningún archivo rastreado, migración ni dato existente se modificó.
- **Fechas:** ejecutada entre el 2026-12-03 y el 2026-12-04 (hora de Chile).
- **Entorno de ejecución:** `next dev` (Next 16.4.6, Turbopack) de un worktree desechable del mismo HEAD en `http://127.0.0.1:3180`, contra una copia desechable (`bodega_uiux_audit`) de `bodega_dev` (clon de producción del 2026-11-02 + datos `mock-*`) a la que se agregaron seis usuarios `uiux-*@qa.invalid` sin tocar la base original. Integraciones externas sin credenciales. Roles: `administrador` (global), `supervisor_faena` (Santa Fe), `mecanico` (Cholguán), `solicitante_faena` (Biodiversa), `jefe_mantencion` (global) y `prevencionista_faena` (Santa Fe).
- **Método:** (1) lectura completa del contrato (AGENTS.md raíz, `app/AGENTS.md`, `app/(app)/AGENTS.md`, `components/AGENTS.md`, `qa/AGENTS.md`, `DESIGN.md`) y de las auditorías previas de la raíz; (2) mapa de rutas desde el sistema de archivos (317 `page.tsx`; 164 `route.ts` revisados sólo para autorización); (3) doce agentes de lectura estática, cada uno dueño de un área de rutas o de una capa transversal (primitivos, gráficos/tableros, escaneos de reglas en todo el repo, autorización visible), con evidencia en código y en navegador; (4) un rastreador Playwright propio que recorrió cada ruta en escritorio (1440 px) y móvil (390 px) con los roles anteriores, midiendo consola, requests fallidos, desbordes, blancos < 44 px, nombres accesibles, axe (WCAG 2.2 AA), tablas (TB2/TB4), enums crudos, texto < 11 px y capturas; (5) verificación del agente principal, leyendo el código citado, de los hallazgos High y de los que cambió de severidad.
- **Datos y scripts:** `qa/reports/uiux-2026-12-03/data/` guarda la evidencia que cita este informe: `crawl.ndjson` (un registro por rol × viewport × ruta), `aggregate.json`, `strips.json`, los scripts del rastreo y de las sondas, los hallazgos de cada agente (`agentes/`) y las capturas (`../shots/` y los `.png`). Son datos de una copia de producción (se redactó un correo real); la carpeta la ignora `.gitignore` (`/qa/**`). No incluye `login-roles.mjs`, `run-dev.sh` ni las sesiones guardadas, por contener credenciales.
- **«Punto N del encargo»:** remite a los diez criterios que el encargo pedía evaluar en cada pantalla: 1 prueba de 5 segundos, 2 densidad (A1–A6), 3 contenido de tablas (TB1–TB7), 4 checklist de UI, 5 reglas de `app/AGENTS.md`, 6 primitivos compartidos, 7 tokens y tipografía, 8 interfaces de faena (pocos pasos, mala conectividad, lenguaje claro), 9 accesibilidad, 10 autorización visible en la interfaz.
- **Escala de severidad** (la usan todos los hallazgos): **Critical** — pérdida o corrupción de datos, falla de autorización explotable por un rol sin permiso, o cifra de negocio presentada como cierta siendo falsa con efecto financiero o legal. **High** — bloquea o desorienta una tarea principal; pierde trabajo del usuario en una interfaz de faena; falla de accesibilidad o contraste en el control principal de una pantalla sin alternativa; autorización con techo ausente; estado o cifra de negocio visiblemente falsa. **Medium** — incumple una regla del contrato con efecto visible para el usuario. **Low** — inconsistencia o incumplimiento menor. **Informational** — observación sin acción inmediata.
- **Resultado:** 260 hallazgos consolidados a partir de 352 hallazgos de los agentes (los que comparten causa raíz en un primitivo compartido se agruparon, con todas las rutas afectadas): Critical 0 · High 14 · Medium 122 · Low 120 · Informational 4. 220 son «Nuevo»; el resto, total o parcialmente «Ya reportado» en una auditoría previa y todavía vigente (se verificó en el código actual; lo ya corregido no se reporta).
- **Excepciones declaradas que no se cuentan como hallazgo:** tableros (`/dashboard`, `/flota/indicadores`, `/mantencion/panel`, `/combustibles`: superficie `DashboardPanel`, cifras en sans, tope de tiles propio), Panel de combustible (5 pasos), paletas propias del Panel de mantención y de la PWA del mecánico (incluidos `<input type="date">` nativos y objetivos de 52–56 px) y el hero de `/login`. Dentro de ellas sí se auditó lo que no relajan (tokens, accesibilidad de gráficos, A5, accionabilidad de tiles).

## Limitaciones de la verificación (leer antes de usar las cifras)

- **Servidor de desarrollo saturado.** Con once agentes y el rastreador en paralelo, el servidor de auditoría llegó a carga 52, se reinició solo por memoria (aviso de Next «approaching the used memory threshold») y varias cargas agotaron 100–170 s. Eso invalidó la primera pasada del rastreo; se detuvo, se reanudó con reintentos y reanudación (`crawl.ndjson` conserva los intentos fallidos; la cobertura de abajo usa el último registro válido por ruta, rol y viewport). Los tiempos de carga del modo desarrollo **no son** tiempos de producción y no se reportan como hallazgos.
- **Cierre del rastreo.** El rastreador se colgó una vez (un `page.evaluate` sin respuesta lo dejó parado 7 h con el proceso vivo); se añadió un límite duro de 150 s por visita y un supervisor que lo reinicia si `crawl.ndjson` no crece en 4 minutos, y se corrigió el criterio de «ruta hecha» (descartaba las redirecciones a `/forbidden` con `status: null`). Resultado: 269 de 269 rutas resolubles en administrador y supervisor de faena (escritorio y móvil) y en los otros cuatro roles (escritorio). 21 combinaciones redirigían desde el cliente mientras se leían (`Execution context was destroyed`); se midieron aparte sólo con URL final, título y `h1`, sin análisis de página.
- **Alcance, dicho con precisión.** Se procesó el 100 % de las rutas *descubiertas* y resolubles; eso no prueba que se alcanzaran todos los estados (diálogos condicionales, flujos con datos que el clon no tiene, rutas programáticas). Lo que no se abrió figura «sólo estático» en la tabla 1.
- **Señales de consola descartadas.** En el rastreo rápido aparecieron un desajuste de hidratación en `/registro` y `/` (anónimo) y el error «The server could not finish this Suspense boundary» en seis combinaciones rol/ruta (`/dashboard`, `/combustibles/revisar`, `/prevencion/pdtp`…). Se reabrieron con los mismos roles esperando 5–6 s y **no se reprodujeron**: no se reportan. Tampoco se reportan los artefactos del clon: 404 de fotos y archivos (el clon no trae el almacenamiento), el aviso «storage/cloudreve no se pudo descifrar» (las llaves del clon son otras) y los `ERR_CONNECTION_*` de `/admin/backups` y `/forbidden` (reinicio del servidor de auditoría).
- **Mediciones agregadas (administrador, escritorio, clon + `mock-*`).** 292 tablas medidas en 269 rutas: **82** tienen ≥ 5 filas y una columna con el mismo valor en ≥ 80 % de ellas (TB2, en 79 rutas) y **26** llevan más de 2 acciones por fila (TB4, en 25 rutas). Es detección automática sobre el clon: cada tabla marcada exige mirar su columna antes de corregirla (ver UIUX-19). En móvil, de 20 franjas de pestañas con scroll horizontal y enlace activo, **7** dejan la pestaña activa fuera de la pantalla (scroll en 0).
- **Matriz de roles.** Escritorio y móvil con `administrador` y `supervisor_faena` en todas las rutas resolubles; los otros cuatro roles sólo en escritorio y de forma ligera (URL final, `h1`, texto), para contrastar rutas, menú y servidor. Una página protegida responde **200** con `<meta refresh>` a `/forbidden` (UIUX-257): la matriz se lee con `finalUrl`, nunca con `status`.
- **Sin escrituras.** No se envió ningún formulario de alta, baja o aprobación (una excepción: un guardado de configuración con la razón social en blanco, rechazado por validación antes de escribir). Los diálogos se abrieron sin confirmar. Lo que exige escribir (tecla «R» de revisión, borrado de fotos, descartes) quedó **sólo estático** y así consta en cada hallazgo.
- **Datos.** Las reglas que dependen de datos (TB2, listas truncadas) se midieron en el clon de producción + `mock-*`; los casos sin datos (0 notas de pedido, 0 cierres PDTP, sin tokens firmados de las páginas públicas `/tae/*`, `/acuse/*`, `/ppa/result/*`) quedaron «verificar con datos» o sólo estáticos. El rol `supervisor_faena` de la base clonada no recibe `/bodega`, `/combustibles` ni `/mantencion`; esas vistas de faena se auditaron con `administrador` en móvil.
- **Modo desarrollo.** La consola del servidor de desarrollo emite avisos que producción no (claves de lista, desajustes de hidratación). Se reportan sólo los que señalan un defecto de código.
- **Capturas.** En `qa/reports/uiux-2026-12-03/`: las del rastreo (`shots/<rol>-<escritorio|móvil>/<ruta>.jpg`) y las que cada hallazgo cita por nombre (unos 65 MB). **No están versionadas:** `.gitignore:146` (`/qa/**`) las ignora, así que `git status` no las muestra y hay que conservar o copiar la carpeta si se quieren guardar; este informe sí queda como archivo nuevo en la raíz.

## 1. Cobertura

Leyenda: **E** = escritorio 1440 px, **M** = móvil 390 px. «Ejecución» = la ruta se abrió en navegador en escritorio y móvil (último registro válido). «Ejecución parcial» = sólo en un viewport, o con diálogos/estados que no se pudieron abrir. «Sólo estático» = leída por código (motivo en la columna Nota). **Hallazgos** cuenta los hallazgos consolidados que citan la ruta (los transversales de primitivos cuentan en cada ruta que listan; el detalle por ruta está en cada hallazgo).

Los 164 `route.ts` (descargas, exportaciones, APIs, webhooks) no son pantallas: se revisaron sólo por autorización (hallazgos AUT) y no figuran en la tabla.

**Resumen:** 318 rutas — ejecución completa 277 · ejecución parcial 12 · sólo estático 28 · no auditada 1.

| Ruta | Roles probados (viewport) | Verificación | N.º | Hallazgos | Nota |
|---|---|---|---:|---|---|
| `/admin/almacenamiento` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-20, UIUX-31, UIUX-33 +1 | Crawl de admin/escritorio + lectura de código; no abrí el formulario ni probé el cambio de backend (escribe). |
| `/admin/auditoria` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-33, UIUX-45, UIUX-68 | Captura y lectura del DOM; consultas select a audit_log. |
| `/admin/backups` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-03, UIUX-15, UIUX-152, UIUX-16, UIUX-18, UIUX-182, UIUX-20, UIUX-257 +3 | No ejecuté «Respaldar ahora» ni «Guardar» (escriben). |
| `/admin/cargos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-15, UIUX-152, UIUX-17, UIUX-172, UIUX-18, UIUX-19, UIUX-20, UIUX-257 +1 | Crawl + código; no abrí hojas de fusión/alias. |
| `/admin/centros-costo` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-17, UIUX-18, UIUX-20, UIUX-45 | Crawl + código. |
| `/admin/configuracion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-02, UIUX-15, UIUX-152, UIUX-16, UIUX-18, UIUX-180, UIUX-20, UIUX-26 +1 | Envío con razón social en blanco: el servidor rechazó antes de escribir (validación zod); sin cambios en la base. |
| `/admin/contenedores/[id]` | — | sólo estático | 9 | UIUX-15, UIUX-152, UIUX-169, UIUX-18, UIUX-183, UIUX-20, UIUX-31, UIUX-33 +1 | Sin contenedores en la base (`prevention_containers` = 0) y No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (c |
| `/admin/contenedores` | admin (E+M), faena (E+M), solicitante (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-16, UIUX-18, UIUX-20, UIUX-45 | Lista vacía en la base mock; los dos buscadores se midieron en el DOM. |
| `/admin/correo-smtp` | admin (E+M), faena (E+M) | ejecución | 8 | UIUX-15, UIUX-152, UIUX-16, UIUX-179, UIUX-18, UIUX-20, UIUX-33, UIUX-45 | Crawl + código; no envié correo de prueba. |
| `/admin/desviaciones` | admin (E+M), faena (E+M) | ejecución | 8 | UIUX-02, UIUX-15, UIUX-152, UIUX-153, UIUX-18, UIUX-20, UIUX-44, UIUX-45 | Crawl + código. |
| `/admin/dte` | admin (E+M), faena (E+M) | ejecución | 8 | UIUX-15, UIUX-152, UIUX-16, UIUX-166, UIUX-18, UIUX-20, UIUX-33, UIUX-45 | Crawl + código; no ejecuté sincronizaciones. |
| `/admin/epps` | admin (E+M), faena (E+M), solicitante (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-45 | redirige a /admin/productos/familias |
| `/admin/equipos/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-45 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/admin/equipos` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-03, UIUX-15, UIUX-152, UIUX-17, UIUX-18, UIUX-19, UIUX-20, UIUX-45 | Crawl + código. |
| `/admin/escenarios-emergencia` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 7 | UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-31, UIUX-45 | Crawl + código. |
| `/admin/faenas/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-183, UIUX-20, UIUX-45 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/admin/faenas` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 7 | UIUX-03, UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-45 | Crawl + código; el cierre de faena pide motivo (correcto). |
| `/admin/flota-catalogos/estanques-combustible` | admin (E+M), faena (E+M), solicitante (E), jefemant (E) | ejecución | 11 | UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-183, UIUX-20, UIUX-25 +3 | Crawl + código. |
| `/admin/flota-catalogos` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 8 | UIUX-02, UIUX-15, UIUX-152, UIUX-16, UIUX-18, UIUX-183, UIUX-20, UIUX-45 | Crawl + código. |
| `/admin/flota-catalogos/productos-combustible` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 12 | UIUX-146, UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-183, UIUX-19 +4 | Crawl + código. |
| `/admin/flota-catalogos/propietarios` | admin (E+M), faena (E+M), solicitante (E), jefemant (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-183, UIUX-20, UIUX-45 | Crawl + código; desactivar sí pide confirmación. |
| `/admin/flota-catalogos/proveedores-combustible` | admin (E+M), faena (E+M), solicitante (E), jefemant (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-183, UIUX-20, UIUX-45 | Página compartida con /combustibles/proveedores-combustible; sin hallazgos propios. |
| `/admin/flota-catalogos/tipos-equipo` | admin (E+M), faena (E+M), solicitante (E), jefemant (E) | ejecución | 11 | UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-173, UIUX-18, UIUX-183, UIUX-19 +3 | Captura móvil: tabla cortada, «Nuevo tipo» suelto en el cuerpo. |
| `/admin/flota-catalogos/vehiculos` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-15, UIUX-152, UIUX-18, UIUX-183, UIUX-19, UIUX-20, UIUX-23, UIUX-45 | Página compartida con /combustibles/vehiculos; motivo obligatorio al activar/desactivar (correcto). |
| `/admin/folios` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 13 | UIUX-02, UIUX-03, UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-25 +5 | Abrí el diálogo sin enviar; se midió role/Esc/foco. |
| `/admin/inventario-faena/[id]` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-15, UIUX-152, UIUX-169, UIUX-18, UIUX-182, UIUX-20, UIUX-31, UIUX-45 +1 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/admin/inventario-faena` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 10 | UIUX-15, UIUX-152, UIUX-16, UIUX-169, UIUX-170, UIUX-18, UIUX-19, UIUX-20 +2 | Pulsé el tile (filtra la vista, no escribe). |
| `/admin/modulos` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-16, UIUX-18, UIUX-20, UIUX-45 | Crawl + código; la confirmación de apagado cumple la regla (nombra las pantallas afectadas). |
| `/admin/notificaciones` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-15, UIUX-152, UIUX-17, UIUX-172, UIUX-18, UIUX-20, UIUX-33 +1 | No pulsé «Purgar». |
| `/admin` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-26, UIUX-45 | Captura de crawl: cuatro señales + índice; sin hallazgos propios. |
| `/admin/parametros-operativos` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-02, UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-20, UIUX-26 +2 | Crawl + código; selects «sin etiqueta» del crawl son el `<select>` oculto de Radix (falso positivo). |
| `/admin/pdtp-catalogos` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-02, UIUX-15, UIUX-152, UIUX-17, UIUX-172, UIUX-18, UIUX-20, UIUX-45 | Crawl + código; autorización de las acciones verificada. |
| `/admin/plantillas` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 12 | UIUX-02, UIUX-03, UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-20 +4 | Estado vacío real en la base mock; el editor se leyó en código (no hay plantillas que abrir). |
| `/admin/productos/familias` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-02, UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-36, UIUX-45 | Crawl + código. |
| `/admin/productos/[id]` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-45, UIUX-65 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/admin/productos/importar/[batchId]` | — | sólo estático | 7 | UIUX-15, UIUX-152, UIUX-17, UIUX-172, UIUX-18, UIUX-20, UIUX-45 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/admin/productos/nuevo` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-45, UIUX-65 | El crawl marca un botón sin nombre accesible (`button.inline-flex.items-center`) que no logré ubicar en el código (la hoja se abre desde `product-route-sheet`); |
| `/admin/productos` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 12 | UIUX-02, UIUX-03, UIUX-137, UIUX-15, UIUX-152, UIUX-17, UIUX-18, UIUX-19 +4 | Crawl (6 avisos de consola de DataTable) + código. |
| `/admin/proveedores` | admin (E+M), faena (E+M), prev (E) | ejecución | 8 | UIUX-03, UIUX-15, UIUX-152, UIUX-17, UIUX-18, UIUX-19, UIUX-20, UIUX-45 | Crawl + código. |
| `/admin/roles` | admin (E+M), faena (E+M), prev (E) | ejecución | 9 | UIUX-02, UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-26, UIUX-45, UIUX-66 +1 | Abrí «Editar rol» sin enviar. |
| `/admin/seguridad` | admin (E+M), faena (E+M), mecanico (E), prev (E) | ejecución | 8 | UIUX-15, UIUX-152, UIUX-17, UIUX-172, UIUX-18, UIUX-184, UIUX-20, UIUX-45 | No pulsé «Liberar». |
| `/admin/suplencias` | admin (E+M), faena (E+M), prev (E) | ejecución | 12 | UIUX-03, UIUX-06, UIUX-15, UIUX-152, UIUX-16, UIUX-17, UIUX-18, UIUX-183 +4 | Lista vacía; abrí el diálogo sin enviar. |
| `/admin/talana` | admin (E+M), faena (E+M), mecanico (E), prev (E) | ejecución | 5 | UIUX-15, UIUX-152, UIUX-18, UIUX-20, UIUX-45 | Revisada en código: estados de modo/token, confirmaciones y autorización correctos; sin hallazgos. |
| `/admin/taxonomia-sst` | admin (E+M), faena (E+M), mecanico (E), prev (E) | ejecución | 11 | UIUX-02, UIUX-15, UIUX-152, UIUX-153, UIUX-17, UIUX-172, UIUX-18, UIUX-19 +3 | Buscador propio justificado (dos tablas), la barra se oculta; el resto como las demás. |
| `/admin/tipos-activo` | admin (E+M), faena (E+M), mecanico (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-152, UIUX-18, UIUX-19, UIUX-20, UIUX-45 | Desactivar sí pide confirmación. |
| `/admin/trabajadores` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 10 | UIUX-03, UIUX-15, UIUX-152, UIUX-17, UIUX-18, UIUX-19, UIUX-20, UIUX-22 +2 | Crawl + código. |
| `/admin/usuarios` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 21 | UIUX-02, UIUX-04, UIUX-05, UIUX-137, UIUX-144, UIUX-15, UIUX-151, UIUX-152 +13 | No envié formularios. |
| `/analitica` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-08, UIUX-158, UIUX-16, UIUX-162, UIUX-164, UIUX-189, UIUX-20, UIUX-51 |  |
| `/aprobaciones` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-137, UIUX-22, UIUX-24, UIUX-48, UIUX-49, UIUX-65, UIUX-79 | Móvil: sonda con timeout (servidor saturado); sin matriz de roles |
| `/bodega/documentos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-196, UIUX-28, UIUX-45, UIUX-48, UIUX-84, UIUX-86 | Sin abrir el detalle de un conteo; la vista móvil se lee del código y de la captura de /bodega. |
| `/bodega/guias/[id]/editar` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-01, UIUX-02, UIUX-23, UIUX-31, UIUX-45, UIUX-54 | Formulario de borrador no abierto en el navegador (la guía de prueba GDI-000062 es un borrador, pero no se ejercitó el envío por ser de escritura). |
| `/bodega/guias/[id]` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-19, UIUX-20, UIUX-23, UIUX-31, UIUX-45, UIUX-54 | Diálogos de despachar/recibir/anular leídos del código, no abiertos. |
| `/bodega/guias/nueva` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-45, UIUX-54 | redirige a /recepcion |
| `/bodega/guias` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-15, UIUX-158, UIUX-201, UIUX-205, UIUX-28, UIUX-31, UIUX-45, UIUX-48 +2 | El rol faena no tiene permisos warehouse:* en la BD de auditoría (ver OPE-INFO-1): móvil con admin. |
| `/bodega` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 22 | UIUX-01, UIUX-02, UIUX-15, UIUX-160, UIUX-162, UIUX-167, UIUX-17, UIUX-171 +14 | La hoja «Registrar movimiento» (Ajuste, Baja, Conteo) se auditó leyendo el código; no se enviaron formularios. |
| `/bodega/trazabilidad/documento` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-45 | redirige a /seguimiento |
| `/bodega/trazabilidad/[itemId]` | — | sólo estático | 1 | UIUX-45 | Redirige a /seguimiento/[itemId] (otra área); sólo código.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/bodega/trazabilidad` | admin (E+M), faena (E+M), solicitante (E), jefemant (E) | ejecución | 1 | UIUX-45 | redirige a /seguimiento |
| `/bodega/trazabilidad/trabajador/[workerId]` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-20, UIUX-207, UIUX-45 | Vista móvil sólo leída del código (tarjetas por entrega). |
| `/combustibles/ajustes/familias` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-17, UIUX-177, UIUX-20, UIUX-49, UIUX-94 | Sólo escritorio (crawl); móvil sólo por código |
| `/combustibles/ajustes/integraciones` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-177, UIUX-20, UIUX-210, UIUX-49, UIUX-96 | Diálogos «Configurar» leídos por código |
| `/combustibles/ajustes/mandantes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-17, UIUX-19, UIUX-20, UIUX-49, UIUX-94 | Diálogo de alta/edición leído por código (no se abrió) |
| `/combustibles/ajustes/medios` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-15, UIUX-17, UIUX-177, UIUX-19, UIUX-20, UIUX-49, UIUX-94 | Diálogo leído por código |
| `/combustibles/ajustes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/ajustes/mandantes |
| `/combustibles/ajustes/puntos-de-carga` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-16, UIUX-17, UIUX-177, UIUX-19, UIUX-20, UIUX-211, UIUX-49, UIUX-94 | Móvil 390 px medido (CMB1-ajustes-puntos-mobile.png); diálogos y QR por código |
| `/combustibles/ajustes/reglas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-16, UIUX-17, UIUX-177, UIUX-19, UIUX-20, UIUX-49, UIUX-65, UIUX-89 +2 | Foco y tamaño del interruptor medidos; el fallo de red del interruptor sólo estático (servidor de pruebas inestable) |
| `/combustibles/ajustes/umbrales` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-17, UIUX-177, UIUX-20, UIUX-49 | Recálculo por lotes leído por código; no se ejecutó (escribe) |
| `/combustibles/analisis` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/consumo/rendimiento/camiones |
| `/combustibles/anomalias` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-20, UIUX-49, UIUX-65 | redirige a /combustibles/revisar |
| `/combustibles/anomalias/reglas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-177, UIUX-19, UIUX-20, UIUX-49, UIUX-65, UIUX-89 | redirige a /combustibles/ajustes/reglas |
| `/combustibles/bitacora/historial/[entityType]/[entityId]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cargas/<origen>/<id>/historial; sólo estático (legacy-redirects.ts); ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/bitacora` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cargas |
| `/combustibles/cargas/[origen]/[id]/historial` | — | ejecución parcial | 3 | UIUX-20, UIUX-23, UIUX-49 | abierta en desktop (h1, sin consola); desglose campo a campo sólo estático; ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/cargas/[origen]/[id]` | — | ejecución parcial | 8 | UIUX-02, UIUX-20, UIUX-217, UIUX-23, UIUX-25, UIUX-34, UIUX-49, UIUX-98 | abiertas ficha de terreno, factura y planilla en desktop; no se pulsó Validar/Anular/Registrar/Eliminar ni «Corregir lectura»; ruta dinámica sin registro resolu |
| `/combustibles/cargas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 13 | UIUX-101, UIUX-103, UIUX-15, UIUX-19, UIUX-20, UIUX-214, UIUX-215, UIUX-22 +5 | dic-2026 (vacío) y oct-2026 (340 cargas); faena sin permiso (/forbidden) |
| `/combustibles/cargas/registrar` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-171, UIUX-20, UIUX-49 | paso 1 «Dónde» en desktop y móvil (7 pasos); no se completó el asistente porque enviaría una carga real; faena sin permiso (/forbidden) |
| `/combustibles/cargas/tarjetas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-19, UIUX-20, UIUX-49, UIUX-97 | dic-2026 y oct-2026 (50 filas) |
| `/combustibles/ciclo` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cuadratura/estanques |
| `/combustibles/configuracion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-140, UIUX-19, UIUX-20, UIUX-49 | redirige a /combustibles/fuentes |
| `/combustibles/consumo/litros` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-160, UIUX-20, UIUX-216, UIUX-37, UIUX-49 | oct-2026 (dic-2026 agotó el tiempo por carga del servidor); secciones plegadas (tarjetas, planilla, faena × medio) sólo estáticas |
| `/combustibles/consumo/motor-en-vacio` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-101, UIUX-20, UIUX-216, UIUX-23, UIUX-27, UIUX-49, UIUX-65 | dic-2026 y oct-2026 (5 filas); sin captura |
| `/combustibles/consumo` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-171, UIUX-20, UIUX-49, UIUX-55 | redirige a /combustibles/consumo/rendimiento/camiones |
| `/combustibles/consumo/rendimiento/[familia]` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-20, UIUX-216, UIUX-49 | sólo la familia `camiones` (dic y oct-2026); tablas de estadísticas con datos sólo estáticas |
| `/combustibles/control/configuracion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-15, UIUX-17, UIUX-19, UIUX-20, UIUX-49 | redirige a /combustibles/ajustes/mandantes |
| `/combustibles/control/importar` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-19, UIUX-20, UIUX-25, UIUX-49, UIUX-92 | redirige a /combustibles/fuentes |
| `/combustibles/control` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/consumo/litros |
| `/combustibles/control/ralenti` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-20, UIUX-49, UIUX-65 | redirige a /combustibles/consumo/motor-en-vacio |
| `/combustibles/control/registrar` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cargas/registrar |
| `/combustibles/control/rendimiento/[familia]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | Ruta dinámica no recorrida (el rastreo no la resolvió); puente verificado por código (`legacyFuelRedirect`); ruta dinámica sin registro resoluble en la base de  |
| `/combustibles/control/revision` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/revisar |
| `/combustibles/control/sellos` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cuadratura/mandante |
| `/combustibles/cuadratura/estanques` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-02, UIUX-103, UIUX-104, UIUX-160, UIUX-20, UIUX-218, UIUX-23, UIUX-49 | dic-2026 (sin movimientos) y oct-2026 móvil; el diálogo «Registrar movimiento» sólo se leyó en código |
| `/combustibles/cuadratura/mandante` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-103, UIUX-20, UIUX-49 | dic-2026 y oct-2026 (3 mandantes); sin hallazgos propios |
| `/combustibles/cuadratura` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-103, UIUX-20, UIUX-49 | redirige a /combustibles/cuadratura/mandante |
| `/combustibles/cuadratura/proveedor` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-103, UIUX-20, UIUX-49 | dic-2026 (estado vacío con CTA); tabla con datos sólo estática |
| `/combustibles/cuadratura/sellos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-100, UIUX-101, UIUX-103, UIUX-160, UIUX-19, UIUX-20, UIUX-222, UIUX-23 +3 | vistas Por supervisor, Historial y Detalle por equipo (desktop y móvil) |
| `/combustibles/cuadratura/tarjeta-y-terreno` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-103, UIUX-20, UIUX-222, UIUX-23, UIUX-49 | dic-2026 sin datos; la tabla con datos agotó el tiempo y sólo se revisó en código |
| `/combustibles/cuenta-corriente/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/pagos/estados/<id>; sólo estático (legacy-redirects.ts); ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/cuenta-corriente` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/pagos/estados |
| `/combustibles/facturas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/pagos |
| `/combustibles/fuentes/agregar/planilla` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 5 | UIUX-20, UIUX-209, UIUX-25, UIUX-49, UIUX-92 | Asistente leído por código; no se subió archivo |
| `/combustibles/fuentes/agregar/sellos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 4 | UIUX-20, UIUX-213, UIUX-49, UIUX-92 | Asistente leído por código; no se subió archivo |
| `/combustibles/fuentes/agregar/tarjeta` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 5 | UIUX-20, UIUX-209, UIUX-25, UIUX-49, UIUX-92 | Foco de la zona de carga medido; axe sin violaciones |
| `/combustibles/fuentes/archivos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-16, UIUX-17, UIUX-19, UIUX-20, UIUX-49 | Móvil: captura no obtenida (servidor de pruebas caído); tarjetas móviles leídas por código |
| `/combustibles/fuentes/archivos/[tipo]/[id]` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-17, UIUX-20, UIUX-23, UIUX-49, UIUX-90 | Ficha dinámica: la carga a 300 s agotó el tiempo con el servidor saturado y luego se cayó; auditada por código (ids mock disponibles) |
| `/combustibles/fuentes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 13 | UIUX-140, UIUX-15, UIUX-16, UIUX-162, UIUX-17, UIUX-19, UIUX-20, UIUX-25 +5 | Diálogos de importación (facturas/telemetría/surtidor) leídos por código; axe de diálogos no se pudo correr |
| `/combustibles/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cargas/factura/<id>; sólo estático (legacy-redirects.ts); ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/importar/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/fuentes/archivos/tarjeta/<id>; sólo estático (legacy-redirects.ts); ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/importar/operaciones/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/fuentes/archivos/planilla/<id>; sólo estático (legacy-redirects.ts); ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/importar` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 6 | UIUX-139, UIUX-140, UIUX-19, UIUX-20, UIUX-25, UIUX-49 | redirige a /combustibles/fuentes |
| `/combustibles/indicadores` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles |
| `/combustibles/nueva` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/pagos/nueva |
| `/combustibles` | admin (E+M), faena (E+M), mecanico (E), solicitante (E) | ejecución | 14 | UIUX-154, UIUX-159, UIUX-161, UIUX-163, UIUX-167, UIUX-169, UIUX-20, UIUX-221 +6 | Dic-2026 y oct-2026 (con datos) en desktop; móvil sondeado sin hallazgos propios; faena no tiene permiso (/forbidden); jefemant ve la variante de consulta |
| `/combustibles/pagos/estados/[id]` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-02, UIUX-11, UIUX-20, UIUX-23, UIUX-49, UIUX-62 | abierta con `dev-fuel-stmt-00004`; el diálogo «Registrar pago» sólo se leyó en código (registraría un pago) |
| `/combustibles/pagos/estados` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-02, UIUX-103, UIUX-16, UIUX-20, UIUX-214, UIUX-27, UIUX-49 | dic-2026 (3 estados) y oct-2026 móvil; no se creó ningún estado de cuenta; jefemant y faena: /forbidden |
| `/combustibles/pagos/nueva` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), prev (E) | ejecución | 4 | UIUX-02, UIUX-20, UIUX-23, UIUX-49 | abierta en desktop; no se envió el formulario (crearía una factura) |
| `/combustibles/pagos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E) | ejecución | 14 | UIUX-101, UIUX-103, UIUX-160, UIUX-19, UIUX-20, UIUX-214, UIUX-216, UIUX-222 +6 | dic-2026 y oct-2026 (34 facturas); jefemant y faena: /forbidden (view_costs) |
| `/combustibles/proveedores-combustible` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 4 | UIUX-15, UIUX-20, UIUX-223, UIUX-49 | redirige a /admin/flota-catalogos/proveedores-combustible |
| `/combustibles/reportes` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/consumo/litros |
| `/combustibles/revisar` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-102, UIUX-103, UIUX-16, UIUX-160, UIUX-20, UIUX-219, UIUX-22, UIUX-220 +3 | Por decidir, En seguimiento y Decididas en desktop; Por decidir en móvil; no se confirmó ninguna decisión; jefemant ve «Ver» (sin decidir); faena: /forbidden |
| `/combustibles/revision` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/revisar |
| `/combustibles/sellos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cuadratura/sellos |
| `/combustibles/tae/conciliacion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cuadratura/tarjeta-y-terreno |
| `/combustibles/tae/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | Puente dinámico a /combustibles/cargas/terreno/[id] (otra área); verificado por código; ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/tae/importar/historial` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/fuentes/archivos |
| `/combustibles/tae/importar/[id]` | — | sólo estático | 2 | UIUX-20, UIUX-49 | Puente dinámico a la ficha de archivo `sellos` (CMB1-05..08); verificado por código; ruta dinámica sin registro resoluble en la base de auditoría |
| `/combustibles/tae/importar` | admin (E+M), faena (E+M) | ejecución | 3 | UIUX-20, UIUX-213, UIUX-49 | redirige a /combustibles/fuentes/agregar/sellos |
| `/combustibles/tae` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-20, UIUX-49 | redirige a /combustibles/cargas |
| `/combustibles/vehiculos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-165, UIUX-20, UIUX-223, UIUX-23, UIUX-49 | redirige a /admin/flota-catalogos/vehiculos |
| `/compras/dte` | admin (E+M), faena (E+M) | ejecución | 5 | UIUX-16, UIUX-160, UIUX-166, UIUX-20, UIUX-78 | En la base de auditoría la pantalla sólo muestra «Sincronización DTE sin configurar»: la tabla se revisó sólo en código |
| `/compras/[id]` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-151, UIUX-171, UIUX-192, UIUX-20, UIUX-25, UIUX-75, UIUX-76 | Sonda móvil sobre una OC cerrada; escritorio y OC en borrador sólo en código |
| `/compras/nueva` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 2 | UIUX-193, UIUX-20 | Rastreo sin hallazgos automáticos; formulario revisado en código |
| `/compras` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 18 | UIUX-03, UIUX-08, UIUX-137, UIUX-145, UIUX-15, UIUX-153, UIUX-19, UIUX-191 +10 |  |
| `/control-operacional` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-15, UIUX-153, UIUX-19, UIUX-20, UIUX-204, UIUX-23, UIUX-32, UIUX-44 | El rol faena no accede (sin permisos de flota). |
| `/dashboard` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 15 | UIUX-08, UIUX-09, UIUX-156, UIUX-157, UIUX-158, UIUX-162, UIUX-167, UIUX-194 +7 | Vistas por área revisadas sólo en código; sin móvil ni otros roles |
| `/entregas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-01, UIUX-15, UIUX-32, UIUX-48, UIUX-49 |  |
| `/facturacion/clientes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-16, UIUX-187, UIUX-20, UIUX-25, UIUX-31 | Rastreo escritorio; móvil sólo en código |
| `/facturacion/cobranza` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-03, UIUX-15, UIUX-16, UIUX-19, UIUX-20, UIUX-25, UIUX-31, UIUX-81 |  |
| `/facturacion/duplicados` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-16, UIUX-187, UIUX-195, UIUX-20, UIUX-31 | Sin casos en la base: lista de pares revisada sólo en código |
| `/facturacion/facturas/[id]` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-166, UIUX-178, UIUX-187, UIUX-20, UIUX-25, UIUX-31, UIUX-65 | Rastreo no llegó (id dinámico) y el servidor saturado impidió una sonda |
| `/facturacion/facturas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-166, UIUX-187, UIUX-20, UIUX-31 | Rastreo de escritorio con timeout (150 s); móvil por sonda propia |
| `/facturacion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-03, UIUX-157, UIUX-187, UIUX-20, UIUX-31 | Rastreo con timeout (150 s); sólo código |
| `/facturacion/pendientes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-187, UIUX-20, UIUX-25, UIUX-31, UIUX-81 | Rastreo con timeout (150 s); sólo código |
| `/facturacion/propuestas` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-16, UIUX-166, UIUX-187, UIUX-20, UIUX-25, UIUX-31, UIUX-81 | Rastreo con timeout (150 s); sonda de escritorio con timeout; sólo código |
| `/facturacion/sincronizacion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-16, UIUX-166, UIUX-187, UIUX-20, UIUX-25, UIUX-31, UIUX-65 | Rastreo pendiente al cierre |
| `/flota/conductores` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-01, UIUX-02, UIUX-152, UIUX-20, UIUX-203, UIUX-45 | Hoja de licencia no abierta; sin móvil. |
| `/flota/[id]/combustible` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-198, UIUX-20, UIUX-55 | Sin móvil. |
| `/flota/[id]/flota` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-01, UIUX-02, UIUX-198, UIUX-20 | Diálogos de vencimientos, contrato, uso personal y subida de documento leídos del código. |
| `/flota/[id]/mantencion` | admin (E+M), faena (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-198, UIUX-20, UIUX-22, UIUX-230 | Sin móvil. |
| `/flota/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-198, UIUX-20 | «Dar de baja» / «Reactivar» no se pudo ver: la BD de auditoría no tiene los permisos flota:decommission ni flota:reactivate (OPE-INFO-1). Modal «Editar vehículo |
| `/flota/indicadores` | admin (E+M), faena (E+M), mecanico (E) | ejecución | 7 | UIUX-159, UIUX-161, UIUX-163, UIUX-167, UIUX-20, UIUX-55, UIUX-56 | sin fila en crawl.ndjson ni captura; A5 revisado en código (tira vs titular de gráfico: sin duplicado) |
| `/flota/monitoreo` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 7 | UIUX-01, UIUX-142, UIUX-175, UIUX-19, UIUX-20, UIUX-23, UIUX-45 | Pestañas Alertas y Configuración leídas del código; el mapa no se evaluó. |
| `/flota` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 6 | UIUX-16, UIUX-19, UIUX-197, UIUX-20, UIUX-203, UIUX-32 | El rol faena no tiene flota:view (redirige a /forbidden). |
| `/flota/traslados` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 3 | UIUX-15, UIUX-16, UIUX-20 | Diálogo «Trasladar equipos» leído del código, no abierto; sin móvil. |
| `/flota/turnos` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 6 | UIUX-15, UIUX-19, UIUX-20, UIUX-208, UIUX-23, UIUX-38 | Vistas Operadores y Equipos sólo leídas del código. |
| `/forbidden` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E) | ejecución | 0 |  | Código leído: cumple (retorno contextual por `desde`, sin búsqueda). No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el r |
| `/mantencion/ayuda` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-22, UIUX-31 | Las ocho guías se cotejaron por grep contra los rótulos de la interfaz (todos existen). Sin hallazgos. |
| `/mantencion/catalogos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-19, UIUX-22, UIUX-228 | TB2 verificado con datos (15/16, 10/10, 27/27, 4/4, 4/4). No se ejecutaron altas/renombres/desactivaciones. |
| `/mantencion/configuracion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | redirige a /mantencion/pautas |
| `/mantencion/dispositivos` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | No se revocó ningún dispositivo. La acción exige mant:devices:manage en el servidor. |
| `/mantencion/equipos/importar` | admin (E+M), faena (E+M), mecanico (E), jefemant (E) | ejecución | 1 | UIUX-22 | No se subió ni confirmó ninguna planilla (escribe). |
| `/mantencion/equipos/incorporar` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 3 | UIUX-22, UIUX-235, UIUX-45 | No se incorporó ningún vehículo (escribe). |
| `/mantencion/equipos/nuevo` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | Formulario no enviado (escribe). |
| `/mantencion/equipos` | admin (E+M), faena (E+M), jefemant (E) | ejecución | 6 | UIUX-108, UIUX-22, UIUX-229, UIUX-230, UIUX-236, UIUX-32 | Diálogo «Crear OT» no abierto con envío. |
| `/mantencion/indicadores` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | redirige a /mantencion/panel |
| `/mantencion/ir` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-22, UIUX-31 | Folio inexistente: estado vacío con CTA; folio ajeno no confirma su existencia. |
| `/mantencion/notas-pedido/[id]` | — | sólo estático | 2 | UIUX-21, UIUX-22 | La base mock no tiene notas de pedido (mant_parts_notes = 0): no hay ficha que abrir. Leído el código (page, detalle, acciones, TB/A4): verificar con datos.; ru |
| `/mantencion/notas-pedido/nueva` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-22, UIUX-226, UIUX-235 | Formulario no enviado (escribe). |
| `/mantencion/notas-pedido` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-03, UIUX-22, UIUX-226, UIUX-228, UIUX-32 | Sólo el estado vacío (0 notas): tabla, tarjetas, casillas y barra de lote se auditaron por código; verificar con datos. |
| `/mantencion/ot/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-22, UIUX-236 | OT en taller y OT por asignar. Los diálogos de acción no se enviaron (escriben). |
| `/mantencion/ot` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-19, UIUX-21, UIUX-22, UIUX-228, UIUX-234, UIUX-32, UIUX-48 | Pestañas «Por asignar» y «En taller» recorridas; asignación individual y en lote no ejecutadas (escriben). |
| `/mantencion` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | redirige a /mantencion/panel |
| `/mantencion/panel` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-109, UIUX-159, UIUX-160, UIUX-161, UIUX-163, UIUX-174, UIUX-22, UIUX-233 +3 | sin fila en crawl.ndjson; sólo MAN-panel-desktop.png de MAN (pestaña Hoy); MAN-21 ya reportado |
| `/mantencion/pautas/[id]` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-21, UIUX-22, UIUX-65 | Matriz y diálogos revisados; sólo «Notas por marca» se abrió (sin guardar). Los diálogos nuevos de detalle/condición, publicar y asignar equipos: por código. |
| `/mantencion/pautas` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 2 | UIUX-22, UIUX-236 | «Nueva pauta» no enviada. |
| `/mantencion/registros/historicos/[id]` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-22, UIUX-236, UIUX-63, UIUX-65 | Detalle de un formulario; el formulario «Identificar» no se envió (escribe). |
| `/mantencion/registros/historicos/importar` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 1 | UIUX-22 | No se subió ninguna planilla (escribe). |
| `/mantencion/registros/historicos` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 5 | UIUX-22, UIUX-231, UIUX-236, UIUX-237, UIUX-32 | Vistas Lista y Respuestas de formularios; Por equipo/Por mes/Equipos por mes sólo por código. |
| `/mantencion/registros/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-105, UIUX-109, UIUX-19, UIUX-21, UIUX-22 | «Observar» abierto sin enviar. MAN-01 (tecla R) sólo por código: pulsarla marcaría el registro (escribe). |
| `/mantencion/registros` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 5 | UIUX-22, UIUX-228, UIUX-231, UIUX-234, UIUX-32 | Revisión en lote y atajos no ejecutados (escriben). |
| `/mantencion/repuestos/[id]` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-22, UIUX-236 | Edición/desactivación no ejecutadas. |
| `/mantencion/repuestos` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 3 | UIUX-22, UIUX-228, UIUX-32 | «Nuevo repuesto» no enviado. |
| `/modulo-inactivo` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-169, UIUX-31 | Con `?desde=/prevencion/miper`. |
| `/[...not-found]` | — | ejecución parcial | 1 | UIUX-31 | Se probó `/ruta-inexistente-uiux`: h1 «Recurso no encontrado» con la barra de búsqueda inerte.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/pendientes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-141, UIUX-166, UIUX-172, UIUX-182, UIUX-48 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/perfil` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-25 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/prevencion/alcotest` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-131, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-35, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. El tendido de gr |
| `/prevencion/campanas` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 7 | UIUX-03, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-43, UIUX-49 | No se cargó en el navegador (servidor :3180 caído por saturación). Página legada: EmptyState con CTA correcto; `--color-surface-hover` indefinido. |
| `/prevencion/capacitacion` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-03, UIUX-15, UIUX-168, UIUX-170, UIUX-20, UIUX-22, UIUX-239, UIUX-49 | Búsqueda propia verificada (`Buscar actividad o faena`, topbarSearch=false); pestañas con contador cumplen A5. |
| `/prevencion/capa/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-135, UIUX-16, UIUX-17, UIUX-170, UIUX-20, UIUX-22, UIUX-49, UIUX-65 | Texto de la ficha leído en la visita; sin captura. |
| `/prevencion/capa` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 13 | UIUX-126, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-24, UIUX-250, UIUX-252 +5 | Móvil (390 px) no se logró abrir: timeout. Captura PV2-capa-desktop.png. |
| `/prevencion/cgrd/mapa` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-136, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-26, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/cgrd` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 9 | UIUX-131, UIUX-16, UIUX-17, UIUX-170, UIUX-20, UIUX-21, UIUX-22, UIUX-24 +1 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/constancias` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-119, UIUX-12, UIUX-170, UIUX-20, UIUX-22, UIUX-246, UIUX-29, UIUX-49 | No cargada en el navegador (servidor). Tiles + Select de estado (A5), filtros en useState, EmptyState sin CTA. |
| `/prevencion/coordinacion/[id]` | — | sólo estático | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-49 | Sin interacciones en la base mock (0 filas) y servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó  |
| `/prevencion/coordinacion` | admin (E+M), faena (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-15, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-252, UIUX-26 +1 | Base mock sin interacciones (0 filas); servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir |
| `/prevencion/cphs/[committeeId]/certificacion` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-26, UIUX-29 +1 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/cphs/[committeeId]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-03, UIUX-131, UIUX-16, UIUX-170, UIUX-20, UIUX-21, UIUX-22, UIUX-26 +2 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código (el intento termi |
| `/prevencion/cphs/[committeeId]/programa` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-16, UIUX-166, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-26, UIUX-29 +1 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/cphs` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 12 | UIUX-131, UIUX-170, UIUX-20, UIUX-21, UIUX-22, UIUX-24, UIUX-250, UIUX-252 +4 | Sólo se capturó el esqueleto de carga (h1 «Evaluaciones SST», ver PV2-22); el contenido se auditó por código. |
| `/prevencion/documentacion/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-139, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-26, UIUX-49 +1 |  |
| `/prevencion/documentacion` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-142, UIUX-15, UIUX-167, UIUX-170, UIUX-20, UIUX-22, UIUX-249, UIUX-250 +2 | Móvil no abierto por saturación del servidor. |
| `/prevencion/documentacion/papelera` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-142, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-249, UIUX-250, UIUX-49 | Vista cuadrícula/lista auditada por código; captura PV2-papelera-desktop.png. |
| `/prevencion/documentacion/regularizacion` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 9 | UIUX-139, UIUX-16, UIUX-170, UIUX-176, UIUX-20, UIUX-22, UIUX-250, UIUX-255 +1 | La visita terminó en timeout; auditada por código. |
| `/prevencion/emergencias` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 8 | UIUX-128, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-28, UIUX-29, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/emergencias/[planId]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-03, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-252, UIUX-26, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/epp-preventivo` | admin (E+M), faena (E+M), mecanico (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-118, UIUX-119, UIUX-139, UIUX-170, UIUX-20, UIUX-22, UIUX-240, UIUX-246 +2 | Corrida del navegador venció (servidor). BD sin requisitos de EPP: sin datos para TB2/mobile. |
| `/prevencion/evaluaciones` | admin (E+M), faena (E+M), jefemant (E), prev (E) | ejecución | 6 | UIUX-123, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | No cargada en el navegador (servidor). Límite 50 sin aviso, búsqueda TopBar inerte, sin tarjeta móvil. |
| `/prevencion/faenas` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-29, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/faenas/[worksiteId]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-03, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-26, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/higiene/grupos/[groupId]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-134, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-24, UIUX-26 +1 | Captura PV2-higiene-grupo-desktop.png. |
| `/prevencion/higiene` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-252, UIUX-26, UIUX-28, UIUX-29 +1 | Captura PV2-higiene-desktop.png; móvil no abierto. |
| `/prevencion/higiene/programas/[programId]` | — | ejecución parcial | 9 | UIUX-03, UIUX-134, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-24, UIUX-26 +1 | ruta dinámica sin registro resoluble en la base de auditoría |
| `/prevencion/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-117, UIUX-118, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-36, UIUX-49 | Evaluación SST `cQ_GExA4gmIjvxQ-yVQhD`; medición móvil de blancos táctiles (21 < 44 px). |
| `/prevencion/incidentes/configuracion` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-170, UIUX-20, UIUX-22, UIUX-49, UIUX-65 | Sin hallazgos propios: su DataTable sí consume el buscador de la barra y trae región enfocable. |
| `/prevencion/incidentes/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-16, UIUX-165, UIUX-167, UIUX-170, UIUX-20, UIUX-22, UIUX-30, UIUX-49 +1 | Expediente RE-20 (≈ 6.000 líneas entre etapas): se leyó el resumen y la etapa 1 en la visita; no se recorrieron las demás etapas, la cola offline ni el diálogo  |
| `/prevencion/incidentes` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-127, UIUX-165, UIUX-170, UIUX-20, UIUX-22, UIUX-24, UIUX-250, UIUX-251 +3 | Captura PV2-incidentes-desktop.png; el buzón del canal público no se vio (0 reportes pendientes en la base mock). |
| `/prevencion/incidentes/reportar` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-132, UIUX-16, UIUX-165, UIUX-166, UIUX-170, UIUX-20, UIUX-22, UIUX-49 +1 | Móvil no abierto; flujo offline revisado por código (cola con idempotencia: correcto). |
| `/prevencion/indicadores-material-ambiental` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 11 | UIUX-133, UIUX-16, UIUX-160, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-251 +3 | Pestaña «Gráficos» auditada por código (contrastes calculados); la visita terminó con un timeout del goto pero el contenido cargó. |
| `/prevencion/indicadores` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-251, UIUX-29, UIUX-49 | La visita terminó en timeout. Verificado por código: 4 tiles (A1), cifras en mono, sin DashboardPanel (pantalla normal). |
| `/prevencion/inspecciones` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-160, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Búsqueda propia verificada (`Buscar inspecciones`); 4 tiles accionables, filtros y tarjeta móvil por código: sin hallazgos nuevos en escritorio (auditoría previ |
| `/prevencion/inspecciones/plantillas` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-15, UIUX-170, UIUX-20, UIUX-22, UIUX-49, UIUX-54 | Navegador no alcanzó la ruta (servidor). Código: búsqueda propia (`FilterSearchInput`), `TemplateRowActions` con nombres con identidad; `HeaderHint` de 20×20 px |
| `/prevencion/inspecciones/programacion` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Navegador no alcanzó la ruta (servidor). Código: búsqueda propia, estados vacíos con CTA, tarjeta móvil. |
| `/prevencion/inspecciones/[runId]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-17, UIUX-170, UIUX-20, UIUX-22, UIUX-49, UIUX-60 | Run en curso `insrun-WhJtV3xWV…`: captura de 3.200 px revisada; controles `ChoiceCardGroup` (patrón correcto, ver PV1-18). Rastreador marcó wellOverflowX=305 px |
| `/prevencion/inspecciones/seguimiento` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Navegador no alcanzó la ruta. Código: búsqueda propia (`FilterSearchInput` + `disableInternalSearch`). |
| `/prevencion/miper/controles/[id]` | — | sólo estático | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Sin verificación en navegador (servidor). Sin hallazgos en lectura.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/prevencion/miper/factores` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Sin verificación en navegador (servidor). `DataTable` con búsqueda del TopBar; sin hallazgos en lectura. |
| `/prevencion/miper/[id]` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-139, UIUX-161, UIUX-170, UIUX-20, UIUX-22, UIUX-242, UIUX-244, UIUX-49 | 2 de 3 matrices de la BD caen al error genérico por snapshot de ronda malformado (datos dev-seed); la tercera (`riskmatrix-FyXsySLJi…`) abre bien: Inicio y Ries |
| `/prevencion/miper` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-170, UIUX-20, UIUX-22, UIUX-242, UIUX-49, UIUX-65 | Portada leída (4 tiles accionables, SegmentedControl, FilterToolbar, DataTable con tarjeta móvil): cumple A1/A2/A4/TB5. Sin captura propia. |
| `/prevencion/nueva` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-117, UIUX-118, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Formulario leído: `Field` + `DatePicker` + select buscable con RUT, errores por campo; sin hallazgos propios. |
| `/prevencion` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-170, UIUX-20, UIUX-22, UIUX-24, UIUX-250, UIUX-49 | Captura PV2-portada-desktop.png. |
| `/prevencion/pdtp/acciones` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 9 | UIUX-12, UIUX-153, UIUX-170, UIUX-20, UIUX-22, UIUX-242, UIUX-27, UIUX-44 +1 | Sin programa activo: sólo se vio el `<p>` vacío; la tabla (10 columnas, tarjeta móvil con 3 datos + prioridad) sólo por código; `plazo` se imprime crudo (`capa. |
| `/prevencion/pdtp/actividades` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 10 | UIUX-111, UIUX-119, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-27, UIUX-28 +2 | Vista anual con 87 actividades. Vista semanal/móvil y rol de faena no medidos (servidor). |
| `/prevencion/pdtp/aplicabilidad` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-12, UIUX-121, UIUX-16, UIUX-170, UIUX-174, UIUX-20, UIUX-22 +1 | Con el programa en borrador sólo se ve el estado vacío; la tabla y la insignia «&lt;» sólo por código. |
| `/prevencion/pdtp/aprobaciones` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-27, UIUX-49 | Todas las secciones vacías en la BD; no se vio ninguna fila ni diálogo de rechazo. |
| `/prevencion/pdtp/cierres` | admin (E+M), faena (E), solicitante (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-246, UIUX-49 | redirige a /prevencion/pdtp/pdtp-2026-v1/cierres |
| `/prevencion/pdtp/cobertura` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 6 | UIUX-12, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Sólo estado vacío (sin programa activo); `PdtpCoverageWorkbench` leído sólo parcialmente. |
| `/prevencion/pdtp/nuevo` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 5 | UIUX-12, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Formulario con `Field`/`Input`/`SelectableCard`: correcto; callout «El programa 2026 ya existe» confirmado en código (no enviado). |
| `/prevencion/pdtp/obligaciones` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-116, UIUX-12, UIUX-170, UIUX-20, UIUX-22, UIUX-246, UIUX-29, UIUX-49 | Búsqueda propia verificada. |
| `/prevencion/pdtp` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 12 | UIUX-16, UIUX-160, UIUX-167, UIUX-168, UIUX-170, UIUX-20, UIUX-22, UIUX-242 +4 | Panel con programa en borrador: 4 tiles accionables; «Acciones pendientes 0» pelado. |
| `/prevencion/pdtp/plantillas` | admin (E+M), faena (E+M), solicitante (E), prev (E) | ejecución | 7 | UIUX-12, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-245, UIUX-49 |  |
| `/prevencion/pdtp/programas` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-27, UIUX-28, UIUX-49 | Año en un `PdtpYearPicker` fuera de `PageHeader.actions`; sin captura citada. |
| `/prevencion/pdtp/[programId]/cierres/[closureId]` | — | no auditada | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | No hay cierres en la BD de auditoría (`pdtp_period_closures` = 0): ruta sin dato para abrir.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/prevencion/pdtp/[programId]/cierres` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-139, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-246, UIUX-49 | Sin cierres: estado vacío con CTA «Ir al programa» (alineado a la izquierda, distinto a los demás). |
| `/prevencion/pdtp/[programId]/editar` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-15, UIUX-170, UIUX-20, UIUX-22, UIUX-25, UIUX-27, UIUX-49, UIUX-65 | Pestaña Actividades revisada con 87 filas; el resto de pestañas (planificación, objetivos, hojas, revisión) sólo por tamaño de código, sin lectura detallada. |
| `/prevencion/pdtp/[programId]/ejecucion/[executionId]` | — | sólo estático | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | La visita del navegador no se completó (servidor). Sin lectura detallada del panel de plan de acción.; ruta dinámica sin registro resoluble en la base de audito |
| `/prevencion/pdtp/[programId]/habilitacion` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Tabla cruda con 13 filas y búsqueda del TopBar consumida (única ruta PDTP que la usa); sin hallazgos. |
| `/prevencion/pdtp/[programId]` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-111, UIUX-119, UIUX-120, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-28 +2 | Programa en borrador. |
| `/prevencion/pdtp/[programId]/reporte` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-170, UIUX-20, UIUX-22, UIUX-248, UIUX-49, UIUX-65 | Primera visita venció (2,7 min de compilación); lectura del código. |
| `/prevencion/permisos` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-03, UIUX-114, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-246, UIUX-29 +2 | TB2 con datos: LOTO «—» 95 % de 20 filas. |
| `/prevencion/permisos/[permitId]` | admin (E+M), faena (E), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-115, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-238, UIUX-35 +1 | Permiso `mock-prev2-permit-047`; diálogos sólo leídos. |
| `/prevencion/ppa/[id]` | admin (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-03, UIUX-122, UIUX-137, UIUX-170, UIUX-20, UIUX-22, UIUX-241, UIUX-49 +1 | La visita del navegador no se completó (servidor). |
| `/prevencion/ppa` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 10 | UIUX-03, UIUX-112, UIUX-113, UIUX-141, UIUX-160, UIUX-170, UIUX-20, UIUX-22 +2 | Búsqueda propia verificada (justificada: servidor). Prueba de scroll/escritura no concluyente (servidor lento). |
| `/prevencion/privacidad/auditoria` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-130, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-255, UIUX-28 +1 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código; la base mock no  |
| `/prevencion/privacidad` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-49 | Portada de dos tarjetas de enlace; servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; au |
| `/prevencion/privacidad/solicitudes/[id]` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-250, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. |
| `/prevencion/privacidad/solicitudes` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-129, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Servidor de pruebas saturado durante la sesión (carga > 40, ERR_EMPTY_RESPONSE y tiempos de 150 s): no se alcanzó a abrir; auditada por código. Estados y derech |
| `/prevencion/requisitos-legales/[id]` | — | sólo estático | 6 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-29, UIUX-49 | La base mock no tiene requisitos legales (0 filas): ficha revisada por código.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/prevencion/requisitos-legales` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-252, UIUX-26, UIUX-27, UIUX-29 +1 | Registro vacío en la base mock; se midieron los estilos computados de los 4 tiles (bordes sin color, 3 anclas muertas). Captura PV2-reqlegales-desktop.png. |
| `/prevencion/trabajador/[workerId]` | admin (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-118, UIUX-119, UIUX-16, UIUX-170, UIUX-20, UIUX-22, UIUX-247, UIUX-49 | Captura revisada sólo por tamaño; diálogos por código. |
| `/recepcion/[id]` | admin (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-75, UIUX-76 | Rastreo pendiente al cierre (id dinámico) |
| `/recepcion/nueva` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-01 | redirige a /recepcion |
| `/recepcion` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-20, UIUX-24, UIUX-48, UIUX-73 | Sonda móvil con timeout; rastreo pendiente al cierre |
| `/reportes` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-08, UIUX-16, UIUX-167, UIUX-190, UIUX-40, UIUX-41 | Sonda de escritorio con timeout (servidor saturado) |
| `/seguimiento/[itemId]` | admin (E+M), jefemant (E) | ejecución | 3 | UIUX-137, UIUX-188, UIUX-20 | Rastreo pendiente al cierre (id dinámico) |
| `/seguimiento` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-137, UIUX-162, UIUX-172, UIUX-188, UIUX-193, UIUX-20, UIUX-24, UIUX-75 +1 | Sondas de escritorio y móvil con timeout; sólo código |
| `/solicitudes/[id]` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-01, UIUX-137, UIUX-151, UIUX-42, UIUX-75 | Rastreo pendiente al cierre (id dinámico) |
| `/solicitudes/nueva` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-01, UIUX-137, UIUX-21, UIUX-42, UIUX-54 | Rastreo pendiente al cierre; formulario con autoguardado de borrador revisado en código |
| `/solicitudes` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 15 | UIUX-03, UIUX-144, UIUX-145, UIUX-15, UIUX-153, UIUX-191, UIUX-24, UIUX-32 +7 | Escritorio sólo en código; con solicitante la lista móvil estaba vacía |
| `/soporte/[id]` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 3 | UIUX-03, UIUX-07, UIUX-181 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/soporte/nuevo` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-181 | No se pudo abrir en el navegador: el servidor de auditoría (:3180) estaba saturado por el rastreo (carga ~52) y `page.goto` venció a los 150 s; se auditó por có |
| `/soporte` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-07, UIUX-181, UIUX-20, UIUX-48 | Capturas escritorio y móvil. |
| `/ti/accesos` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-01, UIUX-02, UIUX-170, UIUX-203 | Pestañas Ingreso/egreso y Sistemas leídas del código; sin móvil. |
| `/ti/activos/[id]` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-01, UIUX-02, UIUX-170, UIUX-21 | Pestañas y diálogos leídos del código; sin móvil. |
| `/ti/activos` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-01, UIUX-02, UIUX-153, UIUX-170, UIUX-202, UIUX-203, UIUX-44, UIUX-48 | Sin móvil. |
| `/ti/apps/[appId]` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-32, UIUX-59 | Sólo hay 2 teléfonos (app ppa) en la BD: TB2 de la tabla de teléfonos no verificable con datos. |
| `/ti/apps` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-170 | Sin móvil. |
| `/ti/asignaciones` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 8 | UIUX-01, UIUX-02, UIUX-15, UIUX-153, UIUX-170, UIUX-203, UIUX-21, UIUX-44 | Hojas de entrega/devolución/transferencia leídas del código (subida de fotos no ejercitada). |
| `/ti/bajas` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 6 | UIUX-01, UIUX-02, UIUX-153, UIUX-170, UIUX-203, UIUX-44 | Sin móvil. |
| `/ti/garantias` | admin (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-01, UIUX-170, UIUX-203, UIUX-28 | Sin móvil. |
| `/ti/integraciones` | admin (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 4 | UIUX-170, UIUX-20, UIUX-207, UIUX-65 | Sin móvil. |
| `/ti/licencias` | admin (E+M), faena (M), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-01, UIUX-02, UIUX-152, UIUX-170, UIUX-45 | Sin móvil. |
| `/ti/mantenciones` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 7 | UIUX-01, UIUX-02, UIUX-15, UIUX-153, UIUX-170, UIUX-203, UIUX-44 | Sin móvil. |
| `/ti` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 5 | UIUX-160, UIUX-170, UIUX-20, UIUX-200, UIUX-258 | Sin móvil. |
| `/ti/reportes` | admin (E+M), faena (E+M), solicitante (E), jefemant (E), prev (E) | ejecución | 1 | UIUX-170 | Sin móvil; diálogo de filtros leído del código. |
| `/ti/tickets/[id]` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 2 | UIUX-01, UIUX-170 | Formularios de asignar/cambiar estado leídos del código (usan data.values: no pierden lo tecleado). |
| `/ti/tickets` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 9 | UIUX-153, UIUX-170, UIUX-200, UIUX-202, UIUX-21, UIUX-28, UIUX-44, UIUX-48 +1 | Sin móvil. |
| `/trazabilidad/documento` | admin (E+M), faena (M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 0 |  | redirige a /seguimiento |
| `/trazabilidad/[itemId]` | — | sólo estático | 0 |  | Redirección a /seguimiento/[itemId]; sin UI propia; ruta dinámica sin registro resoluble en la base de auditoría |
| `/trazabilidad` | admin (E+M), faena (E), solicitante (E), jefemant (E), prev (E) | ejecución | 0 |  | redirige a /seguimiento |
| `/trazabilidad/trabajador/[workerId]` | — | sólo estático | 0 |  | Redirección a /bodega/trazabilidad/trabajador/[workerId]; sin UI propia; ruta dinámica sin registro resoluble en la base de auditoría |
| `/login` | anon (E+M) | ejecución | 3 | UIUX-186, UIUX-227, UIUX-80 | HTML por curl (200, 14 s); rastreo anónimo (fase P) pendiente; hero exceptuado |
| `/recuperar` | anon (E+M) | ejecución | 2 | UIUX-186, UIUX-227 | curl venció a los 105 s por carga del servidor |
| `/recuperar/[token]` | — | ejecución parcial | 3 | UIUX-186, UIUX-77, UIUX-80 | curl con token inválido: 404 de Next en inglés; ruta dinámica sin registro resoluble en la base de auditoría |
| `/registro` | anon (E+M) | ejecución | 2 | UIUX-186, UIUX-80 | curl no se ejecutó (servidor saturado); la rama de invitación revisada en código |
| `/m/mantencion/entrar` | mecanico (M) | ejecución parcial | 2 | UIUX-225, UIUX-227 | Login no enviado. «¿Olvidaste tu contraseña?» sólo por código (sale de la PWA). |
| `/m/mantencion` | mecanico (M) | ejecución parcial | 5 | UIUX-106, UIUX-107, UIUX-110, UIUX-225, UIUX-232 | La cuenta de prueba no tiene OT asignada: hoja de la OT, registro paso a paso, cola de envío, modo sin red real y reintentos se auditaron por código (MAN-03 sól |
| `/` | anon (E+M) | ejecución | 0 |  | redirige a /login |
| `/bodega/guias/[id]/print` | — | ejecución parcial | 3 | UIUX-206, UIUX-45, UIUX-54 | Vista de impresión: el uppercase y los tamaños < 11 px están exentos por ser (print).; ruta dinámica sin registro resoluble en la base de auditoría |
| `/compras/[id]/print` | — | sólo estático | 2 | UIUX-138, UIUX-20 | Vista de impresión revisada en código (estilos A4 y barra de herramientas); ruta dinámica sin registro resoluble en la base de auditoría |
| `/entregas/[id]/print` | — | sólo estático | 1 | UIUX-138 | Vista de impresión revisada en código (`@page A4`, barra oculta al imprimir); ruta dinámica sin registro resoluble en la base de auditoría |
| `/mantencion/informe` | — | ejecución parcial | 1 | UIUX-22 | HTML de impresión; el PDF (Chromium) no se generó. |
| `/mantencion/ot/[id]/print` | — | ejecución parcial | 1 | UIUX-22 | HTML de impresión; el PDF no se generó.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/mantencion/registros/[id]/print` | — | ejecución parcial | 3 | UIUX-109, UIUX-19, UIUX-22 | Las fotos 404 de la base mock salen como texto alternativo en la hoja; mismo defecto de raíz que MAN-17.; ruta dinámica sin registro resoluble en la base de aud |
| `/prevencion/incidentes/[id]/re20/print` | — | sólo estático | 4 | UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Documento de impresión (≈ 700 líneas) revisado por encima: sin hallazgos de UI propios.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/prevencion/inspecciones/[runId]/print` | — | sólo estático | 5 | UIUX-138, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | La visita del navegador no se completó (servidor :3180 saturado); se leyó `page.tsx` (96 líneas) y las cabeceras de `document.tsx`; no se evaluó el CSS de impre |
| `/sst/[id]/print` | — | sólo estático | 1 | UIUX-138 | Vista de impresión revisada en código; ruta dinámica sin registro resoluble en la base de auditoría |
| `/ti/actas/[assignmentId]/print` | — | ejecución parcial | 2 | UIUX-170, UIUX-206 | Vista de impresión.; ruta dinámica sin registro resoluble en la base de auditoría |
| `/acuse/[kind]/[targetId]/[token]` | — | sólo estático | 2 | UIUX-125, UIUX-253 | Requiere token firmado (HMAC del servidor): ninguna fila de la base lo contiene y no se puede acuñar uno; auditada por código.; ruta dinámica sin registro resol |
| `/ppa` | anon (E+M) | ejecución | 6 | UIUX-03, UIUX-124, UIUX-125, UIUX-14, UIUX-142, UIUX-169 | Pasos 1 y 2 recorridos en el navegador (sin enviar); el paso 3 sólo por código; el envío offline no se ejecutó. |
| `/ppa/result/[token]` | — | sólo estático | 1 | UIUX-125 | Requiere token de un PPA enviado; no se envió ninguno (no se escribe en la base). Auditada por código.; ruta dinámica sin registro resoluble en la base de audit |
| `/prevencion/incidentes/re20-offline` | anon (E+M) | ejecución | 5 | UIUX-132, UIUX-170, UIUX-20, UIUX-22, UIUX-49 | Pantalla pública que lee IndexedDB del propio equipo: sin borradores locales no hay flujo que reproducir; datos en claro ya reportados (INC-12 de la auditoría f |
| `/reportar-incidente` | anon (E+M) | ejecución | 6 | UIUX-13, UIUX-142, UIUX-165, UIUX-168, UIUX-252, UIUX-254 | El envío se probó sin red (setOffline) con datos de prueba: no llegó ningún reporte al servidor. |
| `/tae/acceso/[accessToken]` | — | sólo estático | 2 | UIUX-10, UIUX-212 | Requiere token (los enlaces se guardan con hash; no hay token utilizable en la base). Código leído; el resto de /tae se probó con la API interceptada; ruta diná |
| `/tae/access/[accessToken]` | — | sólo estático | 1 | UIUX-10 | Redirección permanente a /tae/acceso/[token]; requiere token; ruta dinámica sin registro resoluble en la base de auditoría |
| `/tae` | anon (E+M) | ejecución | 6 | UIUX-10, UIUX-169, UIUX-171, UIUX-212, UIUX-88, UIUX-95 | 390×844 con `/api/tae/access`, `/submit`, `/identity` y `/api/pwa/aviso` interceptados (sin escribir en la base); CMB1-17 sólo estático |
| `/tae/resultado/[token]` | — | sólo estático | 1 | UIUX-212 | Requiere token de resultado; código leído; ruta dinámica sin registro resoluble en la base de auditoría |
| `/ruta-inexistente-uiux` | admin (E+M), faena (E+M), mecanico (E), solicitante (E), jefemant (E), prev (E) | ejecución | 0 |  |  |

## 2. Hallazgos

Ordenados por severidad (Critical → Informational); dentro de cada severidad, primero los de la capa compartida y luego por área. «Origen» enlaza con el ID del agente de cada hallazgo (apéndice A).

**Índice**

| ID | Severidad | Título | Área |
|---|---|---|---|
| [UIUX-01](#uiux-01--los-formularios-useactionstate-no-atrapan-el-rechazo-de-la-acción-sin-conexión-el-error-boundary-reemplaza-la-pantalla-y-se-pierde-lo-tecleado-bodega-ti-recepción-entrega-solicitud) | High | Los formularios `useActionState` no atrapan el rechazo de la acción: sin conexión, el error boundary reemplaza la pantalla y se pierde lo tecleado (Bodega, TI, Recepción, Entrega, Solicitud) | Bodega, TI, Flota y Control operacional |
| [UIUX-02](#uiux-02--un-envío-<form-action>-rechazado-por-el-servidor-vacía-los-campos-no-controlados-motivo-notas-y-observaciones-tecleadas-vuelven-a-su-valor-inicial-bodega-administración-combustibles) | High | Un envío `<form action>` rechazado por el servidor vacía los campos no controlados: motivo, notas y observaciones tecleadas vuelven a su valor inicial (Bodega, Administración, Combustibles) | Bodega, TI, Flota y Control operacional |
| [UIUX-03](#uiux-03--doce-var-color-*-y-un-shadow-modal-que-no-existen-en-el-tema-texto-ilegible-tarjetas-transparentes-y-hoverfoco-que-no-se-aplican) | High | Doce `var(--color-*)` y un `--shadow-modal` que no existen en el tema: texto ilegible, tarjetas transparentes y hover/foco que no se aplican | Escaneos transversales del repo |
| [UIUX-04](#uiux-04--adminusers-no-tiene-techo-quien-lo-posee-puede-darse-o-dar-a-otro-cualquier-rol-o-permiso-que-no-sea-de-administración) | High | `admin:users` no tiene techo: quien lo posee puede darse (o dar a otro) cualquier rol o permiso que no sea de administración | Autorización visible |
| [UIUX-05](#uiux-05--el-cajón-de-navegación-móvil-no-es-un-modal-sin-rol-sin-foco-dentro-esc-no-lo-cierra-y-el-tab-recorre-la-página-que-queda-detrás) | High | El cajón de navegación móvil no es un modal: sin rol, sin foco dentro, Esc no lo cierra y el Tab recorre la página que queda detrás | Primitivos compartidos |
| [UIUX-06](#uiux-06--crear-extender-y-revocar-suplencias-cuentas-con-los-roles-del-titular-no-deja-rastro-en-la-auditoría) | High | Crear, extender y revocar suplencias (cuentas con los roles del titular) no deja rastro en la auditoría | Administración y shell |
| [UIUX-07](#uiux-07--soporte-tickets-resueltos-aparecen-vencido-en-rojo-y-entran-en-el-filtro-fuera-de-sla-los-recordatorios-sólo-cuentan-los-abiertos) | High | Soporte: tickets «Resueltos» aparecen «Vencido» en rojo y entran en el filtro «Fuera de SLA»; los recordatorios sólo cuentan los abiertos | Administración y shell |
| [UIUX-08](#uiux-08--los-enlaces-oc-emitidas-del-tablero-analítica-y-reportes-aterrizan-en-una-bandeja-de-compras-que-no-contiene-esas-oc) | High | Los enlaces «OC emitidas» del tablero, Analítica y Reportes aterrizan en una bandeja de Compras que no contiene esas OC | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-09](#uiux-09--inicio-dibuja-el-mes-en-curso-como-una-caída-a-0-y-lo-compara-con-el-mes-anterior-completo) | High | Inicio dibuja el mes en curso como una caída a 0 y lo compara con el mes anterior completo | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-10](#uiux-10--la-pwa-de-terreno-no-tiene-tiempo-límite-en-ninguna-de-sus-tres-llamadas-de-red-con-señal-colgada-el-formulario-queda-bloqueado-sin-salida) | High | La PWA de terreno no tiene tiempo límite en ninguna de sus tres llamadas de red: con señal «colgada» el formulario queda bloqueado sin salida | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-11](#uiux-11--registrar-pago-no-dice-su-consecuencia-y-no-hay-forma-de-anularlo-método-de-pago-en-texto-libre) | High | «Registrar pago» no dice su consecuencia y no hay forma de anularlo; método de pago en texto libre | Combustibles (resto) |
| [UIUX-12](#uiux-12--pantallas-pdtp-que-exigen-programa-activo-son-callejones-sin-salida-cuando-existe-un-borrador-el-cta-crear-programa-lleva-a-el-programa-2026-ya-existe) | High | Pantallas PDTP que exigen «programa activo» son callejones sin salida cuando existe un borrador; el CTA «Crear programa» lleva a «El programa 2026 ya existe» | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-13](#uiux-13--reportar-incidente-si-la-red-falla-el-botón-queda-bloqueado-para-siempre-y-no-se-avisa-nada) | High | /reportar-incidente: si la red falla, el botón queda bloqueado para siempre y no se avisa nada | Prevención 2 (resto, formularios públicos) |
| [UIUX-14](#uiux-14--ppa-público-la-respuesta-elegida-síno-se-pinta-verde-oscuro-sobre-verde-oscuro-1971) | High | PPA público: la respuesta elegida («Sí»/«No») se pinta verde oscuro sobre verde oscuro (1,97:1) | Prevención 2 (resto, formularios públicos) |
| [UIUX-15](#uiux-15--tb4-el-primitivo-rowactions-que-exigen-las-reglas-no-existe-y-cada-lista-arma-su-propio-menú-⋯-o-repite-2–6-botones-iguales-por-fila) | Medium | TB4: el primitivo `RowActions` que exigen las reglas no existe y cada lista arma su propio menú «⋯» o repite 2–6 botones iguales por fila | Primitivos compartidos |
| [UIUX-16](#uiux-16--la-búsqueda-de-la-topbar-y-routes_with_own_search-no-coinciden-con-las-pantallas-la-barra-promete-filtrar-donde-no-filtra-hay-rutas-con-dos-buscadores-y-listas-de-20-a-300-filas-sin-ninguno) | Medium | La búsqueda de la TopBar y `ROUTES_WITH_OWN_SEARCH` no coinciden con las pantallas: la barra promete filtrar donde no filtra, hay rutas con dos buscadores y listas de 20 a 300 filas sin ninguno | Primitivos compartidos |
| [UIUX-17](#uiux-17--acciones-destructivas-irreversibles-o-de-alto-impacto-se-ejecutan-con-un-clic-sin-confirmdialog-ni-consecuencia-dicha-en-palabras) | Medium | Acciones destructivas, irreversibles o de alto impacto se ejecutan con un clic, sin `ConfirmDialog` ni consecuencia dicha en palabras | Escaneos transversales del repo |
| [UIUX-18](#uiux-18--datatable-una-columna-sortable-cuya-key-no-es-un-campo-de-la-fila-ordena-al-azar-y-anuncia-aria-sort-falso-roles-productos-trabajadores) | Medium | `DataTable`: una columna `sortable` cuya `key` no es un campo de la fila ordena al azar y anuncia `aria-sort` falso (Roles, Productos, Trabajadores) | Primitivos compartidos |
| [UIUX-19](#uiux-19--tb2-columnas-que-repiten-el-mismo-valor-en-≥-80-%-de-las-filas-activo-—-operativo-0-en-listas-de-administración-flota-bodega-cobranza-combustibles-y-mantención) | Medium | TB2: columnas que repiten el mismo valor en ≥ 80 % de las filas («Activo», «—», «Operativo», «0») en listas de Administración, Flota, Bodega, Cobranza, Combustibles y Mantención | Escaneos transversales del repo |
| [UIUX-20](#uiux-20--tablas-montadas-a-mano-<table>-crudo-o-div-overflow-x-auto-en-vez-de-datatabletableroot-sin-tarjeta-móvil-tb6-marco-radio-y-región-enfocable-propios) | Medium | Tablas montadas a mano (`<table>` crudo o `div overflow-x-auto`) en vez de `DataTable`/`TableRoot`: sin tarjeta móvil (TB6), marco, radio y región enfocable propios | Escaneos transversales del repo |
| [UIUX-21](#uiux-21--dialogsheet-sin-guarda-de-cambios-sin-guardar-un-clic-en-el-fondo-o-esc-cierra-el-modal-y-pierde-lo-escrito-313-de-317-modales) | Medium | `Dialog`/`Sheet` sin guarda de cambios sin guardar: un clic en el fondo o Esc cierra el modal y pierde lo escrito (313 de 317 modales) | Primitivos compartidos |
| [UIUX-22](#uiux-22--checkbox-compartido-mide-16×24-px-en-el-teléfono-las-casillas-de-selección-de-fila-y-de-tarjeta-no-cumplen-el-blanco-de-44-px) | Medium | `Checkbox` compartido mide 16×24 px en el teléfono: las casillas de selección de fila y de tarjeta no cumplen el blanco de 44 px | Combustibles (resto) |
| [UIUX-23](#uiux-23--tb1-un-equipo-se-pinta-de-seis-maneras-distintas-fuera-de-vehicleidentity-patente-y-código-en-columnas-separadas-orden-invertido-nombre-duplicado-cuando-código-=-patente) | Medium | TB1: un equipo se pinta de seis maneras distintas fuera de `VehicleIdentity` (patente y código en columnas separadas, orden invertido, nombre duplicado cuando código = patente) | Combustibles (resto) |
| [UIUX-24](#uiux-24--fechas-iso-sin-formato-2026-11-04-en-portada-capa-cphs-cgrd-buzón-del-trabajador-y-chips-de-período-en-un-producto-que-muestra-dd-mm-aaaa) | Medium | Fechas ISO sin formato (`2026-11-04`) en portada, CAPA, CPHS, CGRD, buzón del trabajador y chips de período, en un producto que muestra `dd-mm-aaaa` | Prevención 2 (resto, formularios públicos) |
| [UIUX-25](#uiux-25--field-reimplementado-cinco-veces-y-≥-50-<label>-sueltos-rótulos-sin-asociar-al-campo-errores-sin-aria-describedby-ni-role=alert-facturación-perfil-suplencias-combustibles) | Medium | `Field` reimplementado cinco veces y ≥ 50 `<label>` sueltos: rótulos sin asociar al campo, errores sin `aria-describedby` ni `role="alert"` (Facturación, Perfil, Suplencias, Combustibles) | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-26](#uiux-26--los-errores-de-operación-se-pintan-como-texto-normal-role=status-o-<p>-sin-role=alert-en-61-diálogos-y-formularios-y-duplican-el-toast) | Medium | Los errores de operación se pintan como texto normal (`role="status"` o `<p>` sin `role="alert"`) en 61 diálogos y formularios, y duplican el toast | Prevención 2 (resto, formularios públicos) |
| [UIUX-27](#uiux-27--a4-estados-vacíos-escritos-a-mano-≈-90-sin-cta-real-en-vez-de-emptystate-y-tiles-con-0-pelado) | Medium | A4: estados vacíos escritos a mano (≈ 90) sin CTA real en vez de `EmptyState`, y tiles con «0» pelado | Escaneos transversales del repo |
| [UIUX-28](#uiux-28--botones-primarios-pestañas-y-chips-de-selección-armados-a-mano-en-vez-de-button-tabsstagetabs-y-segmentedcontrol) | Medium | Botones primarios, pestañas y chips de selección armados a mano en vez de `Button`, `Tabs`/`StageTabs` y `SegmentedControl` | Escaneos transversales del repo |
| [UIUX-29](#uiux-29--los-bloques-de-tiles-de-métricas-están-reimplementados-a-mano-en-11-pantallas-de-prevención-y-se-desvían-de-a1design) | Medium | Los bloques de tiles de métricas están reimplementados a mano en 11 pantallas de Prevención y se desvían de A1/DESIGN | Prevención 2 (resto, formularios públicos) |
| [UIUX-30](#uiux-30--hoy-medido-en-utc-en-variables-que-esquivan-la-regla-eslint-ventana-de-movimientos-de-bodega-exportación-de-rotación-fecha-objetivo-de-incidentes) | Medium | «Hoy» medido en UTC en variables que esquivan la regla ESLint (ventana de movimientos de Bodega, exportación de rotación, fecha objetivo de incidentes) | Escaneos transversales del repo |
| [UIUX-31](#uiux-31--rutas-sin-loadingtsx-propio-ni-heredado-facturación-9-rutas-guías-de-bodega-y-cuatro-rutas-de-administración) | Medium | Rutas sin `loading.tsx` propio ni heredado: Facturación (9 rutas), Guías de bodega y cuatro rutas de Administración | Escaneos transversales del repo |
| [UIUX-32](#uiux-32--tb6-tarjetas-móviles-con-4–8-datos-y-botones-verver-ficha-en-vez-de-identidad-+-señal-+-dos-datos-adquisiciones-flota-mantención) | Medium | TB6: tarjetas móviles con 4–8 datos y botones «Ver»/«Ver ficha» en vez de identidad + señal + dos datos (Adquisiciones, Flota, Mantención) | Bodega, TI, Flota y Control operacional |
| [UIUX-33](#uiux-33--a6-códigos-y-enums-internos-visibles-como-texto-de-usuario-en-administración-acción-y-entidad-del-log-de-auditoría-tipo-de-notificación-errores-de-dte) | Medium | A6: códigos y enums internos visibles como texto de usuario en Administración (acción y entidad del log de auditoría, tipo de notificación, errores de DTE) | Administración y shell |
| [UIUX-34](#uiux-34--modales-armados-a-mano-fixed-inset-0-sin-role=dialog-sin-esc-sin-foco-atrapado-y-con-controles-invisibles-pero-enfocables-corregir-folio-visor-de-evidencia) | Medium | Modales armados a mano (`fixed inset-0`) sin `role="dialog"`, sin Esc, sin foco atrapado y con controles invisibles pero enfocables (Corregir folio, visor de evidencia) | Administración y shell |
| [UIUX-35](#uiux-35--a6-ocho-<input-type=datetime-local>-nativos-en-prevención-en-vez-de-datetimepicker) | Medium | A6: ocho `<input type="datetime-local">` nativos en Prevención en vez de `DateTimePicker` | Escaneos transversales del repo |
| [UIUX-36](#uiux-36--íconos-y-texto-de-estado-con-color-warning-base-251-en-vez-de-ink-regla-8-de-appagentsmd) | Medium | Íconos y texto de estado con `--color-warning` base (2,5:1) en vez de `-ink` (regla 8 de app/AGENTS.md) | Escaneos transversales del repo |
| [UIUX-37](#uiux-37--gráficos-sin-alternativa-en-datos-ver-datos-seis-del-inicio-dos-de-pdtp-los-de-sellos-y-~15-de-combustibles-chartframe-no-tiene-prop-data) | Medium | Gráficos sin alternativa en datos («Ver datos»): seis del Inicio, dos de PDTP, los de Sellos y ~15 de Combustibles; `ChartFrame` no tiene prop `data` | Gráficos y tableros compartidos |
| [UIUX-38](#uiux-38--meta-de-ralentí-es-una-configuración-global-que-puede-cambiar-un-rol-de-una-sola-faena) | Medium | «Meta de ralentí» es una configuración global que puede cambiar un rol de una sola faena | Autorización visible |
| [UIUX-39](#uiux-39--la-ui-de-usuarios-oculta-a-quienes-tienen-permisos-admin*-directos-el-servidor-sólo-protege-al-rol-administrador) | Medium | La UI de Usuarios oculta a quienes tienen permisos `admin:*` directos; el servidor sólo protege al rol «administrador» | Autorización visible |
| [UIUX-40](#uiux-40--reportes-el-menú-exportar-excel-ofrece-10-informes-y-5-devuelven-403-a-quien-sólo-tiene-reportsview) | Medium | Reportes: el menú «Exportar Excel» ofrece 10 informes y 5 devuelven 403 a quien sólo tiene `reports:view` | Autorización visible |
| [UIUX-41](#uiux-41--el-opt-in-warehouseexport-se-esquiva-por-la-puerta-genérica-apireportesexporttipo=bodega_*) | Medium | El opt-in `warehouse:export` se esquiva por la puerta genérica `/api/reportes/export?tipo=bodega_*` | Autorización visible |
| [UIUX-42](#uiux-42--persistdraftsession-formdata-es-un-server-action-exportado-que-recibe-la-sesión-como-argumento) | Medium | `persistDraft(session, formData)` es un Server Action exportado que recibe la sesión como argumento | Autorización visible |
| [UIUX-43](#uiux-43--acciones-que-escriben-sin-recordaudit-tb3) | Medium | Acciones que escriben sin `recordAudit` (TB3) | Autorización visible |
| [UIUX-44](#uiux-44--columnas-de-datatable-es-un-dropdownmenu-con-casillas-dentro-el-teclado-no-puede-marcar-ninguna) | Medium | «Columnas» de `DataTable` es un `DropdownMenu` con casillas dentro: el teclado no puede marcar ninguna | Primitivos compartidos |
| [UIUX-45](#uiux-45--en-el-teléfono-no-existe-ningún-buscador-de-página-el-filtro-del-topbar-es-hidden-smflex) | Medium | En el teléfono no existe ningún buscador de página: el filtro del TopBar es `hidden sm:flex` | Primitivos compartidos |
| [UIUX-46](#uiux-46--select-abre-siempre-con-un-buscador-interno-que-roba-el-foco-13-px-aunque-la-lista-tenga-4-opciones) | Medium | `Select` abre siempre con un buscador interno que roba el foco (13 px) aunque la lista tenga 4 opciones | Primitivos compartidos |
| [UIUX-47](#uiux-47--confirmdialog-con-motivo-textarea-crudo-con-borde-de-1251-13-px-y-el-diálogo-se-puede-cerrar-con-la-acción-en-curso) | Medium | `ConfirmDialog` con motivo: textarea crudo con borde de 1,25:1, 13 px, y el diálogo se puede cerrar con la acción en curso | Primitivos compartidos |
| [UIUX-48](#uiux-48--el-buscador-por-url-filtersearchinput-25-pantallas-y-la-búsqueda-de-datatable-pisan-los-16-px-móviles-de-input-con-text-xs) | Medium | El buscador por URL (`FilterSearchInput`, 25 pantallas) y la búsqueda de `DataTable` pisan los 16 px móviles de `Input` con `text-xs` | Primitivos compartidos |
| [UIUX-49](#uiux-49--blancos-táctiles-por-debajo-de-44-px-en-el-cajón-de-navegación-las-opciones-de-select-el-calendario-y-la-casilla) | Medium | Blancos táctiles por debajo de 44 px en el cajón de navegación, las opciones de `Select`, el calendario y la casilla | Primitivos compartidos |
| [UIUX-50](#uiux-50--los-tamaños-de-escritorio-se-activan-por-ancho-sm-640-px-no-por-tipo-de-puntero-tablets-y-teléfonos-en-horizontal-reciben-controles-de-28–34-px) | Medium | Los tamaños «de escritorio» se activan por ancho (`sm`, 640 px), no por tipo de puntero: tablets y teléfonos en horizontal reciben controles de 28–34 px | Primitivos compartidos |
| [UIUX-51](#uiux-51--el-ⓘ-de-glosario-de-kpicard-es-un-<span>-sin-foco-ni-nombre-dentro-de-un-tooltip-el-teclado-el-tacto-y-el-lector-nunca-leen-la-definición) | Medium | El ⓘ de glosario de `KpiCard` es un `<span>` sin foco ni nombre dentro de un `Tooltip`: el teclado, el tacto y el lector nunca leen la definición | Primitivos compartidos |
| [UIUX-52](#uiux-52--la-paleta-de-comandos-ctrl-k-mueve-un-resaltado-que-ningún-lector-de-pantalla-percibe-sin-combobox-listbox-ni-aria-activedescendant) | Medium | La paleta de comandos (Ctrl K) mueve un resaltado que ningún lector de pantalla percibe: sin `combobox`, `listbox` ni `aria-activedescendant` | Primitivos compartidos |
| [UIUX-53](#uiux-53--los-errores-salen-en-toasts-de-5-s-349-llamadas-a-toasterror-y-desaparecen-sin-que-quien-opera-con-guantes-o-en-el-teléfono-los-haya-leído) | Medium | Los errores salen en toasts de 5 s (349 llamadas a `toast.error`) y desaparecen sin que quien opera con guantes o en el teléfono los haya leído | Primitivos compartidos |
| [UIUX-54](#uiux-54--combobox-48-usos-dibuja-su-campo-con-el-borde-de-hairline-1251-y-32-px-distinto-de-input-y-select) | Medium | `Combobox` (48 usos) dibuja su campo con el borde de hairline (1,25:1) y 32 px, distinto de `Input` y `Select` | Primitivos compartidos |
| [UIUX-55](#uiux-55--trece-gráficos-son-role=img-con-un-<svg-tabindex=0-role=application>-adentro-control-anidado-que-la-guarda-de-gráficos-no-ve) | Medium | Trece gráficos son `role="img"` con un `<svg tabindex="0" role="application">` adentro: control anidado que la guarda de gráficos no ve | Gráficos y tableros compartidos |
| [UIUX-56](#uiux-56--charterrorboundary-se-traga-el-fallo-no-llega-a-sentry-no-ofrece-reintento-y-promete-una-tabla-que-a-veces-no-existe-el-esqueleto-de-carga-no-se-anuncia) | Medium | `ChartErrorBoundary` se traga el fallo (no llega a Sentry), no ofrece reintento y promete una tabla que a veces no existe; el esqueleto de carga no se anuncia | Gráficos y tableros compartidos |
| [UIUX-57](#uiux-57--las-celdas-de-gráficos-del-inicio-se-reparten-con-una-presencia-que-no-coincide-con-las-condiciones-de-return-null-del-propio-gráfico-prevención-y-finanzas-dejan-columnas-vacías) | Medium | Las celdas de gráficos del Inicio se reparten con una «presencia» que no coincide con las condiciones de `return null` del propio gráfico: Prevención y Finanzas dejan columnas vacías | Gráficos y tableros compartidos |
| [UIUX-58](#uiux-58--los-gráficos-mensuales-del-inicio-no-marcan-el-mes-en-curso-facturación-y-convierten-sin-dato-y-los-meses-futuros-en-0-sst) | Medium | Los gráficos mensuales del Inicio no marcan el mes en curso (Facturación) y convierten «sin dato» y los meses futuros en 0 (SST) | Gráficos y tableros compartidos |
| [UIUX-59](#uiux-59--los-naranjos-y-el-ámbar-de-la-paleta-de-gráficos-signal-warning-se-usan-como-relleno-de-series-a-23–271-la-prueba-de-contraste-no-los-mide-y-varias-series-los-usan-como-categoría) | Medium | Los naranjos y el ámbar de la paleta de gráficos (`signal`, `warning`) se usan como relleno de series a 2,3–2,7:1, la prueba de contraste no los mide y varias series los usan como categoría | Gráficos y tableros compartidos |
| [UIUX-60](#uiux-60--descartar-datos-guardados-sin-enviar-cola-offline-se-ejecuta-con-un-clic-y-sin-confirmar) | Medium | «Descartar» datos guardados sin enviar (cola offline) se ejecuta con un clic y sin confirmar | Escaneos transversales del repo |
| [UIUX-61](#uiux-61--catálogo-de-estanques-el-estado-se-cambia-con-una-acción-que-descarta-su-resultado-sin-pendiente-sin-éxitoerror-sin-confirmación) | Medium | Catálogo de estanques: el estado se cambia con una acción que descarta su resultado (sin pendiente, sin éxito/error, sin confirmación) | Escaneos transversales del repo |
| [UIUX-62](#uiux-62--estado-de-cuenta-de-combustible-la-tabla-de-pagos-no-tiene-envoltorio-de-scroll-y-la-página-entera-se-desplaza-29-px-en-el-teléfono) | Medium | Estado de cuenta de combustible: la tabla de pagos no tiene envoltorio de scroll y la página entera se desplaza 29 px en el teléfono | Medición de ejecución del agente principal |
| [UIUX-63](#uiux-63--sectioncard-la-descripción-no-parte-palabras-y-un-nombre-de-archivo-largo-desborda-la-página-55-px-mantencionregistroshistoricosid) | Medium | `SectionCard`: la descripción no parte palabras y un nombre de archivo largo desborda la página 55 px (`/mantencion/registros/historicos/[id]`) | Medición de ejecución del agente principal |
| [UIUX-64](#uiux-64--vista-previa-de-documentos-sst-el-iframe-es-del-mismo-origen-pero-x-frame-options-deny-y-frame-ancestors-none-lo-bloquean-y-queda-una-caja-vacía-de-448-px) | Medium | Vista previa de documentos SST: el iframe es del mismo origen pero `X-Frame-Options: DENY` y `frame-ancestors 'none'` lo bloquean, y queda una caja vacía de 448 px | Medición de ejecución del agente principal |
| [UIUX-65](#uiux-65--los-desplegables-<summary>-hechos-a-mano-miden-16–32-px-de-alto-25-rutas-móviles-con-el-cabezal-de-avanzado-o-ver-más-bajo-44-px-17-de-ellas-bajo-24-px) | Medium | Los desplegables `<summary>` hechos a mano miden 16–32 px de alto: 25 rutas móviles con el cabezal de «Avanzado» o «Ver más» bajo 44 px, 17 de ellas bajo 24 px | Medición de ejecución del agente principal |
| [UIUX-66](#uiux-66--los-editores-de-roles-y-de-usuarios-muestran-claves-de-módulo-en-bruto-10-de-21-en-roles-14-de-21-en-usuarios-con-dos-mapas-distintos) | Medium | Los editores de roles y de usuarios muestran claves de módulo en bruto (10 de 21 en roles, 14 de 21 en usuarios) con dos mapas distintos | Administración y shell |
| [UIUX-67](#uiux-67--editar-los-permisos-de-un-rol-se-aplica-a-todos-sus-usuarios-sin-decir-a-cuántos-ni-mostrar-qué-cambia) | Medium | Editar los permisos de un rol se aplica a todos sus usuarios sin decir a cuántos ni mostrar qué cambia | Administración y shell |
| [UIUX-68](#uiux-68--el-log-de-auditoría-no-muestra-qué-cambió-se-corta-en-500-eventos-sin-avisarlo-y-envía-al-navegador-estados-que-no-dibuja) | Medium | El log de auditoría no muestra qué cambió, se corta en 500 eventos sin avisarlo y envía al navegador estados que no dibuja | Administración y shell |
| [UIUX-69](#uiux-69--plantillas-de-correo-vacío-no-ofrece-forma-de-restaurar-las-plantillas-base-la-acción-existe-pero-ninguna-pantalla-la-usa) | Medium | «Plantillas de correo» vacío no ofrece forma de restaurar las plantillas base (la acción existe pero ninguna pantalla la usa) | Administración y shell |
| [UIUX-70](#uiux-70--inventario-de-faena-dos-de-los-cuatro-tiles-no-filtran-al-subconjunto-que-cuentan-y-vence-se-muestra-como-fecha-iso-cruda) | Medium | Inventario de faena: dos de los cuatro tiles no filtran al subconjunto que cuentan y «Vence» se muestra como fecha ISO cruda | Administración y shell |
| [UIUX-71](#uiux-71--respaldos-la-configuración-se-carga-en-el-cliente-y-desaparece-si-falla-la-hora-utc-está-mal-descrita-los-cambios-no-se-auditan-y-los-errores-llegan-en-inglés) | Medium | Respaldos: la configuración se carga en el cliente y desaparece si falla, la «hora UTC» está mal descrita, los cambios no se auditan y los errores llegan en inglés | Administración y shell |
| [UIUX-72](#uiux-72--folios-la-serie-de-guías-gdi-se-muestra-como-año-0-y-su-próximo-código-gdi-0-0063-no-es-el-que-emite-el-sistema-gdi-000063) | Medium | Folios: la serie de guías GDI se muestra como «Año 0» y su «Próximo código» (`GDI-0-0063`) no es el que emite el sistema (`GDI-000063`) | Administración y shell |
| [UIUX-73](#uiux-73--las-listas-paginadas-en-servidor-ordenan-sólo-la-página-cargada-pero-la-cabecera-sugiere-un-orden-global) | Medium | Las listas paginadas en servidor ordenan sólo la página cargada, pero la cabecera sugiere un orden global | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-74](#uiux-74--las-señales-de-cabecera-urgencia-crítica-facturación-pendiente-no-existen-bajo-1024-px) | Medium | Las señales de cabecera («Urgencia crítica», «Facturación pendiente») no existen bajo 1024 px | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-75](#uiux-75--documentchainstrip-expediente-tiene-objetivos-táctiles-de-17–21-px-en-las-fichas-de-solicitud-oc-y-recepción) | Medium | `DocumentChainStrip` (expediente) tiene objetivos táctiles de 17–21 px en las fichas de solicitud, OC y recepción | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-76](#uiux-76--la-ficha-de-oc-deja-la-acción-siguiente-emitir-registrar-recepción-adjuntar-factura-bajo-todo-el-contenido-en-móvil) | Medium | La ficha de OC deja la acción siguiente (Emitir, Registrar recepción, Adjuntar factura) bajo todo el contenido en móvil | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-77](#uiux-77--un-enlace-de-recuperación-vencido-o-usado-termina-en-el-404-en-inglés-de-next-sin-salida) | Medium | Un enlace de recuperación vencido o usado termina en el 404 en inglés de Next, sin salida | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-78](#uiux-78--comprasdte-la-emisión-sale-como-texto-iso-el-filtro-tipo-no-se-ve-ni-se-puede-quitar-y-las-filas-sin-vínculodiscrepancia-no-dicen-qué-hacer) | Medium | `/compras/dte`: la emisión sale como texto ISO, el filtro `tipo` no se ve ni se puede quitar y las filas «Sin vínculo»/«Discrepancia» no dicen qué hacer | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-79](#uiux-79--aprobaciones-los-formularios-inline-no-anuncian-el-error-no-usan-field-y-el-campo-de-cantidad-mide-28-px-un-grupo-de-1-ítem-ofrece-tres-vías-para-aprobar) | Medium | Aprobaciones: los formularios inline no anuncian el error, no usan `Field` y el campo de cantidad mide 28 px; un grupo de 1 ítem ofrece tres vías para aprobar | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-80](#uiux-80--contraseña-con-espacios-al-borde-el-registro-y-el-restablecimiento-la-aceptan-y-el-inicio-de-sesión-la-recorta-así-que-la-cuenta-queda-inaccesible) | Medium | Contraseña con espacios al borde: el registro y el restablecimiento la aceptan y el inicio de sesión la recorta, así que la cuenta queda inaccesible | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-81](#uiux-81--facturación-acciones-por-fila-como-3–4-enlaces-de-texto-text-xs-la-acción-de-cobro-oculta-en-un-menú-y-los-grupos-de-cobranza-como-chips-caseros-que-empujan-historial) | Medium | Facturación: acciones por fila como 3–4 enlaces de texto `text-xs`, la acción de cobro oculta en un menú y los grupos de Cobranza como chips caseros que empujan historial | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-82](#uiux-82--seguimiento-el-botón-más-filtros-no-lleva-contador-los-controles-miden-36-px-en-móvil-y-la-hoja-de-filtros-es-una-copia-del-patrón-de-filtertoolbar) | Medium | Seguimiento: el botón «Más filtros» no lleva contador, los controles miden 36 px en móvil y la hoja de filtros es una copia del patrón de `FilterToolbar` | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-83](#uiux-83--registrar-movimiento-muestra-el-error-crudo-del-navegador-failed-to-fetch-y-no-ofrece-reintentar-al-cargar-los-productos-de-la-faena) | Medium | «Registrar movimiento» muestra el error crudo del navegador («Failed to fetch») y no ofrece reintentar al cargar los productos de la faena | Bodega, TI, Flota y Control operacional |
| [UIUX-84](#uiux-84--documentos-de-bodega-muestra-el-producto-sin-talla-y-repite-la-clave-react-productname-en-el-detalle-del-conteo) | Medium | «Documentos de bodega» muestra el producto sin talla y repite la clave React `productName` en el detalle del conteo | Bodega, TI, Flota y Control operacional |
| [UIUX-85](#uiux-85--conteo-físico-la-cifra-que-se-teclea-en-el-teléfono-mide-32-px-la-regla-es-≥-44-px-porque-la-clase-local-pisa-el-alto-del-primitivo) | Medium | Conteo físico: la cifra que se teclea en el teléfono mide 32 px (la regla es ≥ 44 px) porque la clase local pisa el alto del primitivo | Bodega, TI, Flota y Control operacional |
| [UIUX-86](#uiux-86--bodega-en-el-teléfono-pestañas-de-35-px-chips-de-cobertura-de-32-px-menú-de-fila-de-22–41-px-de-ancho-y-nombre-del-producto-de-19-px-de-alto) | Medium | Bodega en el teléfono: pestañas de 35 px, chips de cobertura de 32 px, menú de fila de 22–41 px de ancho y nombre del producto de 19 px de alto | Bodega, TI, Flota y Control operacional |
| [UIUX-87](#uiux-87--bodegaguias-en-el-teléfono-la-primera-guía-por-confirmar-queda-a-1158-px-bajo-dos-gráficos-de-análisis-y-tres-filas-de-filtros) | Medium | `/bodega/guias`: en el teléfono la primera guía por confirmar queda a 1.158 px, bajo dos gráficos de análisis y tres filas de filtros | Bodega, TI, Flota y Control operacional |
| [UIUX-88](#uiux-88--una-carga-pendiente-no-se-puede-reintentar-ni-ver-sólo-hay-un-contador-gris-de-14-px-y-el-formulario-se-reinicia) | Medium | Una carga «pendiente» no se puede reintentar ni ver: sólo hay un contador gris de 14 px y el formulario se reinicia | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-89](#uiux-89--interruptor-activa-de-las-reglas-de-detección-sin-manejo-de-fallo-de-red-queda-bloqueado-mostrando-un-estado-que-no-se-guardó-y-sin-confirmación) | Medium | Interruptor «Activa» de las reglas de detección: sin manejo de fallo de red (queda bloqueado mostrando un estado que no se guardó) y sin confirmación | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-90](#uiux-90--vincular-una-patente-equipo-o-faena-en-la-ficha-de-un-archivo-importado-select-sin-búsqueda-ni-identidad-sin-confirmación-y-con-efecto-permanente) | Medium | «Vincular» una patente, equipo o faena en la ficha de un archivo importado: `Select` sin búsqueda ni identidad, sin confirmación y con efecto permanente | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-91](#uiux-91--revisión-de-copec-lista-truncada-a-25-sin-decirlo-hay-92-abiertas-sin-agrupar-y-de-a-una-con-diálogo-y-motivo-obligatorio) | Medium | Revisión de Copec: lista truncada a 25 sin decirlo (hay 92 abiertas), sin agrupar y de a una con diálogo y motivo obligatorio | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-92](#uiux-92--los-importadores-de-combustible-traen-tres-zonas-de-carga-propias-duplicando-filedropzone-y-las-dos-primeras-no-muestran-el-foco-del-teclado) | Medium | Los importadores de Combustible traen tres zonas de carga propias, duplicando `FileDropzone`, y las dos primeras no muestran el foco del teclado | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-93](#uiux-93--importar-facturas-en-excel-crea-vehículos-proveedores-y-faenas-sin-decir-cuántos-y-con-colores-literales-fechas-iso-y-mensajes-de-error-crudos) | Medium | «Importar facturas en Excel» crea vehículos, proveedores y faenas sin decir cuántos y con colores literales, fechas ISO y mensajes de error crudos | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-94](#uiux-94--ajustes-las-tablas-de-puntos-de-carga-y-reglas-min-w-860px-no-caben-en-el-área-de-contenido-a-1440-px-el-botón-generar-qr-queda-cortado-y-hay-scroll-horizontal-ninguna-de-las-tablas-de-ajustes-tiene-versión-de-tarjetas-en-móvil) | Medium | Ajustes: las tablas de Puntos de carga y Reglas (`min-w-[860px]`) no caben en el área de contenido a 1440 px: el botón «Generar QR» queda cortado y hay scroll horizontal; ninguna de las tablas de Ajustes tiene versión de tarjetas en móvil | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-95](#uiux-95--pwa-de-terreno-el-conductor-y-el-supervisor-de-la-carga-anterior-reaparecen-como-verificado-en-la-carga-siguiente) | Medium | PWA de terreno: el conductor (y el supervisor) de la carga anterior reaparecen como «Verificado» en la carga siguiente | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-96](#uiux-96--switch-compartido-objetivo-de-36×20-px-y-sin-indicador-de-foco-de-teclado-22-interruptores-en-reglas-de-detección-también-los-de-los-diálogos-de-integraciones) | Medium | `Switch` compartido: objetivo de 36×20 px y sin indicador de foco de teclado (22 interruptores en Reglas de detección; también los de los diálogos de Integraciones) | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-97](#uiux-97--las-frases-de-periodo-salen-sin-preposición-aún-no-hay-cargas-diciembre) | Medium | Las frases de periodo salen sin preposición: «Aún no hay cargas diciembre» | Combustibles (resto) |
| [UIUX-98](#uiux-98--ficha-de-factura-registrar-y-eliminar-son-handlers-imperativos-sin-estado-pendiente-el-diálogo-de-eliminar-muestra-el-ispending-de-otra-acción) | Medium | Ficha de factura: «Registrar» y «Eliminar» son handlers imperativos sin estado pendiente; el diálogo de eliminar muestra el `isPending` de otra acción | Combustibles (resto) |
| [UIUX-99](#uiux-99--panel-de-combustible-al-iniciar-cada-mes-la-tira-de-cifras-de-consumo-se-vuelve-cuatro-frases-largas-apiladas-y-el-paso-2-repite-su-cifra) | Medium | Panel de combustible al iniciar cada mes: la tira de cifras de «Consumo» se vuelve cuatro frases largas apiladas, y el paso 2 repite su cifra | Combustibles (resto) |
| [UIUX-100](#uiux-100--cuadratura-›-sellos-vistas-vacías-sin-acción-exportar-excel-activo-sin-filas-y-cifras-de-alerta-sin-destino) | Medium | Cuadratura › Sellos: vistas vacías sin acción, «Exportar Excel» activo sin filas y cifras de alerta sin destino | Combustibles (resto) |
| [UIUX-101](#uiux-101--tablas-anchas-que-se-salen-del-pozo-a-1440-px-en-facturas-total-y-estado-quedan-fuera-de-pantalla) | Medium | Tablas anchas que se salen del pozo a 1440 px: en Facturas «Total» y «Estado» quedan fuera de pantalla | Combustibles (resto) |
| [UIUX-102](#uiux-102--en-seguimiento-el-filtro-por-regla-regla=-sólo-se-alcanza-desde-un-<details>-cerrado-bajo-la-lista-de-hasta-50-grupos) | Medium | «En seguimiento»: el filtro por regla (`?regla=`) sólo se alcanza desde un `<details>` cerrado bajo la lista de hasta 50 grupos | Combustibles (resto) |
| [UIUX-103](#uiux-103--en-móvil-la-cabecera-y-los-filtros-empujan-la-primera-tarjeta-bajo-el-pliegue-el-ícono-qué-significa-queda-solo-en-una-fila) | Medium | En móvil la cabecera y los filtros empujan la primera tarjeta bajo el pliegue; el ícono «¿Qué significa?» queda solo en una fila | Combustibles (resto) |
| [UIUX-104](#uiux-104--cuadratura-de-estanques-la-misma-cantidad-se-escribe-con-0-y-con-1-decimal-el-signo-aparece-sólo-en-un-lado-y-la-cifra-de-la-diferencia-se-parte-en-dos-líneas) | Medium | Cuadratura de estanques: la misma cantidad se escribe con 0 y con 1 decimal, el signo aparece sólo en un lado y la cifra de la diferencia se parte en dos líneas | Combustibles (resto) |
| [UIUX-105](#uiux-105--la-tecla-r-marca-el-registro-como-revisado-desde-cualquier-parte-de-la-página-sin-confirmar-sin-deshacer-y-sin-forma-de-apagarla) | Medium | La tecla «R» marca el registro como revisado desde cualquier parte de la página, sin confirmar, sin deshacer y sin forma de apagarla | Mantención y PWA del mecánico |
| [UIUX-106](#uiux-106--la-app-del-mecánico-dice-necesitas-señal-para-entrar-cuando-la-plataforma-sólo-está-lenta-la-sonda-de-5-s-decide-y-no-se-intenta-registrar-el-teléfono) | Medium | La app del mecánico dice «Necesitas señal para entrar» cuando la plataforma sólo está lenta: la sonda de 5 s decide y no se intenta registrar el teléfono | Mantención y PWA del mecánico |
| [UIUX-107](#uiux-107--en-la-correctiva-la-x-de-una-foto-del-trabajo-la-borra-al-instante-sin-deshacer-y-la-deja-sin-respaldo) | Medium | En la correctiva, la «X» de una foto del trabajo la borra al instante (sin deshacer) y la deja sin respaldo | Mantención y PWA del mecánico |
| [UIUX-108](#uiux-108--en-equipos-a-1440-px-la-columna-de-acciones-crear-ot-ver-ot-…-queda-cortada-57-px-y-la-que-la-empuja-estimación-gps-trae-—-en-48-de-50-filas) | Medium | En Equipos a 1440 px la columna de acciones («Crear OT» / «Ver OT-…») queda cortada 57 px, y la que la empuja, «Estimación GPS», trae «—» en 48 de 50 filas | Mantención y PWA del mecánico |
| [UIUX-109](#uiux-109--una-foto-de-respaldo-que-no-carga-se-trata-mal-sin-respaldo-en-el-detalle-del-registro-texto-desbordado-y-visor-roto-y-como-sin-foto-en-alerta-en-el-panel-contra-la-cifra-de-su-propia-tira) | Medium | Una foto de respaldo que no carga se trata mal: sin respaldo en el detalle del registro (texto desbordado y visor roto) y como «Sin foto» en alerta en el Panel, contra la cifra de su propia tira | Mantención y PWA del mecánico |
| [UIUX-110](#uiux-110--en-el-inicio-de-la-app-le-toca-mantención-pinta-la-etiqueta-vencida-encima-del-texto-que-dice-cuánto-está-vencido) | Medium | En el inicio de la app, «Le toca mantención» pinta la etiqueta «Vencida» encima del texto que dice cuánto está vencido | Mantención y PWA del mecánico |
| [UIUX-111](#uiux-111--prevencionpdtpactividades-abre-con-cinco-filas-de-controles-antes-de-la-primera-actividad-muro-de-filtros) | Medium | /prevencion/pdtp/actividades abre con cinco filas de controles antes de la primera actividad (muro de filtros) | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-112](#uiux-112--ppa-la-tira-de-pestañas-mezcla-dos-dimensiones-resultado-y-estado-y-los-contadores-no-suman-dos-pestañas-sin-contador) | Medium | PPA: la tira de pestañas mezcla dos dimensiones (resultado y estado) y los contadores no suman; dos pestañas sin contador | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-113](#uiux-113--ppa-resultado-y-estado-repiten-el-mismo-dato-en-90-%-de-las-filas-tb2-y-cada-fila-son-seis-enlaces-idénticos) | Medium | PPA: «Resultado» y «Estado» repiten el mismo dato en 90 % de las filas (TB2) y cada fila son seis enlaces idénticos | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-114](#uiux-114--permisos-de-trabajo-lista-tiles-por-estado-y-select-de-estado-representan-la-misma-dimensión-columna-loto-vacía-en-95-%) | Medium | Permisos de trabajo (lista): tiles por estado y Select de estado representan la misma dimensión; columna LOTO vacía en 95 % | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-115](#uiux-115--ficha-de-permiso-botones-de-fila-con-el-mismo-nombre-jerarquía-invertida-en-la-cabecera-y-estado-duplicado) | Medium | Ficha de permiso: botones de fila con el mismo nombre, jerarquía invertida en la cabecera y «Estado» duplicado | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-116](#uiux-116--a-demanda-y-por-evento-el-tile-vencidas-6-contradice-la-lista-vacía-dos-tiles-muestran-0-pelado-y-el-botón-primario-está-deshabilitado-sin-explicar-por-qué) | Medium | «A demanda y por evento»: el tile «Vencidas 6» contradice la lista vacía, dos tiles muestran «0» pelado y el botón primario está deshabilitado sin explicar por qué | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-117](#uiux-117--evaluaciones-sst-checklist-botones-de-respuesta-propios-de-32-px-con-borde-hairline-mientras-la-captura-de-inspecciones-ya-usa-choicecardgroup-de-44-px) | Medium | Evaluaciones SST (checklist): botones de respuesta propios de 32 px con borde hairline, mientras la captura de Inspecciones ya usa `ChoiceCardGroup` de 44 px | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-118](#uiux-118--evaluaciones-sst-cumplimiento-1000-%-junto-a-avance-48-%-decimales-con-punto-y-pluralización-ítemsbrechas) | Medium | Evaluaciones SST: «Cumplimiento 100.0 %» junto a «Avance 48 %», decimales con punto y pluralización «ítem(s)»/«brecha(s)» | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-119](#uiux-119--formularios-pdtp-<input>-crudos-dentro-de-field-sin-focoerror-del-primitivo-sin-mensaje-por-campo-y-un-diálogo-de-motivo-que-reimplementa-confirmdialog) | Medium | Formularios PDTP: `<input>` crudos dentro de `Field` (sin foco/error del primitivo, sin mensaje por campo) y un diálogo de motivo que reimplementa `ConfirmDialog` | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-120](#uiux-120--ficha-del-programa-pdtp-seis-bloques-apilados-antes-de-las-actividades-jerga-de-sistema-libro-de-cumplimiento-reintento-mensaje-de-error-crudo-y-título-largo-que-trunca-la-miga) | Medium | Ficha del programa PDTP: seis bloques apilados antes de las actividades, jerga de sistema («Libro de cumplimiento», «reintento», mensaje de error crudo) y título largo que trunca la miga | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-121](#uiux-121--aplicabilidad-por-faena-texto-&lt-literal-en-la-insignia-botones-de-ícono-sin-etiqueta-y-columna-estado-faena-repetida) | Medium | Aplicabilidad por faena: texto «&lt;» literal en la insignia, botones de ícono sin etiqueta y columna «Estado faena» repetida | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-122](#uiux-122--panel-de-seguimiento-del-ppa-las-validaciones-se-avisan-sólo-con-toast-sin-field-error-y-con-umbrales-de-35-caracteres-distintos-del-umbral-único-del-repositorio) | Medium | Panel de seguimiento del PPA: las validaciones se avisan sólo con toast (sin `Field error`) y con umbrales de 3/5 caracteres distintos del umbral único del repositorio | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-123](#uiux-123--evaluaciones-sst-lista-corta-en-50-trabajadores-sin-avisar-ni-paginar-la-búsqueda-del-topbar-no-filtra-y-no-hay-tarjeta-móvil) | Medium | Evaluaciones SST (lista): corta en 50 trabajadores sin avisar ni paginar, la búsqueda del TopBar no filtra y no hay tarjeta móvil | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-124](#uiux-124--ppa-público-sin-red-verificar-rut-falla-con-un-mensaje-genérico-y-nada-guía-a-la-identificación-manual) | Medium | PPA público: sin red, «Verificar RUT» falla con un mensaje genérico y nada guía a la identificación manual | Prevención 2 (resto, formularios públicos) |
| [UIUX-125](#uiux-125--formularios-públicos-de-faena-con-blancos-de-19–24-px-en-vez-de-≥-44-px) | Medium | Formularios públicos de faena con blancos de 19–24 px en vez de ≥ 44 px | Prevención 2 (resto, formularios públicos) |
| [UIUX-126](#uiux-126--capa-el-buscador-filtra-sólo-las-50-filas-de-la-página-y-vencida-se-dice-sólo-con-color) | Medium | CAPA: el buscador filtra sólo las 50 filas de la página y «vencida» se dice sólo con color | Prevención 2 (resto, formularios públicos) |
| [UIUX-127](#uiux-127--incidentes-la-alerta-de-plazo-vencido-no-llega-a-la-fila-y-la-tarjeta-móvil-lleva-seis-datos-más-un-botón-ver) | Medium | Incidentes: la alerta de plazo vencido no llega a la fila y la tarjeta móvil lleva seis datos más un botón «Ver» | Prevención 2 (resto, formularios públicos) |
| [UIUX-128](#uiux-128--emergencias-la-paginación-recarga-la-página-completa-y-el-inventario-de-equipos-vencidos-no-lleva-a-ningún-lado) | Medium | Emergencias: la paginación recarga la página completa y el inventario de equipos vencidos no lleva a ningún lado | Prevención 2 (resto, formularios públicos) |
| [UIUX-129](#uiux-129--solicitudes-de-derechos-arco-hasta-cinco-botones-por-fila-y-el-plazo-legal-no-se-señala) | Medium | Solicitudes de derechos (ARCO): hasta cinco botones por fila y el plazo legal no se señala | Prevención 2 (resto, formularios públicos) |
| [UIUX-130](#uiux-130--auditoría-de-accesos-sensibles-el-actor-es-un-id-la-acción-y-el-dominio-son-códigos-y-no-hay-estado-vacío) | Medium | Auditoría de accesos sensibles: el «actor» es un ID, la acción y el dominio son códigos y no hay estado vacío | Prevención 2 (resto, formularios públicos) |
| [UIUX-131](#uiux-131--alcotest-y-cgrd-un-fallo-de-red-en-el-diálogo-se-traga-el-error-fecha-hora-nativa-en-vez-de-datetimepicker) | Medium | Alcotest y CGRD: un fallo de red en el diálogo se traga el error; fecha-hora nativa en vez de `DateTimePicker` | Prevención 2 (resto, formularios públicos) |
| [UIUX-132](#uiux-132--reportar-incidente-autenticado-formulario-largo-para-una-captura-rápida-etiquetas-sin-field-y-obligatorios-sin-marca) | Medium | Reportar incidente (autenticado): formulario largo para una «captura rápida», etiquetas sin `Field` y obligatorios sin marca | Prevención 2 (resto, formularios públicos) |
| [UIUX-133](#uiux-133--indicadores-de-daño-materialambiental-gráficos-con-colores-de-estado-como-categorías-25–271-y-sin-ver-datos) | Medium | Indicadores de daño material/ambiental: gráficos con colores de estado como categorías (2,5–2,7:1) y sin «Ver datos» | Prevención 2 (resto, formularios públicos) |
| [UIUX-134](#uiux-134--higiene-columnas-que-repiten-el-mismo-valor-en-todas-las-filas-y-un-ciclo-vencido-que-la-fila-llama-pendiente) | Medium | Higiene: columnas que repiten el mismo valor en todas las filas y un ciclo vencido que la fila llama «Pendiente» | Prevención 2 (resto, formularios públicos) |
| [UIUX-135](#uiux-135--ficha-de-capa-prioridad-conciliación-eficacia-y-tipo-de-cambio-salen-como-enum-crudo-y-la-fecha-en-iso) | Medium | Ficha de CAPA: prioridad, conciliación, eficacia y tipo de cambio salen como enum crudo y la fecha en ISO | Prevención 2 (resto, formularios públicos) |
| [UIUX-136](#uiux-136--mapa-de-riesgos-marcadores-de-16-px-dentro-de-un-role=button-y-nivel-de-riesgo-sólo-por-color-sin-leyenda) | Medium | Mapa de riesgos: marcadores de 16 px dentro de un `role="button"` y nivel de riesgo sólo por color, sin leyenda | Prevención 2 (resto, formularios públicos) |
| [UIUX-137](#uiux-137--insignias-de-estado-armadas-a-mano-<span-class=rounded-full-bg-…-tint>-en-vez-de-badgestatebadgemetabadge) | Low | Insignias de estado armadas a mano (`<span class="rounded-full bg-…-tint">`) en vez de `Badge`/`StateBadge`/`MetaBadge` | Escaneos transversales del repo |
| [UIUX-138](#uiux-138--vistas-de-impresión-mandan-a-login-a-quien-ya-tiene-sesión-pero-no-el-permiso-printtrigger-copiado-cinco-veces) | Low | Vistas de impresión mandan a `/login` a quien ya tiene sesión pero no el permiso; `PrintTrigger` copiado cinco veces | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-139](#uiux-139--enlaces-de-descarga-de-excel-armados-a-mano-<a-download>-y-blob-con-seis-rótulos-distintos-fuera-de-exportbuttonexportlink) | Low | Enlaces de descarga de Excel armados a mano (`<a download>` y Blob) con seis rótulos distintos, fuera de `ExportButton`/`ExportLink` | Escaneos transversales del repo |
| [UIUX-140](#uiux-140--error-de-react-en-consola-al-abrir-fuentes-de-datos-each-child-in-a-list-should-have-a-unique-key-copecsyncstatus) | Low | Error de React en consola al abrir Fuentes de datos: «Each child in a list should have a unique key» (`CopecSyncStatus`) | Escaneos transversales del repo |
| [UIUX-141](#uiux-141--filtros-que-no-usan-routerreplaceurl-{-scroll-false-}-ppa-replace-sin-scrollfalse-doble-consulta-y-pendientes-paginación-con-push) | Low | Filtros que no usan `router.replace(url, { scroll: false })`: PPA (replace sin `scroll:false`, doble consulta) y Pendientes (paginación con `push`) | Escaneos transversales del repo |
| [UIUX-142](#uiux-142--colores-literales-oklch-hex-y-peso-700-en-íconos-de-archivo-mapa-gps-y-pantallas-públicas) | Low | Colores literales (`oklch()`, hex) y peso 700 en íconos de archivo, mapa GPS y pantallas públicas | Escaneos transversales del repo |
| [UIUX-143](#uiux-143--acciones-exportadas-sin-ninguna-comprobación-código-muerto-alcanzable) | Low | Acciones exportadas sin ninguna comprobación (código muerto alcanzable) | Autorización visible |
| [UIUX-144](#uiux-144--cada-tabla-es-una-parada-de-tab-y-un-landmark-tabla-con-desplazamiento-horizontal-aunque-no-desborde) | Low | Cada tabla es una parada de Tab y un landmark «Tabla con desplazamiento horizontal» aunque no desborde | Primitivos compartidos |
| [UIUX-145](#uiux-145--los-atajos-de-una-sola-tecla-y-n-no-se-pueden-apagar-y-n-sólo-existe-en-la-rama-lista-vacía-de-solicitudes) | Low | Los atajos de una sola tecla (`/` y `n`) no se pueden apagar y `n` sólo existe en la rama «lista vacía» de Solicitudes | Primitivos compartidos |
| [UIUX-146](#uiux-146--statebadgemetabadge-muestran-el-valor-crudo-del-enum-cuando-el-estado-no-está-en-el-mapa) | Low | `StateBadge`/`MetaBadge` muestran el valor crudo del enum cuando el estado no está en el mapa | Primitivos compartidos |
| [UIUX-147](#uiux-147--exportdialog-usa-el-ícono-de-filtro-funnel-en-descargar-y-rótulos-locales-en-vez-de-field) | Low | `ExportDialog` usa el ícono de filtro (`Funnel`) en «Descargar» y rótulos locales en vez de `Field` | Primitivos compartidos |
| [UIUX-148](#uiux-148--la-campana-de-notificaciones-muestra-sin-notificaciones-cuando-la-consulta-falla-y-revierte-en-silencio-marcar-todas-leídas) | Low | La campana de notificaciones muestra «Sin notificaciones» cuando la consulta falla y revierte en silencio «Marcar todas leídas» | Primitivos compartidos |
| [UIUX-149](#uiux-149--primitivos-documentados-que-no-existen-o-no-hacen-lo-que-dice-la-documentación-errorstate-rowactions-icon-mobile) | Low | Primitivos documentados que no existen o no hacen lo que dice la documentación (`ErrorState`, `RowActions`, `icon-mobile`) | Primitivos compartidos |
| [UIUX-150](#uiux-150--estados-compartidos-silenciosos-la-carga-de-datatable-el-cambio-de-página-y-el-error-de-ruta-no-se-anuncian) | Low | Estados compartidos silenciosos: la carga de `DataTable`, el cambio de página y el error de ruta no se anuncian | Primitivos compartidos |
| [UIUX-151](#uiux-151--la-barra-superior-mezcla-alturas-de-28-30-32-y-34-px-y-la-miga-de-pan-sólo-existe-desde-1280-px) | Low | La barra superior mezcla alturas de 28, 30, 32 y 34 px y la miga de pan sólo existe desde 1280 px | Primitivos compartidos |
| [UIUX-152](#uiux-152--el-filtro-de-la-topbar-muestra-dos-×-la-nativa-de-chrome-y-la-propia-y-la-propia-mide-16×16-px) | Low | El filtro de la TopBar muestra dos «×» (la nativa de Chrome y la propia) y la propia mide 16×16 px | Primitivos compartidos |
| [UIUX-153](#uiux-153--en-el-teléfono-columnas-sigue-visible-y-no-cambia-nada-las-tarjetas-móviles-ignoran-la-visibilidad-de-columnas) | Low | En el teléfono «Columnas» sigue visible y no cambia nada: las tarjetas móviles ignoran la visibilidad de columnas | Primitivos compartidos |
| [UIUX-154](#uiux-154--summarybar-un-valor-en-texto-como-$116076702-o-04-%-se-atenúa-como-si-fuera-cero-y-su-tone-se-pierde) | Low | `SummaryBar`: un valor en texto como «$116.076.702» o «0,4 %» se atenúa como si fuera cero y su `tone` se pierde | Gráficos y tableros compartidos |
| [UIUX-155](#uiux-155--bajo-daltonismo-pares-de-la-paleta-quedan-casi-idénticos-success≈danger-en-protanopia-signal≈warning-chart-1≈chart-6-y-la-prueba-mide-sólo-el-matiz-de-oklch) | Low | Bajo daltonismo, pares de la paleta quedan casi idénticos (`success`≈`danger` en protanopia, `signal`≈`warning`, `chart-1`≈`chart-6`) y la prueba mide sólo el matiz de OKLCH | Gráficos y tableros compartidos |
| [UIUX-156](#uiux-156--compositiondonutchart-dibuja-una-dona-de-3-a-8-partes-colorea-por-orden-de-tamaño-el-mismo-estado-cambia-de-color-y-recicla-los-seis-colores) | Low | `CompositionDonutChart` dibuja una dona de 3 a 8 partes, colorea por orden de tamaño (el mismo estado cambia de color) y recicla los seis colores | Gráficos y tableros compartidos |
| [UIUX-157](#uiux-157--debtagingchart-pinta-sus-tramos-con-una-rampa-propia-rojo-sobre-blanco-en-oklch-en-vez-de-agingcolor-los-tres-tramos-más-recientes-quedan-bajo-31) | Low | `DebtAgingChart` pinta sus tramos con una rampa propia (rojo sobre blanco, en OKLCH) en vez de `agingColor`: los tres tramos más recientes quedan bajo 3:1 | Gráficos y tableros compartidos |
| [UIUX-158](#uiux-158--rankedlist-la-barra-de-fondo-cruza-el-valor-y-el-detalle-y-el-estado-goodwarnbad-sólo-se-dice-a-lectores-de-pantalla) | Low | `RankedList`: la barra de fondo cruza el valor y el detalle, y el estado `good/warn/bad` sólo se dice a lectores de pantalla | Gráficos y tableros compartidos |
| [UIUX-159](#uiux-159--barrankingchart-el-clic-con-ctrlcmd-o-botón-central-navega-en-la-misma-pestaña-y-dos-rótulos-que-coinciden-tras-truncar-a-22-caracteres-se-pisan) | Low | `BarRankingChart`: el clic con Ctrl/Cmd o botón central navega en la misma pestaña, y dos rótulos que coinciden tras truncar a 22 caracteres se pisan | Gráficos y tableros compartidos |
| [UIUX-160](#uiux-160--sólo-los-tableros-cargan-sus-gráficos-con-lazychart-4-pantallas-importan-los-suyos-estáticamente-y-9-usan-nextdynamic-crudo-sin-boundary-otras-5-lo-agregan-a-mano-la-guarda-no-lo-verifica) | Low | Sólo los tableros cargan sus gráficos con `lazyChart`: 4 pantallas importan los suyos estáticamente y 9 usan `next/dynamic` crudo sin boundary (otras 5 lo agregan a mano); la guarda no lo verifica | Gráficos y tableros compartidos |
| [UIUX-161](#uiux-161--información-que-sólo-existe-en-un-tooltip-de-radix-o-en-un-title-no-se-abre-con-un-toque-ni-con-el-teclado-en-los-tableros) | Low | Información que sólo existe en un tooltip de Radix o en un `title`: no se abre con un toque ni con el teclado en los tableros | Gráficos y tableros compartidos |
| [UIUX-162](#uiux-162--enlaces-de-leyenda-celdas-y-filas-de-ranking-de-32–40-px-en-el-teléfono) | Low | Enlaces de leyenda, celdas y filas de ranking de 32–40 px en el teléfono | Gráficos y tableros compartidos |
| [UIUX-163](#uiux-163--exportar-excel-del-tablero-habilitado-con-un-libro-incompleto-mientras-cargan-los-gráficos-y-deshabilitado-con-un-motivo-que-miente) | Low | «Exportar Excel» del tablero: habilitado con un libro incompleto mientras cargan los gráficos y deshabilitado con un motivo que miente | Gráficos y tableros compartidos |
| [UIUX-164](#uiux-164--a5-en-analitica-el-gasto-en-combustible-está-en-un-tile-en-gasto-por-tipo-en-la-frase-de-resumen-y-en-el-pareto) | Low | A5 en `/analitica`: el gasto en combustible está en un tile, en «Gasto por tipo», en la frase de resumen y en el Pareto | Gráficos y tableros compartidos |
| [UIUX-165](#uiux-165--<input-type=time>-type=date-nativos-sin-primitivo-de-hora-un-formulario-público-con-fecha-nativa) | Low | `<input type="time">` / `type="date"` nativos sin primitivo de hora; un formulario público con fecha nativa | Escaneos transversales del repo |
| [UIUX-166](#uiux-166--relojes-de-fecha-locales-new-date-del-navegadorservidor-como-hoy-año-o-mes-y-reimplementaciones-de-todayinchile) | Low | Relojes de fecha locales: `new Date()` del navegador/servidor como «hoy», año o mes, y reimplementaciones de `todayInChile()` | Escaneos transversales del repo |
| [UIUX-167](#uiux-167--tamaños-de-texto-literales-fuera-de-la-escala-text-13px-text-28px-text-1375rem…) | Low | Tamaños de texto literales fuera de la escala (`text-[13px]`, `text-[28px]`, `text-[1.375rem]`…) | Escaneos transversales del repo |
| [UIUX-168](#uiux-168--peso-700-tracking-*-e-itálica-fuera-del-sistema-en-superficies-sueltas) | Low | Peso 700, `tracking-*` e itálica fuera del sistema en superficies sueltas | Escaneos transversales del repo |
| [UIUX-169](#uiux-169--paleta-tailwind-por-defecto-bg-white-y-variantes-dark-en-pantallas-de-la-app) | Low | Paleta Tailwind por defecto, `bg-white` y variantes `dark:` en pantallas de la app | Escaneos transversales del repo |
| [UIUX-170](#uiux-170--superficies-tipo-tarjeta-escritas-a-mano-137-en-vez-de-card-tres-convenciones-de-bordesombra) | Low | Superficies tipo tarjeta escritas a mano (137) en vez de `Card`; tres convenciones de borde/sombra | Escaneos transversales del repo |
| [UIUX-171](#uiux-171--spinners-propios-y-no-loading-de-button) | Low | Spinners propios y no `loading` de `Button` | Escaneos transversales del repo |
| [UIUX-172](#uiux-172--formularios-<form-action>-con-botón-de-envío-sin-loadingdisabled-26-formularios-casi-todos-en-admin) | Low | Formularios `<form action>` con botón de envío sin `loading`/`disabled` (26 formularios, casi todos en Admin) | Escaneos transversales del repo |
| [UIUX-173](#uiux-173--botón-nuevo-tipo-como-barra-de-herramientas-inline-sobre-la-tabla) | Low | Botón «Nuevo tipo» como barra de herramientas inline sobre la tabla | Escaneos transversales del repo |
| [UIUX-174](#uiux-174--tarjeta-clicable-sin-teclado-y-botón-con-title-como-único-nombre) | Low | Tarjeta clicable sin teclado y botón con `title` como único nombre | Escaneos transversales del repo |
| [UIUX-175](#uiux-175--tabla-enmarcada-dentro-de-un-<details>-con-borde-marco-doble) | Low | Tabla enmarcada dentro de un `<details>` con borde (marco doble) | Escaneos transversales del repo |
| [UIUX-176](#uiux-176--regularización-documental-muestra-el-código-interno-de-cada-hallazgo-ack_without_distribution-bajo-el-título-del-documento) | Low | Regularización documental muestra el código interno de cada hallazgo (`ACK_WITHOUT_DISTRIBUTION`) bajo el título del documento | Medición de ejecución del agente principal |
| [UIUX-177](#uiux-177--ajustes-de-combustibles-en-el-teléfono-la-pestaña-activa-queda-fuera-de-la-pantalla-en-7-de-las-10-franjas-medidas-la-franja-abre-siempre-en-0-y-cada-pestaña-mide-~200-px) | Low | Ajustes de Combustibles: en el teléfono la pestaña activa queda fuera de la pantalla en 7 de las 10 franjas medidas (la franja abre siempre en 0 y cada pestaña mide ~200 px) | Medición de ejecución del agente principal |
| [UIUX-178](#uiux-178--factura-el-bloque-de-montos-pone-<dt><dd>-dentro-de-un-<div>-axe-dlitem-serious-8-nodos) | Low | Factura: el bloque de montos pone `<dt>/<dd>` dentro de un `<div>` (axe `dlitem`, serious, 8 nodos) | Medición de ejecución del agente principal |
| [UIUX-179](#uiux-179--correo-la-pantalla-dice-a-la-vez-entrega-confirmada-y-configurado-requiere-prueba-y-afirma-un-dominio-verificado-que-nadie-verifica) | Low | Correo: la pantalla dice a la vez «Entrega confirmada» y «Configurado; requiere prueba», y afirma un «Dominio verificado» que nadie verifica | Administración y shell |
| [UIUX-180](#uiux-180--configuración-del-sistema-vista-en-oc-no-cambia-mientras-se-escribe-y-los-placeholders-parecen-datos-reales) | Low | Configuración del sistema: «Vista en OC» no cambia mientras se escribe y los placeholders parecen datos reales | Administración y shell |
| [UIUX-181](#uiux-181--soporte-prioridad-sin-etiqueta-critica-sin-tilde-y-tres-nombres-para-la-misma-prioridad-el-límite-de-adjunto-es-fijo) | Low | Soporte: prioridad sin etiqueta («Critica» sin tilde) y tres nombres para la misma prioridad; el límite de adjunto es fijo | Administración y shell |
| [UIUX-182](#uiux-182--formateadores-reimplementados-en-lugar-de-todayinchile-formatdate-y-formatclp) | Low | Formateadores reimplementados en lugar de `todayInChile`, `formatDate` y `formatCLP` | Administración y shell |
| [UIUX-183](#uiux-183--migas-de-pan-inconsistentes-entre-pantallas-de-administración) | Low | Migas de pan inconsistentes entre pantallas de administración | Administración y shell |
| [UIUX-184](#uiux-184--seguridad-y-bloqueos-liberar-aparece-en-filas-que-no-están-bloqueadas-la-lista-se-corta-en-500-y-las-claves-son-ilegibles) | Low | Seguridad y bloqueos: «Liberar» aparece en filas que no están bloqueadas, la lista se corta en 500 y las claves son ilegibles | Administración y shell |
| [UIUX-185](#uiux-185--usuarios-nuevo-usuario-e-invitar-son-dos-puertas-de-alta-casi-iguales-en-la-cabecera) | Low | Usuarios: «Nuevo usuario» e «Invitar» son dos puertas de alta casi iguales en la cabecera | Administración y shell |
| [UIUX-186](#uiux-186--autenticación-sin-estado-de-envío-en-el-registro-sin-salida-si-falla-el-auto-login-política-de-contraseña-sólo-en-el-placeholder-y-enlace-la-olvidaste-de-16-px) | Low | Autenticación: sin estado de envío en el registro, sin salida si falla el auto-login, política de contraseña sólo en el `placeholder` y enlace «¿La olvidaste?» de 16 px | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-187](#uiux-187--facturación-token-inexistente-color-warning-border-descripciones-de-cabecera-de-hasta-253-caracteres-que-el-topbar-recorta-y-recentperiods-medido-con-el-reloj-del-equipo) | Low | Facturación: token inexistente `--color-warning-border`, descripciones de cabecera de hasta 253 caracteres que el TopBar recorta y `recentPeriods` medido con el reloj del equipo | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-188](#uiux-188--seguimiento-tabla-con-blanco-de-23-px-title-que-dice-otra-cosa-que-el-texto-iconos-de-enlace-externo-en-navegación-interna-y-<a><button>-anidado) | Low | Seguimiento: tabla con blanco de 23 px, `title` que dice otra cosa que el texto, iconos de «enlace externo» en navegación interna y `<a><button>` anidado | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-189](#uiux-189--analítica-la-barra-de-filtros-rotula-con-eyebrows-sobre-los-controles-las-tablas-de-ranking-cortan-en-8-sin-aviso-y-vacían-sin-acción-y-alertas-accionables-no-enlaza-a-nada) | Low | Analítica: la barra de filtros rotula con «eyebrows» sobre los controles, las tablas de ranking cortan en 8 sin aviso y vacían sin acción, y «Alertas accionables» no enlaza a nada | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-190](#uiux-190--reportes-dos-de-las-tres-distribuciones-por-estado-no-enlazan-a-su-subconjunto-el-menú-de-exportación-usa-otros-rótulos-de-estado-y-omite-completada-y-la-bajada-habla-de-datos-persistidos) | Low | Reportes: dos de las tres distribuciones por estado no enlazan a su subconjunto, el menú de exportación usa otros rótulos de estado y omite «Completada», y la bajada habla de «datos persistidos» | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-191](#uiux-191--solicitudes-el-atajo-n-y-el-cta-vacío-no-respetan-el-permiso-y-columnas-aparece-en-móvil-sin-efecto-sobre-las-tarjetas) | Low | Solicitudes: el atajo `n` y el CTA vacío no respetan el permiso, y «Columnas» aparece en móvil sin efecto sobre las tarjetas | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-192](#uiux-192--ficha-de-oc-eliminada-<h1>-propio-sin-pageheader-de-modo-que-la-topbar-queda-sin-título) | Low | Ficha de OC eliminada: `<h1>` propio sin `PageHeader`, de modo que la TopBar queda sin título | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-193](#uiux-193--entradas-con-clases-y-alto-propios-en-lugar-de-inputfield-editor-de-ítems-de-la-oc-28-px-y-buscador-por-código-de-seguimiento) | Low | Entradas con clases y alto propios en lugar de `Input`/`Field`: editor de ítems de la OC (28 px) y buscador por código de Seguimiento | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-194](#uiux-194--a5-en-el-tablero-pendiente-de-recepción-por-aprobar-e-incidentes-abiertos-están-en-el-resumen-y-otra-vez-en-la-vista-de-su-dominio) | Low | A5 en el tablero: «Pendiente de recepción», «Por aprobar» e «Incidentes abiertos» están en el Resumen y otra vez en la vista de su dominio | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-195](#uiux-195--posibles-duplicados-la-acción-de-página-buscar-posibles-duplicados-vive-dentro-del-cuerpo-como-<button>-casero) | Low | Posibles duplicados: la acción de página «Buscar posibles duplicados» vive dentro del cuerpo como `<button>` casero | Adquisiciones, Facturación, tableros y autenticación |
| [UIUX-196](#uiux-196--kardex-y-documentos-muestran-las-cantidades-sin-formato-es-cl-006-y-20194-junto-a-20194-de-stock) | Low | Kardex y Documentos muestran las cantidades sin formato es-CL: «-0.06» y «201.94» junto a «201,94» de Stock | Bodega, TI, Flota y Control operacional |
| [UIUX-197](#uiux-197--flota-tres-avisos-apilados-antes-del-filtro-filtro-vencimiento-duplicado-por-los-avisos-responsable-vacío-y-buscar-con-rótulo-encima) | Low | `/flota`: tres avisos apilados antes del filtro, filtro «Vencimiento» duplicado por los avisos, «Responsable» vacío y «Buscar» con rótulo encima | Bodega, TI, Flota y Control operacional |
| [UIUX-198](#uiux-198--cabecera-de-la-ficha-del-equipo-3–4-botones-para-editar-la-misma-entidad-y-dar-de-baja-en-una-franja-aparte-sólo-en-resumen) | Low | Cabecera de la ficha del equipo: 3–4 botones para editar la misma entidad y «Dar de baja» en una franja aparte (sólo en Resumen) | Bodega, TI, Flota y Control operacional |
| [UIUX-199](#uiux-199--exportar-excel-de-stock-y-movimientos-vive-en-la-cabecera-de-la-tabla-no-en-pageheaderactions) | Low | «Exportar Excel» de Stock y Movimientos vive en la cabecera de la tabla, no en `PageHeader.actions` | Bodega, TI, Flota y Control operacional |
| [UIUX-200](#uiux-200--resumen-de-ti-el-tile-tickets-abiertos-lleva-a-la-lista-sin-filtrar-y-mesa-de-ayuda-no-ofrece-requiere-tu-atención) | Low | Resumen de TI: el tile «Tickets abiertos» lleva a la lista sin filtrar y Mesa de ayuda no ofrece «Requiere tu atención» | Bodega, TI, Flota y Control operacional |
| [UIUX-201](#uiux-201--guías-por-confirmar-la-fila-dice-despachada-hace-n-días-pero-no-ofrece-la-acción-y-la-fecha-relativa-no-lleva-la-absoluta-en-title) | Low | Guías por confirmar: la fila dice «Despachada hace N días» pero no ofrece la acción, y la fecha relativa no lleva la absoluta en `title` | Bodega, TI, Flota y Control operacional |
| [UIUX-202](#uiux-202--código-y-nombre-en-dos-columnas-contiguas-que-enlazan-a-lo-mismo-tb1-inventario-ti-y-mesa-de-ayuda) | Low | Código y nombre en dos columnas contiguas que enlazan a lo mismo (TB1): Inventario TI y Mesa de ayuda | Bodega, TI, Flota y Control operacional |
| [UIUX-203](#uiux-203--filtros-con-select-crudo-en-flota-antes-de-hidratar-son-cuadrados-vacíos-con-una-flecha-y-después-se-apilan-con-anchos-desiguales-el-w-full-del-trigger-no-se-aplica) | Low | Filtros con `Select` crudo en `/flota`: antes de hidratar son cuadrados vacíos con una flecha, y después se apilan con anchos desiguales (el `w-full` del trigger no se aplica) | Bodega, TI, Flota y Control operacional |
| [UIUX-204](#uiux-204--costo-por-contrato-una-tabla-por-faena-con-la-cabecera-repetida-y-columnas-que-no-se-alinean-entre-tablas) | Low | «Costo por contrato»: una tabla por faena con la cabecera repetida y columnas que no se alinean entre tablas | Bodega, TI, Flota y Control operacional |
| [UIUX-205](#uiux-205--cuánto-tardan-los-destinos-en-confirmar-el-marcador-p90-de-rankedlist-cruza-el-texto-del-detalle) | Low | «Cuánto tardan los destinos en confirmar»: el marcador P90 de `RankedList` cruza el texto del detalle | Bodega, TI, Flota y Control operacional |
| [UIUX-206](#uiux-206--descargar-pdf-guía-de-despacho-y-acta-de-ti-muestra-error-500-o-failed-to-fetch-entre-paréntesis) | Low | «Descargar PDF» (guía de despacho y acta de TI) muestra «Error 500» o «Failed to fetch» entre paréntesis | Bodega, TI, Flota y Control operacional |
| [UIUX-207](#uiux-207--tablas-y-pastillas-armadas-a-mano-en-lugar-de-tablerootbadge-hoja-de-vida-epp-del-trabajador-corridas-de-integraciones-más-filtros-del-kárdex) | Low | Tablas y pastillas armadas a mano en lugar de `TableRoot`/`Badge`: hoja de vida EPP del trabajador, corridas de integraciones, «Más filtros» del kárdex | Bodega, TI, Flota y Control operacional |
| [UIUX-208](#uiux-208--turnos-y-ralentí-en-el-teléfono-el-selector-de-día-se-apila-en-tres-filas-porque-el-datepicker-ocupa-todo-el-ancho) | Low | «Turnos y ralentí» en el teléfono: el selector de día se apila en tres filas porque el `DatePicker` ocupa todo el ancho | Bodega, TI, Flota y Control operacional |
| [UIUX-209](#uiux-209--resumen-previo-a-importar-tarjetaplanilla-8-tiles-a1-stat-con-una-clase-que-no-existe-período-en-iso-crudo-y-cifra-final-sin-formato) | Low | Resumen previo a importar tarjeta/planilla: 8 tiles (A1), `Stat` con una clase que no existe, período en ISO crudo y cifra final sin formato | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-210](#uiux-210--integraciones-la-tarjeta-afirma-se-actualiza-cada-mañana-mientras-su-propio-dato-dice-actualización-diaria-desactivada) | Low | Integraciones: la tarjeta afirma «Se actualiza cada mañana» mientras su propio dato dice «Actualización diaria: Desactivada» | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-211](#uiux-211--puntos-de-carga-sólo-se-pueden-crear-no-hay-cómo-renombrar-ni-desactivar-uno-y-nuevo-punto-de-carga-deshabilitado-se-explica-sólo-con-title) | Low | Puntos de carga: sólo se pueden crear; no hay cómo renombrar ni desactivar uno, y «Nuevo punto de carga» deshabilitado se explica sólo con `title` | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-212](#uiux-212--pwa-de-terreno-lenguaje-y-detalles-de-la-interfaz-que-no-están-pensados-para-quien-carga-con-guantes-y-poca-alfabetización-digital) | Low | PWA de terreno: lenguaje y detalles de la interfaz que no están pensados para quien carga con guantes y poca alfabetización digital | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-213](#uiux-213--importador-de-histórico-de-sellos-cajas-de-resumen-y-zona-de-carga-propias-selectores-de-36-px-en-móvil-y-mensajes-de-error-genéricos) | Low | Importador de histórico de sellos: cajas de resumen y zona de carga propias, selectores de 36 px en móvil y mensajes de error genéricos | Combustibles (ajustes, fuentes, TAE) |
| [UIUX-214](#uiux-214--pagos-botón-ver-en-cada-fila-y-tarjetas-móviles-con-5–6-datos-tb4tb6) | Low | Pagos: botón «Ver» en cada fila y tarjetas móviles con 5–6 datos (TB4/TB6) | Combustibles (resto) |
| [UIUX-215](#uiux-215--cargas-la-columna-pendiente-dice-el-estado-no-la-acción-y-la-lista-no-ofrece-requiere-tu-atención-n-tb3tb5) | Low | Cargas: la columna «Pendiente» dice el estado, no la acción, y la lista no ofrece «Requiere tu atención (N)» (TB3/TB5) | Combustibles (resto) |
| [UIUX-216](#uiux-216--exportbutton-el-nombre-accesible-no-contiene-el-rótulo-visible-exportar-excel-wcag-253) | Low | `ExportButton`: el nombre accesible no contiene el rótulo visible «Exportar Excel» (WCAG 2.5.3) | Combustibles (resto) |
| [UIUX-217](#uiux-217--ficha-de-factura-registrada-los-mismos-datos-dos-veces-y-un-formulario-entero-deshabilitado-como-si-fuera-lectura) | Low | Ficha de factura registrada: los mismos datos dos veces y un formulario entero deshabilitado como si fuera lectura | Combustibles (resto) |
| [UIUX-218](#uiux-218--registrar-movimiento-de-estanque-error-sin-role=alert-hora-por-defecto-del-navegador-y-ornamento-sobre-el-título) | Low | Registrar movimiento de estanque: error sin `role="alert"`, hora por defecto del navegador y ornamento sobre el título | Combustibles (resto) |
| [UIUX-219](#uiux-219--vocabulario-inconsistente-en-por-revisar-pedidas-por-una-persona-anomalíasseveridad-frente-a-casosgravedad) | Low | Vocabulario inconsistente en «Por revisar»: «Pedidas por una persona», «anomalías/severidad» frente a «casos/gravedad» | Combustibles (resto) |
| [UIUX-220](#uiux-220--decidir-cargas-en-lote-no-dice-qué-significa-cuentan-no-cuentan) | Low | Decidir cargas en lote no dice qué significa «Cuentan / No cuentan» | Combustibles (resto) |
| [UIUX-221](#uiux-221--panel-sin-datos-del-proveedor-se-dice-en-la-tira-de-cifras-y-en-el-aviso-de-cobertura-a-la-vez-coveragenotice-debe-ser-la-única-representación) | Low | Panel: «Sin datos del proveedor» se dice en la tira de cifras y en el aviso de cobertura a la vez (CoverageNotice debe ser la única representación) | Combustibles (resto) |
| [UIUX-222](#uiux-222--exportar-excel-queda-activo-con-la-lista-vacía-en-cargas-facturas-y-tarjeta-y-terreno-pero-litros-y-rendimiento-lo-condicionan-a-tener-datos) | Low | «Exportar Excel» queda activo con la lista vacía en Cargas, Facturas y Tarjeta y terreno, pero Litros y Rendimiento lo condicionan a tener datos | Combustibles (resto) |
| [UIUX-223](#uiux-223--las-puentes-combustiblesvehiculos-y-combustiblesproveedores-combustible-redirigen-desde-dentro-de-un-loadingtsx-200-+-meta-refresh-y-un-esqueleto-con-título-equivocado) | Low | Las puentes `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` redirigen desde dentro de un `loading.tsx`: 200 + meta-refresh y un esqueleto con título equivocado | Combustibles (resto) |
| [UIUX-224](#uiux-224--panel-la-nota-de-la-cifra-del-paso-3-mandantes-fuera-de-tolerancia-se-parte-en-dos-líneas-y-desalinea-la-tira-de-cinco-pasos) | Low | Panel: la nota de la cifra del paso 3 («mandantes fuera de tolerancia») se parte en dos líneas y desalinea la tira de cinco pasos | Combustibles (resto) |
| [UIUX-225](#uiux-225--en-la-app-del-mecánico-un-aviso-de-seguridad-de-la-pauta-y-el-rótulo-de-producto-van-a-12-y-11-px-por-debajo-del-piso-de-14-px-que-la-propia-pwa-declara) | Low | En la app del mecánico, un aviso de seguridad de la pauta y el rótulo de producto van a 12 y 11 px, por debajo del piso de 14 px que la propia PWA declara | Mantención y PWA del mecánico |
| [UIUX-226](#uiux-226--tras-exigir-una-ot-para-toda-nota-de-pedido-la-bandeja-y-el-formulario-siguen-ofreciendo-pedir-repuestos-para-la-faena) | Low | Tras exigir una OT para toda nota de pedido, la bandeja y el formulario siguen ofreciendo pedir repuestos «para la faena» | Mantención y PWA del mecánico |
| [UIUX-227](#uiux-227--olvidaste-tu-contraseña-de-la-app-del-mecánico-lleva-a-la-pantalla-de-escritorio-de-la-plataforma-fuera-del-alcance-de-la-pwa-y-termina-en-el-login-de-escritorio) | Low | «¿Olvidaste tu contraseña?» de la app del mecánico lleva a la pantalla de escritorio de la plataforma, fuera del alcance de la PWA, y termina en el login de escritorio | Mantención y PWA del mecánico |
| [UIUX-228](#uiux-228--los-contadores-de-las-pestañas-por-etapa-se-escriben-sin-separador-de-miles-2356-no-2356) | Low | Los contadores de las pestañas por etapa se escriben sin separador de miles (`2356`, no `2.356`) | Mantención y PWA del mecánico |
| [UIUX-229](#uiux-229--equipos-tiene-acciones-por-fila-crear-ot-ver-ot-…-pero-ningún-filtro-requiere-tu-atención-n) | Low | Equipos tiene acciones por fila («Crear OT», «Ver OT-…») pero ningún filtro «Requiere tu atención (N)» | Mantención y PWA del mecánico |
| [UIUX-230](#uiux-230--la-tarjeta-telemetría-cat-muestra-las-descripciones-de-falla-en-inglés-en-una-plataforma-en-español) | Low | La tarjeta «Telemetría Cat» muestra las descripciones de falla en inglés en una plataforma en español | Mantención y PWA del mecánico |
| [UIUX-231](#uiux-231--las-alertas-de-la-lista-de-registros-y-del-historial-dicen-el-estado-salto-de-lectura-equipo-sin-identificar-no-la-acción-que-las-resuelve) | Low | Las alertas de la lista de Registros y del Historial dicen el estado («Salto de lectura», «Equipo sin identificar»), no la acción que las resuelve | Mantención y PWA del mecánico |
| [UIUX-232](#uiux-232--le-toca-mantención-cada-fila-es-un-botón-con-flecha-que-sin-ot-asignada-sólo-responde-con-un-aviso) | Low | «Le toca mantención»: cada fila es un botón con flecha que, sin OT asignada, sólo responde con un aviso | Mantención y PWA del mecánico |
| [UIUX-233](#uiux-233--la-franja-hoy-del-panel-pasa-de-4-a-5-cifras-cuando-hay-alerta-cat-una-excepción-a-a1-que-no-está-declarada) | Low | La franja «Hoy» del Panel pasa de 4 a 5 cifras cuando hay alerta Cat, una excepción a A1 que no está declarada | Mantención y PWA del mecánico |
| [UIUX-234](#uiux-234--para-el-rol-mecánico-órdenes-de-trabajo-y-registros-firmados-hablan-a-la-jefatura-filtro-todos-los-mecánicos-vacíos-y-descripciones-que-no-le-corresponden) | Low | Para el rol mecánico, «Órdenes de trabajo» y «Registros firmados» hablan a la jefatura: filtro «Todos los mecánicos», vacíos y descripciones que no le corresponden | Mantención y PWA del mecánico |
| [UIUX-235](#uiux-235--en-el-teléfono-controles-de-mantención-con-alto-fijo-de-32–36-px-los-selectores-de-incorporar-desde-la-flota-h-9-y-el-buscador-de-repuesto-de-nueva-nota-h-8) | Low | En el teléfono, controles de Mantención con alto fijo de 32–36 px: los selectores de «Incorporar desde la flota» (`h-9`) y el buscador de repuesto de «Nueva nota» (`h-8`) | Mantención y PWA del mecánico |
| [UIUX-236](#uiux-236--el-enlace-de-vehicleidentity-y-los-enlaces-de-acción-de-los-avisos-miden-13–19-px-de-alto-en-el-teléfono-el-código-del-equipo-ver-equipos-sin-pauta-los-folios-de-la-ot) | Low | El enlace de `VehicleIdentity` y los enlaces de acción de los avisos miden 13–19 px de alto en el teléfono (el código del equipo, «Ver equipos sin pauta», los folios de la OT) | Mantención y PWA del mecánico |
| [UIUX-237](#uiux-237--respuestas-de-formularios-la-columna-contrato-dice-—-en-todas-las-filas-y-faena-repite-cholguan-en-el-96-%) | Low | «Respuestas de formularios»: la columna «Contrato» dice «—» en todas las filas y «Faena» repite «Cholguan» en el 96 % | Mantención y PWA del mecánico |
| [UIUX-238](#uiux-238--diálogo-ast-jsa-formulario-propio-con-max-h-75vh-overflow-y-auto-cabecera-y-botón-guardar-se-van-con-el-scroll) | Low | Diálogo «AST / JSA»: formulario propio con `max-h-[75vh] overflow-y-auto`; cabecera y botón Guardar se van con el scroll | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-239](#uiux-239--capacitación-cada-tarjeta-repite-las-mismas-tres-líneas-0-evidencias-activas-requiere-registro-del-prevencionista-de-faena-dirigido-a-todo-el-personal-y-las-páginas-miden-~3600-px) | Low | Capacitación: cada tarjeta repite las mismas tres líneas («0 evidencias activas», «Requiere registro del prevencionista de faena», «Dirigido a todo el personal») y las páginas miden ~3.600 px | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-240](#uiux-240--epp-la-brecha-muestra-la-fecha-de-última-entrega-cruda-y-—-donde-el-excel-dice-nunca-tabla-sin-tarjeta-móvil) | Low | EPP: la brecha muestra la fecha de última entrega cruda y «—» donde el Excel dice «Nunca»; tabla sin tarjeta móvil | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-241](#uiux-241--revisión-de-un-ppa-la-decisión-se-pide-al-final-después-de-cinco-campos-que-no-aplican-si-se-rechaza) | Low | Revisión de un PPA: la decisión se pide al final, después de cinco campos que no aplican si se rechaza | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-242](#uiux-242--nombres-distintos-para-lo-mismo-matriz-iper-menú-matriz-de-riesgosmiper-re-04-páginas-y-medidasacciones-pendienteshallazgoacciones-correctivas-en-pdtp) | Low | Nombres distintos para lo mismo: «Matriz IPER» (menú), «Matriz de riesgos»/«MIPER RE-04» (páginas) y «Medidas»/«Acciones pendientes»/«Hallazgo»/«Acciones correctivas» en PDTP | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-243](#uiux-243--ppa-la-tira-de-cifras-no-dice-su-ventana-total-211-95-%-mientras-los-gráficos-son-últimos-12-meses) | Low | PPA: la tira de cifras no dice su ventana («Total 211», «9,5 %») mientras los gráficos son «últimos 12 meses» | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-244](#uiux-244--el-espacio-de-trabajo-miper-cae-al-error-genérico-algo-salió-mal-con-una-ronda-de-revisión-malformada-sin-migas-ni-salida-al-módulo) | Low | El espacio de trabajo MIPER cae al error genérico «Algo salió mal» con una ronda de revisión malformada, sin migas ni salida al módulo | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-245](#uiux-245--plantillas-pdtp-la-descripción-expone-un-hash-sha-256-completo-el-nombre-de-un-xlsx-y-jerga-planificación-p) | Low | Plantillas PDTP: la descripción expone un hash SHA-256 completo, el nombre de un .xlsx y jerga («planificación P») | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-246](#uiux-246--descripciones-de-página-que-pasan-de-100-caracteres-y-se-cortan-con-…-en-el-topbar) | Low | Descripciones de página que pasan de 100 caracteres y se cortan con «…» en el TopBar | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-247](#uiux-247--tarjeta-de-evaluación-sst-del-trabajador-píldora-de-estado-semanal-hecha-a-mano-desb-sin-título-y-miga-que-apunta-al-inicio-de-prevención) | Low | Tarjeta de evaluación SST del trabajador: píldora de estado semanal hecha a mano, «Desb.» sin título y miga que apunta al Inicio de Prevención | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-248](#uiux-248--reporte-de-gestión-pdtp-cada-fila-trae-el-mismo-botón-ver-registros-al-mismo-destino-sin-filtrar-por-la-actividad) | Low | Reporte de gestión PDTP: cada fila trae el mismo botón «Ver registros» al mismo destino, sin filtrar por la actividad | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| [UIUX-249](#uiux-249--biblioteca-documental-tarjeta-role=button-con-controles-anidados-acciones-sólo-al-pasar-el-puntero-y-papelera-sin-fecha-ni-autor) | Low | Biblioteca documental: tarjeta `role="button"` con controles anidados, acciones sólo al pasar el puntero y Papelera sin fecha ni autor | Prevención 2 (resto, formularios públicos) |
| [UIUX-250](#uiux-250--esqueletos-de-carga-con-otro-título-hasta-evaluaciones-sst-y-migas-incoherentes-en-prevención) | Low | Esqueletos de carga con otro título (hasta «Evaluaciones SST») y migas incoherentes en Prevención | Prevención 2 (resto, formularios públicos) |
| [UIUX-251](#uiux-251--jerga-interna-en-avisos-de-indicadores-e-incidentes-motor-canónico-drill-down-canónico-y-dos-acciones-por-fila-en-el-cálculo-mensual) | Low | Jerga interna en avisos de Indicadores e Incidentes («Motor canónico», «Drill-down canónico») y dos acciones por fila en el cálculo mensual | Prevención 2 (resto, formularios públicos) |
| [UIUX-252](#uiux-252--93-campos-required-sin-marca-de-obligatorio-en-diálogos-de-prevención) | Low | 93 campos `required` sin marca de obligatorio en diálogos de Prevención | Prevención 2 (resto, formularios públicos) |
| [UIUX-253](#uiux-253--acuse-de-ast-sin-token-público-una-caída-de-red-reemplaza-la-página-por-el-error-global-y-el-error-del-servidor-no-se-anuncia) | Low | Acuse de AST sin token (público): una caída de red reemplaza la página por el error global y el error del servidor no se anuncia | Prevención 2 (resto, formularios públicos) |
| [UIUX-254](#uiux-254--reportar-incidente-el-folio-única-referencia-anónima-no-se-destaca-ni-se-puede-copiar-trato-mixto-túusted-y-fecha-nativa-sin-tope) | Low | /reportar-incidente: el folio (única referencia anónima) no se destaca ni se puede copiar; trato mixto tú/usted y fecha nativa sin tope | Prevención 2 (resto, formularios públicos) |
| [UIUX-255](#uiux-255--revisar-accesos-sensibles-se-muestra-a-quien-no-puede-abrirlo) | Low | «Revisar accesos sensibles» se muestra a quien no puede abrirlo | Prevención 2 (resto, formularios públicos) |
| [UIUX-256](#uiux-256--capa-el-código-y-el-plazo-se-parten-en-dos-líneas-y-el-hallazgo-trae-el-tipo-de-trabajo-como-identificador-interno) | Low | CAPA: el código y el plazo se parten en dos líneas y el hallazgo trae el tipo de trabajo como identificador interno | Prevención 2 (resto, formularios públicos) |
| [UIUX-257](#uiux-257--una-página-protegida-responde-200-con-un-<meta-refresh>-a-forbidden-no-307403) | Informational | Una página protegida responde 200 con un `<meta refresh>` a `/forbidden`, no 307/403 | Autorización visible |
| [UIUX-258](#uiux-258--código-sin-usar-o-copiado-en-la-capa-de-gráficos-herokpicard-compliancerowlabeltext-y-una-copia-local-de-chartdatatable) | Informational | Código sin usar o copiado en la capa de gráficos: `HeroKpiCard`, `ComplianceRow.labelText` y una copia local de `ChartDataTable` | Gráficos y tableros compartidos |
| [UIUX-259](#uiux-259--huecos-de-las-guardas-eslint-de-fecha-y-tipografía-inventario-de-eslint-disable) | Informational | Huecos de las guardas ESLint de fecha y tipografía (inventario de `eslint-disable`) | Escaneos transversales del repo |
| [UIUX-260](#uiux-260--estado-contra-el-código-de-head-de-los-diferidos-y-parciales-que-dejó-el-cierre-de-la-auditoría-del-2026-11-28-3-diferidos-17-parciales) | Informational | Estado, contra el código de HEAD, de los diferidos y parciales que dejó el cierre de la auditoría del 2026-11-28 (3 diferidos, 17 parciales) | Mantención y PWA del mecánico |

### Critical (0)

No hay hallazgos de esta severidad.

### High (14)

#### UIUX-01 — Los formularios `useActionState` no atrapan el rechazo de la acción: sin conexión, el error boundary reemplaza la pantalla y se pierde lo tecleado (Bodega, TI, Recepción, Entrega, Solicitud)

**Severidad:** High

**Regla incumplida:** Prioridad: integridad de datos / UX en mala conectividad (punto 8 del encargo: «que no se pierda lo tecleado al fallar la red»); contrato de `useOperation` (`lib/hooks/use-operation.ts`)

· punto 8 del encargo (interfaces de faena: mala conectividad, que no se pierda lo tecleado al fallar la red) · AGENTS.md «Form Operation Pattern» (`useActionState` para `<form action>`) · `lib/hooks/use-operation.ts` (su propio comentario describe el problema)

**Rutas afectadas:** `/bodega` (hoja «Registrar movimiento»: Ajuste, Baja o merma, Conteo físico), `/bodega/guias/[id]/editar`, `/ti/asignaciones`, `/ti/activos`, `/ti/activos/[id]`, `/ti/bajas`, `/ti/mantenciones`, `/ti/licencias`, `/ti/accesos`, `/ti/garantias`, `/ti/tickets/[id]`, `/flota/conductores`, `/flota/[id]/flota` (vencimientos, contrato, uso personal, documentos), `/flota/monitoreo` (OnWay)

Además (ADQ-27): `/recepcion/nueva`, `/entregas` (hoja «Registrar entrega»), `/solicitudes/nueva`, `/solicitudes/[id]`

**Archivo y líneas:**
`app/(app)/bodega/adjust-panel.tsx:42-54`; `app/(app)/bodega/discard-panel.tsx:49-60`; `app/(app)/bodega/physical-inventory-panel.tsx:57-71`; `app/(app)/bodega/guias/guide-form.tsx:72`; `app/(app)/ti/asignaciones/assignment-sheet.tsx:82-96`; `app/(app)/ti/asignaciones/return-sheet.tsx:64`; `app/(app)/ti/asignaciones/transfer-sheet.tsx:69`; `app/(app)/ti/bajas/retirement-sheet.tsx:75`; `app/(app)/ti/mantenciones/maintenance-sheet.tsx:54`; `app/(app)/ti/activos/asset-form-sheet.tsx:42`; `app/(app)/ti/licencias/license-sheet.tsx:64`; `app/(app)/flota/conductores/driver-license-sheet.tsx:170`; `app/(app)/flota/[id]/vehicle-expiries-sheet.tsx:79`; `app/(app)/flota/[id]/flota/change-contract-sheet.tsx:59`; `app/(app)/flota/[id]/flota/personal-use-sheet.tsx:48` (15 verificados; `grep -rl useActionState` lista 29 archivos en las cuatro áreas y ninguno tiene `try/catch` alrededor de la acción)

Además (ADQ-27): `app/(app)/recepcion/receipt-form.tsx:103` (`useActionState(registerReceiptAction…)` sin envoltorio), `app/(app)/entregas/delivery-form.tsx:136-153` (el envoltorio `async (prev, formData) => { const result = await registerWorkerDeliveryAction(…)` no tiene `try/catch`), `app/(app)/solicitudes/use-request-form.ts:257-260` (cuatro `useActionState`); frente a `lib/hooks/use-operation.ts:81-97` («el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito»); `app/(app)/error.tsx` y `app/(app)/entregas/error.tsx` como destino de la excepción.

**Evidencia:** [sólo estático]
```
// adjust-panel.tsx:42-43 (igual en las otras 14)
const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
  const result = await adjustStockAction(prev, formData)   // sin try/catch
```
El propio repositorio documenta el defecto y lo resolvió sólo en `useOperation`: `use-operation.ts:82` «el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito». Las acciones de arriba no pasan por ese hook.

Evidencia adicional (ADQ-27): [sólo estático] (no se reprodujo: exige enviar el formulario con la red caída). En React 19 una acción que lanza —el caso típico es `fetch failed` sin conexión— se propaga al `error.tsx` más cercano, que desmonta el formulario; «Intentar de nuevo» (`reset`) lo remonta vacío. `useOperation` ya resuelve esto (devuelve `offline` y deja el formulario montado) y el módulo de Combustible tiene borrador y cola sin conexión (`components/combustibles/field-load/use-field-draft.ts`, `components/pwa/offline-banner.tsx`), pero los tres formularios con más uso en faena no.

**Impacto concreto:** el bodeguero en faena (señal intermitente) que pulsa «Registrar ajuste», «Registrar baja» o «Cerrar conteo» y pierde la red en ese instante recibe la pantalla de error de la página, no un aviso en la hoja. En el conteo físico (hasta cientos de cantidades tecleadas en estado local) se pierde todo lo contado desde el último «Guardar borrador»; en TI se pierde un acta de entrega con fotos ya subidas (que además se descartan, ver OPE-14).

También (ADQ-27): el bodeguero que digita 12 líneas de recepción o de entrega con una señal intermitente ve «Algo salió mal» y pierde todo; no hay estado «sin conexión, reintenta» ni borrador local, y la recepción registra stock (no se puede «rehacer» sin riesgo de duplicar si el primer envío sí llegó).

**Corrección:** capa compartida. Un hook `useFormAction` (o extender `useOperation` con una variante para `<form action>`) que envuelva la acción en `try/catch`, devuelva `{ ok:false, offline:true, message:"Sin conexión…" }` y deje el formulario montado; reemplazar el `useActionState(async …)` crudo en los 29 archivos. Mientras tanto, cada panel de bodega debe atrapar el rechazo igual que lo hace `run()`.

Variante (ADQ-27): envolver la acción de `useActionState` en un `try/catch` compartido (`runFormAction` en `lib/hooks/`, el mismo `isOfflineFailure` de `useOperation`) que devuelva `{ ok:false, message:"Sin conexión: tus datos siguen aquí, reintenta" }`; añadir `OfflineBanner` y persistir en `sessionStorage` las cantidades de `ReceiptForm`/`DeliveryForm` (patrón de `use-field-draft.ts`); […]

**Novedad:** Nuevo

**Origen:** OPE-01, ADQ-27

---

#### UIUX-02 — Un envío `<form action>` rechazado por el servidor vacía los campos no controlados: motivo, notas y observaciones tecleadas vuelven a su valor inicial (Bodega, Administración, Combustibles)

**Severidad:** High

**Regla incumplida:** Prioridad: integridad / UX de formularios (punto 8 del encargo: «que no se pierda lo tecleado»); DESIGN.md «Estados de UI»

· Checklist: mutation success/error feedback; `AGENTS.md` «Form Operation Pattern»; comentario vigente de `components/admin/catalog-form-sheet.tsx:79-84` (mismo defecto ya corregido en `CatalogFormSheet`)

· Checklist «mutation success/error feedback» y principio de interfaces de faena (que no se pierda lo tecleado al fallar); la plataforma ya lo trata como defecto (ver Evidencia)

**Rutas afectadas:** `/bodega` (Ajuste, Baja o merma, Conteo físico), `/bodega/guias/[id]/editar`, `/ti/asignaciones`, `/ti/activos`, `/ti/activos/[id]`, `/ti/mantenciones`, `/ti/bajas`, `/ti/licencias`, `/ti/accesos`, `/flota/[id]/flota`

Además (ADM-02): /admin/configuracion, /admin/parametros-operativos, /admin/roles (hoja «Editar/Nuevo rol»), /admin/usuarios (hoja «Nuevo/Editar usuario» e invitación), /admin/plantillas (editor), /admin/folios (corrección), /admin/desviaciones, /admin/taxonomia-sst (categoría y tipo), /admin/pdtp-catalogos (actividad, hoja, responsable), /admin/productos (panel de categorías), /admin/productos/familias (familia EPP), /admin/flota-catalogos (ajustes de flota)

Además (CMB2-09): `/combustibles/pagos/nueva`, `/combustibles/cargas/factura/[id]` (edición y corrección de lectura), `/combustibles/cuadratura/estanques` («Registrar movimiento»), `/combustibles/pagos/estados/[id]` («Registrar pago»), `/combustibles/pagos/estados` («Crear estado de cuenta»)

**Archivo y líneas:**
`app/(app)/bodega/adjust-panel.tsx:155-174` (motivo y notas sin `value`); `app/(app)/bodega/discard-panel.tsx:109-143` (cantidad, motivo y notas sin `value`); `app/(app)/bodega/physical-inventory-panel.tsx:221-228` (notas); `app/(app)/bodega/guias/guide-form.tsx:402-410` (observaciones); `app/(app)/ti/asignaciones/assignment-sheet.tsx:283` (observaciones; trabajador y faena son `Select name=…` sin `value`, líneas 160-172); `app/(app)/ti/asignaciones/return-sheet.tsx:179`; `app/(app)/ti/asignaciones/transfer-sheet.tsx:128,171`; `app/(app)/ti/bajas/retirement-sheet.tsx:195-198`; `app/(app)/ti/mantenciones/maintenance-sheet.tsx:130-155` (cinco textareas largas con `defaultValue={editMaintenance?.… ?? ""}`); `app/(app)/ti/activos/asset-form-sheet.tsx:81-180` (más de 15 inputs con `defaultValue`); `app/(app)/ti/licencias/license-sheet.tsx:95-140`; `app/(app)/ti/accesos/access-sheets.tsx:172`; `app/(app)/flota/[id]/flota/personal-use-sheet.tsx:107`; `app/(app)/flota/[id]/fleet-documents-panel.tsx:209-214` (el archivo elegido en «Subir documento»: `FileInput name="file"` no controlado, el navegador no permite repoblarlo, así que un rechazo del servidor obliga a elegir el PDF de nuevo)

Además (ADM-02): app/(app)/admin/configuracion/config-form.tsx:29 (`<form action={formAction}>` + `defaultValue` en 10 campos); app/(app)/admin/roles/role-form.tsx:121,153,163,172; app/(app)/admin/usuarios/user-form.tsx:59 (`<form action={formAction}>`, `name`/`email`/`expiresInDays` con `defaultValue`) y user-invite-form.tsx:116; app/(app)/admin/parametros-operativos/ops-settings-form.tsx:57; app/(app)/admin/plantillas/template-list.tsx:108,145,160; app/(app)/admin/folios/sequence-list.tsx:158; además taxonomia-sst/type-form.tsx:76 y category-form.tsx:51, desviaciones/deviation-form.tsx:50, pdtp-catalogos/activity-form.tsx:67, sheet-form.tsx:82 y responsible-form.tsx:93, productos/familias/epp-family-form.tsx:60, productos/category-panel.tsx:51, flota-catalogos/fleet-admin-settings.tsx:42 (mismo patrón; detectado con `grep -ln "<form[^>]*action={"` + `defaultValue` + `fieldErrors`, sin `onSubmit`)

Además (CMB2-09): `app/(app)/combustibles/pagos/nueva/new-fuel-load-form.tsx:41`, `:66`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:153`, `:190`; `app/(app)/combustibles/cuadratura/estanques/cycle-workbench.tsx:37-45`, `:58`; `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:197-205`, `:218`; `app/(app)/combustibles/pagos/estados/new-statement-dialog.tsx:122`

**Evidencia:** [sólo estático] React 19 reinicia los campos no controlados de un `<form action>` cuando la acción termina, aunque devuelva `{ ok:false }`. El repo lo sabe: `app/(app)/ti/tickets/ticket-sheet.tsx:100-103` «Lo escrito antes de un envío fallido vuelve como valor inicial: los campos no controlados se reinician al terminar la acción y vaciaban el formulario» y `app/(app)/ti/tickets/actions.ts:51-56` devuelve `data.values`. `SubmitButton` (`components/ui/submit-button.tsx`) documenta además el camino alternativo (`onSubmit` + `pending`). Ninguno de los otros formularios aplica una de las dos soluciones (`grep "data?.values"` sólo encuentra tickets).

Evidencia adicional (ADM-02): [ejecución] /admin/configuracion: dejé «Razón social» en blanco (sólo espacios), cambié «Dirección» y pulsé Guardar. El servidor rechazó (log: `updateSystemSettings({"ok":false}, {})`, sin escritura) y la pantalla volvió a mostrar TODOS los campos con el valor guardado —incluida la razón social «Servicios Industriales Chome Limitada» bajo el error «Ingresa el nombre de la empresa»— y la dirección tecleada desapareció. Captura: `qa/reports/uiux-2026-12-03/ADM-configuracion-reset-tras-rechazo-desktop.png`. Ninguno de estos formularios restaura valores desde `state` (`grep "state.values"` → vacío).

Evidencia adicional (CMB2-09): [sólo estático] las cinco acciones devuelven `{ ok:false, message, fieldErrors }` (`createFuelLoadAction`: «Revisa los datos»; `addPaymentAction`: «El pago excede lo que falta por pagar») sin devolver los valores, y los campos son no controlados (`Input name=…` sin `value`; `OptionSelect`/`DatePicker` con `name`). El propio repo documenta el mecanismo: `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:145-151` («React 19 pide el reset del formulario ANTES de correr la acción, así que con `action={handleSubmit}` un rechazo del servidor borraba el relato ya escrito») y lo cubre con `incident-report-form.test.tsx:73-75`. Aquí sólo sobreviven los pocos campos controlados (litros, neto, selects del movimiento).

**Impacto concreto:** si el servidor rechaza (stock que cambió, activo ya entregado, validación de negocio), la persona ve el aviso de error pero el motivo del ajuste, el estado en que recibió el equipo o las cinco narrativas de una mantención correctiva desaparecen (en edición vuelven al valor guardado, que parece «mi cambio no se hizo»). Hay que reescribir todo; en un alta de activo son ~20 campos.

También (ADM-02): quien corrige un RUT, un correo duplicado o un nombre de rol repetido ve el error pero ha perdido lo que escribió (y a veces el campo con el error aparece con un valor válido, contradiciendo el mensaje). En usuarios, un correo ya registrado borra nombre y correo; en plantillas se pierde el cuerpo HTML que se estaba editando.

También (CMB2-09): el administrativo que digita una factura de 15 campos (fecha, tarjeta, proveedor, faena, producto, boleta, medidores, nota) y recibe «Revisa los datos» vuelve a ver el formulario vacío (salvo litros y neto) y debe teclearlo de nuevo; igual en «Registrar pago» (monto > saldo borra fecha, método y comprobante) y en «Registrar movimiento» (litros, documento y observaciones).

**Corrección:** en la capa compartida (mismo hook de OPE-01): enviar por `onSubmit` con `startTransition` y `pending` (patrón ya soportado por `SubmitButton`) o devolver `values` desde `actionErrorResult` y que `Field`/`Input` usen `defaultValue={kept[name]}`. Aplicarlo primero a bodega (Ajuste, Baja, Conteo) y a las hojas de TI con texto largo.

Variante (ADM-02): en la capa compartida: (a) llevar estos formularios a `CatalogFormSheet`/un helper `useFormActionState` que envíe por `onSubmit` + `startTransition` como ya hace `catalog-form-sheet.tsx:85-89`, o (b) devolver `values` en `ActionState` y rehidratar `defaultValue` desde `state.values ?? initial`. Preferir (a) en hojas y diálogos; (b) en formularios de página completa […]

Variante (CMB2-09): en la capa compartida (`lib/hooks/`), un hook `useFormActionKeepingValues` (o devolver `values` en `ActionState` y rehidratar con `defaultValue`) y aplicarlo a estos 5 formularios; alternativa ya probada en el repo: `onSubmit` + `startTransition` (incident-report-form).

**Novedad:** Nuevo

**Origen:** OPE-02, ADM-02, CMB2-09

---

#### UIUX-03 — Doce `var(--color-*)` y un `--shadow-modal` que no existen en el tema: texto ilegible, tarjetas transparentes y hover/foco que no se aplican

**Severidad:** High

**Regla incumplida:** DESIGN.md §Reglas de uso («Siempre `var(--color-*)` del tema»), app/AGENTS.md regla 8 (cita justamente `--color-primary-contrast` como el peor bug de contraste), WCAG 2.2 1.4.3

· DESIGN.md «Tokens, no hardcodes» / «Reglas de uso» (sólo tokens del tema); Checklist: responsive/visual defects

· DESIGN.md § Color («Nunca hardcodear; siempre var(--color-*) del tema»: el token no está en `@theme`); app/AGENTS.md regla 8

· DESIGN.md «Reglas de uso» (sólo tokens del tema); app/AGENTS.md regla 8 (el bug de `--color-primary-contrast` nació igual); DESIGN.md «Accesibilidad» (foco visible: contorno de 2 px en `--color-primary`)

· DESIGN.md § Color («Nunca hardcodear… siempre `var(--color-*)` del tema»); WCAG 2.2 1.4.3/2.5.8

**Rutas afectadas:** chip activo de `HeaderSignals` (sólo las 3 que pasan `active`: `/solicitudes?…urgencia`, `/compras?factura=pendiente`, `/mantencion/notas-pedido`; las otras 5 que lo usan —`/admin/faenas`, `/admin/equipos`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/notificaciones`— nunca lo activan), `/prevencion/faenas/[worksiteId]`, `/prevencion/cphs/[committeeId]`(+`/certificacion`), `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/permisos/[permitId]`, `/prevencion/emergencias/[planId]`, `/prevencion/ppa`, `/ppa` (pública), `/admin/backups`, `/admin/suplencias`, `/prevencion/campanas`, `/admin/plantillas`, `/facturacion` y `/facturacion/cobranza`, `/soporte/[id]`

Además (PV1-03): /prevencion/permisos/[permitId] (rejilla de datos), /prevencion/ppa (tarjetas móviles), /prevencion/ppa/[id] (botones de decisión), /prevencion/campanas, /prevencion/pdtp/aplicabilidad, /prevencion/capacitacion (celda neutra), componentes `components/prevention/program-slot-list.tsx`. Fuera de mi alcance pero con el mismo defecto: components/ui/file-dropzone.tsx:73 (primitivo compartido), app/(public)/layout.tsx:29, emergencias/[planId], cphs/[committeeId], faenas/[worksiteId], higiene/grupos|programas.

Además (PV2-05): /prevencion/emergencias/[planId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/cphs/[committeeId], /prevencion/cphs/[committeeId]/certificacion, /prevencion/faenas/[worksiteId], /ppa (SiNo y recuadro de faena), layout de (public) (+ /prevencion/permisos y /prevencion/ppa/[id], fuera de mi lista)

Además (ADM-25): /admin/backups, /admin/folios, /admin/suplencias, /admin/plantillas, /admin/productos (previsualización de variantes EPP), /soporte/[id]

Además (PRI-20): cualquier ruta si el layout raíz falla (no reproducible sin forzar el error)

**Archivo y líneas:**
(token → usos; todos verificados con `rg -n -e '--color-<token>\b'`):
- `--color-primary-foreground`: `components/ui/header-signals.tsx:70`
- `--color-surface-1` (17): `app/(public)/layout.tsx:29`; `app/(public)/ppa/ppa-form-steps.tsx:75`; `app/(public)/ppa/ppa-form-sino.tsx:32`; `components/ui/file-dropzone.tsx:73`; `app/(app)/prevencion/faenas/[worksiteId]/worksite-profile.tsx:74`; `…/higiene/programas/[programId]/program-detail.tsx:81`; `…/higiene/grupos/[groupId]/group-detail.tsx:95`; `…/cphs/[committeeId]/committee-detail.tsx:143`; `…/cphs/[committeeId]/certificacion/certification-panel.tsx:164`; `…/permisos/[permitId]/permit-detail.tsx:211`; `…/emergencias/[planId]/plan-detail.tsx:120`; `…/ppa/ppa-list.tsx:323`; `…/ppa/[id]/review-panel.tsx:178`, `:179`; `app/(app)/admin/productos/epp-variant-preview.tsx:44`
- `--color-surface-hover`: `app/(app)/admin/suplencias/suplencias-client.tsx:191`; `app/(app)/prevencion/campanas/campanas-client.tsx:158`
- `--color-surface-muted`: `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573`; `components/prevention/program-slot-list.tsx:244`; `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198`
- `--color-warning-border`: `app/(app)/admin/suplencias/suplencias-client.tsx:154`; `app/(app)/facturacion/page.tsx:339` (este con `var(--color-border)` de respaldo)
- `--color-warning-soft`: `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:270` (con respaldo)
- `--color-text-secondary`: `app/(app)/admin/backups/backup-settings-form.tsx:129`
- `--color-focus-ring`: `app/(app)/admin/backups/backup-settings-form.tsx:147`; `…/backup-destinations-form.tsx:96`
- `--color-bg-subtle`: `app/(app)/soporte/[id]/page.tsx:88`
- `--color-primary-shade`: `app/(app)/admin/plantillas/template-list.tsx:200`
- `--color-neutral-100`: `app/global-error.tsx:22`
- `--shadow-modal`: `app/(app)/admin/folios/sequence-list.tsx:143`
- Clase sin token: `stroke-muted` en `app/(app)/combustibles/fuel-charts.tsx:57`, `:101`

Además (PV1-03): app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:211; app/(app)/prevencion/ppa/ppa-list.tsx:323; app/(app)/prevencion/ppa/[id]/review-panel.tsx:178-179; app/(app)/prevencion/campanas/campanas-client.tsx:158 (`--color-surface-hover`); app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198 (`--color-surface-muted`); app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573; components/prevention/program-slot-list.tsx:244; app/globals.css (no define ninguno de los tres: `grep -- "--color-surface-1" app/globals.css` → 0)

Además (PV2-05): app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:117-120 (patrón `gap-px bg-[var(--color-border)]` con celdas `bg-[var(--color-surface-1)]`); higiene/grupos/[groupId]/group-detail.tsx:95; higiene/programas/[programId]/program-detail.tsx:81; cphs/[committeeId]/committee-detail.tsx:143; cphs/[committeeId]/certificacion/certification-panel.tsx:164; faenas/[worksiteId]/worksite-profile.tsx:74; app/(public)/layout.tsx:29; app/(public)/ppa/ppa-form-sino.tsx:32; app/(public)/ppa/ppa-form-steps.tsx:75; components/ui/file-dropzone.tsx:73

Además (ADM-25): app/(app)/admin/backups/backup-settings-form.tsx:129 (`--color-text-secondary`), 147 (`--color-focus-ring` ×3); app/(app)/admin/backups/backup-destinations-form.tsx:96 (`--color-focus-ring` ×3); app/(app)/admin/folios/sequence-list.tsx:143 (`--shadow-modal`); app/(app)/admin/suplencias/suplencias-client.tsx:154 (`--color-warning-border`), 191 (`--color-surface-hover`); app/(app)/admin/productos/epp-variant-preview.tsx:44 (`--color-surface-1`); app/(app)/admin/plantillas/template-list.tsx:200 (`--color-primary-shade`); app/(app)/soporte/[id]/page.tsx:88 (`--color-bg-subtle`)

Además (PRI-20): app/global-error.tsx:22 (`background: "var(--color-neutral-100)"`), 18-25 (botón de 0,5 rem × 1,25 rem, 14 px), 47-61

**Evidencia:** [ejecución] (1) `/compras?factura=pendiente` como `admin` 1440×900: el chip activo «17 Facturación pendiente» tiene `color: lab(5.25 …)` (= el texto heredado, casi negro) sobre `background-color: lab(33.4 -34 8.9)` (#005c3f): contraste calculado 2,32:1 (AA exige 4,5:1). Captura: `qa/reports/uiux-2026-12-03/SCN-07-header-signals-active-desktop.png`. (2) `/prevencion/faenas/faLSIoq49ZGIcNokdzZ6s`: las 4 celdas de datos clave miden `background-color: rgba(0, 0, 0, 0)` dentro de `bg-[var(--color-border)] gap-px`, así que toda la franja se pinta como una losa gris en vez de cuatro celdas blancas con línea fina: `qa/reports/uiux-2026-12-03/SCN-07-surface-1-faena-desktop.png`. Comando de reproducción: extraer todos los `var(--color-*)` usados (`rg -o 'var\((--color-[a-z0-9-]+)'`) y restarle los `--color-*:` de `app/globals.css`.

Evidencia adicional (PV1-03): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: la rejilla «Estado / Tipo / Faena / Lugar / Supervisor…» sale como un bloque gris sólido (las celdas `bg-[var(--color-surface-1)]` quedan transparentes sobre el `bg-[var(--color-border)]` del contenedor `gap-px`). `permit-detail.tsx:211: <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">`. Barrido de tokens no definidos sobre los archivos del área: sólo esos tres.

Evidencia adicional (PV2-05): [ejecución/código] `grep -rn "surface-1" --include=*.css .` → vacío; `app/globals.css` define sólo `--color-surface`, `-2`, `-3`. El layout público computa `background-color: rgba(0,0,0,0)` en su contenedor (`PV2-publico-reportar-mobile.png`). En las fichas, la grilla de «datos de cabecera» usa el truco `gap-px` sobre fondo `--color-border`: con celdas transparentes toda la franja sale gris `#e5e5e5` en vez de celdas blancas con hairline. Verificado a la vista en `/prevencion/higiene/grupos/expgr-3-…` (`qa/reports/uiux-2026-12-03/PV2-higiene-grupo-desktop.png`: losa gris continua con seis datos); en las demás fichas es el mismo patrón [sólo estático].

Evidencia adicional (ADM-25): [ejecución] `grep -c -- "--<token>:" app/globals.css` → 0 para los ocho; barrido de todas las `var(--…)` de `admin/ perfil/ soporte/ pendientes/ components/admin` contra `app/globals.css`. Medición en /admin/backups con el campo «Días de retención» enfocado: `box-shadow` = anillo de 1 px en color de texto (cae a `currentColor`), `border-color` sin cambio (`oklab(0.90…)` = `--color-border`), i.e. no se aplica el anillo/borde de foco de la marca y el foco queda como una línea fina oscura; el modal de folios no tiene sombra; el cuadro «Invitación pendiente de entrega» de suplencias pierde su borde de advertencia; no hay hover en las filas de suplencias ni en «Editar» de plantillas, ni cebra en la vista previa EPP.

Evidencia adicional (PRI-20): [sólo estático] `grep -rn "neutral-100" app components lib` → sólo esa línea; `--color-neutral-100` no existe en `app/globals.css` (el tema define `--color-surface-2/3`, no `neutral-*`). La declaración es inválida en tiempo de cálculo: el botón queda sin fondo. El componente reemplaza al layout raíz, así que además `next/font` (Exo/Myriad) no se aplica (usa `system-ui`) y no hay `<h1>`: el título es un `<p>`.

**Impacto concreto:** el chip de filtro activo de ~8 bandejas (el que dice «Quitar filtro») es casi ilegible para quien acaba de aplicarlo; 7 fichas de Prevención muestran sus datos clave como una losa gris sin separaciones; el hover de filas de Suplencias y Campañas no existe; el borde de advertencia de Suplencias cae a `currentColor`; los campos de Backups pierden su estado de foco; el botón «Guardar» de Plantillas pierde su hover.

También (PV1-03): la ficha del permiso de trabajo —documento de seguridad crítico— abre con una franja gris plana que no se parece al resto de la plataforma; en PPA las opciones de decisión desactivadas pierden su fondo de «deshabilitado»; las tarjetas móviles del PPA quedan sin fondo.

También (PV2-05): la cabecera de seis fichas de detalle se ve como una losa gris sin separación de celdas (contradice «pozo blanco»); el error es silencioso porque `var()` inválido no avisa. Cualquier `hover` queda sin base.

También (ADM-25): el foco de los campos de respaldo es 1 px frente a los 2 px verde del resto; los demás son retoques visuales perdidos, pero muestran que no hay una guarda que detecte tokens inexistentes (no encontré ninguna en `components/__tests__`).

También (PRI-20): la pantalla de «error crítico» —la única que ve quien no puede ni cargar el shell— muestra un botón «Recargar» sin relleno, de ≈ 34 px de alto (bajo 44 px en teléfono) y sin encabezado para el lector.

**Corrección:** (1) `header-signals.tsx:70` → `text-white` (o `<Button variant="primary">` como pide la regla 8); (2) sustituir `--color-surface-1` por `--color-surface` (celdas blancas) o declarar el token en `@theme`; `surface-hover`/`surface-muted`/`bg-subtle`/`neutral-100`/`primary-shade` → `--color-surface-2`/`--color-surface-3`/`--color-primary-strong`; `warning-border`/`warning-soft` → `--color-warning-line`/`--color-warning-tint`; `text-secondary` → `--color-text-muted`; `focus-ring` → `--color-primary`; `--shadow-modal` → `--shadow-lg`; `stroke-muted` → `[&_line]:stroke-[var(--color-border)]`; (3) test que falle cuando un `var(--color-…)`/`--shadow-…` usado no esté definido (como `design-tokens-contrast.test.ts` para los pares): hoy el escaneo da 12 + 1, cualquiera nuevo debe romper el CI.

Variante (PV1-03): definir los alias en `@theme` (o reemplazar por `--color-surface`/`--color-surface-2`) y agregar una guarda tipo `design-tokens-contrast.test.ts` que falle cuando un `var(--color-*)` no exista en `app/globals.css`.

Variante (PV2-05): reemplazar por `--color-surface` (o definir `--color-surface-1` en `@theme` si se quiere un nivel intermedio) y agregar a `components/__tests__/ui-primitives-no-literal-colors.test.ts` una prueba que falle con `var(--color-*)` no definido en `globals.css`.

Variante (ADM-25): reemplazar por tokens reales (`--color-primary`/`--color-primary-line` para el foco —o la clase global `focus-visible`—, `--color-warning-line`, `--color-surface-2`, `--color-primary-strong`, `--color-text-muted`, `--shadow-lg`) y agregar a `components/__tests__/design-tokens-*.test.ts` un escaneo que falle ante `var(--x)` sin definición en `globals.css`.

Variante (PRI-20): `global-error.tsx` → fondo `var(--color-surface-2)` (o un hex documentado si el CSS global no se carga aquí), `minHeight: 44`, `<h1>` en lugar del `<p>` del título y `role="alert"` en el contenedor. El texto ya dice «recarga la página»; ver también UI-TRV-4 (AUDITORIA_UI_MANTENCION_2026-11-28.md) por el contenido.

**Novedad:** Ya reportado en parte — SCN-08: Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30 línea 398, sólo `--color-surface-1` en Inspecciones, «sigue vigente» y ampliado a 17 usos); el resto Nuevo | PV1-03: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, marcado resuelto sólo para Inspecciones) — sigue vigente en las rutas listadas | PV2-05: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, sigue vigente; el reporte previo decía «la captura no demuestra un defecto perceptible», aquí sí hay efecto visible en 6 fichas de Prevención y en el PPA público). El resto: Nuevo.

**Verificación del agente principal:** Verificado por el agente principal: `grep -e '--color-<token>\s*:'` sobre `app/` y `components/` → 0 definiciones para los 11 tokens citados; `--color-surface-1` tiene 15 usos en TS/TSX.

**Origen:** SCN-08, PV1-03, PV2-05, ADM-25, PRI-20

---

#### UIUX-04 — `admin:users` no tiene techo: quien lo posee puede darse (o dar a otro) cualquier rol o permiso que no sea de administración

**Severidad:** High

**Regla incumplida:** Prioridad: autorización (AGENTS.md «Rule Priority» 2); «Authorization and Navigation Parity»; segregación de funciones P9 (`lib/auth/segregation.ts`).

**Rutas afectadas:** `/admin/usuarios` (crear, editar, invitar); acciones `createUser`, `updateUser`, `inviteUser`.

**Archivo y líneas:**
- `app/(app)/admin/usuarios/actions.helpers.ts:54-61` (única restricción de rol: `administrador`) y `:99-110` (única restricción de permiso: `isSensitiveGrant`)
- `lib/auth/sensitive-permissions.ts:19-39` (módulo `admin` + 5 permisos nombrados)
- `app/(app)/admin/usuarios/page.tsx:86-89` (la UI ofrece todo lo demás)
- `app/(app)/admin/usuarios/actions/update.ts:24-60` (no hay guarda de «uno mismo»; `delete.ts:36` y `toggle-active.ts:49` sí la tienen)
- `modules/admin/manifest.ts:150,187` (`admin:users` lo tienen también `secretaria` y `prevencionista`)
- `modules/billing/manifest.ts:136,139,146` («Secretaría … NO aprueba propuestas ni confirma pagos»; `billing:approve_proposal` y `billing:confirm_payments` sólo para `jefa_chome`)

**Evidencia:** [sólo estático]
```
// actions.helpers.ts:54-55   rol: sólo se bloquea «administrador»
const includesAdmin = selected.some((role) => role.name === "administrador")
if (includesAdmin && !canManageAdmins) { return { ok:false, fieldErrors:{ roleIds:["Solo un administrador puede asignar el rol Administrador"] } } }
// actions.helpers.ts:99     permisos: sólo módulo `admin` + lista de 5
const sensitive = selected.filter(isSensitiveGrant)
// page.tsx:86-89            la UI lista todos los roles y permisos salvo esos
const availableRoles = allRolesData.flatMap((role) => canManageAdmins || role.name !== "administrador" ? [...] : [])
```

**Impacto concreto:** una secretaria o un prevencionista (roles globales con `admin:users`) abre `/admin/usuarios`, edita su propia ficha y se agrega el rol `jefa_chome`
(aprobar propuestas, confirmar y revertir pagos, aceptar excepciones de factura) o permisos sueltos como `billing:confirm_payments`. El manifiesto de Facturación
declara que ese rol no debe poder hacerlo; el techo de `SENSITIVE_GRANT_PERMISSIONS` es una lista de 5 y cualquier permiso con consecuencias de gobierno que no esté
ahí (la lista es «explícita a propósito») se concede sin contraparte. Queda en bitácora, pero nada lo impide ni lo somete a otra persona.

**Corrección:** en el servidor (`validateRoleWorksiteRules`/`validatePermissionRules`, capa compartida de las tres acciones) exigir que quien no tiene `admin:manage_admins`
sólo pueda conceder roles y permisos que él mismo posee (techo = conjunto efectivo del actor) y rechazar la edición de la propia ficha (`d.id === session.user.id`),
con el mismo mensaje que `toggle-active.ts:49`. Después, filtrar `availableRoles`/`availablePermissions` en `page.tsx` con el mismo predicado (la UI sólo refleja).

**Novedad:** Ya reportado (auditoria/03-admin-usuarios/hallazgos.md USR-001; auditoria/07-reauditoria/informe.md:63 lo da por cerrado) — sigue vigente: el cierre cubrió sólo las 5 llaves nombradas, no el techo general.

**Verificación del agente principal:** Verificado por el agente principal el 2026-12-03 leyendo `actions.helpers.ts:54-61` y `:99-110`, `update.ts:24-60` y `modules/admin/manifest.ts:150,187`: ningún techo salvo el rol «administrador» y 5 permisos nombrados; `canManageUserInAdminScope` no excluye la ficha propia.

**Origen:** AUT-01

---

#### UIUX-05 — El cajón de navegación móvil no es un modal: sin rol, sin foco dentro, Esc no lo cierra y el Tab recorre la página que queda detrás

**Severidad:** High

**Regla incumplida:** WCAG 2.2 2.1.1, 2.4.3 Orden del foco, 4.1.2; app/AGENTS.md regla 7 (menú); DESIGN.md § Mobile («drawer»)

**Rutas afectadas:** todas las del shell `(app)` a < 1024 px (verificada `/admin/usuarios` a 390×844; el cajón es el mismo en todas)

**Archivo y líneas:**
components/layout/app-shell.tsx:97-125 (cajón y overlay); components/layout/top-bar.tsx:198-212 (botón hamburguesa); components/layout/mobile-nav.tsx:56

**Evidencia:** [ejecución] Tras pulsar «Abrir menú»: `role=null`, `aria-modal=null`, sin `aria-label`; `activeInDrawer=false` (el foco queda en el botón que ahora se llama «Cerrar menú», detrás del overlay); `main` sin `inert` ni `aria-hidden`. Esc: el cajón sigue abierto (`still open: true`). Orden de Tab con el cajón abierto: `OUT:Ir a… · OUT:Notificaciones · OUT:Nuevo usuario · OUT:Invitar · OUT:Editar usuario…` (todo fuera del cajón: el cajón va antes de la barra en el DOM, así que Tab hacia adelante desde el botón nunca entra en él; sólo Shift+Tab). Captura `qa/reports/uiux-2026-12-03/PRI-drawer-usuarios-mobile.png`.
```
<div className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden bg-(--color-chrome) border-r ...">
  <MobileNav .../>      // sin role="dialog", sin trampa de foco, sin onKeyDown Escape
```

**Impacto concreto:** en el teléfono —el dispositivo de la faena— quien navega con teclado externo, lector de pantalla o conmutador no tiene salida con Esc, y el lector recorre el contenido tapado por el overlay (acciones como «Eliminar usuario» quedan activables mientras el menú «está abierto»).

**Corrección:** en `app-shell.tsx` montar el cajón con `DialogPrimitive` de Radix (da `role=dialog`, `aria-modal`, trampa de foco, Esc y retorno de foco) estilizado como cajón lateral —`SheetContent` hoy sólo tiene la variante centrada/pantalla completa— o, como mínimo, `role="dialog" aria-modal="true" aria-label="Menú de navegación"`, `onKeyDown` Esc → `closeDrawer`, `inert` sobre el resto del shell y devolver el foco a `onMenuToggle`. Ajustar `top-bar.tsx:198` para que `aria-controls` apunte al cajón.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal en `components/layout/app-shell.tsx:97-125`: el cajón es un `div` con `fixed` sin `role`, sin gestión de foco ni manejo de Esc.

**Origen:** PRI-02

---

#### UIUX-06 — Crear, extender y revocar suplencias (cuentas con los roles del titular) no deja rastro en la auditoría

**Severidad:** High

**Regla incumplida:** Prioridad: integridad de datos y seguridad; `app/(app)/AGENTS.md` TB3 («Toda acción que escribe lleva `recordAudit`»)

**Rutas afectadas:** /admin/suplencias

**Archivo y líneas:**
lib/services/substitutions.ts:38-150 (crear 38-117, extender 119-137, revocar 139-150; sólo `logger.info` en 111, 135 y 148); app/(app)/admin/suplencias/actions.ts:1-77 (ninguna de las tres acciones llama a `recordAudit`)

**Evidencia:** [sólo estático] `createTemporarySubstituteUser` inserta un `users` activo, copia `userRoles` y `worksiteUsers` del titular y crea una invitación; `grep -n "audit\|Audit" lib/services/substitutions.ts` → sin resultados. La base de auditoría no tiene cuentas temporales (`select count(*) from users where is_temporary` → 0), así que el defecto se comprueba por código, no por filas; el resto de las acciones de `/admin/*` sí auditan (usuarios, roles, folios, seguridad…).

**Impacto concreto:** el administrador que crea una cuenta con acceso de, por ejemplo, Compras o Bodega para una persona externa, o que la reactiva con «+15 días», no queda en «Log de auditoría»; quien investigue un acceso indebido no tiene quién, cuándo ni sobre qué titular. A diferencia de las demás operaciones sobre usuarios (crear, invitar, editar, activar, eliminar: todas con `recordAudit`), ésta no deja huella.

**Corrección:** en el servicio (capa correcta), registrar `recordAudit` con `entityType: "user"` (o `"temporary_substitute"`), `entityId`, `oldState/newState` (`validUntil`, `isActive`, `substituteForUserId`, roles heredados) en las tres funciones y en `expireLapsedTemporaryUsers`; dentro de la misma transacción donde exista. Agregar un test de servicio que exija la fila de auditoría.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `grep recordAudit` sobre `lib/services/substitutions.ts` y `app/(app)/admin/suplencias/` → 0 coincidencias; sólo `logger.info`.

**Origen:** ADM-01

---

#### UIUX-07 — Soporte: tickets «Resueltos» aparecen «Vencido» en rojo y entran en el filtro «Fuera de SLA»; los recordatorios sólo cuentan los abiertos

**Severidad:** High

**Ajuste de severidad:** El agente de Administración lo marcó Medium; sube a High porque presenta como vencido un estado de negocio falso (tickets ya resueltos) y contamina el filtro «Fuera de SLA».

**Regla incumplida:** Prioridad: correcta lógica de negocio; Checklist: terminology consistency (un estado que no corresponde a la fila)

**Rutas afectadas:** /soporte, /soporte/[id]

**Archivo y líneas:**
app/(app)/soporte/report-list.tsx:24-31 (`slaLabel(dueAt)` ignora `estado`), 71,91-93; lib/services/feedback.ts:240-251 (filtro `overdue`/`due_soon` sin excluir `resuelto`/`descartado`); contraste: lib/services/feedback-sla-reminders.ts:23-26 (`inArray(estado, ["abierto","en_progreso"])`); app/(app)/soporte/[id]/page.tsx:188-191 (SLA como fecha sin estado)

**Evidencia:** [ejecución] Filas leídas de la tabla de /soporte (admin): «Error | Reporte de demostración 5 | … | Resuelto | **Vencido · 05-11-2026**», «… 6 | Resuelto | Vencido · 10-11-2026», «Error en /combustibles/importar | … | Resuelto | Vencido · 06-09-2026», «EVALUACIONES SST LISTA DE TRABAJADORES | … | Resuelto | Vencido · 13-07-2026». BD: `select estado, count(*), count(*) filter (where due_at < now()) from feedback_reports group by 1` → `resuelto|4|4`. Captura: `qa/reports/uiux-2026-12-03/ADM-soporte-sla-resueltos-desktop.png`. El encabezado de la página dice «prioriza los que vencen o ya están fuera de SLA».

**Impacto concreto:** la bandeja de atención se llena de tickets ya cerrados marcados en rojo; el gestor no distingue lo que realmente está fuera de plazo y el filtro «Fuera de SLA» devuelve cuatro tickets resueltos junto a los abiertos.

**Corrección:** en `slaLabel` y en el servicio, si `estado` ∈ {resuelto, descartado} mostrar «Resuelto en plazo»/«Resuelto con atraso» (comparando `resolvedAt` con `dueAt`) o «—», y excluir esos estados de los filtros `overdue`/`due_soon`, igual que el job de recordatorios.

**Novedad:** Nuevo

**Origen:** ADM-16

---

#### UIUX-08 — Los enlaces «OC emitidas» del tablero, Analítica y Reportes aterrizan en una bandeja de Compras que no contiene esas OC

**Severidad:** High

**Regla incumplida:** A1 (cada tile lleva a su subconjunto, no al total) · DESIGN.md «Drill-down» («El gráfico cuenta lo mismo que lista la tabla») · Checklist: KPI count and actionability

**Rutas afectadas:** `/analitica`, `/dashboard` (vistas Resumen, Adquisiciones y Finanzas), `/reportes`, destino `/compras`

**Archivo y líneas:**
`app/(app)/compras/list-scope.ts:33-38` (la bandeja sólo admite `draft`/`cancelled`, o `COMPLETED_RECEIPT_ORDER_STATUSES` con `factura=pendiente`); enlaces: `app/(app)/analitica/page.tsx:164,174` (tiles «Gasto total» y «Órdenes de compra» → `/compras` sin período), `app/(app)/analitica/page.tsx:96-101` (Pareto → `/compras?desde&hasta&proveedor`), `app/(app)/dashboard/sections/finance-section.tsx:293-300` (ranking de proveedores) y `:314` (ranking de faenas → `/compras?faena=`), `app/(app)/dashboard/sections/acquisitions-section.tsx:81` (tile «OC emitidas» → `/compras`), `app/(app)/dashboard/views/resumen-view.tsx:344,477` (`periodWindowHref(…, "/compras")`), `app/(app)/reportes/page.tsx:191` (tile «OC emitidas»).

**Evidencia:** [ejecución] En la base de auditoría las OC emitidas del período son `closed` (OC-2026-9082, 0058, 0061: son las 3 que cuenta Analítica). Con `proveedor=mock-mant-sup-2` (Hidráulica Concepción, $960.413 en el Pareto) `/compras?desde=2026-11-04&hasta=2026-12-03&proveedor=mock-mant-sup-2` responde «Sin solicitudes por comprar … No hay órdenes que coincidan con los filtros aplicados» en las dos secciones. Sin proveedor, `/compras?desde=2026-11-04&hasta=2026-12-03` lista dos OC **anuladas** (0062, 0059) —que la cifra no cuenta— y ninguna de las 3 emitidas. Captura: `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`. El comentario de `finance-section.tsx:291` afirma que «la lista reproduce exactamente el período que suma el ranking»; no es así.

**Impacto concreto:** quien mira «OC emitidas: 3 · $1.073.106» y hace clic para ver cuáles son llega a una lista vacía (o a otra población) y concluye que la cifra está mal o que perdió datos; el camino para auditar el gasto desde el tablero está roto en 6 puntos de entrada. La cifra y la lista dicen cosas distintas.

**Corrección:** en la capa de destino, no en cada tile: que `/compras` reconozca el parámetro de período/proveedor/faena con una vista «Emitidas en el período» (p. ej. `?estado=emitidas`, tab propia con las OC `sent…closed` emitidas en la ventana, `issuedOrderPredicate`) o que los 6 enlaces apunten a la lista que sí contiene esas OC (`/recepcion?estado=<todas>` con `proveedor`/`faena`, o el detalle `/compras/[id]` cuando hay una sola). Añadir un test que asegure que el recuento del tile y el de la lista destino coinciden.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `app/(app)/compras/list-scope.ts:33-38` limita la bandeja a `draft`/`cancelled` (o facturación pendiente).

**Origen:** ADQ-01

---

#### UIUX-09 — Inicio dibuja el mes en curso como una caída a 0 y lo compara con el mes anterior completo

**Severidad:** High

**Ajuste de severidad:** El agente de Adquisiciones lo marcó Medium; sube a High porque la primera pantalla de la plataforma, para todos los roles, muestra una caída del 100 % que es sólo calendario.

**Regla incumplida:** DESIGN.md «Gráficos»/Reglas («Un mes en curso o sin datos del proveedor se marca (parcial / hueco), nunca se dibuja como una caída»; «una tasa o un plazo nunca va sin su n») · A5b

**Rutas afectadas:** `/dashboard` (vista Resumen y gráficos de tendencia compartidos)

**Archivo y líneas:**
`app/(app)/dashboard/charts/trend-charts.tsx:152-163` (titular «N {noun} en {mes}» + `Delta value={current − previous}` sobre dos totales mensuales, `:158`) y `:167-230` (la serie llega hasta el último punto, sin tramo punteado ni columna tenue; `grep partial|parcial` en el archivo → vacío); contraste: `app/(app)/analitica/` sí marca «dic-26*» y «Mes parcial» (captura `shots/admin-desktop/analitica.jpg`).

**Evidencia:** [ejecución] El 3 de diciembre, `shots/admin-desktop/dashboard.jpg` muestra «Tendencia operativa»: el titular dice «0 solicitudes en diciembre ↓20 vs. nov», la curva cae a 0 en «Dic» con un punto lleno y la leyenda marca «Solicitudes 0 · OC emitidas 0 · Recepciones 0», sin ninguna indicación de que el mes lleva tres días. El bloque «Flujo del mes» de la misma pantalla repite «0 ↓20 vs. nov».

**Impacto concreto:** los primeros días de cada mes la gerencia lee una caída del 100 % en solicitudes, OC y recepciones que es sólo calendario; es la primera pantalla de la plataforma para todos los roles.

**Corrección:** en `OperationalTrendChart` (y en el delta de «Flujo del mes»): marcar el último mes como parcial (columna/tramo tenue, asterisco en el eje, «mes en curso» en el titular) y comparar contra el mismo tramo del mes anterior («vs. 1–3 nov») o suprimir el delta mientras el mes sea parcial; reutilizar el tratamiento de `MonthlyTrendChart`.

**Novedad:** Nuevo

**Origen:** ADQ-21

---

#### UIUX-10 — La PWA de terreno no tiene tiempo límite en ninguna de sus tres llamadas de red: con señal «colgada» el formulario queda bloqueado sin salida

**Severidad:** High

**Regla incumplida:** Interfaces de terreno (mala conectividad: estados pendiente/error/reintento); Prioridad: correcto comportamiento de negocio; WCAG 2.2 2.2.1 (límites de tiempo/sin salida) y 3.3.4

**Rutas afectadas:** `/tae` (formulario y envío), `/tae/acceso/[accessToken]` y `/tae/access/[accessToken]` (activación)

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:83` (validación del acceso al abrir, `fetch` con `signal` que sólo se aborta al desmontar); `app/(public)/tae/tae-submitter.ts:87` (`fetch("/api/tae/submit")` sin `signal` ni tiempo máximo); `app/(public)/tae/access/[accessToken]/access-activation.tsx:80-85`; `app/(public)/tae/tae-form.tsx:161` (spinner sin texto); `components/combustibles/field-load/field-load-wizard.tsx:282,336` (`Atrás` y `Enviando…` deshabilitados mientras `submitting`)

**Evidencia:** [ejecución] Con `/api/tae/submit` sin responder (el caso típico del faena: hay barras pero no pasa tráfico), a los 12 s la pantalla «Revisar y enviar» queda con `Atrás` y `Enviando…` deshabilitados y ningún botón de cancelar ni «Guardar y enviar después»: `CMB1-tae-envio-colgado-mobile.png`. `createPublicSubmitter` sólo encola cuando `fetch` **lanza**; un `fetch` que no termina nunca llega a ese `catch`. Lo mismo al abrir: `TaeForm` espera la respuesta de `/api/tae/access` antes de mostrar nada y sólo lee la configuración guardada (`getTaeAccessConfig`) si el `fetch` falla (líneas 96-111): con la configuración ya en el teléfono la persona ve un spinner (`CircleNotch` sin texto ni `role="status"`) hasta que el navegador corta la conexión. Con la configuración ya guardada en IndexedDB y `/api/tae/access` sin responder, a los 15 s el documento tiene `innerText` vacío, un `svg.animate-spin` y 0 botones: pantalla en blanco con un círculo (`CMB1-tae-acceso-colgado-mobile.png`).

**Impacto concreto:** el operador que carga combustible con 4 fotos pesadas en una faena con cobertura intermitente no puede volver atrás, corregir ni dejar la carga en cola: sólo cerrar la app. No pierde lo tecleado (hay borrador), pero la tarea queda bloqueada minutos y es lo que más se repite en terreno.

**Corrección:** en `createPublicSubmitter`/`sendQueued` envolver el `fetch` con `AbortSignal.timeout(20_000)` (o `AbortController`) y tratar el aborto como error de red (encolar y devolver `queued`); mostrar bajo «Enviando…» un botón «Guardar y enviar después». En `TaeForm`, mostrar de inmediato la configuración guardada (`getTaeAccessConfig`) y validar el acceso en segundo plano con el mismo tiempo máximo; añadir `role="status"` y un texto («Abriendo el formulario…») al spinner de `tae-form.tsx:161` y de `access-activation.tsx`.

**Novedad:** Nuevo

**Origen:** CMB1-01

---

#### UIUX-11 — «Registrar pago» no dice su consecuencia y no hay forma de anularlo; método de pago en texto libre

**Severidad:** High

**Regla incumplida:** Prioridad 1 (integridad de datos: un pago erróneo no se puede corregir desde la plataforma) / Checklist «destructive-action confirmation» (acción con consecuencia dicha en palabras) / A6 (vocabulario consistente)

**Rutas afectadas:** `/combustibles/pagos/estados/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:208-232`; `app/(app)/combustibles/actions-module/statements.ts:132-217`

**Evidencia:** el diálogo dice sólo «Por pagar: $X» (`DialogDescription`) y su botón «Registrar pago» inserta en `fuel_payments`, recalcula `paidAmount` y pasa el estado a `paid`/`partial` (statements.ts:171-198). No existe acción para eliminar o anular un pago (búsqueda `deletePayment|voidPayment|removePayment` sin resultados en `app/`, `lib/`, `components/`). `paymentMethod` es `<Input>` libre con la pista «Transferencia, cheque…» (:226-228) y `amount` admite centavos (`step="0.01"`) para pesos chilenos.

**Impacto concreto:** un monto o comprobante mal digitado queda para siempre en el estado de cuenta y el saldo; con un pago que lo salda el estado queda «Pagado» sin que el diálogo lo avise. Métodos escritos distinto («Transf.», «transferencia») impiden agrupar pagos.

**Corrección:** en el diálogo, mostrar el efecto antes de enviar («Quedan $Y por pagar» / «El estado quedará Pagado») y dejarlo como segundo paso de confirmación; `OptionSelect` para el método (transferencia, cheque, efectivo…); `step="1"`; y una acción de anulación con motivo y `recordAudit` (o decir en el diálogo que el pago no se puede deshacer).

**Novedad:** Nuevo

**Origen:** CMB2-13

---

#### UIUX-12 — Pantallas PDTP que exigen «programa activo» son callejones sin salida cuando existe un borrador; el CTA «Crear programa» lleva a «El programa 2026 ya existe»

**Severidad:** High

**Regla incumplida:** A4 (EmptyState con CTA real que resuelve), 5-second test, Checklist: empty state + real CTA

**Rutas afectadas:** /prevencion/pdtp/acciones, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas (acción de cabecera «Crear programa» con un programa del año ya existente), /prevencion/constancias (`EmptyState «No hay un programa activo»` sin botón: constancias-workbench.tsx:62-64), /prevencion/pdtp/obligaciones (ver PV1-15), /prevencion/pdtp/nuevo (callout de destino)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/acciones/page.tsx:102-103; app/(app)/prevencion/pdtp/aplicabilidad/page.tsx:49-54; app/(app)/prevencion/pdtp/cobertura/page.tsx:33-42; app/(app)/prevencion/pdtp/plantillas/page.tsx:34; app/(app)/prevencion/pdtp/nuevo/create-form.tsx:104-113

**Evidencia:** [ejecución] BD: un único programa `pdtp-2026-v1` en `draft` (el mismo estado que la auditoría funcional documenta en producción, PDTP-00). Capturas: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg → sólo `<p>` «No hay un programa PDTP activo para 2026.» (sin EmptyState ni botón); qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aplicabilidad.jpg → «Sin programa preventivo activo para 2026 / Crear programa». Ese botón apunta a `/prevencion/pdtp/nuevo`, cuyo formulario responde `Callout «El programa 2026 ya existe»` (create-form.tsx:105).
`acciones/page.tsx:103: <p className="text-sm text-(--color-text-muted)">No hay un programa PDTP activo para {year}.</p>`

**Impacto concreto:** hoy en producción tres de los ítems del menú PDTP (Medidas, Aplicabilidad, Cobertura MIPER y legal) muestran «no hay programa» o mandan a crear uno que ya existe; la jefatura no encuentra que lo que falta es **activar** el borrador (su acción real está en /pdtp/[programId]). Un prevencionista entiende «Medidas = 0».

**Corrección:** un solo componente compartido `PdtpNoActiveProgramState` que reciba el estado del año (ninguno / borrador / en revisión) y diga «El programa 2026 (v1) está en borrador y aún no se activa» con CTA «Abrir el programa» (`/prevencion/pdtp/${id}`) para quien puede gestionarlo; «Crear programa» sólo cuando no existe ninguno. Usarlo en las cuatro rutas; en `acciones/page.tsx` reemplazar el `<p>` por `EmptyState`.

**Novedad:** Nuevo (la causa funcional es AUDITORIA-FUNCIONAL-PREVENCION PDTP-00; el callejón de la interfaz no está descrito)

**Origen:** PV1-02

---

#### UIUX-13 — /reportar-incidente: si la red falla, el botón queda bloqueado para siempre y no se avisa nada

**Severidad:** High

**Regla incumplida:** UI Audit Checklist «mutation success/error feedback»; interfaces de faena (mala conectividad y reintento: nada se pierde, el usuario sabe qué pasó)

**Rutas afectadas:** /reportar-incidente (pública, la usa el trabajador de faena desde el teléfono)

**Archivo y líneas:**
app/(public)/reportar-incidente/report-form.tsx:30-46 y :99

**Evidencia:** [ejecución] En móvil 390 px, con el formulario completo y `context.setOffline(true)`, al pulsar «Enviar reporte» la consola da `PAGEERROR Failed to fetch`, el botón queda `disabled=true` indefinidamente, no hay ningún `role="alert"` ni texto de error (el texto tecleado sí se conserva). Captura `qa/reports/uiux-2026-12-03/PV2-publico-reportar-offline-mobile.png`.
```
setPending(true)
const response = await submitPublicIncidentReportAction({...})   // lanza TypeError si no hay red
setPending(false)            // nunca se ejecuta
setResult(response)
```

**Impacto concreto:** quien reporta un casi-accidente en un patio con mala señal (el caso de uso del canal) ve un botón muerto sin explicación; no hay reintento ni cola (a diferencia de `/prevencion/incidentes/reportar` y `/ppa`, que sí encolan), así que lo más probable es que abandone o recargue y pierda el relato. El canal anónimo es justamente el que no puede apoyarse en un mando que lo repita.

**Corrección:** envolver el envío en `try/catch/finally`, devolver `setResult({ok:false, message:"Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo."})` y re-habilitar el botón; mejor aún, usar `useOperation` (ya traduce la falla de red a `offline`) y ofrecer guardar el borrador en `localStorage` hasta que vuelva la señal. Exigir un texto de ayuda cuando el botón está deshabilitado por no elegir faena (hoy no dice por qué).

**Novedad:** Nuevo

**Origen:** PV2-01

---

#### UIUX-14 — PPA público: la respuesta elegida («Sí»/«No») se pinta verde oscuro sobre verde oscuro (1,97:1)

**Severidad:** High

**Regla incumplida:** WCAG 2.2 1.4.3 (contraste de texto 4,5:1); app/AGENTS.md regla 8 (nunca un token inventado como texto sobre `--color-primary`: «el peor bug de contraste de la plataforma»)

**Rutas afectadas:** /ppa (pasos 2 y 3: ¿cambio?, ¿peligro sin controlar?, ¿es seguro comenzar?)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-sino.tsx:31

**Evidencia:** [ejecución] `text-[var(--color-primary-ink,white)]` sobre `bg-[var(--color-primary)]`: `--color-primary-ink` SÍ existe (`oklch(0.230 0.090 166)`, texto oscuro «sobre menta»), así que el fallback `white` nunca se usa. Computado en el botón seleccionado: fondo `lab(33.4 -34.2 8.9)`, texto `lab(11.9 -30.7 8.3)` = 1,97:1 (blanco sobre ese verde mediría 8,09:1). Captura `qa/reports/uiux-2026-12-03/PV2-ppa-paso2-mobile.png` (el «No» elegido casi no se lee).

**Impacto concreto:** el trabajador responde la pregunta que decide si se detiene el trabajo y no puede leer cuál marcó; con sol o guantes es ilegible. Sólo la rama «peligro» (rojo + blanco) está bien.

**Corrección:** `text-white` (o `text-[var(--color-on-primary)]` si existe) en la rama no-peligro, igual que `Button variant="primary"`; añadir un ícono de check al elegido para no depender sólo del color.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `ppa-form-sino.tsx:31` usa `text-[var(--color-primary-ink,white)]` sobre `bg-[var(--color-primary)]`; `--color-primary-ink` = `oklch(0.230 0.090 166)` (`app/globals.css:46`), oscuro sobre verde oscuro.

**Origen:** PV2-02

---

### Medium (122)

#### UIUX-15 — TB4: el primitivo `RowActions` que exigen las reglas no existe y cada lista arma su propio menú «⋯» o repite 2–6 botones iguales por fila

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB4; components/AGENTS.md («per-row actions repeated as several buttons → `RowActions` (`components/ui/row-actions.tsx`); never a page-local menu»); DESIGN.md/AGENTS.md vs código (discrepancia)

· TB4; components/AGENTS.md (primitivo único); DESIGN.md §Estados de UI

· TB4 («nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`)

· TB4 («Nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`); `components/AGENTS.md` (per-row actions → `RowActions`)

· TB4 («Editar, eliminar, duplicar… van en RowActions; Eliminar último, en text-danger, con ConfirmDialog»; «máximo una acción contextual por fila»)

· TB4 · components/AGENTS.md («per-row actions repeated as several buttons → RowActions; never a page-local menu») · TB1/TB6

· app/(app)/AGENTS.md TB4 («Nunca tres botones iguales repetidos en cada fila… el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), components/AGENTS.md («per-row actions … → `RowActions` (`components/ui/row-actions.tsx`)»)

· TB4 (acciones frecuentes a la vista, raras en el menú; historial va en `RowActions`) y «Nunca tres botones iguales repetidos en cada fila»

· TB4 (como máximo una acción contextual visible por fila; el detalle se abre desde la identidad; editar/anular van en `RowActions`)

· TB4 (como máximo una acción visible por fila, el resto en `RowActions` con `aria-label="Acciones de <identidad>"`)

· TB4, TB6

**Rutas afectadas:** `/admin/usuarios` (verificada: Editar · Desactivar · Eliminar visibles en cada fila), `/solicitudes` (icono «Eliminar» por fila), `/admin/faenas`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/productos`, `/admin/equipos`, `/admin/centros-costo`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/entregas`, `/bodega`, `/ti/mantenciones`, `/ti/asignaciones`, `/prevencion/documentacion`, `/prevencion/capacitacion`, `/prevencion/inspecciones/plantillas`

Además (SCN-13): `/entregas`, `/bodega` (menú de fila de stock), `/ti/asignaciones`, `/ti/mantenciones`, `/prevencion/capacitacion`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`, `/facturacion/cobranza`, `/combustibles/fuentes`, `/admin/*` (catálogos con `CatalogRowActions`)

Además (SCN-37): `/admin/cargos` (4 por fila), `/admin/productos` (4), `/admin/usuarios` (3), `/admin/faenas` (3), `/admin/epps` y `/admin/productos/familias` (3), `/admin/inventario-faena` (3), `/entregas` (3); además `/admin/centros-costo`, `/admin/proveedores`, `/admin/trabajadores`, `/admin/equipos`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` (2 por fila vía `CatalogRowActions`)

Además (ADM-11): /admin/usuarios (3), /admin/cargos (hasta 5), /admin/productos (4), /admin/productos/familias (3), /admin/faenas (3), /admin/trabajadores, /admin/proveedores, /admin/equipos, /admin/centros-costo, /admin/tipos-activo, /admin/flota-catalogos/vehiculos, /admin/flota-catalogos/proveedores-combustible, /admin/flota-catalogos/propietarios (2); /admin/escenarios-emergencia, /admin/flota-catalogos/tipos-equipo, …/productos-combustible (botones de texto «Editar»+«Desactivar» en el 100 % de las filas)

Además (ADQ-04): `/solicitudes`, `/compras` (registro de OC)

Además (ADQ-05): `/entregas`

Además (CMB1-06): `/combustibles/fuentes` (tabla «Archivos importados»), `/combustibles/fuentes/archivos`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`

Además (CMB2-03): `/combustibles/cargas`

Además (OPE-07): `/control-operacional`, `/flota/turnos`, `/bodega/guias`, `/flota/traslados` (un «Anular» por fila), `/ti/mantenciones`

Además (PV1-07): /prevencion/pdtp/[programId]/editar

Además (PV2-28): /prevencion/coordinacion

**Archivo y líneas:**
components/ui/ (no hay `row-actions.tsx`; `ls components/ui | grep row` vacío); implementaciones locales: components/admin/catalog-row-actions.tsx:9-100 (dos o tres botones de icono siempre visibles), app/(app)/bodega/stock-row-menu.tsx:46, app/(app)/entregas/deliveries-table.tsx:60, app/(app)/ti/mantenciones/maintenance-table.tsx:88, app/(app)/ti/asignaciones/assignments-table.tsx:121, app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:95, app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:159, app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:452

Además (SCN-13): la regla está en `app/(app)/AGENTS.md:195-199` y `:245`, `components/AGENTS.md:33-34`, `DESIGN.md:478` y `:935` (`<ErrorState>`); no existe `components/ui/row-actions.tsx` ni `components/ui/error-state.tsx` (`ls`). Implementaciones locales: `app/(app)/entregas/deliveries-table.tsx:4`, `app/(app)/bodega/stock-row-menu.tsx:4`, `app/(app)/ti/asignaciones/assignments-table.tsx:5`, `app/(app)/ti/mantenciones/maintenance-table.tsx:161` (función local `RowActions`), `app/(app)/combustibles/fuentes/imported-files-table.tsx:93` (otra `RowActions` local), `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:12`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:3`, `…/documentacion-view-folder-row.tsx:4`, `app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:3`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:5`, `components/admin/catalog-row-actions.tsx`

Además (SCN-37): `components/admin/catalog-row-actions.tsx:38-100` (Editar + Activar/Desactivar como dos botones fijos, consumido por 10 listas: `supplier-table.tsx`, `vehicle-catalog-items.tsx`, `cost-center-list.tsx`, `product-list.tsx`, `owner-list.tsx`, `asset-type-list.tsx`, `faenas-list.tsx`, `worker-list.tsx`, `equipment-list.tsx`, `supplier-list.tsx`); `app/(app)/admin/usuarios/user-list.tsx:160-175`; `app/(app)/admin/cargos/catalog.tsx:119-135`

Además (ADM-11): components/admin/catalog-row-actions.tsx:38-100 (dos botones icónicos por fila: lápiz y toggle); app/(app)/admin/usuarios/user-list.tsx:151-184 (lápiz, toggle y papelera); app/(app)/admin/cargos/catalog.tsx:117-150 (Editar, Alias, Fusionar, Revisado, Desactivar); `ls components/ui/row-actions.tsx` → «No existe el fichero»

Además (ADQ-04): `app/(app)/solicitudes/request-list.tsx:76-115` (`DeleteRequestButton`, icono `Trash` ghost) y usos en `:223` (tarjeta) y `:309` (fila); `app/(app)/compras/oc-list-rows.tsx:112-171` (fila: badge + «Emitir OC» + botón `Trash` de 24 px) y `:269-306` (tarjeta: «Emitir OC» + «Eliminar OC»).

Además (ADQ-05): `app/(app)/entregas/deliveries-table.tsx:44-77` (`DeliveryRowActions`, `DropdownMenu` propio con un solo ítem), `:238-266` (celda «Comprobante»: botón «Comprobante» + botón «Archivo» + menú ⋯), `:120-126` y `:203-208` (`<a href="/bodega/trazabilidad/trabajador/…">`).

Además (CMB1-06): `app/(app)/combustibles/fuentes/imported-files-table.tsx:35-72` (función local **llamada `RowActions`**: `Ver` + `Rechazos` + `Revertir`), `:129`; `ajustes/mandantes/mandantes-table.tsx:95-104` y `ajustes/medios/supply-media-table.tsx:88-97` (`Editar` + `Desactivar` en cada fila)

Además (CMB2-03): `app/(app)/combustibles/cargas/bitacora-table.tsx:244`, `:255-266` (columna «Acciones» con `ReviewRequestControl` + Ficha del equipo + Fotos + Historial); `components/ui/row-actions.tsx` (primitivo no usado)

Además (OPE-07): `app/(app)/control-operacional/operational-assets-table.tsx:419-430` («Combustible» + «Ver» en cada fila, además del código ya enlazado en :285); `app/(app)/flota/turnos/shift-day-view.tsx:174-179,240,254` («Editar» + «Anular» secundarios en cada turno); `app/(app)/bodega/guias/guides-table.tsx:114-121` (botón «Ver» con ícono de camión, el número ya es enlace en :98); `app/(app)/flota/traslados/transfers-table.tsx:70-76` («Anular» como botón en cada fila vigente); `app/(app)/flota/turnos/shift-day-view.tsx:121` + `day-mark-control.tsx:64-68` («Marcar día» en las seis filas aunque ninguna tenga qué marcar); `app/(app)/ti/mantenciones/maintenance-table.tsx:58-95` (función local `RowActions`: «Editar» visible en cada fila + menú «⋯» sólo con «Anular»)

Además (PV1-07): app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:325-348 (↑ ↓ Duplicar [Adoptar revisión] Editar/Configurar Retirar), :327-328 (`aria-label="Subir"` / `aria-label="Bajar"`)

Además (PV2-28): app/(app)/prevencion/coordinacion/engagements-workbench.tsx:129-181 (`TableRoot` + `Table` con 8 columnas; «Agregar medida» y «Cerrar» en cada fila abierta, :180-181)

**Evidencia:** [ejecución + estático] `/admin/usuarios` a 1440 px: cada fila tiene 3 botones de 32×32 («Editar usuario X», «Desactivar usuario X» —`type=submit`—, «Eliminar usuario X»), 3 paradas de Tab por fila. Los nombres accesibles divergen: «Acciones de {x}», «Más acciones de {x}», «Acciones para {x}», «Acciones del folio {x}», «Más acciones» (sin identidad en `oc-actions.tsx:290`, `taxonomy-actions.tsx:50`, `pdtp/[programId]/page.tsx:266`, `asset-next-action.tsx:184`); tamaños: `size="icon-sm"` (30 px), `size="icon"` (34), `size="sm"`, `h-8 w-8`, `h-11 w-11 md:h-8 md:w-8`.

Evidencia adicional (SCN-13): [sólo estático]
```
$ ls components/ui/row-actions.tsx components/ui/error-state.tsx → No existe el fichero
rg '<RowActions' → 4 usos, ambos de funciones locales homónimas (ti/mantenciones, combustibles/fuentes)
```

Evidencia adicional (SCN-37): [ejecución] `crawl.ndjson` `tables[].maxActionsPerRow ≥ 3` y `rowActionMenus = 0` en esas 8 rutas (ej. `/admin/cargos` = 4, `/admin/productos` = 4).

Evidencia adicional (ADM-11): [ejecución] `crawl.ndjson` `maxActionsPerRow`: cargos 4, productos 4, faenas 3, usuarios 3, familias 3; las demás 2. El documento (TB4, `components/AGENTS.md`, `DESIGN.md`) exige `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`), pero el archivo no existe en el repo: `grep -rn "export function RowActions" components app` sólo halla copias locales (`entregas/deliveries-table.tsx`, `combustibles/fuentes/imported-files-table.tsx`). Las listas de admin importan `CatalogRowActions`, que no es ese primitivo. Captura: `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`.

Evidencia adicional (ADQ-04): [sólo estático] El borrado es destructivo (solicitud con historia; OC con facturas) y hoy está a un clic, sin menú, en cada fila; en la lista de OC una misma celda «Estado» aloja badge + verbo + icono destructivo. `components/ui/row-actions.tsx` existe para esto y `app/(app)/AGENTS.md` TB4 lo prescribe. El `ConfirmDialog` sí está (bien), pero el blanco de 24 px (`size-6`, `oc-list-rows.tsx:129`) queda pegado al botón primario.

Evidencia adicional (ADQ-05): [ejecución] `crawl.ndjson` `/entregas` admin/escritorio: `maxActionsPerRow: 3` y la columna «Comprobante» repite el mismo botón en el 100 % de las filas (25 filas). [sólo estático] Una fila con adjunto muestra dos botones `secondary` casi idénticos (Comprobante / Archivo) y, con `deliveries:void`, un tercer control; el menú «Más acciones» no es `RowActions` (`aria-label` «Más acciones de la entrega X» en vez de «Acciones de …»). El nombre del trabajador enlaza con `<a>` (recarga completa) en vez de `Link`.

Evidencia adicional (CMB1-06): [ejecución] `crawl.ndjson` `/combustibles/fuentes/archivos` → `tables[0].maxActionsPerRow: 2`, `rowActionMenus: 0`, columna «Acciones» = «Ver Revertir» en las 25 filas; `/combustibles/ajustes/medios` → «Editar Desactivar» en las 6 filas; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__medios.jpg`. `components/ui/row-actions.tsx` **no existe** ni existió en el historial (`git log -- components/ui/row-actions.tsx` vacío): el contrato cita un archivo inexistente y por eso cada lista reimplementa el suyo (hay `components/admin/catalog-row-actions.tsx`, otra variante, y las 17 listas que dicen usar `RowActions`).

Evidencia adicional (CMB2-03): [ejecución + estático] el sondeo de `/combustibles/cargas?periodo=2026-10` cuenta hasta 5 controles en una fila (casilla + 4 íconos; `CMB2-cargas-nov-desktop.png` muestra «Pedir revisión» y «Ficha del equipo» en cada fila). La celda renderiza hasta cuatro `<Link>`/`<Button>` de 32 px (`h-8 w-8`) con ícono Flag/Truck/Camera/ClockCounterClockwise y nombre sólo en `aria-label`/`title`. En la tarjeta móvil sólo van «Pedir revisión» y «Abrir» (línea 289-292), es decir el mismo conjunto ya se reduce a 2 donde importa. Ninguna fila usa `RowActions`.

Evidencia adicional (OPE-07): [ejecución/estático] captura `OPE-turnos-desktop.png` (seis botones «Marcar día» idénticos) y `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (siete botones «Ver» iguales a la derecha de siete números ya enlazados); captura `OPE-traslados-desktop.png` (columna «Acciones» con «Anular» en cada fila vigente); en el panel operacional cada fila lleva `<Button variant="ghost">Combustible</Button><Button variant="ghost">Ver</Button>` y la identidad `VehicleIdentity … href` también enlaza a la ficha (tres entradas al mismo destino).
[ejecución] crawl propio de `/ti/mantenciones` (admin): la columna de acciones trae «Editar» en el 94 % de las filas; `/ti/asignaciones`: «Custodia = Vigente» 80 % y «Acuse = Con acuse» 80 % (también en el umbral de TB2). [estático] `AGENTS.md`/`app/(app)/AGENTS.md` TB4 y `components/AGENTS.md` citan `components/ui/row-actions.tsx`, pero ese […]

Evidencia adicional (PV1-07): [ejecución] tablas de /editar: cabeceras `Seleccionar|N°|Actividad|Guía de ejecución|Objetivo|Acciones`, 87 filas, columna «Acciones» idéntica en 100 % de las filas (`repeated: "↑ ↓ Duplicar Editar Retirar"`), `maxActionsPerRow=6`. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1__editar.jpg.
`<Button … aria-label="Subir">↑</Button>` (x87) — el lector de pantalla anuncia 87 veces «Subir», «Bajar», «Editar», «Retirar» sin decir de cuál actividad.

Evidencia adicional (PV2-28): [código] usa `TableRoot` (correcto) pero no `DataTable`/`renderMobileCard`; la fila trae asunto, contraparte, tipo, faena, medidas y estado, con dos botones secundarios de igual peso.

**Impacto concreto:** TB4 prohíbe «tres botones iguales repetidos en cada fila» y exige `aria-label="Acciones de <identidad>"`; sin un primitivo, cada pantalla lo decide: el lector no puede distinguir «Más acciones» de la fila 3 de la fila 4, y el objetivo táctil varía entre 30 y 44 px.

También (SCN-13): la regla TB4 («`aria-label="Acciones de <identidad>"`, Eliminar último en `text-danger` con confirmación») no tiene primitivo que la haga cumplir, de modo que cada tabla decide su orden, su rótulo accesible y si confirma; quien siga la guía busca un archivo que no existe y crea otro menú local. `ErrorState` tampoco existe: el patrón real es `EmptyState tone="danger"` […]

También (SCN-37): en filas de 20–59 registros hay 60–240 botones de ícono iguales (el nombre accesible sólo cambia por el sufijo); el toggle activa/desactiva sin confirmar (SCN-24) a un clic de la fila.

También (ADM-11): filas con iconos sin texto que significan acciones distintas (editar / alias / fusionar / activar) y de riesgo distinto sin jerarquía: se tocan por error y obligan a pasar el cursor para saber cuál es cuál (`title` sólo en escritorio).

También (ADQ-04): un clic accidental sobre un icono de 24 px junto a «Emitir OC» abre un diálogo destructivo en la lista que más se usa a diario; y la columna de acciones de cada módulo se comporta distinto (aquí icono, en Entregas menú, en Propuestas texto).

También (ADQ-05): la fila de historial es ancha, ruidosa y se lee distinto a las demás; el bodeguero ve dos botones iguales y debe adivinar cuál abre el PDF de la plataforma y cuál el archivo firmado; el enlace con recarga completa pierde el estado SPA (filtros, scroll).

También (CMB1-06): el detalle de un archivo importado sólo se abre con un botón «Ver» (la fila y el nombre del archivo no son clicables); «Revertir» —irreversible— queda al mismo nivel y al lado de «Ver» en cada fila; en móvil las tres acciones van en la tarjeta.

También (CMB2-03): en 50 filas hay 150-200 íconos idénticos; un supervisor no distingue «Fotos» de «Historial» sin pasar el puntero (en tablet táctil no hay `title`), y los blancos de 32 px quedan bajo 44 px en pantallas táctiles ≥ 768 px.

También (OPE-07): ruido repetido ×25 filas, columna «Acciones» que ensancha la tabla y, sobre todo, acciones destructivas (Anular turno, Anular traslado) al mismo nivel visual que «Editar».

También (PV1-07): hasta ~435 botones en el DOM (87 filas × 5); el mismo patrón de nombre repetido impide trabajar con teclado/lector; «Retirar» (acción con efecto legal sobre el programa) está a un clic de «Editar» sin separación. Mover una actividad de la 70 a la 3 obliga a 67 clics en ↑.

También (PV2-28): en el teléfono la tabla de 8 columnas se desplaza de lado; «Cerrar» (irreversible: no hay reabrir, COO-02) queda pegado a «Agregar medida».

**Corrección:** crear `components/ui/row-actions.tsx` (`DropdownMenu` + `Button size="icon-mobile"` con `DotsThree`, prop obligatoria `label` → `Acciones de ${label}`, ítems `danger` al final con `ConfirmDialog`) y migrar `CatalogRowActions` y los 8 menús citados; luego quitar la referencia fantasma en `app/(app)/AGENTS.md`/`components/AGENTS.md` o dejarla correcta.

Variante (SCN-13): crear `components/ui/row-actions.tsx` (DropdownMenu + `DotsThree`, props `label` = identidad, `items[]` con `destructive` y `onSelect`/`href`, `Eliminar` forzado al final con `ConfirmDialog`) y migrar las 10 filas; corregir DESIGN.md:478/935 para que digan `EmptyState tone="danger"`.

Variante (SCN-37): ver SCN-13: `RowActions` (menú ⋯) con «Editar» y «Desactivar» (éste con `ConfirmDialog`), y `CatalogRowActions` pasa a ser un envoltorio de ese menú para que las 10 listas cambien en un solo archivo.

Variante (ADM-11): crear `components/ui/row-actions.tsx` (menú «Acciones de <identidad>», «Eliminar/Desactivar» al final en `text-danger` con confirmación) y hacer que `CatalogRowActions` lo use; dejar a la vista, como máximo, una acción contextual. Corregir la documentación si se decide otra solución.

Variante (ADQ-04): sustituir ambos por `RowActions` con un solo ítem «Eliminar solicitud/OC» (último, `text-danger`, abre el `ConfirmDialog` ya existente) y dejar a la vista sólo la acción TB3 («Emitir OC», «Enviar»). Hacerlo en la tarjeta móvil también.

Variante (ADQ-05): un único `RowActions` por fila con «Ver comprobante», «Ver archivo adjunto» y «Anular entrega» (último, danger); la identidad (código) como enlace al comprobante; `Link` para el trabajador. Si el comprobante es lo frecuente, dejarlo como única acción visible y mover «Archivo» al menú.

Variante (CMB1-06): crear de verdad `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, «Eliminar/Revertir» último en `text-danger`) o corregir la documentación a `CatalogRowActions`; en la tabla de archivos, hacer del nombre del archivo el enlace a la ficha (TB4) y dejar `Rechazos` y `Revertir` en el menú; en mandantes y medios, `Editar` por […]

Variante (CMB2-03): dejar a la vista como máximo la acción de TB3 (decidir/corregir) y mover Ficha del equipo, Fotos, Historial y «Pedir que la revisen» a `RowActions` (`aria-label="Acciones de <equipo>"`); la identidad (`VehicleIdentity href`) ya abre el detalle.

Variante (OPE-07): crear el primitivo `RowActions` que la regla ya da por existente (`components/ui/row-actions.tsx`, a partir de `CatalogRowActions` y `StockRowMenu`; `DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, blanco ≥ 44 px) y usarlo con «Ver combustible» / «Editar» / «Anular» (en `text-danger`, último, con el `ConfirmDialog` que ya existe); quitar el botón «Ver» […]

Variante (PV1-07): `RowActions` con «Editar/Configurar», «Duplicar», «Adoptar revisión», «Retirar» (último, `text-danger`); reordenar con «Mover a posición…» o arrastre; dejar visible sólo «Configurar». Nombre accesible con N° de actividad.

Variante (PV2-28): `DataTable` con `renderMobileCard` y una sola acción TB3 («Agregar medida» si falta, «Cerrar» cuando no quedan abiertas) con el resto en `RowActions`.

**Novedad:** Nuevo

**Origen:** PRI-07, SCN-13, SCN-37, ADM-11, ADQ-04, ADQ-05, CMB1-06, CMB2-03, OPE-07, PV1-07, PV2-28

---

#### UIUX-16 — La búsqueda de la TopBar y `ROUTES_WITH_OWN_SEARCH` no coinciden con las pantallas: la barra promete filtrar donde no filtra, hay rutas con dos buscadores y listas de 20 a 300 filas sin ninguno

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 1 y «Routes that own their search»; app/(app)/AGENTS.md A2; Checklist: duplicated text search

· app/AGENTS.md regla 1 y «Routes that own their search» (la barra sólo debe verse donde alimenta una lista; `OWN_SEARCH_PATTERNS` existe para las pantallas sin lista, como `/ti` o `/facturacion`); TRV-04 (mismo defecto ya corregido en `/dashboard`)

· app/AGENTS.md regla 1 y «Search architecture» (el input de la shell sólo donde alimenta un `DataTable`) · precedentes TRV-04 (Inicio) y TIUX-35 (TI), ya corregidos con `hidesShellSearch`

· app/AGENTS.md regla 1 y «Search architecture» (el TopBar sólo se muestra donde algo lo consume); Checklist: duplicated/ineffective text search

· app/AGENTS.md regla 1 y «Search architecture» (el input sólo existe donde hay una lista que lo consume; `hidesShellSearch` / `OWN_SEARCH_PATTERNS` lo ocultan en los demás casos); mismo defecto que se corrigió en TI (comentario TIUX-35 en top-bar.tsx)

· app/AGENTS.md regla 1 («NEVER add a standalone search input… the TopBar already provides one») y «Routes that own their search»

· app/AGENTS.md regla 1 (búsqueda sólo en el TopBar; si se oculta, la página debe traer la propia); UI Audit Checklist «duplicated/missing text search»

· app/AGENTS.md regla 1 y «Routes that own their search» («Give every table on the page its own labelled input»); prompt de auditoría: «¿cada lista tiene su buscador rotulado?»

· app/AGENTS.md regla 1 / `ROUTES_WITH_OWN_SEARCH` (cada lista del módulo trae su buscador rotulado)

**Rutas afectadas:** `/admin/contenedores` (dos buscadores); `/combustibles/fuentes/archivos` (25 filas, sin buscador), `/combustibles/ajustes/familias` (20), `/combustibles/ajustes/reglas` (22 y 22) — datos de `crawl.ndjson` (admin escritorio, 220 filas cuando se leyó; el rastreo de Flota/Mantención/Prevención quedó sin completar por caídas del servidor)

Además (ADM-13): /admin/almacenamiento, /admin/configuracion, /admin/correo-smtp, /admin/modulos, /admin/plantillas, /admin/parametros-operativos, /admin/flota-catalogos, /admin/backups, /admin/dte, /admin/inventario-faena, /admin/suplencias, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible (barra inerte); /admin/contenedores (barra + buscador propio)

Además (ADQ-07): `/analitica`, `/reportes`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/duplicados`, `/facturacion/sincronizacion`; inversa: `/compras/dte`

Además (PV1-01): /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/aprobaciones, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas, /prevencion/pdtp/programas, /prevencion/pdtp/cierres (y /[programId]/cierres), /prevencion/pdtp/[programId], /prevencion/permisos/[permitId] (todas con `topbarSearch=true` en mi ejecución); además /prevencion/evaluaciones (`EvaluationList` es una `TableRoot` propia, no `DataTable`, sin `searchQuery`), /prevencion/campanas, /prevencion/trabajador/[workerId] y /prevencion/[id] (SST), por lectura de código sin consumidor. Verificado estático que no consumen: reporte y ejecución.

Además (PV2-06): /prevencion/alcotest, /prevencion/cgrd, /prevencion/cgrd/mapa, /prevencion/coordinacion, /prevencion/coordinacion/[id], /prevencion/cphs/[committeeId], …/programa, …/certificacion, /prevencion/documentacion/[id], …/papelera, …/regularizacion, /prevencion/emergencias/[planId], /prevencion/faenas/[worksiteId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/incidentes/[id], /prevencion/incidentes/reportar, /prevencion/capa/[id], /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/privacidad, …/auditoria, …/solicitudes/[id], /prevencion/requisitos-legales (+ [id])

Además (SCN-28): `/admin/contenedores`

Además (OPE-06): `/flota/traslados` (misma causa en cualquier ruta nueva de un solo segmento bajo `/flota/`)

Además (CMB1-10): `/combustibles/ajustes/familias`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes` (Revisión de Copec), `/combustibles/fuentes/archivos/[tipo]/[id]`

Además (CMB2-02): `/combustibles/revisar` (Por decidir, En seguimiento, Decididas), `/combustibles/pagos/estados`

**Archivo y líneas:**
components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH`, incluye el prefijo `/combustibles` entero), 68-110 (`OWN_SEARCH_PATTERNS`), 119-124 (`hidesShellSearch`); app/(app)/admin/contenedores/container-list.tsx:78-83 (`<Input aria-label="Filtrar contenedores">`)

Además (ADM-13): components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH` incluye sólo `/admin/taxonomia-sst`), 68-110 (`OWN_SEARCH_PATTERNS` sólo cubre `/admin/faenas/[id]`); app/(app)/admin/contenedores/container-list.tsx:77-84 (`<Input placeholder="Filtrar por código o ubicación…" aria-label="Filtrar contenedores">` local, estado propio) y 110 (`TableRoot` crudo, sin `DataTable`); los consumidores reales del texto de la barra son `DataTable` (20 listas de admin) y `admin-area-index.tsx`/`worker-list.tsx`

Además (ADQ-07): `components/layout/top-bar.tsx:58-124` (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`: `/facturacion` exacto sí está, sus hijas no; `/analitica` y `/reportes` no están) frente a páginas que no usan `DataTable` ni `useSafeShellHeader` (`grep -rl "useSafeShellHeader|searchQuery" app/(app)/{analitica,reportes,facturacion}` → vacío); `app/(app)/compras/dte/page.tsx:53,247-286` (lista de hasta 300 DTE sin buscador propio, pero `/compras` es prefijo de `ROUTES_WITH_OWN_SEARCH` y oculta el de la shell).

Además (PV1-01): components/layout/top-bar.tsx:58-58 (ROUTES_WITH_OWN_SEARCH sin rutas PDTP), components/layout/top-bar.tsx:68-110 (OWN_SEARCH_PATTERNS), components/layout/top-bar.tsx:119-124 (hidesShellSearch); consumidores reales en el área: sólo pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx, pdtp/acciones/acciones-table.tsx (DataTable), miper-home.tsx, epp-gap-list.tsx, constancias-workbench.tsx, permisos/work-permit-list.tsx (DataTable)

Además (PV2-06): components/layout/top-bar.tsx:58-123 (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`, `hidesShellSearch`); consumidores reales de `useSafeShellHeader` en esta área: capa/capa-list.tsx:70, cphs/committee-list.tsx, faenas/worksite-organization-list.tsx, higiene/hygiene-dashboard.tsx, privacidad/solicitudes/privacy-requests-workbench.tsx, documentacion/documentacion-view.hooks.ts:65, incidentes/configuracion/catalog-panel.tsx

Además (SCN-28): `app/(app)/admin/contenedores/container-list.tsx:77-83` (input propio «Filtrar por código o ubicación…», sin `useSafeShellHeader`); `components/layout/top-bar.tsx:58` (`ROUTES_WITH_OWN_SEARCH` no incluye `/admin/contenedores`)

Además (OPE-06): `components/layout/top-bar.tsx:99-104` (regex `OWN_SEARCH_PATTERNS`: `/^\/flota\/(?!conductores$|monitoreo$)[^/]+$/` oculta el input de la shell en `/flota/traslados`, `/flota/turnos`, `/flota/indicadores` y en cualquier otra); `app/(app)/flota/traslados/transfers-table.tsx:59-60,94` («La búsqueda es la de la barra superior (DataTable se conecta sola)»; `searchKeys={["search"]}` sin `disableInternalSearch`); `components/layout/top-bar-own-search.test.ts:36-39` (el test sólo prueba `/flota`, `/flota/veh-1`, `/flota/conductores` y `/flota/monitoreo`)

Además (CMB1-10): `components/layout/top-bar.tsx:58` (`"/combustibles"` en `ROUTES_WITH_OWN_SEARCH`), `app/(app)/combustibles/fuentes/archivos/page.tsx:65-87` (lista paginada de 25 sin buscador), `ajustes/reglas/rule-catalog.tsx:60-95`, `ajustes/familias/equipment-families-table.tsx:45-75`, `ajustes/puntos-de-carga/loading-points-panel.tsx:96-141` (`Table` crudo, no `DataTable`)

Además (CMB2-02): `components/layout/top-bar.tsx:31-34` (comentario: «Cargas, Por revisar, Facturas, Archivos, Vehículos, Proveedores» tienen su buscador); `components/combustibles/inbox/inbox-filter-bar.tsx:62-101` (sólo faena, gravedad y estado); `app/(app)/combustibles/pagos/estados/statements-table.tsx:136-138` (`searchKeys` + `disableInternalSearch`, sin `search`)

**Evidencia:** [ejecución, rastreo] `/admin/contenedores`: `topbarSearch:true` y `searchInMain:[{"placeholder":"Filtrar por código o ubicación…","aria":"Filtrar contenedores"}]` → el filtro del shell y el de la página conviven. `/combustibles/fuentes/archivos`: `topbarSearch:false`, `searchInMain:[]`, `tables:[{"rows":25,"headers":7}]`; `/combustibles/ajustes/familias`: 20 filas; `/combustibles/ajustes/reglas`: 22 filas. El comentario de `top-bar.tsx:31-34` ya advierte: «Al ocultar el de la shell en todo el módulo, una DataTable sin `search` propio se quedaba sin filtro; si se agrega una tabla nueva, tiene que traerlo».
```
const ROUTES_WITH_OWN_SEARCH = ["/solicitudes", ..., "/combustibles", ...]   // top-bar.tsx:58 — prefijo que cubre 25+ subrutas
```

Evidencia adicional (ADM-13): [ejecución] `crawl.ndjson` (`topbarSearch: true`) para esas 14 rutas, y ninguna monta un `DataTable` ni lee `searchQuery` (backups, dte, inventario y los tres catálogos de flota usan `Table`/`TableRoot` crudos). En /admin/contenedores el DOM tiene dos campos visibles a la vez: «Filtrar en esta página...» y «Filtrar por código o ubicación…». Captura: `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`; la barra se ve también en `ADM-backups-config-desktop.png`. `/admin/taxonomia-sst` (dos tablas, dos buscadores rotulados) SÍ está justificada y oculta la barra (`tb false`).

Evidencia adicional (ADQ-07): [ejecución] `crawl.ndjson` admin/escritorio: `topbarSearch: true` en `/analitica`, `/facturacion/clientes`, `/facturacion/cobranza` y `/facturacion/duplicados`; la captura `shots/admin-desktop/analitica.jpg` muestra «Filtrar en esta página…» sobre un tablero sin lista filtrable, y `shots/admin-desktop/facturacion__cobranza.jpg` sobre una tabla de 131 filas que no lo consume. `/compras/dte` y `/compras/nueva`: `topbarSearch: false`. Simulación de `hidesShellSearch` con las listas del archivo: las 8 rutas de arriba devuelven «muestra».

Evidencia adicional (PV1-01): [ejecución] `res-admin-desktop.ndjson`: topbarSearch=true en /prevencion/pdtp, /actividades (87 actividades, `PdtpSheetTable` no lee `searchQuery`), /aprobaciones, /cierres, /cobertura, /plantillas, /programas, /[programId]. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp.jpg: la caja «Filtrar en esta página…» sobre un panel de tiles y gráficos, sin nada que filtrar. `grep useSafeShellHeader|searchQuery pdtp/` → sólo habilitacion.

Evidencia adicional (PV2-06): [código + ejecución] `grep -rln "useSafeShellHeader\|searchQuery"` en los directorios de las 41 rutas lista sólo esos 7 consumidores; `hidesShellSearch` sólo excluye `/prevencion` (portada). La visita autenticada (admin, 1440 px) encontró el input «Filtrar en esta página…» presente en `/prevencion/capa`, `/prevencion/incidentes`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/reportar`, `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/documentacion/[id]`, `/prevencion/documentacion/papelera` y `/prevencion/indicadores-material-ambiental` (las demás, sólo por código: el servidor de pruebas se saturó); `hidesShellSearch` no tiene ningún patrón `/prevencion/*` salvo la portada. En `/prevencion/indicadores` (tablas de cálculo mensual) y `/prevencion/requisitos-legales` (registro de requisitos en tarjetas) escribir no filtra nada.

Evidencia adicional (SCN-28): [ejecución] `crawl.ndjson` admin/desktop `/admin/contenedores`: `topbarSearch: true` y `searchInMain: [{placeholder: "Filtrar por código o ubicación…", aria: "Filtrar contenedores"}]` (ver también `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`). El resto de rutas con búsqueda propia (`/admin/taxonomia-sst`, `/aprobaciones`, `/bodega/*`, `/combustibles/*`) tienen `topbarSearch: false`.

Evidencia adicional (OPE-06): [ejecución] crawl propio, admin 1440 px, `/flota/traslados`: `topbarSearch: 0`, `mainSearch: []` (ningún input de búsqueda en pantalla). Captura `qa/reports/uiux-2026-12-03/OPE-traslados-desktop.png`: sólo el selector «Todas las faenas». El texto buscable (folio, código, patente, motivo, autorizó) se arma en `searchTextOf` (`transfers-table.tsx:33-38`) y nadie puede escribirlo.

Evidencia adicional (CMB1-10): [ejecución] `crawl.ndjson`, las 13 rutas de ajustes/fuentes: `topbarSearch:false` y `searchInMain:[]` (ni el buscador de la barra ni uno propio). Volúmenes en la base mock: 22 reglas, 20 tipos de equipo, 14 puntos de carga, 92 filas de revisión de Copec, 25 archivos por página. El primitivo que existe para esto, `FilterSearchInput` (`components/ui/filter-search-input.tsx`, URL-sincronizado y pensado para rutas que se registran en `ROUTES_WITH_OWN_SEARCH`), no se usa en ninguna de estas pantallas.

Evidencia adicional (CMB2-02): [ejecución] `search: []` en `/combustibles/revisar`, `?tipo=caso`, `?vista=decididas` y `/pagos/estados` (sondeo propio, 2026-12-03); en cambio `/cargas`, `/cargas/tarjetas`, `/pagos`, `/cuadratura/tarjeta-y-terreno` y `/cuadratura/sellos?vista=historial` sí traen su `input[type=search]` rotulado. `DataTable` con `disableInternalSearch` y sin `search` no pinta ningún campo (`components/ui/data-table.tsx:198-201`). La bandeja tiene hoy 123 cargas por decidir + 330 casos en seguimiento (consulta a `fuel_anomaly_cases`), paginadas de a 50.

**Impacto concreto:** en `/admin/contenedores` la persona ve dos cajas de búsqueda con semánticas distintas (el filtro del shell no hace nada: la lista usa el suyo); en Combustible, una lista de 25 archivos importados o 22 reglas se pagina de a 20 sin forma de buscar un archivo o una regla.

También (ADM-13): el administrador escribe «Cloudreve» en la barra de /admin/backups o «TAE» en /admin/inventario-faena y no pasa nada; en contenedores, dos cajas de búsqueda con comportamiento distinto en la misma pantalla.

También (ADQ-07): quien escribe un folio o un cliente en el cuadro esperando filtrar la lista de cobranza o de propuestas no ve ningún cambio y concluye que no existe el registro; en DTE, el mes con ~680 documentos (la propia nota del archivo) no se puede buscar por proveedor ni folio.

También (PV1-01): la persona escribe en la caja, no pasa nada y concluye que la búsqueda está rota; en /pdtp/actividades (87 filas, 30 por página) es la búsqueda que más hace falta y no existe. Mismo defecto ya corregido para el tablero (TRV-04) y para Inspecciones (UX-I-12) pero no para PDTP.

También (PV2-06): el usuario escribe un folio o una faena y no pasa nada; la caja promete un filtrado que no existe. En las listas con paginación de servidor (CAPA, Privacidad) la caja sí actúa pero sólo sobre las 50 filas cargadas (ver PV2-10), y en Emergencias › Planes (`disableInternalSearch` con `searchKeys={[]}`, emergency-list.tsx) no hace nada.

También (SCN-28): dos cajas «Filtrar…» en pantalla; la de la cabecera promete filtrar la página y no hace nada (la lista no lee `searchQuery`).

También (OPE-06): quien debe encontrar «el traslado de la KA-108» o «TR-0005» tiene que hojear la lista completa del período; la regla del repo dice que el filtro está en la barra y la pantalla lo ofrece sólo en apariencia (código muerto + comentario falso).

También (CMB1-10): quien busca el archivo «dev-operaciones-1.xlsx» entre varias páginas, la regla «Sello repetido» o el punto «Yungay» sólo puede desplazarse y mirar; el atajo `/` del TopBar tampoco enfoca nada.

También (CMB2-02): quien necesita encontrar «CA-14» entre 450 pendientes, o el estado de cuenta de un proveedor, no puede buscar: el campo global fue ocultado precisamente porque «cada lista trae el suyo», y estas dos no. Obliga a paginar a mano.

**Corrección:** en `top-bar.tsx` sacar el prefijo ancho `/combustibles` y listar sólo las superficies que traen su buscador (`/combustibles/cargas`, `/pagos`, `/revisar`, `/fuentes/archivos` tras agregarle uno), o bien volver a mostrar el del shell donde no hay buscador propio; agregar `/admin/contenedores` a la lista o quitar su `Input` local (A2: un solo buscador). Un test unitario (`top-bar-own-search.test.ts` ya existe) debería fallar si una ruta de la lista no contiene `FilterSearchInput`/`search=` o si una ruta con `<Input type=search>` no está en la lista.

Variante (ADM-13): (1) agregar a `OWN_SEARCH_PATTERNS` (o a un patrón `/^\/admin\/(configuracion|correo-smtp|modulos|plantillas|parametros-operativos|almacenamiento|flota-catalogos|backups|dte|suplencias)$/`) las pantallas sin lista; (2) llevar contenedores, inventario y los tres catálogos de flota a `DataTable` con `searchKeys` (ver ADM-14) y quitar el `Input` local; (3) test que recorra […]

Variante (ADQ-07): añadir las 8 rutas a `OWN_SEARCH_PATTERNS` (o a una lista «sin lista filtrable») para ocultar el input; y para `/compras/dte` dar un buscador propio rotulado (`?q=` en el `WHERE`, igual que `/compras`) o excluirla del prefijo.

Variante (PV1-01): en la capa compartida, que `TopBar` muestre el input sólo si hay un consumidor montado (patrón de `useWorksiteFilterPresence`: `DataTable`/`useSafeShellHeader` registran presencia) en vez de mantener listas de rutas; mientras, agregar patrones para `/prevencion/pdtp/*` sin lista. Para /pdtp/actividades, darle a `PdtpSheetTable` un `searchKeys` (N°, actividad, responsables) […]

Variante (PV2-06): añadir a `OWN_SEARCH_PATTERNS` en `components/layout/top-bar.tsx` los patrones de las pantallas sin lista filtrable (`/^\/prevencion\/(indicadores|indicadores-material-ambiental|alcotest|cgrd|privacidad)(\/|$)/`, detalles `.../[id]` y `/papelera|regularizacion|reportar`), o —mejor— invertir el criterio: mostrar el buscador sólo si la página registra un consumidor […]

Variante (SCN-28): o se añade `/admin/contenedores` a `ROUTES_WITH_OWN_SEARCH`, o (mejor, A2) se elimina el input propio y la lista usa `searchQuery` de `useSafeShellHeader()` (`DataTable` ya lo hace solo).

Variante (OPE-06): acotar el patrón de la ficha a identificadores reales (`/^\/flota\/(?!conductores$|monitoreo$|traslados$|turnos$|indicadores$)[^/]+$/`, o mejor listar las rutas de lista en un `Set`) y añadir `/flota/traslados` a los casos del test `top-bar-own-search.test.ts`.

Variante (CMB1-10): añadir `FilterSearchInput` (rotulado, p. ej. «Buscar archivo por nombre o responsable») a `fuentes/archivos` con `textSearchSql` en `listImportedFiles`, y `DataTable` con `searchKeys` (o un `Input` rotulado local de filtro en cliente) a reglas, familias y puntos; en las fichas de archivo, ver CMB1-08.

Variante (CMB2-02): en la capa compartida, `InboxFilterBar` agrega `FilterSearchInput` (`q`) rotulado «Buscar equipo, patente o faena» y `getFuelInbox`/`getFuelInboxCaseGroups` filtran por `q`; en Estados, pasar `search` al `DataTable` (o `FilterSearchInput`) y quitar el `searchKeys` muerto. Mientras no exista, sacar «Por revisar» del comentario de `top-bar.tsx`.

**Novedad:** Nuevo

**Origen:** PRI-16, ADM-13, ADQ-07, PV1-01, PV2-06, SCN-28, OPE-06, CMB1-10, CMB2-02

---

#### UIUX-17 — Acciones destructivas, irreversibles o de alto impacto se ejecutan con un clic, sin `ConfirmDialog` ni consecuencia dicha en palabras

**Severidad:** Medium

**Regla incumplida:** Checklist «destructive-action confirmation»; TB4 («Eliminar … pide confirmación `ConfirmDialog`»)

· Checklist: destructive-action confirmation; TB4 («Eliminar … pide confirmación»); `components/AGENTS.md`

· Checklist: «destructive-action confirmation»; Prioridad: integridad de datos / negocio; app/(app)/AGENTS.md TB4 («Eliminar … pide confirmación (`ConfirmDialog`)»)

· Checklist: «destructive-action confirmation»; Prioridad: integridad de datos y auditoría; `ConfirmDialog` P5/P6 de la auditoría 2026-09-14 («un acto irreversible se explica»)

· Checklist «destructive-action confirmation»; TB4 («Eliminar … pide confirmación»)

· Checklist: destructive-action confirmation; A6 (vocabulario: «default» vs «por defecto»); Checklist: mutation feedback

· Checklist: destructive-action confirmation; `AGENTS.md` «Reuse Before Creating»; WCAG 2.2 1.3.1/4.1.2 (grupo de radios sin `fieldset`/`legend`); A6 (jerga)

· Checklist: destructive-action confirmation (consecuencias dichas en palabras); `AGENTS.md` «Form Operation Pattern»

· Checklist: destructive-action confirmation; encargo «movimientos de stock y ajustes (confirmación y consecuencia dicha en palabras)»

**Rutas afectadas:** `/admin/notificaciones`, `/admin/usuarios`, `/admin/cargos`, `/admin/taxonomia-sst`, `/admin/pdtp-catalogos`, `/admin/productos/importar/[batchId]`, `/prevencion/capa/[id]`, `/prevencion/inspecciones/[runId]` (quitar desviación)

Además (ADM-10): /admin/usuarios (desactivar), /admin/suplencias (Revocar), /admin/notificaciones (Purgar leídas antiguas), /admin/seguridad (Liberar, Purgar bloqueos expirados), /admin/productos/importar/[batchId] (Confirmar y Cancelar importación), /admin/trabajadores, /admin/proveedores, /admin/equipos, /admin/centros-costo, /admin/productos (fila), /admin/cargos, /admin/pdtp-catalogos, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible (Desactivar)

Además (CMB1-04): `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/familias`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/umbrales` (y por redirección `/combustibles/control/configuracion`)

Además (CMB1-07): `/combustibles/fuentes`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes/archivos/[tipo]/[id]`

Además (PV2-19): /prevencion/cgrd

Además (ADM-09): /admin/plantillas

Además (ADM-19): /admin/almacenamiento

Además (ADM-20): /admin/parametros-operativos

Además (OPE-03): `/bodega` (hoja «Registrar movimiento» › Baja o merma; también desde el menú de fila «Dar de baja»)

**Archivo y líneas:**
`app/(app)/admin/notificaciones/notification-admin-list.tsx:64-68` («Purgar leídas antiguas»); `app/(app)/admin/usuarios/user-list.tsx:160-175`, `:237-252` (activar/desactivar usuario, ícono sin confirmación); `app/(app)/admin/cargos/alias-manager.tsx:52-57` (eliminar alias); `app/(app)/admin/taxonomia-sst/taxonomy-list.tsx:207-214`, `:259-266`, `:343-350`, `:425-432` (desactivar categoría/tipo); `app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294-299` («Cancelar importación», `<form action={cancelAction}>`); `app/(app)/prevencion/capa/[id]/capa-controls.tsx:221-223` («Cancelar CAPA», `variant="destructive"`, `onClick={() => transition("cancelled")}`) y `:218-220` («Reabrir», marca `effectivenessStatus: "ineffective"`); `app/(app)/prevencion/inspecciones/[runId]/_components/deviation-panels.tsx:329-341` («Quitar» llama `removeDeviationAction` directo, sólo `toast.success`)

Además (ADM-10): app/(app)/admin/usuarios/user-list.tsx:160-174,237-253 (`<form action={toggleAction}>` directo; sólo «Eliminar» confirma); app/(app)/admin/suplencias/suplencias-client.tsx:218 (`onClick={() => handleRevoke(user.id)}`); app/(app)/admin/notificaciones/notification-admin-list.tsx:64-68; app/(app)/admin/seguridad/rate-limit-list.tsx:76-80,98-103,138-143; app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294-303; components/admin/catalog-row-actions.tsx:82-96 (rama sin `onDeactivateRequest`: submit directo; sólo faenas, tipos de activo y propietarios lo pasan: `faenas-list.tsx:139`, `asset-type-list.tsx:83`, `owner-list.tsx:81`; no lo pasan `worker-list`, `supplier-list`, `equipment-list`, `cost-center-list`, `product-list`); app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:42; …/productos-combustible/product-catalog.tsx:19; …/estanques-combustible/storage-catalog.tsx:59

Además (CMB1-04): `app/(app)/combustibles/ajustes/mandantes/mandantes-table.tsx:98-104` (`Desactivar` → `setMandanteActiveAction`), `ajustes/medios/supply-media-table.tsx:89-97`, `ajustes/reglas/rule-catalog.tsx:85` (`Switch` → `setAnomalyRuleStatusAction`), `ajustes/familias/equipment-families-table.tsx:62` (`Select` → `setEquipmentTypeFamilyAction`), `ajustes/puntos-de-carga/loading-points-panel.tsx:121` (`Select` → `setTaeLoadingPointStorageAction`), `ajustes/umbrales/thresholds-form.tsx:136` («Recalcular las cargas anteriores»)

Además (CMB1-07): `app/(app)/combustibles/fuentes/revert-file.tsx:85` (`reasonLabel` sólo cuando `target?.kind === "planilla"`), `:26-42` (`revertTaeImportBatchAction(id)` y `revertControlImportBatchAction({ batchId })` ni siquiera aceptan motivo), `:45-58` (`revertDescription` sólo muestra cifras en la variante telemetría/surtidor; la ficha pasa el `target` sin `newRows`)

Además (PV2-19): app/(app)/prevencion/cgrd/cgrd-workbench.tsx:254 (`onClick={() => void handle(removeGrdThreatAction({ threatId: threat.id }), onDone)}`); contraste: :353 «Quitar integrante» sí pasa por `ConfirmDialog` con motivo

Además (ADM-09): app/(app)/admin/plantillas/template-list.tsx:187-196 (`<form action={resetFormAction}>` + `<button>` «Restaurar default», sin `ConfirmDialog`), 167,220-248 (`PreviewBlock template={template}` usa `template.subject/bodyHtml` guardados, no lo tecleado: los campos son no controlados, 145,160), 118-123,189-203 (botones crudos con clases locales; `hover:bg-[var(--color-primary-shade)]` apunta a un token inexistente, ver ADM-25)

Además (ADM-19): app/(app)/admin/almacenamiento/credentials-form.tsx:191-206 (radios `<input type="radio" name="backend">` crudos; «Backend activo» es un `<p>`), 165-186 (campos usuario/contraseña/carpeta + casillas «Borrar…» escritos a mano, mientras `components/admin/secret-setting-field.tsx` ya generaliza ese patrón y lo usan SMTP, DTE y Talana), 122 (`Backend: {status.backend.value}` → «filesystem»/«cloudreve»), 135-146 (`DTE_SETTINGS_KEYRING`, `docker compose run --rm migrate-sst-to-cloudreve`); app/(app)/admin/almacenamiento/page.tsx (sin `loading.tsx`, lee tres servicios externos)

Además (ADM-20): app/(app)/admin/parametros-operativos/ops-settings-form.tsx:192-210 («Retención (días)» de notificaciones), 232-269 («Evidencias PDTP»: foto máxima y retención), 317-320 (`<Button type="button" onClick={() => window.location.reload()}>Restablecer</Button>`), 319 (un solo «Guardar parámetros» para 8 secciones), 273 (jerga «Chromium», «pdfcn»)

Además (OPE-03): `app/(app)/bodega/discard-panel.tsx:99-122,152-159`

**Evidencia:** [sólo estático] Escaneo AST `node destructive.mjs`: 151 botones de verbos destructivos, 30 dentro de un diálogo; los 61 restantes en archivos sin `ConfirmDialog` incluyen muchos falsos positivos («Quitar filtros», «Quitar selección»), de los cuales estos 7 sitios (por pantalla) escriben en el servidor sin confirmación. Se descartaron los «Liberar» de `admin/seguridad/rate-limit-list.tsx` (reversibles). `ConfirmDialog` se usa 115 veces en el resto.
```
capa-controls.tsx:222  <Button size="sm" variant="destructive" onClick={() => transition("cancelled")} loading={pending}>Cancelar CAPA</Button>
notification-admin-list.tsx:64  <form action={formAction}><Button type="submit" variant="secondary" size="sm"><Trash size={14} />Purgar leídas antiguas ({retentionDays}d)
```

Evidencia adicional (ADM-10): [sólo estático] `ConfirmDialog` sólo se importa en 17 archivos de `/admin` (usuarios→eliminar, módulos, DTE, Talana, SMTP, almacenamiento, respaldos, faenas, propietarios, tipos de activo, taxonomía, escenarios, desviaciones, producto-bulk). Sin confirmar: desactivar un usuario (le cierra el acceso), revocar una suplencia, purgar notificaciones leídas («eliminadas» según el toast), liberar un bloqueo de rate limit (también en filas no bloqueadas), confirmar/cancelar una importación EPP que «actualizará el catálogo en una sola transacción» sin decir cuántos productos crea, actualiza o fusiona, y desactivar un tipo de equipo/producto de combustible con equipos asignados (`Equipos: N` visible en la fila).

Evidencia adicional (CMB1-04): [sólo estático + crawl] `crawl.ndjson` marca `destructiveButtons` = «Desactivar Mandante de demostración 1…3» y «Desactivar TCT/TAE/Surtidor CMPC/Copec…» (botón `ghost-danger` que ejecuta de inmediato). `supply-media-table.tsx` documenta que los medios «aparecen en el formulario en terreno y ordenan la cuadratura» (página, línea de descripción): desactivar TCT o TAE los quita del formulario de terreno al instante. `loading-points-panel.tsx:128` avisa que sin estanque «lo que se entrega aquí no se descuenta del saldo de ningún estanque» y aun así el `Select` escribe al cambiar. El único `ConfirmDialog` de estas pantallas es el de revocar QR (`loading-points-panel.tsx:172`).

Evidencia adicional (CMB1-07): [sólo estático] el comentario de la línea 84 dice «Borrar cargas de la serie canónica es irreversible: el motivo queda en la auditoría (CMB-2)», pero el reporte de tarjeta («Se eliminarán los totales por patente y mes»), el histórico de sellos («todas las cargas y evidencias que importó») y las importaciones del control se revierten sin motivo. El texto de planilla/sellos/tarjeta no dice cuántas cargas se eliminan.

Evidencia adicional (PV2-19): [código]

Evidencia adicional (ADM-09): [sólo estático] Un clic en «Restaurar default» reemplaza asunto y HTML personalizados por el original; el editor muestra «Vista previa del correo» pero mientras se escribe sigue mostrando la versión anterior. Tampoco se listan las variables disponibles (sólo «Usa {{variable}}», 139,154) aunque `PREVIEW_VARS` (210-218) conoce siete.

Evidencia adicional (ADM-19): [ejecución + estático] `rawEnums` del crawl: `DTE_SETTINGS_KEYRING`, `GENERATED_DOCS_ARCHIVE_ENABLED`. Cambiar el radio y pulsar «Guardar configuración» persiste de inmediato el backend de toda la biblioteca SST; sólo si se elige Cloudreve aparece un aviso de migración, y ninguna transición pasa por `ConfirmDialog` (los otros tres formularios de integración sí lo usan para acciones equivalentes).

Evidencia adicional (ADM-20): [sólo estático] Las descripciones dicen «Cuánto tiempo se conservan las notificaciones leídas antes de purga» y «Tamaño máximo y retención de las fotos…»; no mencionan que reducir el valor elimina en la próxima purga lo que ya existe (evidencia fotográfica de ejecuciones PDTP, de valor legal). «Restablecer» no restablece a los valores predeterminados (los muestra como texto de ayuda en cada campo) sino que recarga la página y descarta lo tecleado sin avisar.

Evidencia adicional (OPE-03): [sólo estático]
```
{selected && ( <p …>Stock actual: <span …>{formatQty(selected.quantity, selected.unitOfMeasure)}</span></p> )}
<Input id="discardQuantity" type="number" name="quantity" … />      // no controlado: no hay «quedarán X»
<SubmitButton label="Registrar baja" … />                          // envía directo
```
El Ajuste de al lado sí dice «Stock actual 12 → 9 (−3) · se restan 3 un.» (`adjust-panel.tsx:128-146`) y el Conteo pide confirmar con resumen (`physical-inventory-panel.tsx:263-312`); la baja, que es irreversible (movimiento `egreso_desecho` con folio), no muestra cuánto sale ni cuánto queda.

**Impacto concreto:** un clic accidental borra el histórico de notificaciones leídas, desactiva a un usuario, cancela una acción correctiva (terminal) o descarta un lote de importación de EPP sin posibilidad de deshacer; el botón «Cancelar CAPA» ya está en rojo pero no pregunta.

También (ADM-10): un clic accidental en una columna de iconos idénticos desactiva a una persona, borra historial de notificaciones o aplica un lote de cambios al catálogo; en móvil (botones de 44 px pegados) es aún más probable. La consecuencia («los N equipos de este tipo quedan sin tipo activo», «el usuario no podrá iniciar sesión») nunca se dice.

También (CMB1-04): quien hace un clic de más sobre «Desactivar» deja a una faena sin medio de suministro en el formulario de terreno o saca un mandante de la cuadratura; mover un punto de carga de estanque cambia saldos sin pedir motivo; «Recalcular las cargas anteriores» recorre todas las cargas de la faena (puede pasar cargas a «Por decidir») sin pedir confirmación cuando el formulario no está […]

También (CMB1-07): en la auditoría de la reversa de un lote de sellos (cientos de cargas con fotos) no queda quién ni por qué; quien revierte no sabe la magnitud antes de confirmar.

También (PV2-19): un clic accidental elimina una amenaza (con su plan de trabajo) de la versión borrador de la matriz GRD; el botón de al lado («Publicar») está a la misma altura.

También (ADM-09): se pierde una plantilla trabajada con un clic accidental; quien edita cree validar su cambio al mirar una vista previa que no cambia.

También (ADM-19): un clic puede dejar a la biblioteca SST leyendo de un destino sin los archivos antiguos («los documentos previos seguirán leyéndose del filesystem local» sólo se avisa para un sentido); quien usa lector de pantalla no oye «Backend activo» como grupo.

También (ADM-20): un administrador que prueba «30 días» en la retención de evidencias PDTP programa el borrado de fotos de inspecciones con valor legal; quien pulsa «Restablecer» espera volver a los valores por defecto y pierde sus cambios.

También (OPE-03): un dedo en el campo equivocado en el teléfono (p. ej. «12» en vez de «1») retira 12 unidades de EPP sin otra oportunidad de verlo; el único remedio es un ajuste manual posterior.

**Corrección:** `ConfirmDialog` (ya usado 115 veces) con el nombre del objeto afectado en cada uno; para los toggles de activar/desactivar, pedirlo sólo al desactivar. La regla lógica va en el primitivo `RowActions` de SCN-13.

Variante (ADM-10): en `CatalogRowActions` (capa compartida) hacer obligatorio `onDeactivateRequest` y abrir `ConfirmDialog` con la consecuencia calculada (equipos/personas asociadas); en usuarios/suplencias/seguridad/notificaciones un `ConfirmDialog` con el efecto y el recuento («Se eliminarán N notificaciones leídas de más de 30 días»); en la importación EPP un resumen «Crear 12 · Actualizar 30 […]

Variante (CMB1-04): `ConfirmDialog` (variante `warning`, con el efecto concreto en la descripción: «Se quitará de los formularios de terreno de N faenas») para desactivar mandante/medio/regla y para el recálculo manual; para los `Select` de familia y estanque, aplicar al elegir sólo tras un diálogo corto o con «Guardar» explícito. Los activar/desactivar van además en `RowActions` (ver CMB1-06).

Variante (CMB1-07): pedir `reasonLabel` para todo tipo (mismo umbral de `reason-thresholds`) y propagar el motivo a las acciones de sellos y de control; completar `RevertTarget` con las filas/litros que se eliminarán (la ficha ya los tiene: `batch.filasValidas`, `totalLitros`) y decirlas en la descripción.

Variante (PV2-19): `ConfirmDialog` (variante destructiva) antes de llamar a la acción, con el nombre de la amenaza.

Variante (ADM-09): `ConfirmDialog` («Se descartará la versión personalizada de «Invitación» y volverá al texto original») con la fecha de la última edición; hacer controlado el cuerpo/asunto del editor y alimentar `PreviewBlock` con el borrador; listar las variables válidas bajo el campo; usar `Button`.

Variante (ADM-19): usar `SecretSettingField` para usuario/contraseña y un campo de texto normal con `Checkbox` «Borrar» para la carpeta; `ChoiceCardGroup` (ya usado en Talana) para el backend; `ConfirmDialog` al cambiar el backend que nombre el efecto en los dos sentidos; etiquetas en español («Carpeta local del servidor», «Cloudreve») y sacar los comandos de consola a un enlace de ayuda; […]

Variante (ADM-20): calcular en el servidor y mostrar «Con 30 días se eliminarán N evidencias (las más antiguas del …)» y pedir `ConfirmDialog` al reducir una retención; renombrar el botón a «Descartar cambios» y hacerlo con `form.reset()` (o «Restaurar valores predeterminados» real); marcar el formulario como modificado.

Variante (OPE-03): controlar `quantity` y mostrar, como en `AdjustPanel`, «Saldrán 3 un. de «Guante …»; quedarán 9»; para bajas de más de la mitad del saldo, o al enviar, pedir confirmación con `ConfirmDialog` que repita producto, cantidad y saldo resultante.

**Novedad:** Ya reportado en parte — SCN-24: Ya reportado en parte (AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md CAPA-11 línea 1507, «Cancelar CAPA sin diálogo», «sigue vigente»); el resto Nuevo. El resto: Nuevo.

**Origen:** SCN-24, ADM-10, CMB1-04, CMB1-07, PV2-19, ADM-09, ADM-19, ADM-20, OPE-03

---

#### UIUX-18 — `DataTable`: una columna `sortable` cuya `key` no es un campo de la fila ordena al azar y anuncia `aria-sort` falso (Roles, Productos, Trabajadores)

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad (`aria-sort` en cabeceras ordenables); WCAG 2.2 4.1.2; Checklist: console errors

· Checklist «keyboard accessibility» / A6 (controles que hacen lo que dicen); WCAG 2.2 4.1.2; contrato propio de `components/ui/data-table.types.ts:6-15` (`sortValue`)

· Checklist: console errors; accesibilidad (`aria-sort`); A6

**Rutas afectadas:** `/admin/roles` («Alcance» `scope`, verificada en ejecución), `/admin/productos` («Referencia» `referencePrice`, «Activo» `isActive`), `/admin/trabajadores` («Nombre» `name`) — avisos de consola del rastreo (`crawl.ndjson`, admin escritorio); sólo se había recorrido `/admin/*` al cierre de esta auditoría, el patrón vale para las demás tablas (248 columnas `sortable: true` en el repo, 193 sin `sortValue` en la misma línea)

Además (SCN-35): `/admin/productos`, `/admin/roles`, `/admin/trabajadores`

Además (ADM-18): /admin/roles (Alcance), /admin/productos (Precio ref., Estado), /admin/trabajadores (Trabajador)

**Archivo y líneas:**
components/ui/data-table.tsx:163-176 (la advertencia sólo existe fuera de producción), 229-245 (orden por `row[sortKey]`), 398 y 401-417 (el botón y `aria-sort` se pintan igual); ejemplo: app/(app)/admin/roles/role-list.tsx:15

Además (SCN-35): `app/(app)/admin/productos/catalog-contract.ts:6-7` (`referencePrice`, `isActive`); `app/(app)/admin/roles/role-list.tsx:15` (`scope`, pero `RoleRow` sólo tiene `isGlobal`, `role-form.tsx:25-34`); `app/(app)/admin/trabajadores/catalog-contract.ts:2` (`name`) y `:6` (`isActive`)

Además (ADM-18): app/(app)/admin/roles/role-list.tsx:15 (`{ key: "scope", sortable: true }` —la fila trae `isGlobal`, no `scope`); app/(app)/admin/productos/catalog-contract.ts:6-7 (`referencePrice`, `isActive`); app/(app)/admin/trabajadores/catalog-contract.ts:2 (`name`)

**Evidencia:** [ejecución] `/admin/roles`, clic en «Ordenar por Alcance»: columna «Alcance» antes `Global,Faena,Faena,Faena,Global,Global,Global,Faena,Global,Faena,Faena,Global`; tras «ascendente» `Global,Faena,Faena,Faena,Global,Faena,Global,Faena,Faena,Global,Faena,Global` (no queda agrupada) con `th[aria-sort]="ascending"` y nombre «Ordenar por Alcance (ascendente)»; tras «descendente» vuelve exactamente al orden original con `aria-sort="descending"`. Consola: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara `sortValue` o usa como `key` el campo real: si no, el orden es arbitrario y `aria-sort` miente.` (y el equivalente para productos y trabajadores en `crawl.ndjson`).
```
col.sortable ? <button aria-label={`Ordenar por ${col.label}...`}>...  // se muestra aunque row[col.key] sea undefined
const cmp = av == null ? -1 : bv == null ? 1 : ...   // dos undefined: orden inestable
```

Evidencia adicional (SCN-35): [ejecución] Advertencias de `DataTable` (`components/ui/data-table.tsx:163-172`) en consola: `[DataTable] "Productos activos": la columna ordenable "referencePrice" no existe en la fila…` (repetida), `"isActive"`, `[DataTable] "Roles": … "scope"`, `[DataTable] "Trabajadores activos": … "name"`; el propio mensaje dice «el orden es arbitrario y `aria-sort` miente».

Evidencia adicional (ADM-18): [ejecución] Consola de `crawl.ndjson`: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara sortValue o usa como key el campo real: si no, el orden es arbitrario y aria-sort miente.`; lo mismo para `"Productos activos"` (`referencePrice`, `isActive`) y `"Trabajadores activos"` (`name`), 2 veces cada una.

**Impacto concreto:** la persona pulsa «Ordenar por Alcance» y las filas no se ordenan (o se reordenan sin criterio) mientras el lector anuncia «orden ascendente»; el aviso sólo lo ve quien tiene la consola abierta en desarrollo.

También (SCN-35): el administrador pulsa «Alcance» en Roles o «Precio ref.» en Productos y la lista no se ordena por ese criterio, mientras el lector de pantalla anuncia «orden ascendente»; el encabezado «Trabajador» ordena por un campo inexistente.

También (ADM-18): al ordenar «Trabajador» por nombre en la lista principal de personas o «Precio ref.» en productos, el resultado no sigue el criterio y el lector de pantalla anuncia un orden que no es el real.

**Corrección:** en `data-table.types.ts` tipar `ColumnDef` para que `sortable: true` exija `sortValue` salvo que `key` sea `keyof T`, y en `data-table.tsx` no pintar el botón de orden (ni `aria-sort`) cuando `!col.sortValue && !(col.key in rows[0])`; corregir las 4 columnas citadas (`sortValue: (r) => …`).

Variante (SCN-35): declarar `sortValue` en cada columna (`sortValue: (r) => r.isGlobal ? "Global" : "Faena"`, `r.fullName`, `r.referencePrice ?? -1`, `r.isActive ? 1 : 0`) o usar la clave real; que la advertencia de `DataTable` sea un error de prueba (`vitest` ya monta cada contrato) en vez de sólo `console.warn`.

Variante (ADM-18): declarar `sortValue` en cada columna o usar el campo real (`isGlobal`, `price`, `lastName`); test que monte cada `DataTable` de admin con filas de muestra y falle ante este `console.warn`.

**Novedad:** Nuevo

**Origen:** PRI-06, SCN-35, ADM-18

---

#### UIUX-19 — TB2: columnas que repiten el mismo valor en ≥ 80 % de las filas («Activo», «—», «Operativo», «0») en listas de Administración, Flota, Bodega, Cobranza, Combustibles y Mantención

**Severidad:** Medium

**Regla incumplida:** TB2 («lo que se repite en casi todas las filas no es columna»; «Activo», «Vigente»)

· TB2; A5 (en `/admin/trabajadores` la pestaña «Activos» ya dice el estado)

· TB2 (`app/(app)/AGENTS.md`: valor repetido en ≥ 80 % de las filas no es columna)

· TB2

· TB2 («lo que se repite en casi todas las filas no es columna; sólo se marca la que se sale») · TB3 · A2 (listas largas con filtros y paginación)

· app/(app)/AGENTS.md TB2 (valor en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)

· TB2 (lo que se repite en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)

· TB2 (≥ 80 % de filas iguales ⇒ no es columna) · A5 (una dimensión = una representación)

· TB2 (el ejemplo de la regla es literalmente «Sin observaciones») · A5

· TB2 (valor repetido ≥ 80 % no es columna; sólo se marca lo que se sale) · TB4 (acciones raras en `RowActions`, nunca botones iguales repetidos en cada fila) · TB6 (tarjeta móvil)

**Rutas afectadas:** (columna → % en la ejecución, mock = clon de producción): `/admin/cargos` Estado=Activo 100 %, `/admin/equipos` Estado=Activo 100 % y N° de serie «—» 100 %, `/admin/faenas` Estado=Activa 100 %, `/admin/trabajadores` Estado=Activo 100 %, `/admin/proveedores` Estado=Activo 100 %, `/admin/tipos-activo` Estado=Activo 100 %, `/admin/usuarios` Estado=Activo 88 %, `/admin/productos` Estado=Activo 100 %, `/admin/escenarios-emergencia` Estado=Activo 100 %, `/admin/flota-catalogos/tipos-equipo` Estado=Activo 100 %, `/admin/flota-catalogos/vehiculos` Estado=Activo 100 % y Operativo 96 %, `/admin/flota-catalogos/productos-combustible` Unidad=Litro 100 %, `/combustibles/ajustes/medios` Estado=Activo 100 %, `/admin/epps` y `/admin/productos/familias` Marca/Modelo/Certificación «—» 100 % y Vida útil «Sin definir» 100 %, `/combustibles/ajustes/reglas` y `/combustibles/anomalias/reglas` «Casos este mes=0» 100 %, `/combustibles/ajustes/puntos-de-carga` «Enlaces activos=0» 100 %, `/admin/inventario-faena` Estado=Operativo 95 %, `/control-operacional` Estado=Operativo 96 %; e importaciones: `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar`, `/combustibles/control/importar`, `/combustibles/fuentes/archivos` Estado=Importado 100 %

Además (ADM-12): /admin/cargos (Estado Activo 100 %), /admin/equipos (N° de serie «—» 100 %, Estado 100 %), /admin/escenarios-emergencia (Estado 100 %), /admin/faenas (Estado 100 %), /admin/flota-catalogos/tipos-equipo (Estado 100 %), …/productos-combustible (Unidad «Litro» 100 %, Estado 80 %), /admin/flota-catalogos/vehiculos (Responsable «—» 100 %, Estado operacional «Operativo» 96 %, Estado «Activo» 100 %), /admin/inventario-faena (Estado «Operativo» 95 %), /admin/productos (Estado 100 %, Categoría 96 %), /admin/productos/familias (Marca, Modelo, Certificación «—» 100 %; Vida útil «Sin definir» 100 %), /admin/proveedores (Estado 100 %, Pago «—» 83 %), /admin/tipos-activo (Estado 100 %), /admin/trabajadores (Estado 100 %), /admin/usuarios (Estado «Activo» 88 %), /admin/folios (Última actualización «—» 100 %)

Además (OPE-05): `/flota`, `/control-operacional` (tabla «Vehículos y estado operacional»), `/flota/turnos` (vista Día, tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»)

Además (OPE-26): `/bodega`, `/bodega/guias/[id]`

Además (ADQ-22): `/facturacion/cobranza`, `/compras` (cola «Pendientes de orden de compra»)

Además (CMB1-15): `/combustibles/ajustes/medios`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes`

Además (CMB2-04): `/combustibles/cargas` («Cómo llegó», «Estado», «Pendiente»), `/combustibles/pagos` («Estado»), `/combustibles/cargas/tarjetas` («Mes», «Tarjetas»), `/combustibles/cuadratura/sellos?vista=detalle` («Cadena de sellos»)

Además (MAN-11): `/mantencion/ot?estado=asignada|en_ejecucion|trabajo_terminado|recepcionada|cerrada|anulada`

Además (MAN-18): `/mantencion/registros/[id]` (preventivas), y el mismo bloque en `/mantencion/registros/[id]/print`

Además (MAN-14): `/mantencion/catalogos` (las cinco pestañas: Marcas, Talleres, Conductores, Tipos de trabajo, Aceites)

**Archivo y líneas:**
contratos de columnas compartidos `app/(app)/admin/trabajadores/catalog-contract.ts:6`, `app/(app)/admin/productos/catalog-contract.ts:7`; `app/(app)/combustibles/fuentes/imported-files-table.tsx` (tabla de importación compartida por las 5 rutas)

Además (ADM-12): p. ej. app/(app)/admin/equipos/catalog-contract.ts:6-7 (N° de serie y Estado), app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:38-41 (Responsable/Estado operacional/Estado), app/(app)/admin/productos/familias/epp-family-list.tsx:42-43 (Marca, Modelo, …), app/(app)/admin/trabajadores/catalog-contract.ts:6 + worker-list.tsx:94-96,156-157 (las pestañas Activos/Inactivos ya filtran por `isActive` y la columna `isActive` sigue en ambas tablas)

Además (OPE-05): `app/(app)/flota/monitoreo/fleet-gps-table.tsx:55-115` («Fuente» = «OnWay · medidor OnWay» 93 %, «Velocidad» = «0 km/h» 80 %, botón «Mapa» en el 100 % de las 46 filas, medido con el crawl propio de `/flota/monitoreo`); `app/(app)/flota/fleet-table.tsx:109-122,166-168,172-190`; `app/(app)/control-operacional/operational-assets-table.tsx:77-80,101-103,290-292`; `app/(app)/flota/turnos/shift-day-view.tsx:78-122`

Además (OPE-26): `app/(app)/bodega/guias/[id]/page.tsx:262-270,273-288` («Recibida», «Diferencia» y «Observación» = «—» en el 100 % de las 22 líneas de una guía despachada; «Unidad» = «unidad» 95 %; crawl propio de `/bodega/guias/J9jp1…`); `app/(app)/bodega/stock-table.tsx:358-360,538-547,560-568,633-637`; `app/(app)/bodega/page.tsx:312-342`

Además (ADQ-22): `app/(app)/facturacion/cobranza/page.tsx:151-158,208-229` (columnas «Situación», «Última gestión», «Responsable»), `app/(app)/compras/pending-purchase-list.tsx:34-45,236` (columna «Estado» con `StateBadge` de la solicitud).

Además (CMB1-15): `app/(app)/combustibles/ajustes/medios/supply-media-table.tsx:70,85` (columna «Estado»), `ajustes/mandantes/mandantes-table.tsx:75,92`, `ajustes/puntos-de-carga/loading-points-panel.tsx:104,130` («Enlaces activos»), `ajustes/reglas/rule-catalog.tsx:67-68,84-86` («Casos este mes» y «Activa»), `fuentes/imported-files-table.tsx:112,128` («Estado»)

Además (CMB2-04): `app/(app)/combustibles/pagos/invoices-table.tsx:108`, `:142`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:58`, `:84-89`; `app/(app)/combustibles/cargas/bitacora-table.tsx:125-127`; `app/(app)/combustibles/consumption-detail-table.tsx:100-101`, `:115-116`

Además (MAN-11): `components/mantencion/jefatura/ot/ot-table.tsx:133-137,231,268,82-94`

Además (MAN-18): `components/mantencion/jefatura/registros/record-sections.tsx:171-196`

Además (MAN-14): `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:28-36,76-86,131,143`

**Evidencia:** [ejecución] `crawl.ndjson` `tables[].repeated` con `share ≥ 0,8` y ≥ 5 filas: 37 rutas con al menos una columna; los porcentajes son los de arriba. Caveat de datos: es el clon de producción más `mock-*`; «Cuándo» y «Quién» constantes en las tablas de importación son artefacto del seed (un solo usuario/hora) y NO se reportan; el resto refleja el uso normal (catálogos casi todos activos).

Evidencia adicional (ADM-12): [ejecución] `tables[].repeated` de `crawl.ndjson` (base = clon de producción) con las cuotas indicadas arriba. La base de auditoría es el clon de producción más filas `mock-*`.

Evidencia adicional (OPE-05): [ejecución] `ope-crawl.ndjson` (admin, 1440 px, primeras 25 filas de `/flota`): Estado = «Operativo» 96 %; Gasto combustible (12 m) = «—» 92 %; OT abiertas = «0» 88 %; Lectura (km u h) = «—» 84 %. [BD] `select operational_status, count(*) from fuel_vehicles` → operativo 157, mantencion 4 (97,5 %). Captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la columna «Estado» es una fila de pastillas verdes «Operativo» idénticas. El código ya aplica la lógica a medias: `showResponsible`/`showOwner` ocultan la columna sólo si *ninguna* fila tiene dato (`fleet-table.tsx:103-106`), no con el umbral de 80 %.

Evidencia adicional (OPE-26): [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega.jpg`: en la tabla «Stock por faena» las columnas «Reservado OT» y «Libre» sólo traen «—» en todas las filas visibles (aparecen porque `hasSpareParts` se enciende con una sola línea de repuesto, aunque sea una «por recibir»); «Cobertura» dice «Sin consumo» o «—» en la mayoría (la tira de arriba cuenta 109 de 134 líneas «Sin consumo» y 10 «Datos insuficientes»: 89 % sin cifra). [BD] ninguna línea de `worksite_stock` con saldo > 0 es repuesto.

Evidencia adicional (ADQ-22): [ejecución] `crawl.ndjson` (admin/escritorio) `tables[].repeated`: Cobranza (131 filas) → «Situación = Pendiente de pago» 97 %, «Última gestión = Sin gestión registrada» 96 %, «Responsable = Sin asignar» 100 %; Compras (cola, 6 filas) → «Estado = Aprobada» 100 %, «Ítems por comprar = 1» 83 %. La captura `shots/admin-desktop/facturacion__cobranza.jpg` muestra la tabla completa en ≈ 5.600 px, sin paginación ni límite (`view.rows` entero, `cobranza/page.tsx:63`).

Evidencia adicional (CMB1-15): [ejecución] `crawl.ndjson` `tables[].repeated` con `share: 1`: medios `Estado=Activo` (6/6), puntos `Enlaces activos=0` (14/14), reglas `Casos este mes=0` (22/22), archivos `Estado=Importado` (25/25); además 11 de 14 puntos repiten bajo el `Select` el mismo texto largo «Sin este enlace, lo que se entrega aquí no se descuenta del saldo de ningún estanque» (`loading-points-panel.tsx:128`) y 13 de 22 reglas dicen «Siempre que ocurre.». Datos de la base mock (clon de prod): verificar con datos de producción.

Evidencia adicional (CMB2-04): [ejecución] sondeo del DOM de la página 1 (50 filas) con `?periodo=2026-10`: Cargas → «Cómo llegó» = «Registrada en la app» en el 94 %, «Estado» = «Por validar» en el 94 %, «Pendiente» = «—» en el 92 %; Facturas (34 filas) → «Estado» = «Registrado» en el 100 %; Tarjetas Copec (50 filas) → «Mes» = «Octubre 2026» en el 100 % y «Tarjetas» = «1» en el 100 %. [ejecución, base `bodega_uiux_audit`, consultas de sólo lectura] `fuel_loads`: 210 de 210 filas en estado `registered` (100 %, todos los meses). Cadena de sellos, octubre-2026: 287 de 287 `ok` (100 %); en todo el histórico 3.395 de 3.440 (98,7 %), 2 `mismatch`. Cargas, octubre-2026 (340 filas): 287 llegaron por «Registrada en la app» (84 %); septiembre-2026: 255 de 256 cargas de terreno `validated` (99,6 %), es decir «Estado» = «Validada» en casi toda fila de un mes cerrado (octubre aún tiene 97 «Por validar»: el estado sólo se reparte […]

Evidencia adicional (MAN-11): [ejecución parcial] `/mantencion/ot?estado=en_ejecucion` (admin, 1440): 4 filas, cada una con la insignia «En taller»; la pestaña activa dice «En taller 4». Capturas: `qa/reports/uiux-2026-12-03/MAN-ot-taller-desktop.png`. Estructural: cada pestaña filtra por exactamente un estado (`listWorkOrders` por `status`).
```
if (tab === "solicitada") return { showStatus: false, ... }                 // :134 (único caso que oculta «Estado»)
if (tab === "asignada") return { showStatus: true, showAssignee: true, ... } // :135
return { showStatus: true, showAssignee: true, showWorkshop: true, ... }     // :136
```
`UI-OT-13` quitó «Estado» sólo de «Por asignar»; el resto quedó con la columna.

Evidencia adicional (MAN-18): [ejecución] `/mantencion/registros/mock-mant-rec-00020`: 6 sistemas, «Detalle» = «Sin novedad» en 6 de 6. Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`.
```
{missing.length === 0 && skipped.length === 0 && warned.length === 0 && "Sin novedad"}      // :193
```

Evidencia adicional (MAN-14): [verificado con datos] `select count(*) filter (where is_active), count(*) from <tabla>` en `bodega_uiux_audit`: `mant_brands` 15/16 (94 %), `mant_workshops` 10/10, `mant_drivers` 27/27, `mant_work_types` 4/4, `mant_oils` 4/4.
```
{ key: "isActive", label: "Estado", sortable: true, ... },                            // :31 columna de estado
<TableCell>{row.isActive ? <Badge variant="success">Activa</Badge> : <Badge variant="neutral">Inactiva</Badge>}</TableCell>   // :131
<Button variant="ghost" size="sm" ...>Renombrar</Button> ... <Button ...>Desactivar</Button>   // :78-82, en cada fila y en cada tarjeta móvil
```

**Impacto concreto:** cada una de esas tablas gasta una columna en repetir «Activo» y empuja los datos que distinguen filas; con el estado raro (Inactivo) perdido entre 20 «Activo».

También (ADM-12): cada fila repite «Activo» (o guion) y la señal que importa —la fila inactiva o incompleta— no destaca; en tarjetas móviles ocupa líneas.

También (OPE-05): quien busca el equipo con problema (taller, baja, documento vencido, sin lectura) tiene que leer 25 filas de pastillas «Operativo» y ceros para encontrar las 4 que no lo son; las columnas ensanchan la tabla (`min-w-[760px]`) a costa del dato que sí varía (vencimiento, faena). En el panel operacional (BD: 155 de 159 activos «operativo», 97,5 %) y en «Equipos del día» pasa […]

También (OPE-26): tres de las seis columnas numéricas no dicen nada en la mayoría de las filas y comprimen el nombre del producto (que ya ocupa tres o cuatro líneas por la talla/modelo/color).

También (ADQ-22): la fila que de verdad requiere gestión (la que tiene compromiso o disputa) queda enterrada entre 120 filas idénticas; tres columnas de ancho completo dicen «sin gestión / sin asignar» en cada línea; en la cola de Compras «Aprobada» está implícito (la cola son aprobadas sin OC) y consume 128 px de una tabla de 10 columnas.

También (CMB1-15): ruido que oculta la fila que sí requiere acción (el punto sin estanque, la regla apagada, el archivo revertido).

También (CMB2-04): columnas de ancho completo dicen lo mismo en casi toda fila y empujan a la derecha las que sí informan (Pendiente, Cadena rota, Total); en Facturas la columna «Estado» gasta ancho en una tabla de 13 columnas que ya desborda (ver CMB2-20).

También (MAN-11): ruido en cada fila de la lista más usada de Mantención; lo único que informa la celda son las marcas de excepción («Devuelta 1 vez», «Esperando repuesto»), que el diseño de TB2 pide dejar junto a la identidad.

También (MAN-18): una pauta completa (el caso habitual) llena una columna con la misma frase y obliga a leerla para encontrar la excepción; las excepciones («No realizado: …», «No aplica: …») son lo único que la columna aporta.

También (MAN-14): 27 filas «Activa · [Renombrar] [Desactivar]» obligan a leer la columna entera para encontrar la única entrada que no está activa; en el teléfono cada tarjeta carga el estado, el uso y dos botones de ancho completo para una acción que se usa pocas veces al año.

**Corrección:** quitar la columna Estado (y las constantes «—») de los contratos compartidos y marcar sólo la fila inactiva con `Badge`/`StateBadge` junto a la identidad (TB2); mantener el filtro Activos/Inactivos como pestañas (ya existen en trabajadores y productos).

Variante (ADM-12): quitar la columna y marcar sólo la excepción con `StateBadge`/`Badge` junto a la identidad («Inactivo», «Por completar»); en `/admin/trabajadores` quitar `isActive` de las tablas de las pestañas Activos/Inactivos; «Marca/Modelo/Certificación» pasan a texto secundario de la celda de la familia (TB1).

Variante (OPE-05): en `FleetTable`/`OperationalAssetsTable`/`EquipmentDayTable`, quitar las columnas «Estado», «OT abiertas», «Gasto» y «Lectura» como columnas fijas; mostrar `StateBadge entity="fleet"` sólo cuando el estado NO es `operativo` junto a `VehicleIdentity`, un `Badge` «N OT abiertas» / «En taller» sólo si N > 0, y el gasto y la lectura como dato secundario de la identidad cuando […]

Variante (OPE-26): mostrar «Reservado OT»/«Libre» sólo como dato secundario del producto cuando es repuesto (dentro de la celda del nombre) y «Cobertura» como insignia sólo en las filas con cifra o en riesgo (TB3: «Pedir» / «Revisar consumo»).

Variante (ADQ-22): quitar las tres columnas de Cobranza y mostrar sólo la excepción junto a la identidad («Comprometido para el 12-12», «Asignada a Ana»), con el estado en el `title`; paginar la lista en servidor (`ServerPagination`) y ordenar por atraso; en la cola de Compras quitar «Estado» y marcar sólo las filas que no sean «Aprobada» (parcial, en revisión).

Variante (CMB1-15): quitar las columnas y marcar sólo la excepción con `Badge`/`StateBadge` junto a la identidad («Inactivo», «Revertido», «Sin estanque» con la acción «Vincular estanque»), como pide TB2/TB3.

Variante (CMB2-04): quitar la columna y marcar sólo la excepción (`Badge` junto a `VehicleIdentity` o en la columna de alertas: «Anulada», «Cadena rota»); el estado queda como filtro, que ya existe en la barra de Cargas y de Facturas. En Cargas, «Estado» y «Cómo llegó» sólo si el período es el actual o el reparto es parejo.

Variante (MAN-11): `columnsFor` con `showStatus: tab === "abiertas"`; en las demás pestañas, las marcas de excepción pasan a la celda del equipo (o a una columna «Avisos» sólo cuando alguna fila la tiene).

Variante (MAN-18): quitar la columna cuando no hay excepciones (dejar sólo «Sistema» y «Realizados») o mostrar la frase sólo en las filas que la tienen, con la excepción en `Badge` («1 no realizado») junto al sistema; la línea de resumen de la tarjeta («26 realizados · 0 no realizados · 0 no aplica») ya dice que no hubo novedad.

Variante (MAN-14): quitar la columna «Estado» y marcar con `Badge` «Inactiva» junto al nombre sólo la fila que lo esté (el filtro «Activos/Inactivos» como pestañas, A5, ya existe en Repuestos); acciones en `RowActions` (`aria-label="Acciones de <nombre>"`, «Renombrar», «Desactivar/Activar» último y con confirmación, que ya existe).

**Novedad:** Ya reportado en parte — MAN-11: Ya reportado en parte (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-OT-13: sólo «Por asignar»/«Asignadas»); el resto de las pestañas: Nuevo. El resto: Nuevo.

**Origen:** SCN-36, ADM-12, OPE-05, OPE-26, ADQ-22, CMB1-15, CMB2-04, MAN-11, MAN-18, MAN-14

---

#### UIUX-20 — Tablas montadas a mano (`<table>` crudo o `div overflow-x-auto`) en vez de `DataTable`/`TableRoot`: sin tarjeta móvil (TB6), marco, radio y región enfocable propios

**Severidad:** Medium

**Regla incumplida:** TB6, DESIGN.md §Guía para contribuir 8 («`renderMobileCard` en tablas con `DataTable`»)

· DESIGN.md §Table («`TableRoot` es la superficie, radio `2xl`»); components/AGENTS.md (`framed={false}`); TB6

· DESIGN.md §Table; Reuse Before Creating

· TB6 («En móvil, la fila es una tarjeta con menos datos»; `renderMobileCard`); DESIGN.md «Mobile»; WCAG 2.2 1.3.4/1.4.10 (reflujo); Checklist: responsive overflow and clipping

· app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, no toolbar en la lista); TB6; Checklist: mutation feedback / empty state + CTA; `AGENTS.md` «Always use `Field`»; DESIGN.md (`framed`)

· TB6 («en móvil la fila es una tarjeta») · DESIGN.md «Mobile: proveer renderMobileCard» · WCAG 2.5.8 · precedente UX-003 (auditoria/04-uiux/hallazgos.md: «48 de 50 tablas tienen vista móvil»; éstas ni siquiera usan `DataTable`)

· TB6 («en móvil la fila es una tarjeta… en vistas de faena la tarjeta es la unidad principal»)

· components/AGENTS.md («inconsistencias → inspeccionar el primitivo»); TB6; DESIGN.md § Table/DataTable (`TableRoot`: `rounded-2xl`, `role="region"`, `aria-label`, `tabIndex`, `scrollHint`); WCAG 2.2 2.1.1 (región desplazable operable por teclado)

**Rutas afectadas:** por módulo (archivos con `<Table>` sin `DataTable` ni `md:hidden`/`ResponsiveDataList`): `/prevencion/*` 41, `/combustibles/*` 24, `/admin/*` 13, `/facturacion/*` 7, `/flota/*` 4, `components/mantencion/jefatura` 3, `/compras/*` 3, `/seguimiento/*` 2, 1 en `/soporte`, `/recepcion`, `/control-operacional`, `/bodega`, `/analitica`; `DataTable` sin tarjeta: `/ti` (`ti-charts-inner.tsx` ×2), `/prevencion/miper` (importar y factores), `/admin/talana`

Además (SCN-15): 36 en `/prevencion/*` (permisos, emergencias, cphs, higiene, indicadores, capa, privacidad…), 4 en `/admin/*`, 2 en `/combustibles`, 1 en `/bodega/trazabilidad/trabajador/[workerId]`

Además (SCN-16): `/ti/apps/[appId]`, `/ti/integraciones`, `/prevencion/documentacion/[id]`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles/cargas/[origen]/[id]/historial`, `/prevencion/pdtp/[programId]/habilitacion`, `/analitica`, `/ti`

Además (ADM-24): /soporte, /admin/backups, /admin/dte, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible, /admin/inventario-faena, /admin/contenedores, /admin/suplencias

Además (ADM-14): /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible

Además (ADQ-12): `/facturacion/facturas`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes` (contratos), `/facturacion/sincronizacion`, `/compras/dte`

Además (OPE-11): `/flota/turnos` (tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»), `/bodega/guias/[id]` (tablas «Elementos» y «Movimientos de bodega»)

Además (PV2-07): /prevencion/capa, /prevencion/cphs (3 tablas), /prevencion/cphs/[committeeId] (2), …/programa, …/certificacion, /prevencion/documentacion (lista) y …/regularizacion, /prevencion/emergencias/[planId] (5), /prevencion/faenas, /prevencion/higiene (3), /prevencion/higiene/grupos/[groupId] (2), /prevencion/higiene/programas/[programId], /prevencion/indicadores (3), /prevencion/indicadores-material-ambiental (2), /prevencion/privacidad/solicitudes, …/auditoria (2), /prevencion/documentacion/[id] (pestañas Versiones y Distribución)

**Archivo y líneas:**
lista completa en `qa/reports/uiux-2026-12-03/data/scn/table-nomobile.txt` (`node` en esta sesión); `DataTable` sin `renderMobileCard`: `app/(app)/ti/ti-charts-inner.tsx:106`, `:150`; `app/(app)/prevencion/miper/import-dialog.tsx:317`; `app/(app)/admin/talana/talana-view.tsx:360`; `app/(app)/prevencion/miper/factores/risk-factors-admin.tsx:48`

Además (SCN-15): `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:169`, `:200`, `:231`, `:276`, `:323`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:292`, `:334`, `:388`, `:426`; `app/(app)/prevencion/cphs/committee-list.tsx:136`, `:187`, `:235`; `app/(app)/prevencion/higiene/hygiene-dashboard.tsx:182`, `:239`, `:286`; `app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:142`, `:155`, `:159`; `app/(app)/prevencion/capa/capa-list.tsx:205`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:33`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/admin/inventario-faena/inventory-list.tsx:177`, `:196`; `app/(app)/combustibles/import-fuel-modal-preview.tsx:204`; `app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:199`; (lista de 43 con `node tablewrap.mjs`)

Además (SCN-16): `app/(app)/ti/apps/[appId]/page.tsx:248`, `:329`, `:383`, `:411`; `app/(app)/ti/integraciones/page.tsx:127`; `app/(app)/prevencion/documentacion/[id]/riohs-rollout-card.tsx:111`; `app/(app)/prevencion/incidentes/[id]/re20/conflict-dialog.tsx:183`; `app/(app)/prevencion/incidentes/[id]/re20/stages/difusion/one-page-preview.tsx:39`; `app/(app)/combustibles/cargas/[origen]/[id]/historial/page.tsx:71`; `app/(app)/prevencion/pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx:260`; `app/(app)/analitica/lead-time-slowest.tsx:42` y `app/(app)/ti/ti-charts-inner.tsx:56` (copias de `components/charts/chart-data-table.tsx:57`)

Además (ADM-24): app/(app)/soporte/report-list.tsx:56-102 (`TableRoot` de 7 columnas, sin tarjeta); app/(app)/soporte/feedback-filters.tsx:72-103 (`OptionSelect className="h-11 w-full text-xs sm:h-8 sm:w-40"`); app/(app)/admin/backups/backup-list.tsx:58-139 (8 columnas); app/(app)/admin/dte/dte-sync-list.tsx:41-76 (8 columnas); equipment-type-catalog.tsx:33, product-catalog.tsx:22, storage-catalog.tsx:41 (`min-w-[880px|820px|760px]`); app/(app)/admin/inventario-faena/inventory-list.tsx:177,196; app/(app)/admin/contenedores/container-list.tsx:110; app/(app)/admin/suplencias/suplencias-client.tsx:180-230

Además (ADM-14): app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31 (`div.mb-3.flex.justify-end` con «Nuevo tipo»), 32-33 (`div.overflow-x-auto.border` + `Table min-w-[880px]`), 35 (vacío = fila de tabla de texto), 42 (botones de texto Editar/Desactivar por fila); …/productos-combustible/product-catalog.tsx:19-22; …/estanques-combustible/storage-catalog.tsx:39-40 (`TableRoot` dentro de un `div` con borde: doble marco), 55 (estado «Activo» como texto plano), 59 (`onClick={async () => { await setFuelStorageLocationStatusAction(...) }}` descarta el resultado), 67 (vacío como `<p>` bajo una tabla vacía), 103 (`Revisa los campos marcados.` sin ningún campo marcado), 109 (`function Field` local), 38 (breadcrumb «Flota y catálogos», sin «Inicio»)

Además (ADQ-12): `app/(app)/facturacion/facturas/page.tsx:148-236`, `app/(app)/facturacion/cobranza/page.tsx:146-245`, `app/(app)/facturacion/pendientes/page.tsx:138-216`, `app/(app)/facturacion/propuestas/page.tsx:115-180`, `app/(app)/facturacion/clientes/page.tsx:118-158`, `app/(app)/facturacion/sincronizacion/page.tsx:222-302`, `app/(app)/compras/dte/page.tsx:247-286` (todas `TableRoot`/`Table` manual; ocultan columnas con `hidden lg:table-cell` y no declaran `renderMobileCard`).

Además (OPE-11): `app/(app)/flota/turnos/shift-day-view.tsx:78-122` (`<TableRoot><Table className="min-w-[860px]">` sin `renderMobileCard`); `app/(app)/flota/monitoreo/fleet-gps-table.tsx:50-121` (8 columnas en `TableRoot`); `app/(app)/bodega/guias/[id]/page.tsx:259-290,305-347` (`<div className="overflow-x-auto"><Table>` de 7 y 6 columnas)

Además (PV2-07): patrón `<div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>` en capa/capa-list.tsx:204; cphs/committee-list.tsx:135,186,234; cphs/[committeeId]/committee-detail.tsx:177,238; …/programa/program-panel.tsx:189; …/certificacion/certification-panel.tsx:189; documentacion/regularizacion/document-integrity-workbench.tsx:175; emergencias/[planId]/plan-detail.tsx:168,199,230,275,322; faenas/worksite-organization-list.tsx:86; higiene/hygiene-dashboard.tsx:181,238,285; higiene/grupos/[groupId]/group-detail.tsx:121,155; higiene/programas/[programId]/program-detail.tsx:102; indicadores/canonical-indicators-dashboard.tsx:141,155,159; indicadores-material-ambiental/material-environmental-dashboard.tsx:122,159; privacidad/solicitudes/privacy-requests-workbench.tsx:164; privacidad/auditoria/page.tsx:46,70. Variantes peores: documentacion/documentacion-view.tsx:158 (`overflow-hidden`: no desplaza), documentacion/[id]/versions-tab.tsx:104 y documentacion/[id]/distribution-tab.tsx:174 (`<Table>` desnuda dentro de `Card`/`CardContent`, sin ningún contenedor de scroll y con el doble marco que DESIGN.md prohíbe). `coordinacion/engagements-workbench.tsx`, `coordinacion/[id]/page.tsx` e `higiene/protocols-panel.tsx` sí usan `TableRoot` (fuera de este hallazgo).

**Evidencia:** [sólo estático; pendiente de contrastar con las filas móviles de `crawl.ndjson` — ver SCN-3x] Heurística: el archivo importa `<Table`/`<TableRoot` y no contiene `DataTable`, `ResponsiveDataList`, `renderMobileCard`, `md:hidden|sm:hidden|lg:hidden`. `DataTable`: 75 usos, 70 con `renderMobileCard`.

Evidencia adicional (SCN-15): [sólo estático]
```
capa-list.tsx:205  <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>…
```

Evidencia adicional (SCN-16): [sólo estático] 22 `<table` totales; 9 son matrices semánticas de gráficos (`compliance-calendar`, `risk-matrix`, `work-matrix`, `schedule-matrix`, `access-matrix`) y quedan fuera.

Evidencia adicional (ADM-24): [ejecución] Móvil 390×844 (sesión admin): `/soporte`, `/admin/flota-catalogos/tipos-equipo` y `/admin/backups` → `tables: 1, cards (article): 0`, `documentElement.scrollWidth = 390` (no desborda la página: la tabla scrollea por dentro; en las capturas de Soporte y Tipos de equipo quedan fuera de pantalla Estado/SLA/Fecha o Medidor/Rendimiento/Acciones). En `/soporte` los cuatro filtros (estado, tipo, prioridad, SLA) se ven como cuatro cajas vacías de ~52 px con sólo la flecha: el texto «Todos los estados…» no cabe. Capturas: `qa/reports/uiux-2026-12-03/ADM-soporte-mobile.png`, `ADM-tipos-equipo-mobile.png`, `ADM-backups-mobile.png`.

Evidencia adicional (ADM-14): [sólo estático + crawl] En `tipos-equipo` el botón «Nuevo tipo» vive dentro del cuerpo de la página (el encabezado ya recibe `PageHeader`); las tres usan `Table` con ancho mínimo 760–880 px sin `renderMobileCard` (medición móvil en ADM-24). En estanques, si `setFuelStorageLocationStatusAction` devuelve `{ok:false}` el usuario no recibe ningún mensaje ni indicador de espera, y los errores de formulario dicen «Revisa los campos marcados» aunque los `Field` locales no reciben `error`.

Evidencia adicional (ADQ-12): [ejecución] A 390 px `/facturacion/facturas` (131 facturas): `cards: 0`, la tabla se desplaza horizontalmente (Total, Saldo y Estado quedan fuera; sólo se ve Documento/Cliente/Vencimiento cortado) y la sonda mide 51 objetivos táctiles <44 px, p. ej. «Factura 13579» 76×13 px; `/facturacion/cobranza`: 136 objetivos pequeños (los chips de grupo miden 33 px de alto). Captura: `qa/reports/uiux-2026-12-03/ADQ-07-facturas-mobile.png`. Las otras cinco: [sólo estático].

Evidencia adicional (OPE-11): [ejecución] jefe de mantención, 390×844, `/flota/turnos`: `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png` — sólo «Equipo» y «Ralentí del día» caben; «Motor h», «Turnos», «Estado del equipo» y «Marca del día» quedan fuera de pantalla (crawl: 0 `article`, tabla de 7 columnas, enlaces «Ver ficha de CR-51» de 40×19 px). `/flota/monitoreo` (admin, 390 px): 46 filas en una tabla de 8 columnas, 0 `article`, y 40 enlaces «Ver ficha de KA-106» de 85–116×19 px; `/bodega/guias/[id]` (admin, 390 px): tablas de 22 filas × 7 columnas y 44 filas × 6 columnas sin tarjeta (enlaces OC/REC/SOL de 56–91×16 px). [estático] el código de las otras tablas. El resto de la vista Día (la tabla de turnos) sí define `renderMobileCard` (`shift-day-view.tsx:224-241`), pero la primera tabla de la pantalla —la que dice cómo estuvo cada equipo— no.

Evidencia adicional (PV2-07): [ejecución] `/prevencion/capa` desktop: `table.region=false`, `wrapper="overflow-x-auto rounded-lg border …"`, 50 filas, sin `renderMobileCard`; `/prevencion/incidentes` (que sí usa `DataTable`) trae `region=true`. El recorte en móvil de las listas es [sólo estático] (los intentos de abrir `/prevencion/documentacion` y `/prevencion/capa` a 390 px agotaron el tiempo con el servidor saturado). En este árbol sólo `incidentes/incident-list.tsx`, `emergencias/emergency-list.tsx` y `incidentes/configuracion/catalog-panel.tsx` usan `DataTable` con tarjeta móvil.

**Impacto concreto:** en el teléfono esas tablas se leen con scroll horizontal (`TableRoot overflow-x-auto`), no como tarjeta con identidad + señal + dos datos; en Prevención y Combustibles (uso en faena) es la unidad principal.

También (SCN-15): el radio de la tabla es 8 px (`rounded-lg`) en lugar del 20 px de `TableRoot`; sin `scrollHint`, sin `stickyHeader` y, en `admin/flota-catalogos/*`, con bordes cuadrados (sin radio); dentro de una `Card` producen el marco doble que `framed={false}` evita. En Prevención hay tablas con dos radios distintos en la misma pantalla.

También (SCN-16): sin `th-type`, sin hover de fila y sin `caption`/`TableRoot`; `/ti/apps/[appId]` tiene 4 tablas con estilos propios.

También (ADM-24): quien revisa un ticket o un respaldo desde el teléfono no ve el estado ni el plazo sin deslizar una tabla, y no puede saber qué filtra cada caja de Soporte; la columna de acciones de los catálogos de flota queda fuera de pantalla.

También (ADM-14): el administrador desactiva un estanque o un tipo sin saber si funcionó; en el teléfono las tres tablas fuerzan scroll horizontal; el buscador de la barra no filtra (ADM-13); dos copias más de `Field` y de tabla para mantener.

También (ADQ-12): quien revisa una factura o una cobranza desde el teléfono (jefatura en terreno) no ve el monto ni el estado sin desplazar de lado, y el único enlace de la fila (el folio) tiene 13 px de alto: se pulsa mal y a veces se abre la de al lado.

También (OPE-11): en el teléfono la primera sección es una tabla que hay que arrastrar de lado para ver el ralentí y la marca del día; en la guía, el bodeguero que confirma recepción debe desplazar horizontalmente para comparar despachado y recibido.

También (PV2-07): en un teléfono las tablas de 5–7 columnas se desplazan de lado (o, en la lista de Documentación, se recortan: `overflow-hidden`); un usuario de teclado no puede enfocar la región para desplazarla; el radio `lg` no coincide con los `2xl` del resto.

**Corrección:** `DataTable`+`renderMobileCard` o `ResponsiveDataList` en las listas principales de cada módulo (las tablas anidadas en fichas pueden quedarse con scroll, pero con `TableRoot scrollHint`).

Variante (SCN-15): `<TableRoot>` (o `framed={false}` cuando ya hay superficie) en vez del `div` a mano; si la tabla necesita más de 5 columnas añadir `scrollHint`. Con `TableRoot` pasan a heredar la pista de scroll y la cabecera pegajosa.

Variante (SCN-16): `Table`/`TableRoot` (o `ChartDataTable` para las dos alternativas textuales).

Variante (ADM-24): usar `DataTable` con `renderMobileCard` (identidad + estado/SLA + dos datos, TB6) en las listas con acciones; en `feedback-filters.tsx` dar `min-w-[calc(50%-0.25rem)]` a los selects en móvil o agruparlos en «Más filtros (N)» (A2) y mostrar el valor seleccionado.

Variante (ADM-14): migrar las tres a `DataTable` + `CatalogRowActions`/`RowActions` (ADM-11) con `renderMobileCard`, `useCatalogSheet` (que ya da toast de éxito/error) y `Field`/`Input` compartidos con `error={state.fieldErrors?.x?.[0]}`; mover «Nuevo …» a `PageHeader.actions`; `EmptyState` con CTA «Nuevo tipo»; `framed` por defecto y sin `div` envolvente.

Variante (ADQ-12): migrar estas listas a `DataTable` con `renderMobileCard` (identidad = folio + cliente; señal = estado de pago/«Registrar gestión»; dos datos: vencimiento y saldo) o, como mínimo, dar a cada fila una tarjeta `md:hidden` y `min-h-11` al enlace de identidad; las columnas ocultas por `lg` pasan al detalle.

Variante (OPE-11): pasar estas tablas a `DataTable` con `renderMobileCard` (identidad `VehicleIdentity` + ralentí/estado + como mucho dos datos) o, en la guía, tarjetas por línea («Producto · Despachada 10 · Recibida 8 · Dif. 2»).

Variante (PV2-07): migrar a `DataTable` con `renderMobileCard` (identidad + señal + 2 datos, TB6) donde la tabla es la superficie, y a `TableRoot framed={false}` cuando está dentro de otra tarjeta; no replicar el contenedor a mano. Una guarda ESLint/test que rechace `overflow-x-auto rounded-` junto a `<Table>` evita la reincidencia.

**Novedad:** Nuevo

**Verificación del agente principal:** Confirmado por axe en móvil (390 px, administrador) como `scrollable-region-focusable` (serious) en 6 rutas con envoltorio local sin región enfocable: `/prevencion/indicadores-material-ambiental`, `/prevencion/privacidad/auditoria` (2 nodos), `/prevencion/emergencias/[planId]`, `/prevencion/higiene/grupos/[groupId]`, `/bodega/guias/[id]` y `/ti/apps/[appId]`; las dos últimas están fuera de Prevención y cuentan para el mismo defecto.

**Origen:** SCN-17, SCN-15, SCN-16, ADM-24, ADM-14, ADQ-12, OPE-11, PV2-07

---

#### UIUX-21 — `Dialog`/`Sheet` sin guarda de cambios sin guardar: un clic en el fondo o Esc cierra el modal y pierde lo escrito (313 de 317 modales)

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos (pérdida de captura); Checklist: mutation success/error feedback; DESIGN.md § Modales multivista (los modales aguantan datos)

· Checklist: «destructive-action confirmation» / pérdida de lo tecleado (puntos 8 y 10 del encargo) · app/AGENTS.md (capa compartida primero: `components/AGENTS.md` «Fix Shared UI Problems at the Correct Layer»)

· Checklist «mutation success/error feedback»; interfaces con textos largos (no perder lo tecleado)

· punto 8 del encargo (mala conectividad: que no se pierda lo tecleado/capturado; estados de error con reintento); Checklist: mutation success/error feedback

**Rutas afectadas:** cualquier modal con formulario: 182 archivos con `Dialog`/`Sheet` que contienen `<form>`/`Input`/`Textarea` (p. ej. `/admin/usuarios` «Nuevo usuario», `/solicitudes/nueva`, `/ti/tickets` «ticket-sheet», `/mantencion/ot` «Nueva OT»); en móvil `SheetContent` es `inset-0` y se cierra con Esc/botón Atrás, en escritorio el overlay está a la vista

Además (MAN-07): `/mantencion/pautas/[id]` («Editar detalle y condición», «Notas por marca»), `/mantencion/registros/[id]` («Observar», «Confirmar hito»), `/mantencion/notas-pedido/[id]` (motivo al rechazar/anular/poner en espera)

Además (PV2-27): /prevencion/cphs/[committeeId] («Cerrar acta»), /prevencion/cphs (diálogos de sesión/revisión), /prevencion/cgrd («Registrar acta»)

Además (OPE-14): `/ti/asignaciones` (Nueva entrega, Devolver, Transferir), `/ti/activos/[id]` (pestaña Asignaciones)

**Archivo y líneas:**
components/ui/dialog.tsx:56-86 (`DialogContent` sin `onInteractOutside`/`onPointerDownOutside`; sólo reenvía `onEscapeKeyDown` tras `escapeClosesComboboxFirst`); components/ui/sheet.tsx:73-113 (ídem); sólo 4 llamadores protegen el cierre: documentacion/document-viewer-modal.tsx:66, equipment-detail-view.tsx:84, ot-actions.tsx:272, ot-record-sheet.tsx:193

Además (MAN-07): `components/mantencion/jefatura/pautas/schedule-brand-notes-dialog.tsx:53`; `components/mantencion/jefatura/pautas/schedule-item-dialog.tsx:61`; `components/mantencion/jefatura/registros/confirm-milestone.tsx:82-87,109`; `components/mantencion/jefatura/registros/record-actions.tsx:101-105,201`; `components/mantencion/jefatura/notas-pedido/note-reason-dialog.tsx:68`; la guarda que sí existe: `components/mantencion/jefatura/ot/ot-action-dialogs/use-ot-action.ts:62-70` (`useDiscardGuard`, usada sólo por 5 archivos de `ot/`)

Además (PV2-27): app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:506-510 y :559-561 (`<Textarea name="minutes" maxLength={20_000}>` sin estado controlado); components/ui/dialog.tsx:51-83 (sólo gestiona `onEscapeKeyDown` para el combobox; no hay guarda de cambios sin guardar ni `onInteractOutside`)

Además (OPE-14): `app/(app)/ti/asignaciones/assignment-sheet.tsx:77-80,119` (`onOpenChange={(v) => { if (!v) closeSheet() … }}` → `evidence.discardAll()`); `app/(app)/ti/asignaciones/evidence-photos.tsx:55-61,73-103` (`discardAll` hace `DELETE /api/ti/photos/:id` de cada foto; en el `catch` de `upload` sólo `toast.error("No se pudo subir la fotografía")` sin nombre de archivo ni reintento)

**Evidencia:** [ejecución + estático] `grep -rn "<SheetContent\|<DialogContent" app components` = 317; `grep -rn "onInteractOutside\|onPointerDownOutside"` = 4 (uno es de sólo lectura, el visor de documentos). La causa raíz está descrita en AUDITORIA_UI_MANTENCION_2026-11-28.md (UI-OT-6: «Un clic fuera del modal o un Esc accidental borra la descripción, hasta 24 líneas de trabajos…», reproducido por esa auditoría) y en SIM-TRV-6 («Descartar cambios tiene 4 implementaciones»). [ejecución] Reproducido en `/admin/usuarios`: «Nuevo usuario» → se tecleó «QA dirty close» en «Nombre» (`inputValue` = «QA dirty close») → un clic en el overlay cerró el diálogo (`[role=dialog]` pasó de 1 a 0) sin confirmación; con Esc, igual (0). No se envió el formulario. Captura previa al cierre: `qa/reports/uiux-2026-12-03/PRI-dialog-con-datos-desktop.png`.

Evidencia adicional (MAN-07): [ejecución] admin, 1440: en `/mantencion/registros/mock-mant-rec-00020`, «Observar» + 120 caracteres escritos + clic en el fondo → el diálogo se cierra sin preguntar y al reabrirlo el campo está vacío; en `/mantencion/pautas/oljlJj_WRs9bM0ZHckBjK`, «Notas por marca» + texto + Esc → se cierra sin preguntar (captura con el texto escrito: `qa/reports/uiux-2026-12-03/MAN-pauta-notas-marca-desktop.png`). Por código: `grep -rln useDiscardGuard components app` → `new-ot-sheet`, `edit-ot-sheet`, `ot-action-dialogs`, `reason-dialog`, `finish-dialog`. El `DialogContent` base (`components/ui/dialog.tsx:48-100`) no intercepta `onInteractOutside` ni pregunta al cerrar.
```
<Dialog open onOpenChange={(open) => { if (!open) onClose() }}>                       // schedule-brand-notes-dialog.tsx:53 y schedule-item-dialog.tsx:61
<Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); else […]

Evidencia adicional (PV2-27): [código] el diálogo «Cerrar acta» reúne fecha-hora, asistencia por integrante, acta (20–20.000 caracteres) y N acuerdos con responsable/plazo; Radix cierra por defecto ante clic en el overlay o Esc y el estado local se descarta al cerrar (`setHeldAt(toLocalInputValue(new Date()))` en la reapertura, :507).

Evidencia adicional (OPE-14): [sólo estático]
```
function closeSheet() { evidence.discardAll(); setOpen(false) }
<Sheet open={open} onOpenChange={(v) => { if (!v) closeSheet(); else openSheet() }}>
```

**Impacto concreto:** un toque fuera del cuadro mientras se llena una solicitud, un ticket o un usuario en una conexión lenta borra la captura sin aviso; en faena equivale a repetir el trabajo.

También (MAN-07): `UI-OT-6` ya describió el problema para las OT (se arregló allí). Las pantallas nuevas del 02-12 repiten el defecto: en «Notas por marca» hay un campo de 300 caracteres por cada marca de la pauta (norma de aceite, scanner…) y un clic fuera del cuadro, o un Esc al cerrar el selector del navegador, borra todo el trabajo sin pedir confirmación; lo mismo con la observación de un […]

También (PV2-27): el secretario que redacta el acta de una sesión y toca fuera del cuadro (o pulsa Esc para cerrar el selector de fecha) pierde todo; no hay borrador. En escritorio con red inestable el mismo diálogo se quedaría sin mensaje claro (PV2-08).

También (OPE-14): quien fotografió pantalla, tapa, teclado y cargador del equipo con señal débil y toca fuera de la hoja (o presiona Esc/atrás) pierde las fotos subidas sin confirmación; el acta se firma sin evidencia. Si una subida falla, el toast no dice cuál de las fotos faltó y hay que volver a elegirla.

**Corrección:** en `dialog.tsx` y `sheet.tsx` agregar una prop `dirty?: boolean` (o `confirmClose`) que, cuando es `true`, hace `preventDefault` en `onInteractOutside`/`onEscapeKeyDown` y abre el `ConfirmDialog` de descarte (el patrón `useDiscardGuard`/`DiscardConfirm` de Mantención pasa a `components/ui`); migrar primero los formularios largos. Los llamadores sólo pasan `dirty={isDirty}`.

Variante (MAN-07): en la capa compartida: que `DialogContent`/`Dialog` acepten un `dirty` y, con él, sustituyan el cierre por la pregunta «¿Descartar lo que escribiste?» (la misma de `useDiscardGuard`), y que cada uno de estos diálogos pase su `dirty` (texto distinto del guardado). Después retirar `useDiscardGuard` de `ot/`.

Variante (PV2-27): `onInteractOutside={(e) => e.preventDefault()}` y confirmación «¿Descartar el acta sin guardar?» cuando hay texto (prop `dirty` en `DialogContent`), o autoguardar un borrador local (`localStorage` por comité); el botón «Cerrar acta» debería quedar fuera del área con scroll (`DialogFooter` fijo).

Variante (OPE-14): pedir confirmación («Hay N fotos subidas; si cierras se descartan») cuando `photos.length > 0` y el cierre no viene de «Cancelar»; mantener en la lista las fotos que fallaron con «Reintentar» y su nombre.

**Novedad:** Ya reportado en parte — PRI-13: Ya reportado (AUDITORIA_UI_MANTENCION_2026-11-28.md UI-OT-6 y UI-PAU-6, AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md SIM-TRV-6) para las pantallas de Mantención; sigue vigente y es una causa raíz del primitivo que afecta a los otros 300+ modales […] | MAN-07: Ya reportado en parte (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-OT-6, sólo OT; sigue vigente para los diálogos listados, todos posteriores o no cubiertos). El resto: Nuevo.

**Origen:** PRI-13, MAN-07, PV2-27, OPE-14

---

#### UIUX-22 — `Checkbox` compartido mide 16×24 px en el teléfono: las casillas de selección de fila y de tarjeta no cumplen el blanco de 44 px

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 Target Size (Minimum) — 24×24 CSS px; criterio del proyecto: blancos ≥ 44 px en móvil (Checklist «keyboard accessibility», UI Audit)

· DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile») · punto 9 del encargo (blancos ≥ 44 px)

**Rutas afectadas:** `/combustibles/revisar` (selección en lote de cargas y de grupos de casos; verificada a 390 px); mismo primitivo en `/combustibles/cargas` (selección para exportar, escritorio), `/compras`, `/aprobaciones`, `/admin/productos`, `/admin/trabajadores`, `/prevencion/*` y `/mantencion/*` (31 usos de `labelHidden` en `app/` y `components/`)

Además (MAN-13): `/mantencion/equipos/incorporar` (la casilla de cada tarjeta móvil), `/mantencion/notas-pedido` (casilla de la tarjeta móvil y «Elegir todas»), `/mantencion/equipos` («En taller», «Mostrar dados de baja» en «Más filtros»), `/mantencion/pautas/[id]` (características de la condición), `/mantencion/equipos/nuevo` y la ficha `/flota/[id]/mantencion` («Editar plan»)

**Archivo y líneas:**
`components/ui/checkbox.tsx:26-50` (`<label className="flex min-h-6 …">` + `<input className="h-4 w-4 …">` + etiqueta `sr-only`); usos en este módulo: `components/combustibles/inbox/inbox-list.tsx:103-108`, `components/combustibles/inbox/case-group-list.tsx:140-146`, `app/(app)/combustibles/cargas/bitacora-table.tsx:242`, `:253`

Además (MAN-13): `components/ui/checkbox.tsx:25-45`; consumidores: `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:389,427,455`, `components/mantencion/jefatura/notas-pedido/note-lines-select.tsx:108-125`, `components/mantencion/jefatura/equipos/equipment-filters.tsx:99-117`, `components/mantencion/jefatura/equipos/equipment-features-fields.tsx:39-46`

**Evidencia:** [ejecución] sondeo a 390×844 de `/combustibles/revisar?periodo=2026-10`: 50 elementos `input[type=checkbox]` de 16×16 px (`small` del sondeo). El comentario del primitivo reconoce que sube el objetivo «al mínimo de 24px» sólo en alto (`min-h-6`) «sin agrandar la casilla (16px)»; con `labelHidden` la etiqueta es `sr-only`, así que el ancho pulsable queda en 16 px. Captura `qa/reports/uiux-2026-12-03/CMB2-revisar-mobile.png`: la casilla de la fila es el cuadrado de 16 px sobre la insignia.

Evidencia adicional (MAN-13): [ejecución] admin, 390 px, `input.closest('label')`: en `/mantencion/equipos/incorporar` las 23 casillas de selección de las tarjetas miden 16×24 (el `label`); en `/mantencion/equipos` («Más filtros») «En taller» 67×24 y «Mostrar dados de baja» 141×24; en `/mantencion/registros` las 25 casillas miden 44×44 porque ese archivo las agranda a mano. El `<label>` es `flex min-h-6` (24 px) con la casilla de 16 px (`h-4 w-4`); el contenedor `min-h-11` de `equipment-filters.tsx:99` mide 44 px pero la zona pulsable es la del `label`, de 24 px. Las casillas de Registros sí lo resuelven a mano (`records-table.tsx:197`, `[&>label]:size-11`).

**Impacto concreto:** quien decide cargas en lote desde el teléfono o una tablet con guantes falla al marcar la fila y marca la vecina (cada tarjeta mide ~250 px, pero la casilla es del tamaño de una letra); en escritorio con ratón no hay problema.

También (MAN-13): seleccionar líneas de una nota o activar «En taller» con el pulgar exige acertar un blanco de 24 px; el error de un toque cambia el filtro o marca una línea que luego se resuelve en lote («Reservar de bodega», «Enviar a compra»).

**Corrección:** en el primitivo, `labelHidden` pasa a un área de toque de 44×44 en móvil (`min-h-11 min-w-11 justify-center sm:min-h-6 sm:min-w-6`, el `<input>` queda en 16 px visibles); una sola corrección cubre las 31 apariciones.

Variante (MAN-13): `Checkbox` con `min-h-11 sm:min-h-6` (el mismo patrón de `Button` y `StageTabs`); retirar el parche local de Registros.

**Novedad:** Ya reportado en parte — MAN-13: Ya reportado (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-NP-19, cierre «Parcial: la casilla no (primitivo `Checkbox`)») — sigue vigente y es de la capa compartida. El resto: Nuevo.

**Origen:** CMB2-25, MAN-13

---

#### UIUX-23 — TB1: un equipo se pinta de seis maneras distintas fuera de `VehicleIdentity` (patente y código en columnas separadas, orden invertido, nombre duplicado cuando código = patente)

**Severidad:** Medium

**Regla incumplida:** TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano») y `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)

· app/(app)/AGENTS.md TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»), TB2, A2/búsqueda propia (`ROUTES_WITH_OWN_SEARCH`)

· TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)

· TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); components/AGENTS.md (vehículo con el mismo identificador en todas las pantallas)

· TB1 / `components/AGENTS.md` (identidad de vehículo única); DESIGN.md § terminología

**Rutas afectadas:** `/combustibles/revisar` (3 vistas), `/combustibles/cuadratura/sellos` (detalle, historial, justificaciones), `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/estanques` (movimientos), `/combustibles/consumo/motor-en-vacio` (2 tablas), `/combustibles/pagos/estados/[id]` y `/combustibles/cargas/factura/[id]` (opciones de equipo del formulario)

Además (CMB1-08): `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta`, `planilla` y `sellos`)

Además (OPE-10): `/bodega/guias/[id]/editar`, `/bodega/guias/[id]`, `/flota/turnos`, `/flota/monitoreo`, `/control-operacional`

Además (ADM-23): /admin/flota-catalogos/vehiculos (comparte página con /combustibles/vehiculos)

Además (CMB2-29): `/combustibles/cargas/[origen]/[id]` (título, migas y datos), `…/historial`, `/combustibles/pagos` (selector de equipo), `/combustibles/revisar` (fila y hoja), `/combustibles/pagos/nueva`, `/combustibles/cargas?equipo=…` (chip)

**Archivo y líneas:**
`components/combustibles/inbox/inbox-list.tsx:118`; `components/combustibles/inbox/case-group-list.tsx:154`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:72-74`; `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:89-90`; `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:121`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/coverage-table.tsx:59-60`; `app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:281`; `app/(app)/combustibles/consumo/motor-en-vacio/top-equipment-table.tsx:40-41`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:53`; `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:162`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:224`

Además (CMB1-08): `app/(app)/combustibles/fuentes/archivos/[tipo]/[id]/tarjeta-detail.tsx:138-151` (`{record.patente}` y `{record.vehicle?.plate ?? <Badge>Sin vincular</Badge>}`), `planilla-detail.tsx:160-174` (idem con `record.plate`), `sellos-detail.tsx:165` (`code · plate` armado a mano); `tarjeta-detail.tsx:34` (carga todos los `records` del lote, sin límite)

Además (OPE-10): `app/(app)/bodega/guias/guide-form.tsx:106-110` (opción del combo «patente · código»: placa primero) y `:363-382` (ficha con «Patente:», «Código:», «Marca/Modelo:»); `app/(app)/bodega/guias/[id]/page.tsx:179-192` («<mono>patente</mono> · código» + marca); `app/(app)/flota/turnos/shift-day-view.tsx:229` (tarjeta móvil: `<p className="font-mono …">{row.vehicleCode}</p>` sin enlace ni patente) y `:101,245` + `equipment-grid-view.tsx:141` (`VehicleIdentity code=… ` sin `plate`/`type`: la fila sólo dice «KA-86», mientras `/flota` dice «Camión · BFPP-86»); `app/(app)/flota/monitoreo/fleet-gps-workspace.tsx:130` (alerta: `<strong>{alert.plate}</strong>`); `app/(app)/flota/monitoreo/gps-device-links.tsx:79,115` («patente · código»); `app/(app)/control-operacional/page.tsx:249-254` (el aviso de discrepancia lista seis códigos como texto plano, sin enlace)

Además (ADM-23): app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:36-37 (`<TableCell className="font-mono text-sm font-semibold">{vehicle.plate}</TableCell>` y `{vehicle.equipmentTypeName}` en otra celda), 47-48 (tarjeta móvil armada a mano); app/(app)/combustibles/vehiculos/vehicle-table.tsx:112 (cabecera «Sel.»)

Además (CMB2-29): `lib/combustibles/fuel-log-detail.ts:179-183` (`vehicleLabel`); `lib/combustibles/inbox/queries.ts:133-137` (`equipmentLabelOf`); `app/(app)/combustibles/pagos/invoice-params.ts:62-65` (`invoiceEquipmentLabel`); `lib/combustibles/fuel-log.ts:678` (columna «Equipo» del Excel); `lib/combustibles/tae-import-plan.ts:64`; `app/(app)/combustibles/cargas/page.tsx:165`

**Evidencia:** [ejecución] en `/combustibles/revisar` (`CMB2-revisar-desktop.png`) cada fila dice «KA-125 · JFDR-85» en sans seminegrita y la faena debajo; en `CMB2-sellos-det-oct-desktop.png` el mismo tipo de equipo sale como «CA-16» sobre «JGZH-29» en sans (código y patente en dos líneas, sin tipo); en Cargas el mismo equipo sale con el código en mono y «Tipo · patente» debajo (`VehicleIdentity`). Formatos hallados en código: `código · patente` (bandeja, estados), `código` y `patente` en dos líneas (sellos detalle, tarjeta y terreno), `código (patente)` en una línea (historial de sellos), sólo `código ?? patente` (estanques), sólo el nombre (motor en vacío), `patente (tipo)` (edición de factura). `VehicleIdentity` sí se usa en Cargas, Facturas, Tarjetas Copec y Rendimiento.

Evidencia adicional (CMB1-08): [sólo estático + crawl] cuando el equipo está vinculado, la columna «Patente» (la del archivo) y la columna «Equipo» (`vehicle.plate`) dicen lo mismo; sólo difieren en las filas «Sin vincular». `tarjeta-detail` pinta `batch.records` completo (hasta una fila por patente y mes de Copec) en una tabla sin buscador: `/combustibles` está en `ROUTES_WITH_OWN_SEARCH` (`components/layout/top-bar.tsx:58`) y el buscador de la barra no aparece (`crawl.ndjson` `topbarSearch:false`, `searchInMain:[]`). Sellos corta en 500 y avisa; tarjeta y planilla no.

Evidencia adicional (OPE-10): [estático] El primitivo fija «código interno primero (mono), patente y tipo debajo» (`components/fleet/vehicle-identity.tsx:1-12,30-37`); los sitios de arriba lo contradicen. En `shift-day-view.tsx:229` la tarjeta de turno (la unidad principal en el teléfono) no lleva `href`: desde el móvil no hay forma de abrir la ficha del equipo.

Evidencia adicional (ADM-23): [sólo estático + crawl] Columnas: `Sel.|Patente|Tipo|Faena|Responsable|Estado operacional|Estado`; `grep -rn VehicleIdentity "app/(app)/combustibles/vehiculos"` → sin resultados.

Evidencia adicional (CMB2-29): [ejecución] `qa/reports/uiux-2026-12-03/CMB2-carga-terreno-desktop.png`: título «Carga de GR-08 · GR-08», migas «… / GR-08 · GR-08» y hecho «Equipo: GR-08 · GR-08»; título de tarjeta móvil de `/combustibles/pagos` (mismo `invoiceEquipmentLabel` que alimenta el selector de equipo): «TO-34 · TO-34». En la base `bodega_uiux_audit`, 13 de 161 vehículos tienen código = patente. `vehicleIdentityParts` (`components/fleet/vehicle-identity.tsx:34-40`) sí lo resuelve («la patente no se repite abajo»), pero los seis armadores de texto de este módulo hacen `[code, plate].filter(Boolean).join(" · ")` sin comparar.

**Impacto concreto:** el mismo camión se ve distinto al saltar de una pantalla a otra (incluso en pestañas hermanas de Sellos: detalle e historial), no se puede escanear por código y la fila no abre la ficha con la misma convención.

También (CMB1-08): la persona que revisa un reporte con 150 patentes no puede buscar una ni ve el código interno del equipo (el que usa en el resto de Combustible).

También (OPE-10): un mismo camión se lee «CA-100 · VPTR-69» en una lista y «VPTR-69 · CA-100» en el combo de la guía; quien cruza un aviso con la lista busca por el código y encuentra la placa; en la tarjeta móvil de turnos el equipo no es navegable.

También (ADM-23): el mismo equipo se ve distinto aquí que en Flota y Mantención (código interno / «Tipo · patente»), y la cabecera «Sel.» es una abreviatura sin nombre accesible visible.

También (CMB2-29): en el 8 % de la flota el título de la ficha, el Excel exportado y las opciones de equipo repiten el mismo identificador, lo que se lee como dato duplicado o roto.

**Corrección:** usar `VehicleIdentity` (con `href` a la ficha donde hoy hay `Link`) en estas 11 celdas; para los selects de equipo, un formateador común `código · patente` (ya existe `invoiceEquipmentLabel` en `pagos/invoice-params.ts`) en lugar de `${plate} (${type})`.

Variante (CMB1-08): una sola celda `VehicleIdentity` (código · patente, y el rótulo «Sin vincular» como `Badge` junto a la patente del archivo); `DataTable` con `searchKeys` o `FilterSearchInput` + paginación servidor como `fuentes/archivos`.

Variante (OPE-10): usar `VehicleIdentity` (o `vehicleIdentityParts` para el texto del combo) en cada sitio; pasar `plate` y `type` desde el servicio de turnos (`ShiftRow`/`EquipmentDayRow`) y enlazar la identidad en la tarjeta móvil; en el callout del panel operacional, `VehicleIdentity` inline con `href`.

Variante (ADM-23): celda única con `VehicleIdentity` (código interno en mono, «Tipo · patente» debajo) y `StateBadge entity="fleet"` para el estado operacional; cabecera de la casilla con `aria-label="Seleccionar"`/`sr-only`.

Variante (CMB2-29): un único `equipmentText({ code, plate })` en `lib/combustibles` basado en `vehicleIdentityParts` (devuelve «GR-08» cuando coinciden) y usarlo en los seis sitios; ya hay un patrón equivalente propuesto para Mantención en AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md (S «un solo equipmentText»).

**Novedad:** Nuevo

**Origen:** CMB2-05, CMB1-08, OPE-10, ADM-23, CMB2-29

---

#### UIUX-24 — Fechas ISO sin formato (`2026-11-04`) en portada, CAPA, CPHS, CGRD, buzón del trabajador y chips de período, en un producto que muestra `dd-mm-aaaa`

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Date Formatting» (ALWAYS `formatDate`/`formatDateTime`); TB7 (un vencimiento o fecha con valor legal va absoluta y formateada)

· AGENTS.md «Date Formatting» (siempre `formatDate`) · TB7 · A6 (consistencia)

**Rutas afectadas:** /prevencion, /prevencion/capa, /prevencion/cphs, /prevencion/cgrd, /prevencion/incidentes (buzón), /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]

Además (ADQ-13): `/solicitudes`, `/aprobaciones`, `/compras`, `/recepcion` (todas las que usan `ServerListFilters`)

**Archivo y líneas:**
app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:137-138,170 (`joinedOn`, `leftOn`, `measuredOn`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:119-120,223 (`enrolledOn`, `dueOn`); app/(app)/prevencion/prevention-home.tsx:75 (`· ${item.dueDate}`); capa/capa-list.tsx:237 (`{item.targetDate}`); cphs/committee-list.tsx:160-161 (`{item.constitutedOn}` / `hasta {item.mandateEndsOn}`); cgrd/cgrd-workbench.tsx:275 (`designado el {…designatedOn}`); incidentes/public-reports-panel.tsx:36 (`{report.occurredAt}`)

Además (ADQ-13): `components/ui/server-list-filters.tsx:94` (`displayValue: \`${desde || "…"} → ${hasta || "…"}\``).

**Evidencia:** [ejecución] `/prevencion` (admin): «Extintor PQS 10 kg EXT-MAS-002 · Portería de acceso · 2026-09-21», «PPA detenido … 2026-09-28», «Mandato del comité vencido … 2026-11-20» (`PV2-portada-desktop.png`). [ejecución] `/prevencion/higiene/grupos/expgr-3-…`: columnas «Incorporado» 2025-11-03, «Fecha» de mediciones 2026-10-14 y el texto «La medición del 2026-10-14 superó el límite permisible»; `/prevencion/higiene/programas/survpr-z1D-…`: «Matriculado 2025-11-20 · Vence 2026-11-20» (`PV2-higiene-grupo-desktop.png`). El resto [código]: los campos llegan como `YYYY-MM-DD` del servicio.

Evidencia adicional (ADQ-13): [ejecución] Captura `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`: chip «Período: 2026-11-04 → 2026-12-03» sobre una tabla cuyas fechas son «09-11-2026». También `seguimiento` (`app/(app)/seguimiento/_components/consolidated-filters.tsx:145,148`, chips «Desde/Hasta» con el valor crudo).

**Impacto concreto:** el tono de cada fila de «Atención requerida» sólo se comunica por el color del caret (prevention-home.tsx:77), sin texto de vencido/próximo. La fecha de vencimiento de un mandato, de una CAPA o de un extintor sale en formato técnico distinto al del resto de la app (`21-09-2026`), y en la portada no hay manera de distinguir lo vencido de lo próximo.

También (ADQ-13): el mismo día aparece con dos formatos en una pantalla; al llegar desde un enlace de tablero (que siempre trae período) es lo primero que se lee.

**Corrección:** `formatDate(item.dueDate)` en todos; en «Atención requerida» añadir la distinción vencido/por vencer (`Badge` o texto «Venció el 21-09-2026») usando `todayInChile()`.

Variante (ADQ-13): `formatDate(desde)`/`formatDate(hasta)` en el primitivo (acepta fechas planas) y en el chip de Seguimiento.

**Novedad:** Nuevo

**Origen:** PV2-09, ADQ-13

---

#### UIUX-25 — `Field` reimplementado cinco veces y ≥ 50 `<label>` sueltos: rótulos sin asociar al campo, errores sin `aria-describedby` ni `role="alert"` (Facturación, Perfil, Suplencias, Combustibles)

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form Operation Pattern»: «ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers» · components/AGENTS.md «Fix Shared UI Problems at the Correct Layer»

· AGENTS.md §Form standards («ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers»); Reuse Before Creating

· AGENTS.md «ALWAYS use `Field` from `@/components/ui/field`… never unaccessible `<label>` wrappers»; DESIGN.md § Field + Label

· AGENTS.md raíz («ALWAYS use `Field` … Never … unaccessible `<label>` wrappers»); WCAG 2.2 1.3.1, 3.3.2 y 4.1.2

· WCAG 2.2 1.3.1 / 3.3.2; AGENTS.md §Form standards (`Field` con `Label` accesible)

· `AGENTS.md` «ALWAYS use `Field` … Never create unaccessible `<label>` wrappers»; app/AGENTS.md regla 8 (naranja `signal` es sólo para pendientes); WCAG 2.2 3.3.1/4.1.3

· `AGENTS.md` «ALWAYS use `Field`»; WCAG 2.2 1.3.1/3.3.2/4.1.3; Checklist: mutation success feedback; app/AGENTS.md regla 2 (`PageHeader` con breadcrumb); A6 (nombres de pantalla sin jerga)

**Rutas afectadas:** `/facturacion/propuestas` (diálogo «Nueva propuesta» y Observar/Rechazar), `/facturacion/clientes`, `/facturacion/cobranza` (registrar gestión/pago, descartar sugerencia), `/facturacion/facturas/[id]`, `/facturacion/pendientes` (mismo diálogo), `/facturacion/sincronizacion`

Además (SCN-14): `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/admin/flota-catalogos/estanques-combustible`, `/perfil`, `/admin/folios`, `/compras/[id]`, `/combustibles/fuentes`, `/prevencion/pdtp/[programId]/editar`

Además (CMB2-11): `/combustibles/cargas/factura/[id]`

Además (CMB1-12): `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`

Además (SCN-38): `/combustibles/fuentes/agregar/planilla`, `/combustibles/fuentes/agregar/tarjeta` (importadores `/combustibles/importar`)

Además (ADM-21): /perfil

Además (ADM-22): /admin/suplencias

**Archivo y líneas:**
`app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-391`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-307`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-335`, `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290` (cuatro `function Field` locales casi idénticos: `<label className="block"><span>…</span>{children}</label>`); además `<label>` a mano en `propuestas/proposal-actions.tsx:157,200`, `cobranza/suggestions-panel.tsx:146`, `sincronizacion/sync-controls.tsx:161,172,186`, `propuestas/proposal-dialog.tsx:259-274`. Sólo `facturas/invoice-filters.tsx:9` y `sincronizacion/chipax-settings-dialog.tsx:18` importan el `Field` compartido.

Además (SCN-14): `app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-389`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-306`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-334` (tres copias idénticas de `function Field({label,hint,required,children})`), `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290`, `app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:109`; `<label>` sueltos: `app/(app)/perfil/password-change-form.tsx:24`, `:40`, `:57`; `app/(app)/facturacion/sincronizacion/sync-controls.tsx:161`, `:172`, `:186`; `app/(app)/facturacion/propuestas/proposal-actions.tsx:157`, `:200`; `app/(app)/admin/folios/sequence-list.tsx:165`, `:177`; `app/(app)/compras/[id]/oc-actions.tsx:140`, `:206`; `app/(app)/prevencion/pdtp/[programId]/editar/apply-preset-dialog.tsx:100`, `:111`, `:125`, `:134`, `:431`, `:445`

Además (CMB2-11): `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:155-180`, `:205-336` (20 pares `<div className="space-y-2"><Label …/>`), errores en `:158`, `:163`, `:178`, `:263`, `:268`, `:284`; `:318-320` (`Label className="text-lg font-semibold"` + `Input … text-lg font-semibold`)

Además (CMB1-12): `app/(app)/combustibles/importar/import-wizard.tsx:221-243` (`Faena`, `Período desde`, `Período hasta`, `Notas (opcional)` con `<Label className="text-xs">` sin `htmlFor`), `app/(app)/combustibles/importar/operations-import-wizard.tsx:224-227`

Además (SCN-38): `app/(app)/combustibles/importar/operations-import-wizard.tsx:225-226`; `app/(app)/combustibles/importar/import-wizard.tsx:242-243`

Además (ADM-21): app/(app)/perfil/password-change-form.tsx:24,40,57 (`<label htmlFor … className="text-xs font-medium text-[var(--color-text-subtle)]">`), 34-36,51-53,68-70 (errores en `<p className="text-xs text-[var(--color-signal-ink)]">` sin `role="alert"`, sin `aria-invalid` ni `aria-describedby`); app/(app)/perfil/page.tsx:34 (contenido en `max-w-lg` dentro de `PageContainer` ancho)

Además (ADM-22): app/(app)/admin/suplencias/suplencias-client.tsx:246,261,269,278 (`<Label>` sin `htmlFor` y sin `id` en `Select`/`Input`), 82-96,109-126 (éxito = `router.refresh()` en 96,114,126, sin toast), 147-151 (error en `div` sin `role="alert"`, arriba de la tabla), 138 (`title="Cuentas temporales de suplencia (R7)"`), 141,172 (`className="bg-[var(--color-primary)] text-white"` sobre `Button`); app/(app)/admin/suplencias/page.tsx:12,19 (`title … (R7)`, `redirect("/admin")` sin permiso en vez de `/forbidden`; ningún `Breadcrumbs`)

**Evidencia:** [sólo estático] El `Field` local no soporta `error` con `role="alert"`, no enlaza `hint` por `aria-describedby`, y envuelve `Select`/`OptionSelect` (que son botones) en un `<label>`, con lo que el clic en la etiqueta no enfoca el control; `required` sólo pinta un asterisco sin `aria-required`. Los botones de envío también son `<button className={cn(buttonVariants(), "w-full")}>` (`propuestas/proposal-actions.tsx:163,208`), sin el estado `loading`/`aria-busy` de `Button`.

Evidencia adicional (SCN-14): [sólo estático]
```
proposal-dialog.tsx:371  function Field({ label, hint, required, children }: {…}) {
proposal-dialog.tsx:380    <label className="block"><span className="mb-0.5 block text-xs font-medium …">{label}{required && …
```
Las 5 copias envuelven el control en `<label>` sin `aria-describedby` ni `role="alert"` para errores, con rótulo `text-xs` (el `Field` oficial usa `text-sm`). `rg '<label\b'`: 113 (fuera de `components/ui`, ≈ 54 con clases de rótulo a mano).

Evidencia adicional (CMB2-11): [sólo estático] `<p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors…[0]}</p>` sin `role`, sin `id` y sin `aria-describedby` en el input; el `*` de obligatorio va como texto dentro del `Label` («Fecha *»), no con `required`. El alta (`pagos/nueva/new-fuel-load-form.tsx`) sí usa `Field` con `error`, `helper` y `required`.

Evidencia adicional (CMB1-12): [ejecución] `crawl.ndjson` `unlabeledInputs`: `{"sel":"input.flex.h-11","placeholder":"Ej: reporte semanal","type":"text"}` en `/combustibles/fuentes/agregar/tarjeta` y `{"placeholder":"Ej: consolidado octubre-junio"}` en `/combustibles/fuentes/agregar/planilla`. El `Select` de «Faena» sólo tiene `aria-label="Selecciona faena"` (no el rótulo visible) y los dos `DatePicker` no están ligados a su `Label`.

Evidencia adicional (SCN-38): [ejecución] `crawl.ndjson` `unlabeledInputs`: `input.flex.h-11 type=text ph="Ej: consolidado octubre-junio"` y `ph="Ej: reporte semanal"`.
```
<Label className="text-xs">Notas (opcional)</Label>
<Input value={notas} onChange={…} placeholder="Ej: reporte semanal" />
```

Evidencia adicional (ADM-21): [sólo estático] Los tres campos usan `Input` con `required`/`minLength={8}` nativos y `fieldErrors` del servidor pintados en `signal-ink`; la regla mínima de 8 caracteres sólo se conoce al fallar.

Evidencia adicional (ADM-22): [ejecución] Al abrir «Nueva suplencia» las etiquetas leídas del diálogo no tienen `htmlFor` y los `input` no tienen `id`/`aria-labelledby` (`<label for>` = null en los cuatro; los dos `input` sin `id`/`aria-label`/`aria-labelledby`); captura `qa/reports/uiux-2026-12-03/ADM-suplencias-dialogo-desktop.png`. [sólo estático] Tras crear la cuenta el diálogo se cierra y, salvo que el SMTP falle, no hay ningún mensaje de que se envió la invitación; «+15 días» y «Revocar» tampoco confirman el resultado.

**Impacto concreto:** cualquier mejora del `Field` compartido (mensajes de error, altura táctil en móvil, descripción accesible) no llega a los formularios de cobro, que son los que más datos financieros capturan (montos de pago, motivos de descarte); un error del servidor sale sólo como toast.

También (SCN-14): formularios de Facturación (cobranza, propuestas, contratos) que no anuncian errores de campo al lector de pantalla y no comparten tipografía de rótulo con el resto; un error de validación del servidor no se asocia al campo.

También (CMB2-11): un lector de pantalla no anuncia el error al enviar ni lo asocia al campo; la edición y el alta de la misma entidad se ven y se comportan distinto.

También (CMB1-12): un lector de pantalla anuncia «cuadro de edición» sin nombre; al tocar el rótulo «Notas» en móvil no se enfoca el campo.

También (SCN-38): el `Label` no lleva `htmlFor` ni envuelve al `Input`: el lector de pantalla anuncia un campo de texto sin nombre (sólo el ejemplo del placeholder).

También (ADM-21): quien cambia su contraseña con un lector de pantalla no oye el error ni sabe a qué campo pertenece; el color naranja de «pendiente» se usa para un error y no se distingue de un aviso. La regla de longitud no se ve antes de teclear.

También (ADM-22): con lector de pantalla los cuatro campos del diálogo se anuncian sin nombre; el administrador no sabe si la invitación salió; «(R7)» es un código de requisito interno visible para todos; sin permiso `admin:users` el usuario cae silenciosamente en `/admin`.

**Corrección:** borrar los cuatro `Field` locales y migrar a `@/components/ui/field` (`label`, `htmlFor`, `helper`, `error`, `required`); usar `Button loading` en los envíos. El arreglo es mecánico y va en la capa compartida de formularios.

Variante (SCN-14): reemplazar las 5 funciones locales por `import { Field } from "@/components/ui/field"` (mismas props `label/hint/required`; `htmlFor` o control único), y cada `<label>`+`<Input>` por `Field`; la regla `no-restricted-imports` ya prohíbe `form-kit`: añadir una `no-restricted-syntax` sobre `FunctionDeclaration[id.name=/^(Field|FormField)$/]` fuera de `components/ui/field.tsx`.

Variante (CMB2-11): reemplazar por `Field` (con `error`, `required`) igual que el alta; el «Total» destacado va como `Field` con valor `font-semibold`, no con `Label text-lg`.

Variante (CMB1-12): `Field label="Notas (opcional)" htmlFor=…` (y lo mismo con Faena y período) como ya hace `control/importar/import-wizard.tsx:131-139`.

Variante (SCN-38): `<Field label="Notas (opcional)"><Input … /></Field>` (genera la asociación).

Variante (ADM-21): `Field` (con `error` y `helper="Mínimo 8 caracteres"`) para los tres campos; `error` usa `--color-danger-ink` por construcción; usar `PageContainer width="form"` en lugar del `max-w-lg` local.

Variante (ADM-22): `Field` con `Select`/`Input` (id y `htmlFor` correctos); toast de éxito con el destinatario («Invitación enviada a x@y.cl»); `role="alert"` en el error; quitar «(R7)»; `requirePermission("admin:users")` + `/forbidden`; `Breadcrumbs` como el resto de `/admin`.

**Novedad:** Ya reportado en parte — SCN-14: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `copec-sync-status.tsx`, `vehicle-form.tsx`, `tae-import-report-form.tsx`, `transfer-equipment-list.tsx`; «sigue vigente»); las 5 copias de `Field` y el resto Nuevo. El resto: Nuevo.

**Origen:** ADQ-17, SCN-14, CMB2-11, CMB1-12, SCN-38, ADM-21, ADM-22

---

#### UIUX-26 — Los errores de operación se pintan como texto normal (`role="status"` o `<p>` sin `role="alert"`) en 61 diálogos y formularios, y duplican el toast

**Severidad:** Medium

**Regla incumplida:** UI Audit Checklist «mutation success/error feedback»; DESIGN.md § Estados de UI / Accesibilidad («role=alert en errores de formulario»)

· DESIGN.md «Accesibilidad» (`role="alert"` en errores de formulario); WCAG 2.2 4.1.3

**Rutas afectadas:** /prevencion/cphs/[committeeId] (+ programa, certificacion), /prevencion/emergencias/[planId] (10), /prevencion/higiene (+grupos, programas), /prevencion/faenas/[worksiteId], /prevencion/requisitos-legales, /prevencion/capa (alta manual), /prevencion/coordinacion, /prevencion/cgrd/mapa, /prevencion/documentacion/[id] (RIOHS)

Además (ADM-31): todas las hojas de catálogo de /admin (faenas, trabajadores, proveedores, equipos, centros de costo, propietarios, tipos de activo, contenedores…), /admin/roles, /admin/usuarios, /admin/plantillas, /admin/configuracion, /admin/parametros-operativos, /admin/folios

**Archivo y líneas:**
patrón `<p role="status" className="text-sm">{operation.message}</p>` — 61 coincidencias: cphs/cphs-dialogs.tsx:76,120,270; cphs/[committeeId]/committee-lifecycle-dialogs.tsx:54,89,157,193; cphs/[committeeId]/programa/program-panel.tsx:282,332,424,509,551; cphs/[committeeId]/certificacion/certification-panel.tsx:289,343,400,428,482,532; emergencias/[planId]/plan-detail.tsx:156,410,463,537,605,651,692,734,777,935,978; higiene/hygiene-dialogs.tsx:79,138,199; requisitos-legales/legal-requirements-workbench.tsx:42,72,82,88,94… El hook ya expone el tono: lib/hooks/use-operation.ts:130 `return { pending, message, messageTone, … }`

Además (ADM-31): components/admin/catalog-form-sheet.tsx:114-116 (`<p className="mb-4 text-[var(--color-danger)]">{state.message}</p>`, además de `toast.error` en 65-66); app/(app)/admin/roles/role-form.tsx:134-136; app/(app)/admin/usuarios/user-form.tsx:85-87 (mismo bloque); app/(app)/admin/configuracion/config-form.tsx:40-42; app/(app)/admin/parametros-operativos/ops-settings-form.tsx:58-62; app/(app)/admin/plantillas/template-list.tsx:131-133; app/(app)/admin/folios/sequence-list.tsx:161-163

**Evidencia:** [código] `messageTone` («success|error|neutral») sólo lo consumen 4 componentes de Mantención y `integration-settings-dialog.tsx:198` (`role={tone==="error"?"alert":"status"}` + color). En Prevención ninguno.

Evidencia adicional (ADM-31): [sólo estático] `Field` sí emite `role="alert"` por campo (DESIGN.md); el mensaje general no. Ese `<p>` está al inicio del cuerpo de la hoja, que scrollea: quien envía desde el pie no lo ve.

**Impacto concreto:** un rechazo del servidor («No tienes permiso…», «El registro cambió, recarga…», «Sin conexión: no se pudo enviar») se ve con el mismo color y tamaño que el cuerpo del diálogo, sin ícono, y como `status` (cortés) en vez de `alert`: el lector de pantalla no lo interrumpe y la persona que mira el botón «Guardar» no nota que falló.

También (ADM-31): un rechazo del servidor («ya existe un rol con ese nombre») no se anuncia a lectores de pantalla y puede quedar fuera de vista en formularios largos.

**Corrección:** componente compartido `OperationMessage({ operation })` (o `Field`-level) que renderice `role="alert"` + `text-danger-ink` para `error`, `role="status"` + `text-success-ink` para `success`; reemplazar los 61 sitios. Un test que rechace `role="status"` junto a `.message}` evita la reincidencia.

Variante (ADM-31): en `CatalogFormSheet` (capa compartida) renderizar el mensaje con `Callout tone="danger" role="alert"` y llevar el foco/scroll a él al fallar; reutilizar el componente en los formularios de página completa.

**Novedad:** Nuevo

**Origen:** PV2-08, ADM-31

---

#### UIUX-27 — A4: estados vacíos escritos a mano (≈ 90) sin CTA real en vez de `EmptyState`, y tiles con «0» pelado

**Severidad:** Medium

**Regla incumplida:** A4 (qué significa + qué hacer + CTA real; `EmptyState`)

· A4 (EmptyState con qué significa + qué hacer + CTA real), Checklist: empty state + real CTA

· A4 (qué significa + qué hacer + CTA real), A1 (un tile vacío muestra la acción para dejar de estarlo, nunca «0» pelado), Checklist «empty state + real CTA»

· A4, 5-second test, TB5, Método 6

**Rutas afectadas:** transversal; los que son la pantalla entera: `/admin/flota-catalogos/estanques-combustible`, `/admin/flota-catalogos/tipos-equipo`, `/admin/flota-catalogos/productos-combustible`, `/combustibles/pagos/estados`, `/prevencion/pdtp`, `/combustibles/consumo/motor-en-vacio`

Además (PV1-06): /prevencion/pdtp, /prevencion/pdtp/programas, /prevencion/pdtp/actividades, /prevencion/pdtp/[programId]/editar (pestaña Actividades), /prevencion/pdtp/acciones (ver PV1-02)

Además (PV2-36): /prevencion/requisitos-legales, /prevencion/capa

Además (PV1-26): /prevencion/pdtp/aprobaciones

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:67`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:35`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/combustibles/pagos/estados/page.tsx:126`; `app/(app)/prevencion/pdtp/page.tsx:333`, `:359`; `app/(app)/combustibles/consumo/motor-en-vacio/page.tsx:122`, `…/top-equipment-table.tsx:16`, `…/equipment-month-table.tsx:30`; `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:244`, `:338`, `:370`, `:411`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:331`, `:385`, `:423`; `app/(app)/facturacion/sincronizacion/page.tsx:219`, `:322`; `app/(app)/ti/accesos/checklists-panel.tsx:193` (lista de 91 con el comando de abajo)

Además (PV1-06): app/(app)/prevencion/pdtp/page.tsx:311-365 (tres `<div className="rounded-xl border … text-center">`); app/(app)/prevencion/pdtp/programas/page.tsx:87-98; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:447-460 y :614-620 («Sin resultados para este filtro / Prueba seleccionando “Todas”», sin botón); app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:271-274 («Sin actividades. Agrega una actividad…», sin botón)

Además (PV2-36): app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:59-61 (tres `EmptyState` sin `action`: «Sin requisitos registrados», «Sin decisiones de aplicabilidad», «Sin brechas…») y :57 (tiles `0`, `0`, `0/0`, `0`); app/(app)/prevencion/capa/capa-list.tsx:194-200 (`action` sólo `hayFiltroActivo ? <Button>Ver todas</Button> : undefined`)

Además (PV1-26): app/(app)/prevencion/pdtp/aprobaciones/page.tsx:165-216; app/(app)/prevencion/pdtp/aprobaciones/review-requests-section.tsx; not-applicable-review-section.tsx; weekly-scheduled-section.tsx

**Evidencia:** [sólo estático] `rg -n '<(p|div|td|li|span|TableCell)\b[^>]*>\s*(No hay|No se …|Sin resultados|Aún no|Todavía no|Sin …)'` → 91 coincidencias; `EmptyState` se usa 318 veces. Muchas son microcopias dentro de una ficha («Sin mediciones registradas»), pero 6 son la pantalla principal sin CTA.
```
storage-catalog.tsx:67  {rows.length === 0 && <p className="border border-dashed … p-8 text-sm …">Aún no hay estanques. Crea el primero para habilitar recepciones y entregas desde estanque.</p>}
```

Evidencia adicional (PV1-06): [sólo estático] el resto de las pantallas del módulo usa `EmptyState` (pdtp/actividades/page.tsx:74, aplicabilidad, cobertura). Ejemplo: `pdtp-sheet-table.tsx:456: <p className="font-medium …">Sin resultados para este filtro</p>` + `Prueba seleccionando “Todas”` como texto pegado, no botón.

Evidencia adicional (PV2-36): [ejecución] `/prevencion/requisitos-legales` (base mock sin requisitos): cuatro tiles «0 / 0 / 0/0 / 0» y «Sin requisitos registrados · Crea requisitos por artículo o cláusula, no sólo por nombre de norma.» sin botón (`qa/reports/uiux-2026-12-03/PV2-reqlegales-desktop.png`); el único camino es «Nuevo requisito» en la cabecera, que la captura aún no mostraba. [código] CAPA sin datos: «Aún no hay acciones CAPA» sin botón aunque el usuario con `prevention:capa:manage` tiene «Nueva acción» en la cabecera.

Evidencia adicional (PV1-26): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aprobaciones.jpg: la primera sección es una caja con «Sin pendientes» y sin título; las otras tres usan `EmptyState` compacto centrado con su cabecera; ninguna ofrece CTA («Ir a Actividades»).

**Impacto concreto:** en las 6 pantallas sin lista el texto es un párrafo con borde discontinuo sin botón (el CTA «Crear el primero» está en otra parte de la página).

También (PV1-06): mensajes inconsistentes (con y sin borde, con y sin botón); «Prueba seleccionando Todas» obliga a buscar el chip de arriba en vez de ofrecer «Ver todas».

También (PV2-36): el registro legal es justo el módulo que parte vacío (LEG-03 de la auditoría funcional): la primera persona que entra lee el texto de ayuda, no encuentra qué pulsar y las cuatro cifras en cero no le dicen qué falta.

También (PV1-26): con la bandeja al día la pantalla es un muro de cuatro «Sin…»; el patrón de la primera difiere del resto.

**Corrección:** `EmptyState compact` con `action` en las pantallas-lista; mantener la microcopia de ficha como texto `text-subtle`.

Variante (PV1-06): reemplazar por `EmptyState` (con `action` = «Ver todas las actividades» que limpia `estado`, «Agregar actividad», «Crear programa para {año}» según permiso). El panel del PDTP y el de programas deberían compartir el componente de PV1-02.

Variante (PV2-36): `EmptyState action={canAssess ? <CreateRequirementDialog …/> : undefined}` en la primera pestaña (y «Importar» si existe); en CAPA, `action={canManage ? <ManualCapaDialog …/> : undefined}`; cuando `requirementsInForce === 0` ocultar la tira de tiles o mostrar «Sin requisitos: crea el primero».

Variante (PV1-26): una sola cabecera «Para aprobar (N)» con secciones colapsadas cuando están en 0 y un único estado vacío con enlace a Actividades.

**Novedad:** Nuevo

**Origen:** SCN-21, PV1-06, PV2-36, PV1-26

---

#### UIUX-28 — Botones primarios, pestañas y chips de selección armados a mano en vez de `Button`, `Tabs`/`StageTabs` y `SegmentedControl`

**Severidad:** Medium

**Regla incumplida:** DESIGN.md §Button; app/AGENTS.md regla 8 («Botones primarios: usa `<Button variant="primary">`»); components/AGENTS.md

· AGENTS.md «Reuse Before Creating»; `components/AGENTS.md` (arreglar en la capa compartida); DESIGN.md «Período: tres patrones» (enlace que sólo cambia la consulta usa `replace` + `scroll={false}`)

· components/AGENTS.md («inconsistencias → inspeccionar el primitivo»; no reimplementar); A5; WCAG 2.2 4.1.2 y 2.5.8; DESIGN.md § Accesibilidad (44 px en móvil)

· Método 6 (primitivos compartidos), DESIGN.md A2 («nunca un eyebrow encima»), components/AGENTS.md (arreglar en la capa compartida)

**Rutas afectadas:** `/bodega`, `/admin/plantillas`, `/admin/backups`, `/admin/folios`, `/prevencion/privacidad/auditoria`, `/ti/tickets`, `/ti/garantias`

Además (OPE-15): `/ti/tickets`, `/bodega`, `/bodega/documentos`

Además (PV2-12): /prevencion/cphs, /prevencion/higiene, /prevencion/emergencias

Además (PV1-05): /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/programas, /prevencion/pdtp/[programId]

**Archivo y líneas:**
`app/(app)/bodega/bodega-sections.tsx:83`, `:96` (`<Link>` con `bg-[var(--color-primary)] … text-[13px] … text-white`); `app/(app)/admin/plantillas/template-list.tsx:200`; `app/(app)/admin/backups/backup-settings-form.tsx:156`; `app/(app)/admin/folios/sequence-list.tsx:213`; `app/(app)/prevencion/privacidad/auditoria/page.tsx:40`; pills: `app/(app)/ti/tickets/status-pills.tsx:63`, `app/(app)/ti/garantias/warranty-filters.tsx:55`

Además (OPE-15): `app/(app)/ti/tickets/status-pills.tsx:36-72` (pastillas con contador = `StageTabs`, pero con `<Link scroll={false}>` sin `replace`: cada pastilla agrega una entrada al historial); `app/(app)/bodega/bodega-view-tabs.tsx:56-96` (tira de pestañas hecha a mano); `app/(app)/bodega/stock-table.tsx:392-410` («Agrupar stock» = `SegmentedControl` hecho a mano, `min-h-11 … sm:min-h-7`)

Además (PV2-12): app/(app)/prevencion/cphs/committee-list.tsx:106-120 (tres `<button aria-pressed>` dentro de un `div`, sin `role="tablist"`, sin `max-w-full overflow-x-auto`); app/(app)/prevencion/higiene/hygiene-dashboard.tsx:145-151 (`role="tablist"` + `role="tab"` sin `tabpanel`, sin flechas ni `aria-controls`); app/(app)/prevencion/emergencias/emergency-list.tsx:181-188 (igual). Los primitivos existen y los usan CAPA e Incidentes: `components/ui/stage-tabs.tsx`, `components/ui/tabs.tsx`, `components/ui/segmented-control.tsx`.

Además (PV1-05): app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209 (`PdtpActivitySummary`, botones `aria-pressed` propios), :283-319 (`PdtpPlanViewToggle`, mismo patrón), :456-459 (`eyebrow="Vista"`), :365-424/:633-683 (pickers con `<span className="text-eyebrow">` al costado); app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:428-434 (botón «Colapsar meses» propio); app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:186-195 (`eyebrow="Vista"`) y :266-294 (`LabelledSelect`, copia de los pickers)

**Evidencia:** [sólo estático] 
```
status-pills.tsx:63  className={`inline-flex min-h-11 items-center rounded-full px-3 py-1 text-xs font-semibold … ${active ? "bg-[var(--color-primary)] text-white" : "bg-[var(--color-surface-2)] …"}`}
```
`SegmentedControl` ya acepta ítems con `href`/`scroll={false}` (`components/ui/segmented-control.tsx`).

Evidencia adicional (OPE-15): [estático] `components/ui/stage-tabs.tsx` (contadores, `historyMode="replace"`, borde de scroll en móvil), `components/ui/segmented-control.tsx` y `components/ui/section-nav.tsx` ya existen y se usan en Solicitudes, Compras, Licencias y Turnos.

Evidencia adicional (PV2-12): [código] clases `rounded px-3 py-1 text-sm` ≈ 28 px de alto (< 44 px móvil); el comentario de higiene-dashboard.tsx:143 ya documenta que «las cuatro pestañas no caben en 320 px y se salían 30 px del pozo», pero la tira de CPHS —con «Revisión por la dirección (n)»— no recibió el arreglo. [sólo estático] no se pudo reproducir el desborde en móvil: el servidor de pruebas se saturó (ERR_EMPTY_RESPONSE) al intentar `/prevencion/cphs` a 390 px.

Evidencia adicional (PV1-05): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg: «Vista» flota arriba del segmentado mientras «Faena», «Período» y «Hoja» van en línea a la izquierda; la fila de chips de estado, el conmutador «Cifras» y «Ver todos los meses» usan tres estilos de botón distintos. El propio comentario del archivo reconoce la duplicación (pdtp-activities-filters.tsx:12-37: «Existe en vez de reusar los `Pdtp*Picker`…»).

**Impacto concreto:** cinco botones con alto, radio y estados propios (`template-list.tsx:200` además usa el hover inexistente `--color-primary-shade`, SCN-08); los dos filtros de TI duplican el patrón de pestañas por estado de la plataforma.

También (OPE-15): «Atrás» en Mesa de ayuda recorre cada filtro de estado que se probó en vez de salir de la lista; tres estilos de pestañas en el mismo módulo.

También (PV2-12): un `role="tab"` sin tabpanel/flechas rompe el patrón ARIA para lector de pantalla y teclado (las flechas no mueven entre pestañas); el blanco de 28 px y el desborde en teléfono afectan a quien consulta desde terreno.

También (PV1-05): tres sub-sistemas de controles en una pantalla; cada cambio de estilo hay que repetirlo en dos copias; los chips propios miden unos 24 px de alto en móvil (estimado por sus clases `px-2.5 py-1 text-2xs`; no medido).

**Corrección:** `<Button asChild variant="primary" size="sm"><Link …/></Button>` y `SegmentedControl items={[{label,count,href}]}`.

Variante (OPE-15): `StageTabs historyMode="replace"` para las pastillas de estado (con `countTone` para los vencidos), `SectionNav`/`StageTabs` para las vistas de Bodega y `SegmentedControl` para «Agrupar»; borrar los tres componentes locales.

Variante (PV2-12): `StageTabs param="tab"` (o `SegmentedControl`) con contadores sobre la pestaña, igual que `capa-list.tsx`/`incident-list.tsx`.

Variante (PV1-05): `SegmentedControl` tiene modo `onClick` (segmented-control.tsx:9-35): usarlo para estado, «Cifras» y meses; quitar `eyebrow` de los controles de barra (rótulo adentro o `aria-label`); unificar `Pdtp*Picker` y `LabelledSelect` en un único `LabelledSelect` compartido que mute la URL con `useUrlFilters`.

**Novedad:** Nuevo

**Origen:** SCN-18, OPE-15, PV2-12, PV1-05

---

#### UIUX-29 — Los bloques de tiles de métricas están reimplementados a mano en 11 pantallas de Prevención y se desvían de A1/DESIGN

**Severidad:** Medium

**Regla incumplida:** A1 (tile accionable, nunca «0» pelado), A5, DESIGN.md § Tipografía («cifra como número, palabra con valueKind text; cifras en mono tabular; pesos 400–600»), components/AGENTS.md; `KpiCard`/`SummaryBar` son los primitivos

· A5; components/AGENTS.md («fix at the correct layer»); Método 6

**Rutas afectadas:** /prevencion/capa, /prevencion/cphs, …/programa, …/certificacion, /prevencion/emergencias, /prevencion/faenas, /prevencion/higiene, /prevencion/incidentes, /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/requisitos-legales

Además (PV1-16): /prevencion/constancias, /prevencion/pdtp/obligaciones, /prevencion/permisos (ver PV1-11 para Permisos)

**Archivo y líneas:**
capa/capa-list.tsx:141; cphs/committee-list.tsx:96-105; cphs/[committeeId]/programa/program-panel.tsx:145; cphs/[committeeId]/certificacion/certification-panel.tsx:117; emergencias/emergency-list.tsx:143; faenas/worksite-organization-list.tsx:49-60; higiene/hygiene-dashboard.tsx:121; incidentes/incident-list.tsx:109; indicadores/canonical-indicators-dashboard.tsx:99; indicadores-material-ambiental/material-environmental-dashboard.tsx:91-116; requisitos-legales/legal-requirements-workbench.tsx:57 (todas `grid grid-cols-2 overflow-hidden border-y …` + `<button>`/`<div>` a mano)

Además (PV1-16): app/(app)/prevencion/constancias/constancias-workbench.tsx:66-92 (tiles «Pendientes/Vencidas» y Select «Estado» con «Todas las deudas / Pendientes / Vencidas»), :34-37 (filtros en `useState`, no en la URL); app/(app)/prevencion/permisos/work-permit-list.tsx:129-143; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:106-108

**Evidencia:** [código] Desvíos concretos: (a) `committee-list.tsx:96-105` y `material-environmental-dashboard.tsx:91-116` son `<div>` sin enlace ni `onClick`: ninguna de las 8 cifras es accionable (A1), y en material-ambiental «Total eventos» es la suma de los otros tres tiles (A5); (b) `worksite-organization-list.tsx:49-56` pasa palabras («Ninguna», «Sin brechas», «Vigentes») en `font-mono text-xl`: la cifra-palabra que DESIGN.md prohíbe («con estilo de cifra se leía como un número roto»); (c) [ejecución] `legal-requirements-workbench.tsx:57`: las cifras son `<strong className="block text-xl">` (computado: Myriad sans, peso 600, sin `font-mono tabular-nums`), los bordes `border-y`/`border-r` no llevan clase de color y computan `lab(5.2 0.5 0.0)` —el color del texto, casi negro— en vez de `--color-border`; y 3 de los 4 tiles son anclas muertas: `href="#aplicabilidad"` (×2) y `href="#brechas"` apuntan a ids que no existen en el DOM mientras su pestaña de Radix está inactiva (`document.getElementById(...)` → `null`), así que pulsarlos no hace nada (A1: cada tile accionable); (d) tiles con «0» pelado: «Sin límite declarado 0» en Higiene (`PV2-higiene-desktop.png`) y «Fatal o grave 0 · Operación suspendida» en Incidentes (`PV2-incidentes-desktop.png`; el subtítulo describe una condición que el 0 contradice). La regla ESLint `local/no-string-kpi-value` sólo vigila `KpiCard`/`SummaryBar`, no estos tiles.

Evidencia adicional (PV1-16): [sólo estático] mismo bloque de clases `border-r … aria-pressed:bg-[var(--color-primary-tint)]` copiado en tres archivos; en Constancias el Select de estado repite exactamente los dos tiles. `/prevencion/constancias` además muestra `EmptyState title="No hay un programa activo"` sin botón (constancias-workbench.tsx:62-64).

**Impacto concreto:** cada pantalla de Prevención resuelve distinto la misma tira (peso, fuente, borde, accionabilidad); el usuario no puede predecir si un número se puede pulsar.

También (PV1-16): tres implementaciones de la misma tira filtrable que ya existe como `SummaryBar` con `href`/`onClick`; el estado de Constancias no sobrevive a recargar ni a «atrás».

**Corrección:** un único componente (`SummaryBar`/`KpiCard surface="flat"` con `href`/`onClick`, `valueKind="text"` para palabras) y sustituir los 11 bloques; en requisitos legales sustituir las anclas por `?tab=aplicabilidad|brechas` y poner `border-[var(--color-border)]`.

Variante (PV1-16): una variante filtrable de `SummaryBar` (o `StageTabs` con contador) y filtros en la URL (`useUrlFilters`); en el estado vacío de Constancias, CTA al programa en borrador (PV1-02).

**Novedad:** Nuevo

**Origen:** PV2-13, PV1-16

---

#### UIUX-30 — «Hoy» medido en UTC en variables que esquivan la regla ESLint (ventana de movimientos de Bodega, exportación de rotación, fecha objetivo de incidentes)

**Severidad:** Medium

**Regla incumplida:** AGENTS.md §Date formatting («El día de HOY sale de `todayInChile()`»; `new Date().toISOString().slice(0,10)` mide en UTC); regla `no-restricted-syntax` de `eslint.config.mjs:286-305`

· AGENTS.md «Date Formatting» (el día de hoy sale de `todayInChile()`)

**Rutas afectadas:** `/bodega` (kardex/series: ventana de movimientos), `/api/reportes/export` tipo rotación de bodega (Reportes), `/prevencion/incidentes/[id]` (fecha objetivo por defecto)

Además (OPE-20): `/bodega`

**Archivo y líneas:**
`app/(app)/bodega/page.tsx:74-78` (usada en `:177` y `:510`); `lib/reports/export-module/bodega-rotacion.ts:19-24` y `:85-87`; `app/(app)/prevencion/incidentes/[id]/page.tsx:166`

Además (OPE-20): `app/(app)/bodega/page.tsx:74-78,177,510`

**Evidencia:** [sólo estático] El selector del lint (`eslint.config.mjs:289`) sólo calza `new Date().toISOString().slice(0,10)` con `new Date()` inline; guardar la fecha en una variable (`const date = new Date(); date.setUTCDate(...)`) lo esquiva.
```
bodega/page.tsx:74   function daysAgoIso(days: number): string {
bodega/page.tsx:75     const date = new Date()
bodega/page.tsx:76     date.setUTCDate(date.getUTCDate() - days)
bodega/page.tsx:77     return date.toISOString().slice(0, 10)
bodega-rotacion.ts:85  const deadCutoff = new Date(); deadCutoff.setUTCDate(deadCutoff.getUTCDate() - DEAD_STOCK_DAYS)
incidentes/[id]/page.tsx:166  new Date(new Date(incident.updatedAt).getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
```
Escaneo AST `node utc-today.mjs`: 6 apariciones, todas en estos 3 archivos; el resto de las 66 `toISOString().slice(0,10)` del repo opera sobre fechas ya normalizadas con `Date.UTC(...)` (correcto).

Evidencia adicional (OPE-20): [estático]
```
function daysAgoIso(days: number): string {
  const date = new Date(); date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}
```
La regla ESLint sólo marca `new Date().toISOString().slice(…)` encadenado; este equivalente sobre una variable no se marca.

**Impacto concreto:** entre las 20:00 y la medianoche de Chile el servidor (UTC) ya está en el día siguiente: la ventana de movimientos de `/bodega` arranca un día más tarde (se pierde el movimiento más antiguo de la ventana), la exportación de rotación calcula «stock muerto» con un corte desplazado y la fecha objetivo por defecto de una medida de incidente sale +1 día. Es el mismo defecto que AGENTS.md documenta, fuera de la guarda.

También (OPE-20): entre las 20:00 y la medianoche chilena la ventana «Movimientos · 30 d» (cifra y enlace `desde=`) empieza un día después del que muestra.

**Corrección:** usar `trailingDaysRange(days)` / `addDaysToPlainDate(todayInChile(), -days)` de `@/lib/utils` en los 3 sitios; endurecer la regla ESLint para que también marque `setUTCDate` sobre una variable inicializada con `new Date()` (selector sobre `VariableDeclarator[init.callee.name=Date][init.arguments.length=0]` + uso de `toISOString().slice`).

Variante (OPE-20): `addDays(todayInChile(), -MOVEMENT_WINDOW_DAYS)` (ya importado en el archivo).

**Novedad:** Nuevo

**Origen:** SCN-03, OPE-20

---

#### UIUX-31 — Rutas sin `loading.tsx` propio ni heredado: Facturación (9 rutas), Guías de bodega y cuatro rutas de Administración

**Severidad:** Medium

**Regla incumplida:** DESIGN.md §Estados de UI («Carga inicial: `loading.tsx` por ruta»); Checklist «loading feedback»

· DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 1; Checklist: loading feedback

· DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 2 (el título del TopBar lo pone el `PageHeader`)

**Rutas afectadas:** `/facturacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/duplicados`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/sincronizacion` (también sin carga propia: `/combustibles` — resuelve con `Suspense` internos —, `/mantencion/ayuda`, `/mantencion/ir`, `/modulo-inactivo`, estáticas)

Además (ADM-33): /admin/almacenamiento, /admin/escenarios-emergencia, /admin/contenedores/[id], /admin/inventario-faena/[id] (sin `loading.tsx`); /modulo-inactivo y /[...not-found] (barra de búsqueda inerte)

Además (OPE-17): `/bodega/guias`, `/bodega/guias/[id]`, `/bodega/guias/[id]/editar`

**Archivo y líneas:**
no existe `app/(app)/facturacion/**/loading.tsx` (`find "app/(app)/facturacion" -name loading.tsx` → vacío); tampoco hereda de `app/(app)/loading.tsx` (no existe). Cadena de herencia real calculada con `node loading.mjs`.

Además (ADM-33): `find app/(app)/admin -name page.tsx` sin `loading.tsx` hermano: almacenamiento, escenarios-emergencia, contenedores/[id], inventario-faena/[id]; app/(app)/modulo-inactivo/page.tsx:22 (`Destino solicitado: {desde}` sin `safeInternalPath`) y 23-25 (un solo botón «Volver al inicio»); components/layout/top-bar.tsx:68-110 (ni `/modulo-inactivo` ni sus equivalentes están en los patrones sin búsqueda; `/forbidden` sí)

Además (OPE-17): `app/(app)/bodega/loading.tsx:5-19` (PageHeader «Bodega» + `SkeletonPage`); ausencia de `app/(app)/bodega/guias/loading.tsx`

**Evidencia:** [sólo estático] 238 páginas con UI: 205 con `loading.tsx` propio, 20 heredan del ancestro (p. ej. `/bodega/guias` → `app/(app)/bodega/loading.tsx`, `/prevencion/faenas` → `app/(app)/prevencion/loading.tsx`), 13 sin ninguno (9 de Facturación/Combustibles + 4 más). `<Suspense>` sin `fallback`: 0; `fallback={null}`: 5 (layouts y paneles auxiliares).

Evidencia adicional (ADM-33): [ejecución] /admin/almacenamiento lee tres servicios (Cloudreve, cola de documentos, ajustes) antes de pintar; sin `loading.tsx` la navegación queda en la pantalla anterior. [ejecución] /modulo-inactivo y la 404 (`/ruta-inexistente-uiux`, h1 «Recurso no encontrado») muestran el input «Filtrar en esta página...» (`topbarSearch: 1` en ambas) sin nada que filtrar; /modulo-inactivo imprime «Destino solicitado: /prevencion/miper» y sólo ofrece «Volver al inicio». Capturas: `qa/reports/uiux-2026-12-03/ADM-modulo-inactivo-desktop.png`.

Evidencia adicional (OPE-17): [ejecución] `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` (admin, 390 px, `/bodega/guias`): mientras la ruta carga la pantalla dice «Bodega» con un esqueleto de filas de stock, y el crawl propio leyó `h1 = «Bodega»` en `/bodega/guias` y en `/bodega/guias/[id]`. [estático] `find app/(app)/bodega -type d` sin `loading.tsx`: `bodega/guias`, `bodega/guias/[id]`, `bodega/guias/[id]/editar` (las otras subcarpetas de `ti/` y `flota/` sí lo tienen).

**Impacto concreto:** cada navegación dentro de Facturación (consultas pesadas de DTE/facturas) deja la pantalla anterior congelada hasta que responde el servidor; sólo se ve la barra fina de `NavigationProgress`.

También (ADM-33): sensación de pantalla colgada al entrar; en el aviso de módulo apagado el usuario ve un buscador que no hace nada y no puede volver a donde estaba (como sí ofrece `/forbidden`).

También (OPE-17): mientras carga una guía (la conexión de faena es lenta) el TopBar dice «Bodega» y el esqueleto es de la lista de stock; al llegar la página el título cambia.

**Corrección:** `app/(app)/facturacion/loading.tsx` con el esqueleto de lista (heredado por las 9 rutas) y uno específico para `facturas/[id]`.

Variante (ADM-33): `loading.tsx` con `Skeleton` en las cuatro rutas; en `modulo-inactivo` usar `safeInternalPath`/`sectionLabelFromPath` como `forbidden/page.tsx` y agregar `/^\/modulo-inactivo$/` (y la 404) a `OWN_SEARCH_PATTERNS`.

Variante (OPE-17): `loading.tsx` con `PageHeader title="Guías de despacho"` (y uno propio para el detalle).

**Novedad:** Nuevo

**Origen:** SCN-32, ADM-33, OPE-17

---

#### UIUX-32 — TB6: tarjetas móviles con 4–8 datos y botones «Ver»/«Ver ficha» en vez de identidad + señal + dos datos (Adquisiciones, Flota, Mantención)

**Severidad:** Medium

**Regla incumplida:** TB6 (identidad + señal/acción + como mucho dos datos; blanco ≥ 44 px), TB4 (el detalle se abre desde la identidad)

· TB6 («identidad + señal/acción TB3 + como mucho dos datos más; blanco ≥ 44 px») · WCAG 2.5.8

· TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón “Ver”») · TB6 («identidad + señal o acción + como mucho dos datos más»)

**Rutas afectadas:** `/flota`, `/control-operacional`, `/ti/apps/[appId]` (6 datos por teléfono)

Además (ADQ-06): `/solicitudes`, `/compras` (OC y cola de pendientes), `/entregas`

Además (MAN-06): `/mantencion/registros` (390 px), `/mantencion/notas-pedido`, `/mantencion/registros/historicos` (también escritorio: «Ver el trabajo» en cada fila); `/mantencion/equipos`, `/mantencion/repuestos` y OT repiten el exceso de datos (sin botón «Ver»)

**Archivo y líneas:**
`app/(app)/flota/fleet-table.tsx:135-157` (Faena, Propietario, Responsable, Próximo vencimiento, Costo por km u hora, OT abiertas, Lectura + botón «Ver ficha»; la identidad `VehicleIdentity` va sin `href`); `app/(app)/control-operacional/operational-assets-table.tsx:213-279` (Faena, Contrato, Próximo vencimiento, OT abiertas, Casos abiertos, Litros, Rendimiento + dos botones «Combustible» y «Ver ficha»; el comentario del código dice «la identidad, el estado y siete datos»); `app/(app)/ti/apps/[appId]/devices-table.tsx:131-148`

Además (ADQ-06): `app/(app)/solicitudes/request-list.tsx:229-252` (Faena, Solicita, Ítems, Fecha + stepper), `app/(app)/compras/oc-list-rows.tsx:236-262` (Total, Ítems, Faena, Fecha + línea de factura + acciones) y `:226-231` (sólo el código es enlace), `app/(app)/compras/pending-purchase-list.tsx:272-284` (Faena, Ítems por comprar, Proveedor sugerido, Fecha + «Ver N ítems» + «Generar OC»), `app/(app)/entregas/deliveries-table.tsx:164-190` (Productos, Bodega origen, Fecha, Solicitud + 2 botones en el encabezado).

Además (MAN-06): `components/mantencion/jefatura/registros/records-table.tsx:191-224`; `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:136-157`; `components/mantencion/historial/history-table.tsx:139-170`; `components/mantencion/jefatura/equipos/equipment-table.tsx:197-235`

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png`: la primera tarjeta (GR-04) ya muestra cuatro datos (Faena, Próximo vencimiento, OT abiertas, Lectura) más el botón de ancho completo; con propietario, responsable y costo llega a siete.

Evidencia adicional (ADQ-06): [ejecución] A 390 px `/compras`: el enlace `OC-2026-0062` de cada tarjeta mide 96×17 px y los de la cola de pendientes 37 px de alto (sonda Playwright); la tarjeta de OC no es clicable entera (a diferencia de `/solicitudes`, donde sí lo es, `request-list.tsx:198-210`). Capturas: `ADQ-02-compras-mobile.png`, `ADQ-02-solicitudes-mobile.png`.

Evidencia adicional (MAN-06): [ejecución] admin, 390 px, recuento de `<dt>` por tarjeta y alto mediano: Registros 6 campos + fecha y faena + botón «Ver el registro», 333 px por tarjeta (`MAN-registros-mobile.png`); Historial 5 campos + «Vista previa» y «Ver el trabajo», 325 px; OT «En taller» 5 campos (máx. 6), 278 px; Catálogo de repuestos 4 campos, 201 px. Notas: 4 campos + «Ver la nota» (sólo por código: la base mock no tiene notas). Historial en escritorio: la columna «Ficha» dice «Ver el trabajo» en 25 de 25 filas (`MAN-historial-desktop.png`).
```
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver el registro</Link></Button>   // records-table.tsx:205-209
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver la nota</Link></Button>        // parts-notes-table.tsx:142-146
<HistoryPreviewButton ...>Vista previa</HistoryPreviewButton> ... <Link ...>Ver el […]

**Impacto concreto:** en el teléfono cada vehículo ocupa más de una pantalla; con 25 tarjetas por página el supervisor no compara equipos, y la señal que importa (estado distinto de operativo, documento vencido) se pierde entre datos que casi nunca varían (OPE-05).

También (ADQ-06): en terreno (guantes, sol) la acción de la tarjeta de OC exige acertar a un enlace de 17 px; y cada tarjeta ocupa ~330 px de alto, así que en una pantalla caben 1,5 tarjetas.

También (MAN-06): en el teléfono la tarjeta de un registro ocupa ~2 pantallas y su acción primaria es el botón genérico «Ver el registro»; el número de datos hace que la señal (Alerta/Resultado) quede al final. En Historial hay dos controles por tarjeta que abren casi el mismo contenido.

**Corrección:** tarjeta = `VehicleIdentity` con `href` (la identidad es el enlace) + `StateBadge` sólo si no es operativo + la señal TB3 («Documento vencido: renovar») + dos datos (faena y próximo vencimiento); el resto queda en la ficha.

Variante (ADQ-06): dejar en cada tarjeta identidad, estado/acción y dos datos (Total y Faena en OC; Faena y Fecha en solicitudes; Proveedor y Fecha en pendientes), mover el resto al detalle; hacer la tarjeta de OC y de pendientes clicable entera como en `/solicitudes` y dar `min-h-11` al enlace de identidad.

Variante (MAN-06): en `ResponsiveDataListCard` (primitivo) ofrecer `href` para que el título sea el enlace de la tarjeta (44 px) y retirar `actions` «Ver …» de estas tres listas; recortar los campos a identidad + señal + 2 datos y dejar el resto al detalle.

**Novedad:** Ya reportado en parte — MAN-06: Ya reportado en parte (`AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md` SIM-HIS-4: dos botones por tarjeta del Historial — sigue vigente); el resto (TB4/TB6 en Registros, Notas y Equipos): Nuevo. El resto: Nuevo.

**Origen:** OPE-24, ADQ-06, MAN-06

---

#### UIUX-33 — A6: códigos y enums internos visibles como texto de usuario en Administración (acción y entidad del log de auditoría, tipo de notificación, errores de DTE)

**Severidad:** Medium

**Regla incumplida:** A6 (lenguaje de usuario; enums crudos); Checklist: terminology consistency

· A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»)

· A6 (enums crudos → etiqueta en español + Badge); Checklist: terminology consistency

· A6 (enums crudos); TB2

**Rutas afectadas:** /admin/dte, /admin/almacenamiento, /admin/correo-smtp, /admin/flota-catalogos/productos-combustible, /admin/parametros-operativos, /admin/suplencias, /admin/contenedores/[id]

Además (SCN-39): `/admin/dte`

Además (ADM-05): /admin/auditoria

Además (ADM-37): /admin/notificaciones

**Archivo y líneas:**
app/(app)/admin/dte/dte-sync-list.tsx:61,65 (`run.error`/`run.reconciliationError` con prefijo `DTE_TIMEOUT:` / `DTE_RECONCILIATION_PENDING:`; el segundo con `truncate max-w-[32ch]` y sin `title`); lib/services/dte-portal/sync.ts:359; lib/services/dte-portal/failure.ts:36; app/(app)/admin/almacenamiento/credentials-form.tsx:122,135-146 («keyring», `SST_STORAGE_BACKEND`, `docker compose run …`); app/(app)/admin/dte/credentials-form.tsx:85-90 («legacy», «sobres cifrados», «keyring requiere revisión en el host») frente a «llavero» en `components/admin/secret-setting-field.tsx:106` y en SMTP; app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22 (el `item.code` técnico `HISTORICAL_UNSPECIFIED` bajo el nombre); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:273 («Chromium», «pdfcn»); app/(app)/admin/suplencias/suplencias-client.tsx:138 («(R7)»); app/(app)/admin/contenedores/[id]/page.tsx:70 («Versión del registro»)

Además (SCN-39): `app/(app)/admin/dte/dte-sync-list.tsx:61` (`run.error`) y `:65` (`run.reconciliationError`)

Además (ADM-05): app/(app)/admin/auditoria/audit-log.tsx:77,118 (el `MetaBadge` imprime `e.action` tal cual), 30-49 (`ENTITY_LABELS` con 17 entradas; 79,121 caen a `e.entityType` crudo)

Además (ADM-37): app/(app)/admin/notificaciones/notification-admin-list.tsx:86 (`<ResponsiveDataListField label="Tipo">{r.type}</ResponsiveDataListField>`), 112 (`<TableCell className="text-xs">{r.type}</TableCell>`); `entityHref` llega al cliente (app/(app)/admin/notificaciones/page.tsx) y no se usa

**Evidencia:** [ejecución] `rawEnums` del crawl: 7 coincidencias en /admin/dte (`DTE_TIMEOUT: El portal DTE no respondió…`, `DTE_RECONCILIATION_PENDING: 2 vínculos con diferencia de monto…`), 2 en almacenamiento, 1 en correo-smtp, 1 en productos-combustible (`HISTORICAL_UNSPECIFIED`). El mismo concepto se llama «keyring» (DTE, almacenamiento) y «llavero» (SMTP, Talana, callout compartido).

Evidencia adicional (SCN-39): [ejecución] `crawl.ndjson` `rawEnums` en `/admin/dte`: `p.mt-1.max-w-[40ch]: DTE_TIMEOUT`, `…: DTE_RECONCILIATION_PENDING` (dos celdas). Los `<code>` de `DTE_SETTINGS_KEYRING` / `GENERATED_DOCS_ARCHIVE_ENABLED` en `/admin/almacenamiento`, `/admin/correo-smtp` y `/admin/dte` son nombres de variable de entorno en una pantalla de administración y no se reportan.

Evidencia adicional (ADM-05): [ejecución] Columna «Acción» del DOM: `update, create, status_change, cancel` (la BD trae además `delete`, `export`); columna «Entidad»: `request_item, mant_historical_import, mant_device_credential, mant_work_order, fleet_operation_shift, fleet_operation_shift_import, dispatch_guide, contract_vehicle_assignment`. `select entity_type, count(*) from audit_log` devuelve 108 tipos distintos (`risk_legal:risk:miper`, `inspection:run`, `training_occurrence_evidence`…); sólo `user, worksite, cost_center, supplier, product, product_category, fleet_owner` y 9 configuraciones tienen etiqueta. Captura: `qa/reports/uiux-2026-12-03/ADM-auditoria-enums-desktop.png`.

Evidencia adicional (ADM-37): [ejecución] `select type, count(*) from notifications group by 1`: `system_alert 2883`, `request_submitted 298`, `oc_sent 246`, `request_approved 174`, `receipt_done 115`, `feedback_sla_overdue 87`…; la tabla los imprime tal cual (captura `qa/reports/uiux-2026-12-03/ADM-notificaciones-admin-tipos-crudos-desktop.png`). `system_alert` ocupa ~80 % de las filas.

**Impacto concreto:** el administrador no técnico lee códigos de error y comandos de consola; el mismo concepto cambia de nombre según la pantalla, lo que dificulta buscarlo en la ayuda.

También (SCN-39): el administrador lee el código interno donde espera la causa («La conciliación del período sigue pendiente»).

También (ADM-05): quien audita («¿quién anuló esta entrega?») debe descifrar nombres de tablas; filtrar con la búsqueda de la barra exige escribir el nombre técnico en inglés.

También (ADM-37): el administrador ve códigos de programador y no puede enlazar a la entidad aunque el dato exista.

**Corrección:** mostrar sólo el resumen en el historial DTE (guardar el código aparte y exponerlo en `title`/detalle), usar «llavero de cifrado» en todas partes, mover comandos de servidor a un enlace «Cómo configurarlo», ocultar slugs de sistema y quitar «(R7)».

Variante (SCN-39): mapa `DTE_ERROR_LABELS` con la causa en español y la acción («Reintentar sincronización»), con el código en el `title`.

Variante (ADM-05): `AUDIT_ACTION_LABELS` y `AUDIT_ENTITY_LABELS` en `lib/audit-labels.ts` (compartidos con la bitácora de otros módulos), badge con etiqueta («Cambio de estado», «Credencial de dispositivo»), y fallback legible; test que compare los `entityType` usados en `recordAudit(...)` del código con el mapa.

Variante (ADM-37): etiqueta en español por tipo (mapa compartido con la campana de notificaciones), `Badge` sólo para el tipo no habitual, y enlace a `entityHref` desde el título.

**Novedad:** Nuevo

**Origen:** ADM-26, SCN-39, ADM-05, ADM-37

---

#### UIUX-34 — Modales armados a mano (`fixed inset-0`) sin `role="dialog"`, sin Esc, sin foco atrapado y con controles invisibles pero enfocables (Corregir folio, visor de evidencia)

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.1.2/2.4.3/4.1.2 (diálogo modal); `AGENTS.md` «Reuse Before Creating» (`Dialog`/`ConfirmDialog`); Checklist: keyboard accessibility and visible focus

· Checklist «keyboard accessibility and visible focus»; WCAG 2.2 2.1.2/2.4.3/4.1.2; DESIGN.md §Dialog/Sheet

**Rutas afectadas:** /admin/folios

Además (SCN-23): `/combustibles/cargas/[origen]/[id]` (ampliar foto de evidencia), `/admin/folios` (Corregir folio)

**Archivo y líneas:**
app/(app)/admin/folios/sequence-list.tsx:138-202 (`div.fixed.inset-0.z-50`, `aria-hidden={!sheetOpen}` en 140, botón «×» en 149-155), 158-199 (formulario con `<label>`/`<input>` crudos), 165,177 (`label.text-eyebrow` crudos), 186 (borde `--color-border` en el campo de confirmación), 207-217 (`SubmitButton` local sin estado de envío)

Además (SCN-23): `components/combustibles/load-detail/evidence-thumbnail.tsx:47-72`; `app/(app)/admin/folios/sequence-list.tsx:138-175` (también `:143` con `--shadow-modal` inexistente)

**Evidencia:** [ejecución] Al abrir «Corregir» en la primera fila: `document.querySelector('[role=dialog]')` → no existe; el contenedor tiene `aria-hidden="false"`; 7 elementos enfocables; tras pulsar `Escape` el overlay sigue con `opacity: 1`; el foco no está dentro del modal (`activeElement.closest('.fixed.inset-0.z-50')` → false). [sólo estático] Al cerrar con «Cancelar», `editSeq` no se vacía, así que el contenedor sigue montado con `aria-hidden="true"`, `pointer-events-none opacity-0` y sus 7 controles dentro del orden de tabulación. Captura: `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`.

Evidencia adicional (SCN-23): [ejecución para `/admin/folios`, ver `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`; sólo estático para la evidencia de combustibles]
```
evidence-thumbnail.tsx:47  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setOpen(false)}>
sequence-list.tsx:139-141  <div aria-hidden={!sheetOpen} className={`fixed inset-0 z-50 … ${sheetOpen ? "" : "pointer-events-none opacity-0"} transition-opacity`}>
```
`rg 'role="(dialog|alertdialog)"'` fuera de Radix: 1 sólo (`indicator-denominator-dialog.tsx:227`, una barra, no modal).

**Impacto concreto:** con teclado o lector de pantalla el administrador puede seguir tabulando por la página de fondo mientras «corrige un folio» (acción de alto impacto), no puede cerrar con Esc, y tras cerrar cae en controles ocultos. El campo de confirmación escrita (borde `#e5e5e5`) no cumple 3:1 (WCAG 1.4.11), a diferencia del campo anterior que usa `--color-border-control`.

También (SCN-23): la foto ampliada y el diálogo de folio no atrapan el foco, no cierran con Escape ni devuelven el foco al disparador; en `sequence-list.tsx` el contenedor cerrado queda `aria-hidden` con inputs enfocables dentro (`aria-hidden` sobre elementos enfocables). El visor usa `bg-black/80` literal.

**Corrección:** reemplazar por `Dialog`/`DialogContent` de `components/ui/dialog` (trae `role="dialog"`, trampa de foco, Esc, retorno de foco) con `Field`+`Input` y el `SubmitButton` compartido (con `pending`); desmontar el contenido al cerrar. La confirmación escrita puede usar el patrón de `ConfirmDialog` + campo.

Variante (SCN-23): `Dialog`/`DialogContent` de `components/ui/dialog.tsx` en ambos (visor: `Dialog` con `DialogContent className="max-w-[90vw]"`); `/admin/folios` ya usa `Sheet` en otras pantallas del módulo.

**Novedad:** Nuevo

**Origen:** ADM-07, SCN-23

---

#### UIUX-35 — A6: ocho `<input type="datetime-local">` nativos en Prevención en vez de `DateTimePicker`

**Severidad:** Medium

**Regla incumplida:** A6 (fechas: `DatePicker` del sistema, no nativo; el formato nativo depende del locale del navegador); AGENTS.md §Date formatting; Reuse Before Creating (`components/ui/date-time-picker.tsx` ya existe y lo usan 9 pantallas)

· A6 (fechas con el selector del sistema, no el nativo), AGENTS.md «Date Formatting»

**Rutas afectadas:** `/prevencion/alcotest`, `/prevencion/cphs/[committeeId]` (reunión programada y «Realizada el»), `/prevencion/cphs` (diálogo de reunión realizada), `/prevencion/permisos` (diálogo de alta), `/prevencion/permisos/[permitId]` (ampliar y toma de lectura)

Además (PV1-12): /prevencion/permisos (diálogo «Nuevo permiso»), /prevencion/permisos/[permitId] (Extender, Registrar medición)

**Archivo y líneas:**
`app/(app)/prevencion/alcotest/alcotest-workbench.tsx:397`; `app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:436`, `:529`; `app/(app)/prevencion/cphs/cphs-dialogs.tsx:118`; `app/(app)/prevencion/permisos/permit-dialogs.tsx:252`, `:255`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568`, `:861`

Además (PV1-12): app/(app)/prevencion/permisos/permit-dialogs.tsx:252-255; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:861

**Evidencia:** [ejecución] `/prevencion/permisos` como `admin` 1440×900 → «Nuevo» → «Permiso de trabajo»: el diálogo trae dos `input[type=datetime-local]` (`plannedStartAt` = `2026-12-03T23:50`, `plannedEndAt` = `2026-12-04T03:50`) que el navegador pinta como «03-12-2026, 11:50 p. m.» con el ícono de calendario nativo, distinto del `DatePicker` de las demás pantallas: `qa/reports/uiux-2026-12-03/SCN-01-permiso-datetime-local-desktop.png`. Los otros 6 sitios, sólo estático.
```
permit-dialogs.tsx:252  <Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />
permit-dialogs.tsx:255  <Input name="plannedEndAt" type="datetime-local" required defaultValue={defaultEnd} />
alcotest-workbench.tsx:397  <Field label="Fecha y hora" required><Input type="datetime-local" value={performedAt} .../></Field>
```
Total: 8 (`rg -n 'type="datetime-local"' app components`). Los 9 usos de `DateTimePicker` están en `combustibles/cuadratura/estanques`, `combustibles/cargas/registrar/otro-dia`, `ti/asignaciones/*` (3), `prevencion/emergencias/[planId]`, `prevencion/cgrd`, RE-20 `fields.tsx`, y 3 diálogos de OT de mantención.

Evidencia adicional (PV1-12): [sólo estático] `<Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />`; existe `components/ui/date-time-picker.tsx`.

**Impacto concreto:** el supervisor/prevencionista ve el calendario y el formato de hora del navegador (12 h con «a. m./p. m.» o 24 h según equipo; en Safari/Firefox escritorio ni siquiera hay selector). Son registros con valor legal (permisos de trabajo, reuniones de CPHS, alcotest) cuya fecha/hora se teclea en un control distinto al del resto de la plataforma.

También (PV1-12): el formato depende del locale del navegador del teléfono del supervisor; la ventana de un permiso (hora de inicio/término) es dato legal.

**Corrección:** reemplazar cada `<Input type="datetime-local">` por `<DateTimePicker name=… defaultValue=… dateLabel timeLabel>` (mismo valor `YYYY-MM-DDTHH:mm`, no cambia las acciones); un ESLint `no-restricted-syntax` sobre `JSXAttribute[name=type][value=datetime-local|date]` fuera de `components/ui/date-*` impide reincidir.

Variante (PV1-12): `DateTimePicker` del sistema en los cuatro campos.

**Novedad:** Nuevo

**Origen:** SCN-01, PV1-12

---

#### UIUX-36 — Íconos y texto de estado con `--color-warning` base (2,5:1) en vez de `-ink` (regla 8 de app/AGENTS.md)

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 8 («Color de texto: siempre tokens `-ink`»); WCAG 2.2 1.4.3 / 1.4.11

· app/AGENTS.md regla 8 (íconos que comunican estado usan `-ink`); WCAG 2.2 1.1.1/1.4.1 (información sólo por hover)

**Rutas afectadas:** `/admin/productos` (lista y familias EPP), `/admin/productos/familias`, `/admin/usuarios` (invitaciones), `/prevencion/epp-preventivo`, `/prevencion/[id]` (checklist de evaluación)

Además (ADM-32): /admin/productos

**Archivo y líneas:**
`app/(app)/admin/productos/familias/epp-family-list.tsx:207` (texto) y `:245`; `app/(app)/admin/productos/product-list.tsx:233`, `:236`, `:315`, `:318`; `app/(app)/admin/usuarios/user-invite-form-pending.tsx:48`; `app/(app)/prevencion/epp-preventivo/coverage-data-health.tsx:27`; `app/(app)/prevencion/[id]/checklist-section.tsx:39` (texto «Pendiente de respuesta»)

Además (ADM-32): app/(app)/admin/productos/product-list.tsx:233,236,315,318 (`<Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />`)

**Evidencia:** [sólo estático; contraste calculado] `--color-warning` ≈ #d49824: 2,53:1 sobre blanco y 2,31:1 sobre `--color-warning-tint`.
```
epp-family-list.tsx:207  <li key={warning} className="flex items-start gap-1.5 text-xs text-(--color-warning)">
checklist-section.tsx:39  answered ? "text-text-subtle" : "text-(--color-warning)"
product-list.tsx:233     <Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />
```

Evidencia adicional (ADM-32): [sólo estático] Phosphor traduce `alt` en un `<title>` dentro del SVG (`node_modules/@phosphor-icons/react/dist/lib/IconBase.es.js`): sólo se ve al pasar el puntero, el icono no es enfocable y no tiene `role="img"`; `--color-warning` mide ~2,3:1 sobre blanco.

**Impacto concreto:** las advertencias de un producto/familia EPP y el «Pendiente de respuesta» de cada ítem del checklist son texto de 12 px que no alcanza contraste; los íconos de advertencia comunican estado y quedan bajo 3:1.

También (ADM-32): en teléfono o con teclado nadie sabe por qué el producto trae una advertencia («sin precio», «sin familia»…), y el icono casi no se distingue.

**Corrección:** `text-(--color-warning-ink)` en los dos textos y en los íconos (`text-warning-ink`); añadir al test `ui-primitives-no-literal-colors` una búsqueda de `text-(warning|signal|accent)` sin `-ink` (hoy 9 coincidencias, el barrido de 2026-08-05 debía dejarlo en 0).

Variante (ADM-32): reemplazar por una insignia `Badge variant="warning"` con la primera advertencia en texto («Falta precio») y el resto en `title`; `text-[var(--color-warning-ink)]`.

**Novedad:** Nuevo

**Origen:** SCN-09, ADM-32

---

#### UIUX-37 — Gráficos sin alternativa en datos («Ver datos»): seis del Inicio, dos de PDTP, los de Sellos y ~15 de Combustibles; `ChartFrame` no tiene prop `data`

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Cada gráfico tiene nombre accesible y una alternativa en datos»); WCAG 2.2 1.1.1 y 1.4.1 (el estado del PDTP sólo por color)

· DESIGN.md § Gráficos («Cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`/`ChartDataTable`)

**Rutas afectadas:** `/dashboard` (Resumen y Adquisiciones: `OperationalTrendChart`; Flota: `FuelConsumptionChart`; Finanzas: `BillingFlowChart`; Prevención: `SstTrendChart`, `SstAccidentChart`, `MaterialEnvironmentalChart`), `/prevencion/pdtp`, `/combustibles/cuadratura/sellos`

Además (CMB2-28): `/combustibles/pagos` (bloque «Gráficos de facturación»), `/combustibles/consumo/litros?seccion=tarjetas`, `/combustibles/consumo/litros?seccion=planilla` (incluido su «Gasto por faena y por proveedor»)

**Archivo y líneas:**
app/(app)/dashboard/charts/trend-charts.tsx:149,169; app/(app)/dashboard/charts/sst-charts.tsx:151,246,319; app/(app)/dashboard/charts/fleet-charts.tsx:144; app/(app)/dashboard/sections/finance-section.tsx:358; components/charts/chart-frame.tsx:16-48 (`ChartFrame` no tiene prop `data`); app/(app)/prevencion/pdtp/pdtp-dashboard-charts.tsx:58,61; app/(app)/combustibles/cuadratura/sellos/group-chart.tsx:30 y sellos/page.tsx:122,126

Además (CMB2-28): `app/(app)/combustibles/pagos/invoice-charts.tsx:45`, `:49`, `:55`, `:59`; `app/(app)/combustibles/consumo/litros/cards-analysis.tsx:95`, `:97`, `:105`, `:119`, `:123`, `:138`, `:147`, `:152`, `:157`, `:162`; `app/(app)/combustibles/consumo/litros/planilla-analysis.tsx:46`, `:57`, `:70`, `:75`; implementaciones: `app/(app)/combustibles/consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx`, `worksite-equipment-heatmap.tsx`

**Evidencia:** [ejecución + estático] `grep -rn "ChartDataTable\|Ver datos\|<table" app/(app)/dashboard/charts components/charts/billing-flow-chart.tsx` → sólo comentarios; `shots/admin-desktop/dashboard.jpg`: «Tendencia operativa» (Solicitudes/OC/Recepciones, 6 meses) no trae «Ver datos» y la leyenda sólo muestra cifras cuando se apunta un mes. El nombre accesible existe pero es sólo el título («Tendencia operativa», «Consumo de combustibles»), sin una cifra. El PDTP además codifica el estado por color sin leyenda ni cifra visible:
```
<Cell key={entry.name} fill={entry.percent === null ? "var(--color-border)" : entry.percent >= 80 ? "var(--color-success)" : entry.percent >= 50 ? "var(--color-warning-ink)" : "var(--color-danger)"} />   // pdtp-dashboard-charts.tsx:61
```
(la cifra sale sólo en el tooltip). `sellos/group-chart.tsx:30` pone `aria-label` en un `<div>` sin rol (lo ignoran los lectores). `chart-guard.test.ts` no tiene regla «un gráfico trae `ChartDataTable` o `ChartSection`» (CMB2-28 ya pidió agregarla). Las dos tiras `StatusShareBar`/`CompositionDonutChart` del Inicio sí dicen sus cifras en su leyenda y no entran aquí; `TiCharts` y los tres tableros de Control operacional sí traen «Ver datos».

Evidencia adicional (CMB2-28): [sólo estático] `grep -n "ChartDataTable|ChartSection|Ver datos"` en `consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx` y `worksite-equipment-heatmap.tsx` no devuelve ninguna coincidencia; sólo «Evolución por equipo» (`cards-analysis.tsx:132`) trae `ChartDataTable`. Los gráficos de Panel, Rendimiento mensual, Motor en vacío, Estanques y Casos por semana sí la traen. El nombre accesible existe (títulos/`aria-label` en la raíz) pero un lector de pantalla recibe «Ranking de patentes por cantidad» sin ninguna cifra; sólo bajo 360 px los rankings pasan a `RankedList` (`DenseChart`). Además `consumption-charts.tsx:109`, `:170`, `:249`, `:325` ponen `aria-label` en un `<div>` sin rol (lo ignoran los lectores de pantalla; el nombre real sale del `title` del gráfico).

**Impacto concreto:** la pantalla de entrada de toda la plataforma (y la de gerencia) tiene seis series que un lector de pantalla recibe como «Tendencia operativa» sin ninguna cifra, y que nadie puede copiar o exportar a Excel; en el PDTP, quien no distingue verde de rojo no puede saber qué faena está bajo 50 % sin apuntar con el ratón.

También (CMB2-28): quien no ve el dibujo (lector de pantalla) o necesita copiar una cifra no tiene tabla ni Excel; son justamente los análisis que usa Control de gestión para decidir sobre patentes.

**Corrección:** en `chart-frame.tsx` aceptar `data?: { caption?; headers; rows; excel? }` y pintar `ChartDataTable` dentro del marco (así lo resuelven una vez los tableros que usan `ChartFrame`), pasar `data` en los seis gráficos del Inicio (los datos ya están en `data`/`points`), añadir a las barras del PDTP una leyenda de bandas y la cifra al final de cada barra (como `BarRankingChart`), y agregar la regla a la guarda (sobre el AST: un `*Chart` dentro de `ChartFrame` exige `data=` o un `ChartDataTable` hermano).

Variante (CMB2-28): envolver cada uno con `ChartFrame`/`ChartSection` o añadir `<ChartDataTable … excel={excel} />` bajo el gráfico (como hace `evolutionTable`), y quitar los `aria-label` huérfanos de los `<div>`; en la guarda `chart-guard.test.ts` agregar la regla «un gráfico trae `ChartDataTable` o `ChartSection`».

**Novedad:** Nuevo

**Origen:** GRF-03, CMB2-28

---

#### UIUX-38 — «Meta de ralentí» es una configuración global que puede cambiar un rol de una sola faena

**Severidad:** Medium

**Ajuste de severidad:** El agente de autorización lo marcó High; el agente principal lo baja a Medium: la acción deja `recordAudit` y sólo altera un umbral de coloreo calculado al leer, sin tocar datos de negocio.

**Regla incumplida:** Prioridad: autorización (alcance de faena); app/(app)/AGENTS.md TB3 («lo decide el servidor … con el alcance de faenas»).

**Rutas afectadas:** `/flota/turnos`

**Archivo y líneas:**
- `app/(app)/flota/turnos/actions.ts:150-163` (`setIdleTargetAction`: sólo `flota:manage_shifts` + interruptor del submódulo; el alcance `actorOf` no se usa)
- `lib/services/fleet-shifts.ts:345-364` (`setIdleTarget` escribe `system_settings["fleet.shifts.idle_target"]`, una sola clave para todas las faenas)
- `app/(app)/flota/turnos/idle-target-form.tsx:12,29,41` («la misma para todos los equipos») y `equipment-grid-view.tsx:118,235,240-246` (`{canManage && <IdleTargetSection …/>}`: se pinta a todo titular de `flota:manage_shifts`)
- `modules/flota/manifest.ts:147-148` (`flota:manage_shifts` → `administrador` y `admin_contrato`); `lib/auth/role-scope.ts:2-12` (`admin_contrato` es rol de faena)

**Evidencia:** [sólo estático]
```
// fleet-shifts.ts:345-352
export async function setIdleTarget(actor: ShiftActor, pct: number): Promise<SimpleResult> {
  ...
  await tx.insert(systemSettings).values({ key: IDLE_TARGET_SETTING_KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, ... } })
// idle-target-form.tsx:12-14  «la misma para todos los equipos … re-evalúa «En meta» / «Sobre meta» de todos los turnos»
```

**Impacto concreto:** el administrador de contrato de una faena cambia el umbral con que se colorea y se evalúa el ralentí de TODAS las faenas (el estado se calcula al leer),
y con él los indicadores que las jefaturas comparan. Es el único permiso de un rol acotado a faena que escribe una configuración global.

**Corrección:** separar la meta del permiso operativo: en `setIdleTarget` exigir alcance global (`actor.scope === "all"`) o un permiso propio (p. ej. `flota:configure_shifts`
sólo para administrador/jefatura), y en `equipment-grid-view.tsx` pintar `IdleTargetSection` sólo cuando la sesión lo cumpla (la UI refleja, no decide).

**Novedad:** Nuevo.

**Origen:** AUT-02

---

#### UIUX-39 — La UI de Usuarios oculta a quienes tienen permisos `admin:*` directos; el servidor sólo protege al rol «administrador»

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; «Hiding an item from the sidebar is not authorization» (AGENTS.md).

**Rutas afectadas:** `/admin/usuarios`; acciones `updateUser`, `toggleUserActive`, `deleteUser`.

**Archivo y líneas:**
- `app/(app)/admin/usuarios/page.tsx:132-133` (oculta a quien tenga un permiso del módulo `admin` si el actor no es administrador)
- `app/(app)/admin/usuarios/actions/update.ts:57`, `delete.ts:47`, `toggle-active.ts:57` (sólo `userHasAdministratorRole`)
- `app/(app)/admin/usuarios/actions/update.ts:107-109` (`delete(userPermissions)` + `insert(permissionIds)`: reemplaza el conjunto completo)

**Evidencia:** [sólo estático]
```
// page.tsx:133  UI
if (!canManageAdmins && uPermissions.some((permission) => permission.permissionModule === "admin")) return []
// update.ts:57  servidor: no mira permisos admin:* del objetivo
if (!actorCanManageAdmins && await userHasAdministratorRole(d.id)) { return { ok:false, message:"Solo un administrador puede modificar usuarios administradores" } }
```

**Impacto concreto:** la pantalla promete que un no administrador no gestiona a quien tiene llaves de administración (p. ej. `admin:backups`, `admin:security` concedidas a un usuario sin rol administrador),
pero una petición armada a mano (`updateUser`, `toggleUserActive`, `deleteUser`) sí lo permite: puede desactivarlo, borrarlo o, con `updateUser`, quitarle esas llaves (el servidor reemplaza el conjunto entero).

**Corrección:** en `lib/auth/admin-user-scope.ts` agregar `isProtectedFromActor(db, session, userId)` (rol administrador **o** algún permiso con `isSensitiveGrant`) y usarlo en las tres acciones y en el filtro de `page.tsx` (mismo predicado en ambos lados).

**Novedad:** Nuevo.

**Origen:** AUT-03

---

#### UIUX-40 — Reportes: el menú «Exportar Excel» ofrece 10 informes y 5 devuelven 403 a quien sólo tiene `reports:view`

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB3 (líneas 185-192: «Si la acción no corresponde al usuario, se muestra el estado sin botón. Qué acciones existen para esa fila y ese usuario lo decide el servidor»); `ExportDialog.canExport` (`components/export-dialog.tsx:43,73,84`) existe justamente para esto.

**Rutas afectadas:** `/reportes` (probado con `prev` = prevencionista_faena; aplica también a `prevencionista` y `jefe_mantencion` en «Facturación y cobranza»).

**Archivo y líneas:**
- `app/(app)/reportes/reports-export-menu.tsx:19-59` (lista fija) y `:75-100` (los 10 ítems y los 10 diálogos se montan para todos; no se pasa `canExport`)
- `components/export-dialog.tsx:73,84` (`canExport = true` por defecto; existe la compuerta pero esta pantalla no la usa)
- `app/api/reportes/export/route.ts:23-37,66-72` (`TYPE_PERMISSIONS` por informe; 403 si falta)
- `app/(app)/reportes/page.tsx:52,224` (la guarda de la página es sólo `reports:view`)

**Evidencia:** [ejecución] sesión `prev`, `GET /api/reportes/export?tipo=…`: `items_sin_oc` 200, `gasto_faena` 200, `oc_por_estado` 200, `bodega_valorizacion` 200, `bodega_rotacion` 200,
`oc_cerradas_sin_factura` **403**, `dte_libro_compras` **403**, `dte_conciliacion` **403**, `dte_facturas_sin_oc` **403**, `facturacion_cobranza` **403** (application/json). Menú con 10 ítems:
`qa/reports/uiux-2026-12-03/AUT-reportes-exportar-prev-desktop.png`.

**Impacto concreto:** el prevencionista elige «Libro de compras DTE», completa el diálogo y «Descargar» es un `<a href download>` contra una ruta que responde 403: el navegador marca una descarga fallida (o guarda el JSON de error) sin explicar nada.
El menú además expone al usuario los nombres de informes financieros que no le corresponden.

**Corrección:** derivar la visibilidad del mismo mapa que usa el servidor: exportar `TYPE_PERMISSIONS`/`TYPE_REQUIRES_ALL_PERMISSIONS` a un módulo compartido (p. ej. `lib/reports/export-permissions.ts`), calcular en `reportes/page.tsx` los `tipo` permitidos con `can(...)` y pasarlos a `ReportsExportMenu`; filtrar `REPORT_EXPORTS`. Con la lista vacía, ocultar el botón.

**Novedad:** Nuevo.

**Origen:** AUT-04

---

#### UIUX-41 — El opt-in `warehouse:export` se esquiva por la puerta genérica `/api/reportes/export?tipo=bodega_*`

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; «Decisión 2026-11-16: exportar es opt-in con `warehouse:export`» (comentario de `stock/export` y `kardex/export`); mismo patrón que la corrección de `facturacion_cobranza` en esa misma ruta.

**Rutas afectadas:** `/bodega` (UI), `/reportes` (menú), `GET /api/reportes/export?tipo=bodega_valorizacion|bodega_rotacion`.

**Archivo y líneas:**
- `app/api/reportes/export/route.ts:36-37` (`["reports:view","warehouse:view_stock"]`, basta uno)
- `app/api/bodega/stock/export/route.ts:20-21` y `app/api/bodega/kardex/export/route.ts:26-27` (exigen `view_stock` **y** `warehouse:export`)
- `app/(app)/bodega/page.tsx:101,103` (la UI oculta la exportación sin `warehouse:export`)
- `lib/reports/export-module/bodega-valorizacion.ts:17-52` (existencias por faena + precio de referencia + valor)

**Evidencia:** [sólo estático] En la base de prueba los tres roles que tienen `warehouse:view_stock` (solicitante, prevencionista_faena, jefemant) ya tienen también `warehouse:export` (clon de producción), así que no se pudo demostrar la diferencia con una sesión real; el código sí la permite a cualquier titular de `view_stock` o `reports:view` sin `warehouse:export` (p. ej. un usuario al que se le revoque el opt-in).

**Impacto concreto:** quien no recibió el permiso de exportar bodega descarga igual el inventario valorizado (cantidad × precio) de las faenas de su alcance desde Reportes; revocar `warehouse:export` no tiene efecto sobre esa vía.

**Corrección:** en `TYPE_PERMISSIONS` usar `TYPE_REQUIRES_ALL_PERMISSIONS` para `bodega_valorizacion` y `bodega_rotacion` con `["warehouse:view_stock","warehouse:export"]` (como `facturacion_cobranza`) y aplicar el filtrado de AUT-04 al menú.

**Novedad:** Nuevo.

**Origen:** AUT-05

---

#### UIUX-42 — `persistDraft(session, formData)` es un Server Action exportado que recibe la sesión como argumento

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; node_modules/next/dist/docs/01-app/02-guides/data-security.md:281-291 («treat Server Actions as reachable via direct POST … verify authentication and authorization inside each one»); convención del repo: las piezas comunes no viven en archivos `"use server"` (`lib/services/mantencion/work-orders/action-support.ts:10-12`) y `lib/__tests__/lib-no-use-server.test.ts:19-26` ya declara que un `"use server"` convierte cada export en un endpoint POST aunque «sólo lo importe otra server action».

**Rutas afectadas:** `/solicitudes/nueva`, `/solicitudes/[id]` (borradores de repuestos y servicios).

**Archivo y líneas:**
`app/(app)/solicitudes/actions-module/draft.ts:48-52` (`export async function persistDraft(session: Session, formData: FormData)`); llamadores: `draft.ts:32`, `submit.ts:98`.

**Evidencia:** [sólo estático]
```
// draft.ts:48
export async function persistDraft(
  session: Session,
  formData: FormData,
): Promise<ActionState & { requestId?: string }> {
  const parsed = parseRequestForm(session, formData)   // can(session, …) y canAccessWorksite(session, …) sobre lo que llegue
```

**Impacto concreto:** al estar exportada desde un archivo `"use server"` queda registrada como acción con su propio id; si ese id se conoce, el primer argumento lo controla quien llama: un `session` armado con `permissions`, `worksiteIds` o `isGlobal` a gusto pasa `parseRequestForm` y `persistDraft` del servicio (`requesterId !== session.user.id`). Hoy sólo la protege que ninguna importación cliente la referencia (Next quita el id del bundle), no el código. Las demás acciones derivan la sesión de `auth()` en su propio cuerpo.

**Corrección:** mover `persistDraft` a `lib/requests/…` (sin `"use server"`), dejando en `draft.ts` sólo `saveDraft`; `submit.ts` importa desde `lib/`. Extender `lib-no-use-server.test.ts` a `app/**`: que falle si un archivo `"use server"` exporta una función con un parámetro `session`/`actor`/`access`/`viewer` (hoy `persistDraft` es la única; revisado con grep sobre los 201 archivos).

**Novedad:** Nuevo.

**Origen:** AUT-06

---

#### UIUX-43 — Acciones que escriben sin `recordAudit` (TB3)

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB3 («Toda acción que escribe lleva `recordAudit`»); AGENTS.md prioridad 1 (integridad de datos).

**Rutas afectadas:** `/combustibles/ajustes/puntos` (punto de carga TAE), `/prevencion/campanas`.

**Archivo y líneas:**
- `app/(app)/combustibles/tae/actions.ts:81-113` `createTaeLoadingPointAction` (`tx.insert(fuelTaeLoadingPoints)` en `:102`, sin auditoría; la hermana `setTaeLoadingPointStorageAction` sí audita en `:129`)
- `app/(app)/prevencion/campanas/actions.ts:93-117` → `lib/services/prevention-campaigns.ts:113-131` (`setCampaignPdtpActivities`, sin ninguna traza) y `:160-225` (`closeCampaign`: sólo `recordPdtpTriggerEventSafe`, evento del conector PDTP, no `audit_logs`)

**Evidencia:** [sólo estático]
```
// tae/actions.ts:102  (alta del punto, sin recordAudit en todo el bloque 81-113)
await tx.insert(fuelTaeLoadingPoints).values({ id: nanoid(), worksiteId: input.worksiteId, name, type: input.type, storageLocationId: input.storageLocationId || null })
// tae/actions.ts:129  (la reasignación del mismo registro sí audita)
await recordAudit({ ... entityType: "fuel_tae_loading_point", ... })
```

**Impacto concreto:** un punto de carga define dónde se generan los enlaces públicos TAE y de qué estanque se descuenta el saldo; no queda quién lo creó ni cuándo (sólo `created_at`). Cerrar una campaña o cambiar la actividad PDTP que acredita altera cumplimiento sin rastro en `audit_logs`.

**Corrección:** `recordAudit(..., tx)` dentro de la transacción en `createTaeLoadingPointAction`, y en `setCampaignPdtpActivities`/`closeCampaign` (en el servicio, con `before/after`).

**Novedad:** Nuevo.

**Origen:** AUT-08

---

#### UIUX-44 — «Columnas» de `DataTable` es un `DropdownMenu` con casillas dentro: el teclado no puede marcar ninguna

**Severidad:** Medium

**Ajuste de severidad:** El agente de primitivos lo marcó High; baja a Medium: el control (visibilidad de columnas) no bloquea la tarea principal de ninguna lista.

**Regla incumplida:** WCAG 2.2 2.1.1 Teclado (A) y 4.1.2; Checklist: keyboard accessibility and visible focus

**Rutas afectadas:** `/solicitudes` (verificada en ejecución); mismo código en `/compras`, `/control-operacional` (tabla de activos), `/ti/bajas`, `/ti/tickets`, `/ti/mantenciones`, `/ti/asignaciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/desviaciones`, `/admin/taxonomia-sst` (por `grep enableColumnToggle`, sólo estático)

**Archivo y líneas:**
components/ui/data-table.tsx:340-375 (casillas en 348-358); components/ui/dropdown-menu.tsx:29-55

**Evidencia:** [ejecución] En `/solicitudes` se abrió «Columnas»: `menu.querySelectorAll('[role=menuitem]').length === 0`, 9 `input[type=checkbox]`, `document.activeElement` = `DIV[role=menu]`. Tras 6 × Tab y 4 × ArrowDown el foco sigue en `DIV:menu` (nunca llega a una casilla). Captura `qa/reports/uiux-2026-12-03/PRI-columnas-menu-desktop.png`.
```
<DropdownMenuContent align="start" className="max-h-80 overflow-y-auto p-2">
  <div className="space-y-1.5">{columns.filter(...).map((column) => (
    <Checkbox key={column.key} id={`col-${column.key}`} label={...} checked={...} onChange={() => toggleColumn(column.key)} />
```
Radix `Menu` navega con flechas sólo entre `role=menuitem*` y bloquea Tab dentro del contenido; las casillas nativas quedan fuera de ambos mecanismos.
Además la lista incluye la columna de acciones con su clave interna: `label={column.label || column.key}` (data-table.tsx:354) pinta «_actions» como una casilla más (visible en la captura), porque el consumidor no marcó `toggleable: false`.

**Impacto concreto:** quien usa teclado o lector de pantalla no puede mostrar ni ocultar columnas en 11 listados (p. ej. una jefatura que quiere ver «Faena» en Solicitudes). La preferencia de columnas es además la única forma de ver datos ocultos por defecto (`defaultVisible: false`). Con puntero funciona, por eso no lo detecta la E2E.

**Corrección:** en `data-table.tsx` excluir del selector las columnas sin `label` (la de acciones) y reemplazar el contenido por `DropdownMenuCheckboxItem` (agregarlo a `components/ui/dropdown-menu.tsx`, con `onSelect={(e) => e.preventDefault()}` para que no cierre) o por un `Popover` con las casillas (Tab funciona dentro de un `Popover`). Agregar un test de teclado a `e2e/` que abra «Columnas» y marque una con Space.

**Novedad:** Nuevo

**Origen:** PRI-01

---

#### UIUX-45 — En el teléfono no existe ningún buscador de página: el filtro del TopBar es `hidden sm:flex`

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 1 («el TopBar ya renderiza el input en toda ruta»); DESIGN.md § TopBar (Mobile); Checklist: duplicated text search / responsive

**Rutas afectadas:** toda lista que filtra en cliente con el input del shell, es decir, toda ruta que NO está en `ROUTES_WITH_OWN_SEARCH`/`OWN_SEARCH_PATTERNS` y no es de formulario: verificada `/admin/usuarios` a 390 px (26 usuarios en el clon, 2 páginas de 20); aplica igual a `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, `/flota/monitoreo`, `/bodega/*` sin buscador propio, `/mantencion/equipos/incorporar`, etc.

**Archivo y líneas:**
components/layout/top-bar.tsx:327-360 (`<div className="relative hidden sm:flex items-center">`); components/ui/data-table.tsx:196-201 (`currentSearch` viene sólo del contexto del shell)

**Evidencia:** [ejecución] `/admin/usuarios` a 390×844 (`isMobile`): el único `input[type=search]` ("Filtrar en esta página") tiene `vis:false` (display none); `DataTable` no dibuja búsqueda propia sin la prop `search`. No hay ningún otro campo de texto en la pantalla.

**Impacto concreto:** un usuario en teléfono (supervisor de faena, solicitante) que abre una lista de 100–400 filas no puede encontrar una fila por texto: sólo paginar de a 20. La regla «nunca agregues un buscador propio» deja sin buscador a todo el móvil.

**Corrección:** en `top-bar.tsx` mostrar el campo también bajo `sm` (por ejemplo una segunda fila bajo la cabecera, o un botón de lupa que despliega el campo a ancho completo con `h-11`); o, en `DataTable`, mostrar un `Input` propio sólo bajo `lg` cuando `useSafeShellHeader` tiene contexto y la ruta no oculta el del shell (`hidesShellSearch`). Mantener un solo buscador por viewport (A2/regla 1).

**Novedad:** Nuevo (AUDITORIA_UI_UX_INSPECCIONES.md:442 pide «búsqueda … disponible en móvil» sólo para esa bandeja)

**Verificación del agente principal:** Verificado por el agente principal en `components/layout/top-bar.tsx:327-329`: `<div className="relative hidden sm:flex items-center">` contiene el único input de búsqueda.

**Origen:** PRI-03

---

#### UIUX-46 — `Select` abre siempre con un buscador interno que roba el foco (13 px) aunque la lista tenga 4 opciones

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 3.2.2 (cambio de contexto inesperado)/2.4.3; DESIGN.md § Input/Select («Select (Radix): content con animación…», sin buscador por defecto) vs `searchable` opt-in; iOS: Input.tsx:28-35 (16 px en móvil)

**Rutas afectadas:** toda pantalla con `Select`/`SelectTrigger` (verificada `/solicitudes`: «Filtrar por urgencia» con 4 opciones; el mismo primitivo está en `ExportDialog`, filtros de Compras, Bodega, Flota, etc.)

**Archivo y líneas:**
components/ui/select.tsx:212-228 (buscador dentro de `SelectContent` cuando no hay `searchable`), 183-188 (`handleContentFocus` mueve el foco al buscador), 225 (`text-sm` = 13 px), 264 (`SelectItem` `py-1.5 text-sm`)

**Evidencia:** [ejecución] `/solicitudes`, desktop: tras abrir «Filtrar por urgencia» → `activeElement = INPUT "Buscar en opciones"`, `font-size: 13px`, `nOpts: 4`, alto de opción 31 px; ArrowDown recién entonces pasa el foco a `DIV[role=option]`. A 390×844 (`isMobile`, `hasTouch`) idéntico: `INPUT:Buscar en opciones`, `fs: 13px`, 4 opciones de 31 px. Capturas `qa/reports/uiux-2026-12-03/PRI-select-abierto-desktop.png` y `PRI-select-abierto-mobile.png`.
```
{!searchCtx && (
  <div className="sticky top-0 z-10 flex items-center gap-2 border-b ...">
    <input ref={searchInputRef} ... placeholder="Buscar..." aria-label="Buscar en opciones"
      className="h-5 w-full bg-transparent text-sm ... outline-none" />
```

**Impacto concreto:** un lector de pantalla anuncia un cuadro de texto «Buscar en opciones» en vez de la lista; en el teléfono cada apertura de un `Select` de 3–4 opciones levanta el teclado virtual y, como el campo mide 13 px (< 16 px), iOS hace zoom de la página (el mismo defecto que `Input` evita con `text-[1rem]`). El gesto «abrir y elegir» sufre un paso extra de foco.

**Corrección:** en `select.tsx` mostrar el buscador interno sólo con `searchable` (ya existe la ruta `SelectSearchableContext`) o con más de N opciones (p. ej. > 8), dejar el foco en el ítem seleccionado al abrir (comportamiento nativo de Radix) y, cuando el buscador exista, `text-[1rem] sm:text-sm` y `h-9`.

**Novedad:** Nuevo

**Origen:** PRI-04

---

#### UIUX-47 — `ConfirmDialog` con motivo: textarea crudo con borde de 1,25:1, 13 px, y el diálogo se puede cerrar con la acción en curso

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Input (borde `--color-border-control`, WCAG 1.4.11); AGENTS.md raíz («ALWAYS use `Field`»); components/AGENTS.md (Field/Textarea compartidos); Prioridad: integridad de datos (cerrar mientras `loading`)

**Rutas afectadas:** todo `ConfirmDialog` con `reasonLabel` (anular OT y registros de Mantención, anulaciones de OC/guía, bajas); componente en `components/ui/confirm-dialog.tsx`

**Archivo y líneas:**
components/ui/confirm-dialog.tsx:113-133 (motivo), 104-105 (`Dialog` con `onOpenChange` sin guarda), 136-150 (pie)

**Evidencia:** [sólo estático]
```
<textarea id="confirm-reason" rows={3} ...
  className="w-full rounded-(--radius-md) border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm" />
{!reasonOk && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Mínimo {REASON_MIN_LENGTH} caracteres.</p>}
<Dialog open={open} onOpenChange={onOpenChange}> ... <Button variant="secondary" disabled={loading}>
```
`--color-border` mide 1,25:1 sobre blanco (calculado desde los tokens; el control exige ≥ 3:1: `--color-border-control` 3,37:1). `text-sm` (13 px) en móvil dispara el zoom de iOS; el aviso de mínimo no está enlazado por `aria-describedby` ni el campo trae `aria-invalid`. «Cancelar» se deshabilita con `loading` pero Esc, el overlay y la X siguen llamando a `onOpenChange(false)`.

**Impacto concreto:** el campo donde se escribe el motivo de un acto irreversible es el menos visible de la pantalla (sin borde legible) y en el teléfono salta de zoom; cerrar con Esc mientras la mutación corre deja a la persona sin saber si la anulación se aplicó (el toast llega con el diálogo ya cerrado).

**Corrección:** en `confirm-dialog.tsx` sustituir el `<label>/<textarea>` por `Field` + `Textarea` (`helper` «Mínimo {n} caracteres.» visible, `error` cuando corresponda; hereda borde de control, 16 px móvil y `aria-describedby`), y pasar `onOpenChange={(next) => { if (!loading) onOpenChange(next) }}` con `onEscapeKeyDown`/`onInteractOutside` en `preventDefault` mientras `loading`.

**Novedad:** Ya reportado (AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md SIM-TRV-6, sólo el uso de `<label>/<textarea>` crudo y el aviso «Mínimo»; sigue vigente). Nuevo: borde 1,25:1, 13 px en móvil y cierre durante `loading`.

**Origen:** PRI-05

---

#### UIUX-48 — El buscador por URL (`FilterSearchInput`, 25 pantallas) y la búsqueda de `DataTable` pisan los 16 px móviles de `Input` con `text-xs`

**Severidad:** Medium

**Regla incumplida:** components/ui/input.tsx:28-35 (comentario: «iOS Safari hace zoom automático al enfocar un input con font-size menor a 16px (rompe el layout en mobile)»); DESIGN.md § Input/Select/Textarea; components/AGENTS.md (arreglar en la capa correcta)

**Rutas afectadas:** `/solicitudes` (verificada a 390 px), y todas las que usan `FilterSearchInput`: `/aprobaciones`, `/compras`, `/recepcion`, `/pendientes`, `/entregas`, `/bodega`, `/bodega/guias`, `/bodega/documentos`, `/soporte`, `/ti/tickets`, `/ti/activos`, `/combustibles/cargas`, `/combustibles/pagos`, `/mantencion/ot|registros|equipos|notas-pedido` (lista por `grep -rl FilterSearchInput`, 25 archivos); `DataTable` con búsqueda explícita (`data-table.tsx:312`)

**Archivo y líneas:**
components/ui/filter-search-input.tsx:35 (`className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs"`); components/ui/data-table.tsx:312 (`className="h-11 text-xs sm:h-8 sm:max-w-xs"`); app/(app)/combustibles/cargas/cargas-filters.tsx:117

**Evidencia:** [ejecución] `/solicitudes` a 390×844: `SMALLFONTINPUTS [{"t":"search","fs":12,"n":"Buscar"}]` (el único campo de texto visible mide 12 px; `Input` base trae `text-[1rem] sm:text-xs`, y `twMerge` deja ganar el `text-xs` local).
```
className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs",   // filter-search-input.tsx:35
```

**Impacto concreto:** al tocar el buscador en un iPhone el navegador amplía la página y descuadra el layout (el defecto que el propio `Input` documenta); es el campo de búsqueda de las listas más usadas en terreno (Solicitudes, Bodega, Entregas, Recepción).

**Corrección:** en `filter-search-input.tsx` y `data-table.tsx` usar `text-[1rem] sm:text-xs` (o quitar la clase y dejar el tamaño base de `Input`); en `input.tsx` mover el tamaño de fuente fuera del alcance de `className` (p. ej. variante `size`) para que un override local no pueda volver a romperlo; revisar los otros `<Input className="… text-xs|text-sm">` de la lista (`grep`: cargas-filters, rule-form, legal-requirements-workbench…).

**Novedad:** Nuevo

**Origen:** PRI-08

---

#### UIUX-49 — Blancos táctiles por debajo de 44 px en el cajón de navegación, las opciones de `Select`, el calendario y la casilla

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile»), § Button (`h-11` móvil); WCAG 2.2 2.5.8 (24 px, cumple) y 2.5.5 (44 px, criterio del proyecto)

**Rutas afectadas:** cajón móvil en todas las del shell `(app)` (verificado `/admin/usuarios` 390 px); `Select` en `/solicitudes`, `/compras`, filtros de Bodega/Flota, `ExportDialog`; `DatePicker` en formularios (`/entregas`, `/combustibles/*`, `/prevencion/*`); `Checkbox` en `/aprobaciones` y selección en lote de `/admin/trabajadores`

**Archivo y líneas:**
components/layout/nav-rows.tsx:30 (`min-h-10`) y 173 (`min-h-9`); components/layout/mobile-nav.tsx:149 (`min-h-10`); components/ui/select.tsx:264 (`SelectItem py-1.5 text-sm`); components/ui/date-picker.tsx:165 y 171 (`h-7 w-7`) y 183 (`h-10 w-10`); components/ui/checkbox.tsx:26-35 y 42 (`min-h-6`, casilla `h-4 w-4`)

**Evidencia:** [ejecución] cajón a 390 px: filas «Inicio», «Catálogos», «Usuarios»… = 239×40 y 235×40 px (sin fila ≥ 44); `SelectItem` = 31 px de alto (4 opciones medidas a 390 px y a 1440 px; el primitivo no tiene variante móvil). [sólo estático] el calendario (flechas de mes 28×28, días 40×40) y la casilla (16×16 con etiqueta de 24 px; con `labelHidden`, 16×24).
```
const rowBase = "group relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium ..."   // nav-rows.tsx:30
"flex min-h-9 items-center rounded-xl px-2.5 text-sm ..."                                                 // nav-rows.tsx:173 (subítems)
```
Contra-ejemplo medido: `GroupDisclosure` ya usa `min-h-11 lg:min-h-9` (nav-rows.tsx:239) y `Button`/`Input`/`Tabs`/`Pagination` cumplen 44 px bajo `sm`; en `/solicitudes` a 390 px sólo fallan 3 controles (summary de ayuda 32 px y «Cerrar ayuda» 44×32).

**Impacto concreto:** con guantes o al sol (usuarios de faena) el menú principal —que se usa en cada pantalla— tiene filas de 36–40 px, las opciones de un `Select` miden 31 px y las flechas del calendario 28 px; los toques erran al elemento vecino.

**Corrección:** `nav-rows.tsx`/`mobile-nav.tsx`: `min-h-11 lg:min-h-10` en `rowBase`, `AreaAccordion` y subítems (`min-h-11 lg:min-h-9`); `select.tsx`: `SelectItem` con `py-2.5 sm:py-1.5` y `DropdownMenuItem` igual (`py-2.5 sm:py-2`); `date-picker.tsx`: flechas `h-11 w-11 sm:h-7 sm:w-7` y días `h-11 w-11 sm:h-10 sm:w-10` (cuidando el ancho de 7 columnas en 390 px); `checkbox.tsx`: `min-h-11 sm:min-h-6` en la etiqueta.

**Novedad:** Nuevo

**Origen:** PRI-10

---

#### UIUX-50 — Los tamaños «de escritorio» se activan por ancho (`sm`, 640 px), no por tipo de puntero: tablets y teléfonos en horizontal reciben controles de 28–34 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Button («móvil-first `h-11` → `sm:`»); WCAG 2.2 2.5.8; Checklist: responsive overflow and clipping

**Rutas afectadas:** todas las pantallas del shell en un viewport ≥ 640 px con pantalla táctil (tableta de faena, teléfono en horizontal 844×390)

**Archivo y líneas:**
components/ui/button.tsx:55-61 (`sm:h-[30px]`, `sm:h-[34px]`, `sm:h-[38px]`, `sm:w-[34px]`…); components/ui/input.tsx:25 (`sm:h-[34px]`); components/ui/select.tsx:109 (`sm:h-9`); components/ui/pagination.tsx:102 y server-pagination.tsx:85 (`sm:h-7 sm:min-w-7`); components/layout/notification-bell.tsx:26-29 (campana `h-8 w-8` desde `sm`)

**Evidencia:** [ejecución] `/solicitudes` en 844×390 con `hasTouch` e `isMobile` (`matchMedia('(pointer: coarse)').matches === true`): paginación «Ir a página 1/2/3» = 28×28 px, `Select` «Filtrar por urgencia/faena» = 160×32 px, campana = 32×32 px, «Cerrar ayuda» 44×32. En 1440 px se midió además 30×30 («Eliminar solicitud») y 24 px de alto en el orden de cabecera. `grep -rn "pointer: coarse\|any-pointer" app components` → vacío. Captura `qa/reports/uiux-2026-12-03/PRI-landscape-solicitudes.png`.
```
sm:        "h-11 px-2.5 text-xs sm:h-[30px]",     // button.tsx:55
"h-11 min-w-11 sm:h-7 sm:min-w-7 ..."             // pagination.tsx:102
```

**Impacto concreto:** la tableta y el teléfono horizontal son justo los dispositivos con los que se opera en terreno; ahí la paginación (28 px), la campana (32 px) o «Eliminar» (30 px) quedan en tamaño de ratón.

**Corrección:** en `button.tsx`/`input.tsx`/`select.tsx`/paginación sustituir el prefijo `sm:` de los tamaños compactos por una variante propia (`@custom-variant fine (@media (pointer: fine))` en `globals.css`, igual que `board-compact`) y usar `fine:h-[34px]`; mantener `h-11` para `pointer: coarse` en cualquier ancho.

**Novedad:** Nuevo

**Origen:** PRI-11

---

#### UIUX-51 — El ⓘ de glosario de `KpiCard` es un `<span>` sin foco ni nombre dentro de un `Tooltip`: el teclado, el tacto y el lector nunca leen la definición

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 1.4.13 Contenido en hover/foco (AA), 2.1.1 Teclado (A), 4.1.2; app/(app)/AGENTS.md A6 (siglas con `title`/Tooltip)

**Rutas afectadas:** `/analitica` (verificada en ejecución), `/dashboard` (vistas Resumen, Adquisiciones, Finanzas, Gobernanza, Prevención: por código) — 13 usos de `glossary=` (`grep -rn "glossary=" app components`)

**Archivo y líneas:**
components/ui/kpi-card-glossary.tsx:20-29; components/ui/tooltip.tsx:48-79 (`TooltipTrigger asChild` sobre el hijo, `delayDuration` 400 ms); components/ui/kpi-card.tsx:111 (monta `KpiCardGlossary`)

**Evidencia:** [ejecución] `/analitica`: los 4 `.cursor-help` de la pantalla son `SPAN` de 14×14 px con `tabindex=null`, `role=null`, `aria-label=null` y `element.tabIndex < 0` (no enfocables). Código:
```
<Tooltip content={content} side="top">
  <span className="inline-flex cursor-help items-center text-[var(--color-text-subtle)] ..." suppressHydrationWarning>
    <Info size={14} />          // sin tabIndex, sin role, sin aria-label
```
Un `span` no recibe foco, así que `Tooltip` (que abre con hover o foco) sólo abre con un puntero fino; Radix no abre tooltips con un toque. La definición («Cantidad de órdenes de compra emitidas en el período, sin borradores…») no existe en el árbol de accesibilidad hasta que se abre, y el ícono no tiene nombre.

**Impacto concreto:** la explicación de qué mide una cifra de gerencia sólo la lee quien usa ratón; en el teléfono y con teclado o lector de pantalla no hay forma de saber, p. ej., que «Gasto» incluye IVA e IEC o excluye borradores (se pierde la salvaguarda A6 y el criterio de «una cifra se lee sola»).

**Corrección:** en `kpi-card-glossary.tsx` hacer el disparador un `<button type="button" aria-label="Qué mide «{label}»">` (como ya hace `ChartDescriptionTip`, que sí es un botón con nombre) y, para el tacto, abrir con `Popover` (clic/tap) en vez de `Tooltip`; opcionalmente exponer el texto con `aria-describedby` en el tile.

**Novedad:** Nuevo

**Origen:** PRI-12

---

#### UIUX-52 — La paleta de comandos (Ctrl K) mueve un resaltado que ningún lector de pantalla percibe: sin `combobox`, `listbox` ni `aria-activedescendant`

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 4.1.2 Nombre, función, valor; 1.3.1; 4.1.3 Mensajes de estado; DESIGN.md § Accesibilidad

**Rutas afectadas:** todas (la paleta se monta en `AppShell`; `Ctrl K` o el botón «Ir a…» de la TopBar)

**Archivo y líneas:**
components/layout/command-palette.tsx:186-196 (input con sólo `aria-label`), 203-226 (`<ul>` de `<button>` con `data-active`), 200-201 («Sin resultados» como `<p>`), 163-167 (Enter ejecuta `results[active]`)

**Evidencia:** [ejecución] `/admin/usuarios`, Ctrl K: el diálogo abre con 98 `li`; `input` con `role=null`, `aria-expanded=null`, `aria-controls=null`, `aria-activedescendant=null`; `ul` sin `role`; tras ArrowDown ×2 la fila activa (`data-active=true`, «Solicitudes · Adquisiciones») no trae `aria-selected`; al escribir «zzzzqq» el `<p>` «Sin resultados» no tiene `role` ni está en una región viva. Captura `qa/reports/uiux-2026-12-03/PRI-paleta-comandos-desktop.png`. Código:
```
<input autoFocus value={query} onKeyDown={onInputKey} aria-label="Buscar páginas" .../>   // sin role/aria-expanded/aria-controls/aria-activedescendant
<button type="button" data-active={isActive} onMouseMove={() => setActive(i)} ...>      // el resaltado es un data-attribute
<p className="px-4 py-8 text-center ...">Sin resultados para “{query}”.</p>              // sin role="status"
```
El proyecto ya tiene el patrón correcto: `Combobox` usa `useComboboxListbox` con `role="listbox"`/`option` y `aria-activedescendant` (components/ui/combobox.tsx:204-212).

**Impacto concreto:** quien usa lector de pantalla escribe, baja con la flecha y pulsa Enter sin saber qué destino quedó activo; no se anuncia el número de resultados ni «Sin resultados». Es la vía rápida de navegación a folios (`OT-`, `NP-`, `SOL-`).

**Corrección:** en `command-palette.tsx` darle al input `role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={`cmd-${active}`}`, al `<ul>` `role="listbox"` y a cada fila `role="option" id aria-selected` (o reutilizar `useComboboxListbox`), y un `role="status"` con «N resultados» / «Sin resultados».

**Novedad:** Nuevo

**Origen:** PRI-14

---

#### UIUX-53 — Los errores salen en toasts de 5 s (349 llamadas a `toast.error`) y desaparecen sin que quien opera con guantes o en el teléfono los haya leído

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.2.1 Tiempo ajustable (A), 3.3.1 Identificación de errores; Checklist: mutation success/error feedback; interfaces de faena (mala conectividad)

**Rutas afectadas:** toda pantalla con acciones (349 `toast.error` en `app/`, `components/` y `lib/`; p. ej. `compras/[id]/invoices-section.tsx` ×8, `combustibles/import-fuel-modal.tsx` ×8, `prevencion/capa/[id]/capa-controls.tsx` ×7)

**Archivo y líneas:**
lib/toast.ts:9 y 19 (`DEFAULT_TOAST_DURATION = 5000`, «Los toasts de error se cierran automáticamente»); components/ui/app-toaster.tsx:39 (`duration: 4000`) y 52-56 (botón de cerrar)

**Evidencia:** [sólo estático] `const duration = options?.duration ?? DEFAULT_TOAST_DURATION` — no hay variante persistente para errores; el patrón alterno (`useOperation` con `feedback: "message"`, mensaje en línea) es el predeterminado del hook pero no se usa en los 349 sitios.

**Impacto concreto:** un fallo de guardado (red caída, validación del servidor) se informa 5 s en una esquina; si la persona miraba el teclado o la máquina, cree que se guardó. Es justo el caso que el contrato de «mala conectividad» pide evitar.

**Corrección:** en `lib/toast.ts` hacer que `toast.error` sea persistente (`duration: Infinity`, con el botón de cierre que ya existe) o de ≥ 15 s, y que pause con foco/puntero (Sonner lo hace con hover; agregar `pauseWhenPageIsHidden`); los errores que pertenecen a un formulario deben ir además en línea con `role="alert"` (el patrón de `ConfirmDialog.error`).

**Novedad:** Nuevo

**Origen:** PRI-15

---

#### UIUX-54 — `Combobox` (48 usos) dibuja su campo con el borde de hairline (1,25:1) y 32 px, distinto de `Input` y `Select`

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 1.4.11 Contraste no textual (borde de control ≥ 3:1); DESIGN.md § Input/Select («Borde `--color-border-control` (no `--color-border`, reservado a hairlines decorativas)»; alturas 34/36 px)

**Rutas afectadas:** todo formulario con `Combobox`: `/solicitudes/nueva` (editor de ítems), `/bodega/guias/*`, `/combustibles/pagos` y `pagos/nueva`, `/ti/tickets`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`… (48 usos en `grep -rn "<Combobox"`)

**Archivo y líneas:**
components/ui/combobox.tsx:143 (`border border-(--color-border)`, `sm:h-8`, `rounded-(--radius-sm)`)

**Evidencia:** [sólo estático; contraste calculado con los tokens de `globals.css`] `--color-border` oklch(0.925) sobre blanco = 1,25:1; `--color-border-control` = 3,37:1; `Input` = `sm:h-[34px]`, `SelectTrigger` = `sm:h-9`, `Combobox` = `sm:h-8`.
```
"h-11 sm:h-8 w-full rounded-(--radius-sm) border border-(--color-border) bg-(--color-surface) pl-7 pr-7 text-[1rem] sm:text-sm",
```
(el comentario de las líneas 141-142 dice «igual que Input/Select»: en móvil —44 px y 16 px— sí, desde `sm` no).

**Impacto concreto:** el selector de trabajador o equipo —el control más usado en los formularios de terreno— casi no se distingue del fondo blanco (el límite del campo no cumple 3:1) y desalinea la fila de controles (32 vs 34 vs 36 px).

**Corrección:** `combobox.tsx:143` → `border-(--color-border-control) hover:border-(--color-border-control-hover) sm:h-[34px] rounded-(--radius-md)` y comprobar el borde de error (`aria-invalid` del `Field` ya no se aplica: agregar `error` como `Input`).

**Novedad:** Nuevo

**Origen:** PRI-18

---

#### UIUX-55 — Trece gráficos son `role="img"` con un `<svg tabindex="0" role="application">` adentro: control anidado que la guarda de gráficos no ve

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Drill-down («Nunca un enlace dentro de `role="img"` (axe `nested-interactive`)»); app/AGENTS.md regla 7 («la accesibilidad de los gráficos no se relaja»); WCAG 2.2 4.1.2 y 2.4.3

**Rutas afectadas:** por importación (`grep` de importadores; los gráficos de estas rutas estaban vacíos en el rastreo, así que axe no los vio): `/mantencion/panel` (Correctivo: `MonthlyWorkChart`, `HoursRecordsComboChart` y el ranking sin enlaces; Preventivo: `MonthlyComplianceChart`; «Reporte de equipos»), `/combustibles` (Panel) y `/combustibles/consumo/{rendimiento,litros,motor-en-vacio}`, `/flota/[id]/combustible`, y todo `BarRankingChart` sin `href` (`/flota/indicadores`, `/combustibles`, `/mantencion/panel`)

**Archivo y líneas:**
components/charts/bar-ranking-chart.tsx:155,158 (rama sin enlaces); components/charts/monthly-work-chart.tsx:49-50; components/charts/monthly-compliance-chart.tsx:53-54; components/charts/hours-records-combo-chart.tsx:62-65; app/(app)/mantencion/panel/reporte-equipos-charts.tsx:155-158; app/(app)/combustibles/consumo/_components/charts/idle-daily-chart.tsx:25-26, idle-liters-chart.tsx:24-25, idle-monthly-chart.tsx:23-24, overview-meter-chart.tsx:51-52, overview-monthly-chart.tsx:54-57, overview-ranking-chart.tsx:54-57, performance-dispersion-chart.tsx:43-44; app/(app)/flota/[id]/combustible/equipment-performance-chart.tsx:42-45

**Evidencia:** [sólo estático] Recharts 3.9 dibuja la capa de accesibilidad por defecto: `node_modules/recharts/es6/container/RootSurface.js:45` pone `tabIndex = hasAccessibilityLayer ? 0 : undefined` y `:50` `role = hasAccessibilityLayer ? 'application' : undefined`, y `state/rootPropsSlice.js:9` / `chart/CartesianChart.js:24` fijan `accessibilityLayer: true`. En los 13 puntos citados el `ChartContainer` lleva `role="img"` y el gráfico de adentro no pasa `accessibilityLayer={false}`:
```
<ChartContainer config={config} className="aspect-auto w-full" style={{ height }} role="img" aria-label={...}>   // monthly-work-chart.tsx:49
  <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>                                   // :50, sin accessibilityLayer={false}
```
El propio repositorio ya conoce y corrigió el defecto con la misma receta en seis archivos (`app/(app)/flota/[id]/combustible/equipment-liters-chart.tsx:45-50`: «esa capa pone un foco (`tabindex="0"`, `role="application"`) dentro de la imagen, y los hijos de una imagen no pueden ser interactivos (axe: `nested-interactive`)»; también `meter-rate-chart.tsx`, `lph-scatter-chart.tsx`, `tank-level-chart.tsx`, `evolution-by-vehicle-chart.tsx`, `ti-charts-inner.tsx`). `grep -n accessibilityLayer components/__tests__/chart-guard.test.ts components/__tests__/chart-guard-helpers.ts` → vacío: la guarda exige nombre, movimiento y densidad, pero no esto.

**Impacto concreto:** quien navega con teclado cae en un tope de tabulación por gráfico (un `application` sin nombre propio dentro de una imagen que ya tiene nombre) y el lector de pantalla trata los hijos de la imagen como presentacionales, de modo que el foco queda en un elemento que anuncia otra cosa; axe debería marcarlo como `nested-interactive` (así lo documenta el propio repositorio en `equipment-liters-chart.tsx:45-50`; no se verificó con axe porque estos gráficos estaban vacíos en el rastreo). Un tablero de 8 gráficos suma 8 paradas de Tab inútiles antes de llegar a «Ver datos».

**Corrección:** en `components/ui/chart.tsx` hacer que `ChartContainer`, cuando recibe `role="img"`, clone su hijo recharts con `accessibilityLayer={false}` (o exponer una prop `image` que lo haga), de modo que ningún gráfico nuevo vuelva a caer; mientras tanto añadir `accessibilityLayer={false}` en los 13 sitios. Agregar la regla 5 a `chart-guard.test.ts`: «si un ancestro del `*Chart` declara `role="img"`, el `*Chart` trae `accessibilityLayer={false}`» (mismo AST que la regla 2).

**Novedad:** Nuevo

**Origen:** GRF-01

---

#### UIUX-56 — `ChartErrorBoundary` se traga el fallo (no llega a Sentry), no ofrece reintento y promete una tabla que a veces no existe; el esqueleto de carga no se anuncia

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Estados de UI («Error: causa + reintentar»; A4); WCAG 2.2 4.1.3 Mensajes de estado; Prioridad: integridad/operación (un fallo de render invisible para el equipo)

**Rutas afectadas:** todo gráfico cargado con `lazyChart` (los únicos que pasan por `ChartErrorBoundary`; el resto ver GRF-13) — `/dashboard` (8 gráficos), `/mantencion/panel` (Indicadores y Reporte de equipos, `HoursRecordsComboChartLazy`, `MonthlyWorkChartLazy`, `MonthlyComplianceChartLazy`, `BarRankingChartLazy`), `/flota/indicadores`, `/combustibles` (Panel), `/mantencion/historial` (`WorkTypeChart`)

**Archivo y líneas:**
components/chart-error-boundary.tsx:17-41 (sólo `getDerivedStateFromError`; sin `componentDidCatch` ni `reportBoundaryError`), :33 («Los datos siguen disponibles en la tabla»), :30 (`<div>` sin `role="alert"`, sin botón); components/charts/lazy-chart.tsx:24-34 (esqueleto sin `role="status"`/`aria-busy`), :48; lib/observability/sentry-client.ts:52-60; components/charts/stacked-buckets-chart.tsx:154,218 (la tabla «Ver datos» vive dentro del mismo chunk)

**Evidencia:** [sólo estático] `grep -c "reportBoundaryError\|componentDidCatch" components/chart-error-boundary.tsx` → `0`. `sentry-client.ts:52-54` explica el porqué: «React 19 no lo propaga a `window.onerror`, así que sin esto un fallo de render en el navegador nunca llega a Sentry», y `app/(app)/error.tsx`, `pendientes/error.tsx`, `solicitudes/[id]/error.tsx`, `(mecanico)/error.tsx` y `global-error.tsx` sí lo llaman. El mensaje de la línea 33 es falso cuando el gráfico trae su propia tabla dentro del chunk que falló (`WorkTypeChart`, `work-type-chart-lazy.tsx` → `StackedBucketsChart:218`) y cuando no existe tabla alguna (los seis gráficos de serie de `/dashboard`, ver GRF-03).
```
No se pudo dibujar {this.props.chartName ?? "este gráfico"}. Los datos siguen disponibles en la tabla.   // chart-error-boundary.tsx:33
```

**Impacto concreto:** un gráfico que revienta (datos con forma inesperada, chunk que no carga en una red de faena) desaparece del tablero sin que el equipo reciba nada, mientras el usuario lee «los datos siguen disponibles en la tabla» y no hay tabla ni forma de reintentar; el esqueleto de 192–400 px que lo precedía tampoco se anunció a un lector de pantalla.

**Corrección:** en `chart-error-boundary.tsx` añadir `componentDidCatch(error) { reportBoundaryError(error) }`, `role="alert"` en el contenedor, un botón «Reintentar» que haga `setState({ hasError: false })` (re-monta el chunk) y quitar la promesa de la tabla salvo que `lazyChart` reciba `hasDataTable`; en `chartSkeleton` agregar `role="status" aria-busy="true"` con texto `sr-only` «Cargando {chartName}…».

**Novedad:** Nuevo

**Origen:** GRF-02

---

#### UIUX-57 — Las celdas de gráficos del Inicio se reparten con una «presencia» que no coincide con las condiciones de `return null` del propio gráfico: Prevención y Finanzas dejan columnas vacías

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Reglas de tablero («Sin columnas vacías en ningún ancho»); app/(app)/AGENTS.md A1 (excepción del tablero: «ninguna columna vacía ni en `xl` ni en `2xl`»)

**Rutas afectadas:** `/dashboard?vista=prevencion` y `/dashboard?vista=finanzas` (código; la combinación depende de los datos: SST/eventos en cero, p. ej. cada enero o una faena sin siniestros, o sin facturación en la ventana)

**Archivo y líneas:**
app/(app)/dashboard/sections/prevention-section.tsx:147-150 (`present: sstPoints.length > 0`, `materialEnvPoints.length > 0`) y :242-243,259; app/(app)/dashboard/charts/sst-charts.tsx:135,216,302 (`return null` si todas las tasas/conteos son 0); app/(app)/dashboard/sections/finance-section.tsx:326 (`present: Boolean(billing && billing.monthly.length > 0)`); components/charts/billing-flow-chart.tsx:104; lib/indicators/chart-layout.ts:97 (`layoutPresentSlots`)

**Evidencia:** [simulación con `layoutPresentSlots` real; no reproducido en ejecución: las vistas Prevención y Finanzas no están en las capturas — verificar con datos] `sstPoints` y `materialEnvPoints` siempre traen 12 meses (`lib/services/prevention-indicadores.ts:433`, `Array.from({ length: 12 }`), así que `present` es verdadero aunque los tres gráficos devuelvan `null`; `ChartSlot` los oculta con `empty:hidden` pero los anchos ya se calcularon para las cinco celdas:
```
layoutPresentSlots([wide, one, one, wide, one]) → spans [wide, one, one, wide, wide], columns 2
SST (2 gráficos) y material en cero → quedan [matriz one, PDTP wide]   → 1 columna vacía en xl y en 2xl
solo SST en cero                   → quedan [matriz one, material wide, PDTP wide] → 1 columna vacía
Finanzas, facturación toda en cero → quedan [one, one, one, one, full] con 3 columnas → 2 columnas vacías en 2xl
```
(el reparto correcto para esas celdas sería `[one, one]` sin huecos). El comentario de `prevention-section.tsx:197-203` dice que el ancho «sale de `layoutPresentSlots` con los que de verdad se dibujan»: sale de los que *tienen datos de entrada*, no de los que *dibujan*.

**Impacto concreto:** los tableros «sin huecos» dejan de serlo justo en el estado vacío que la regla quería cubrir (enero, faena sin eventos): media tarjeta en blanco al lado de una tarjeta de doble ancho, como en la Planificación del Panel de Mantención (2026-11-30).

**Corrección:** que cada gráfico exporte su predicado de presencia (`hasSstRates(points)`, `hasBillingFlow(rows)`, mismo código que su `return null`) y que las secciones lo usen en `present:`; o, en `dashboard-section.tsx`/`lazyChart`, no calcular anchos en el servidor para gráficos que deciden su vacío en el cliente. Un test sobre `layoutPresentSlots` con los predicados reales evitaría la regresión.

**Novedad:** Nuevo

**Origen:** GRF-04

---

#### UIUX-58 — Los gráficos mensuales del Inicio no marcan el mes en curso (Facturación) y convierten «sin dato» y los meses futuros en 0 (SST)

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Un mes en curso o sin datos del proveedor se marca (parcial / hueco), nunca se dibuja como una caída»; «Una tasa … nunca va sin su `n`»); `MonthlyTrendChart` («la línea se corta donde `rate` es `null`»)

**Rutas afectadas:** `/dashboard?vista=finanzas` (facturado y cobrado) y `/dashboard?vista=prevencion` (tasas de siniestralidad, accidentes y daño material/ambiental); `OperationalTrendChart` de Resumen/Adquisiciones ya está en ADQ-21

**Archivo y líneas:**
app/(app)/dashboard/sections/finance-section.tsx:358-360 (`<BillingFlowChart data=…/>` sin `partialPeriod`) frente a app/(app)/facturacion/page.tsx:83,204 (sí lo pasa) y components/charts/billing-flow-chart.tsx:81,114; app/(app)/dashboard/sst-monthly-points.ts:33-39 (`m.confirmed.frequencyRate ?? 0`, `severityRate ?? 0`); lib/prevention/safety-indicators-calc.ts:235-236 (la tasa es `null` si `workedHours` es 0); lib/services/prevention-indicadores.ts:433 (siempre 12 meses); app/(app)/dashboard/charts/sst-charts.tsx:128-194 (`SstTrendChart` sin `partial`, sin la base de horas)

**Evidencia:** [sólo estático: las vistas Finanzas y Prevención no están en las capturas; el mismo defecto del Resumen se ve en `shots/admin-desktop/dashboard.jpg`] `BillingFlowChart` ya sabe dibujar el mes parcial (columna tenue, tramo punteado) pero el Inicio no le pasa `partialPeriod`; `/facturacion` sí. La tasa de frecuencia/gravedad sin horas hombre se dibuja como 0:
```
tasaFrecuencia: m.confirmed.frequencyRate ?? 0,   // sst-monthly-points.ts:35 — null (sin HH) → 0, y los meses que aún no ocurren también
```

**Impacto concreto:** la línea de TF/TG cae a 0 en los meses futuros del año y en los que no tienen HH cargadas, y se lee como «cero accidentes por millón de horas», que es la cifra más favorable de la vista; el tooltip no dice la base (HH). Facturación del Inicio muestra una barra casi vacía para el mes en curso al lado de meses completos.

**Corrección:** pasar `partialPeriod={todayInChile().slice(0, 7)}` en `finance-section.tsx:358` (mismo cálculo que `facturacion/page.tsx:83`); en `toSstMonthlyPoints` conservar `null` (tipar `number | null`), cortar la línea (`connectNulls={false}`) y ocultar meses posteriores al actual; en el tooltip de `SstTrendChart` agregar «HH: N» o «datos insuficientes» (patrón de `MonthlyTrendChart`).

**Novedad:** Ya reportado (ADQ-21) para `OperationalTrendChart`; Nuevo para Facturación y SST

**Origen:** GRF-05

---

#### UIUX-59 — Los naranjos y el ámbar de la paleta de gráficos (`signal`, `warning`) se usan como relleno de series a 2,3–2,7:1, la prueba de contraste no los mide y varias series los usan como categoría

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («Todos miden ≥3:1 sobre `surface` y `surface-2` (WCAG 1.4.11)»; «Estado ≠ categoría»; «El naranja `signal` sólo para pendientes»; «Un solo tono por estado … el mismo relleno naranjo en todos los gráficos»); WCAG 2.2 1.4.11

**Rutas afectadas:** `/dashboard` (Prevención: «Daño material» y «Por calificar»), `/mantencion/panel` (línea «En cola», barra «Solicitada» y «Próxima»), `/ti/apps/[appId]` (P90), `/prevencion/indicadores-material-ambiental` (PV2-24), mapas de calor y barras de riesgo (`RiskShareBar`, matriz MIPER), tiles del Resumen con sparkline

**Archivo y líneas:**
lib/chart-palette.ts:26 (`signal: "var(--color-signal)"` dentro de `CHART_COLORS`); components/__tests__/design-tokens-contrast.test.ts:140 (`CHART_TOKENS` = `chart-1…6` y `chart-reference`, sin `signal`/`warning`/`danger`); app/(app)/dashboard/charts/sst-charts.tsx:76,88,225,307; app/(app)/mantencion/panel/indicators-charts.tsx:192,225,274; app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:30; app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:48; app/(app)/ti/apps/[appId]/latency-chart.tsx:67,75,124; app/(app)/dashboard/charts/fleet-charts.tsx:46,124,174; components/charts/risk-bands.ts:22,25; components/ui/kpi-card.tsx:110; components/mantencion/panel/looker/bar-row.tsx:24

**Evidencia:** [cálculo OKLCH→sRGB sobre los tokens de `globals.css`; ejecución en `MAN-panel-desktop.png` para el «En cola» naranja] contraste sobre `surface` / `surface-2` / `surface-3`: `--color-signal` 2,73 / 2,54 / 2,40; `--color-warning` 2,53 / 2,34 / 2,21; `--color-accent` 1,42 / 1,31 / 1,24 (todos < 3:1); `--color-chart-reference` 3,36 / 3,11 / 2,94. La guarda de contraste mide siete tokens y ninguno es un semántico que sí se usa de relleno. `.mant-looker` resolvió esto con un naranja propio y un borde (`--mant-orange` #f39200 + `--mant-orange-edge`, `bar-row.tsx:24`), pero las barras y líneas de recharts del mismo Panel usan `--color-signal` (#e78400), sin borde: dos naranjos en una pantalla y, en recharts, sin el borde que lo lleva a 3:1. Además:
```
materialDamage: { label: "Daño material", color: CHART_COLORS.signal }     // sst-charts.tsx:86-88 — una categoría con el color de «pendiente»
{hasSparkline && <MiniSparkline data={sparkline!} color={CHART_COLORS.signal} />}   // kpi-card.tsx:110 — toda sparkline de KPI en naranja, sea cual sea el tono
moderate: "var(--color-warning)"                                                     // risk-bands.ts:22 — relleno de banda a 2,5:1
```

**Impacto concreto:** series, segmentos y la línea «En cola» quedan bajo el umbral de objetos gráficos y, en las categorías, el naranja de «pendiente» se lee como alerta aunque no lo sea (daño material, P90 de latencia). Quien tiene baja visión no separa «Inc. peligrosos» (`signal`) de «Daño material» (`warning`) en `/prevencion/indicadores-material-ambiental` (PV2-24): son dos naranjos a ΔE 0,052.

**Corrección:** (1) agregar `signal`, `warning` y `danger` como relleno a `design-tokens-contrast.test.ts` (si fallan, documentar en DESIGN.md que sólo valen con borde `-ink`/`-edge`); (2) en `lib/chart-palette.ts` separar `CHART_STATE` (success/warning/signal/danger, sólo para estados, con su borde) de `CHART_COLORS` (categorías) y quitar `signal` de las categorías; (3) en el Panel de mantención usar `--mant-orange`+`--mant-orange-edge` también en las series de recharts (`stroke`/`Cell stroke`); (4) `KpiCard`: la sparkline toma el color del `tone` (neutro = `--color-chart-1`).

**Novedad:** Ya reportado (PV2-24) sólo para `material-environmental-charts.tsx`; Nuevo el token compartido, el Panel de mantención, `/dashboard`, `/ti/apps` y `KpiCard`

**Origen:** GRF-07

---

#### UIUX-60 — «Descartar» datos guardados sin enviar (cola offline) se ejecuta con un clic y sin confirmar

**Severidad:** Medium

**Regla incumplida:** Checklist «destructive-action confirmation»; DESIGN.md §Estados («que no se pierda lo tecleado al fallar la red», brief de interfaces de faena)

**Rutas afectadas:** `/prevencion/incidentes/reportar` (reporte guardado sin conexión), `/prevencion/inspecciones/[runId]` (conflicto de cambios y cierre guardado)

**Archivo y líneas:**
`app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:266-285` (`discardQueuedIncidentReport` en el `onClick`, sólo `toast.success`); `app/(app)/prevencion/inspecciones/[runId]/_components/run-status.tsx:84`, `:128`, `:172` («Descartar mis cambios», «Descartar» y «Descartar» del cierre)

**Evidencia:** [sólo estático]
```
incident-report-form.tsx:273  onClick={async () => { try { await discardQueuedIncidentReport(userId, entry.id); await refreshLocalQueue(); toast.success("Reporte guardado descartado")
run-status.tsx:84  <Button type="button" size="sm" variant="ghost" disabled={resyncing} onClick={onDiscard}>Descartar mis cambios</Button>
```

**Impacto concreto:** en terreno con mala señal, el botón «Descartar» está junto a «Recuperar»; un toque equivocado borra para siempre un reporte de incidente o un cierre de inspección que sólo existía en el teléfono (no hay copia en el servidor).

**Corrección:** `ConfirmDialog` («Se perderá el reporte guardado en este teléfono. No se puede deshacer») con blanco ≥ 44 px, y hacer «Recuperar» la acción primaria.

**Novedad:** Nuevo

**Origen:** SCN-25

---

#### UIUX-61 — Catálogo de estanques: el estado se cambia con una acción que descarta su resultado (sin pendiente, sin éxito/error, sin confirmación)

**Severidad:** Medium

**Regla incumplida:** Checklist «mutation success/error feedback» y «loading feedback»; AGENTS.md §Form pattern (el resultado se muestra); TB2 (estado en columna con texto plano en vez de `Badge`)

**Rutas afectadas:** `/admin/flota-catalogos/estanques-combustible`

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:59` (`onClick={async () => { await setFuelStorageLocationStatusAction(row.id, !row.isActive) }}`); la acción devuelve `{ok:false, message}` ante falta de permiso o fallo (`…/actions.ts:58-74`)

**Evidencia:** [sólo estático] Escaneo AST de `onClick/onChange` `async` en JSX: 8 en el repo, 3 sin manejo del resultado; éste es el único que además cambia el estado de un maestro.

**Impacto concreto:** si el usuario no tiene `admin:fleet_catalog` o la actualización falla, el botón no hace nada visible; si funciona, tampoco hay aviso. Desactivar un estanque (que deja de ofrecerse en recepciones/entregas) ocurre sin pedir confirmación.

**Corrección:** `useOperation` con `toast`/`message`, `loading` en el botón y `ConfirmDialog` al desactivar; la columna Estado con `StateBadge`.

**Novedad:** Nuevo

**Origen:** SCN-26

---

#### UIUX-62 — Estado de cuenta de combustible: la tabla de pagos no tiene envoltorio de scroll y la página entera se desplaza 29 px en el teléfono

**Severidad:** Medium

**Regla incumplida:** WCAG 1.4.10 Reflow (AA: sin scroll horizontal de la página a 320–390 px); TB6 (lista sin tarjeta móvil); `components/ui/table.tsx:100-111` documenta que el recorte lo aporta `TableRoot`/`TableRegion` (auditoría 2026-07-24, A-7: «676px de scroll horizontal en un viewport de 390px»)

**Rutas afectadas:** `/combustibles/pagos/estados/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:87-110` (`<Card>` → `<CardContent>` → `<Table>` sin `TableRoot`, columnas Fecha / Monto / Método / Comprobante); `components/ui/table.tsx:88-117` (el `overflow-x-auto` vive en `TableRegion`, no en `Table`)

**Evidencia:** [ejecución] sonda a 390×844 como administrador en `/combustibles/pagos/estados/dev-fuel-stmt-00006`: `main.scrollWidth = 419` sobre `clientWidth = 390` con `overflow-x: visible`; el elemento más externo que pasa el borde es `table.w-full.caption-bottom` de 382 px (`right = 419`), hijo directo de `div.px-5.pb-5`. El rastreo lo guardó como `wellOverflowX = 29` en `crawl.ndjson`.

**Impacto concreto:** al arrastrar con el dedo toda la pantalla del estado de cuenta se mueve de lado y la columna «Comprobante» queda cortada contra el borde, justo donde quien paga necesita leer el número de transferencia; no hay tarjeta móvil de pagos.

**Corrección:** envolver la tabla con `TableRoot framed={false}` (da recorte, región enfocable y radio) o reemplazarla por `DataTable` con `renderMobileCard` (fecha + monto + método/comprobante). Una prueba que falle cuando un `<Table>` no descienda de `TableRoot`/`DataTable` evita el resto (hay ≥ 30 usos con envoltorio local, ver PV2-07).

**Novedad:** Nuevo

**Origen:** PRC-03

---

#### UIUX-63 — `SectionCard`: la descripción no parte palabras y un nombre de archivo largo desborda la página 55 px (`/mantencion/registros/historicos/[id]`)

**Severidad:** Medium

**Regla incumplida:** WCAG 1.4.10 Reflow (AA); AGENTS.md §3 (UI-visible: sin defectos en el recorrido del usuario)

**Rutas afectadas:** `/mantencion/registros/historicos/[id]` (todo detalle del Historial anterior: cada registro importado trae `sourceFile`)

**Archivo y líneas:**
`components/mantencion/jefatura/shared/section-card.tsx:25-27` (`<div className="min-w-0"><h2 …/>{description && <p className="mt-0.5 text-sub">{description}</p>}`, sin `break-words` ni `overflow-wrap`); `app/(app)/mantencion/registros/historicos/[id]/page.tsx:162` (`description={`Archivo «${row.sourceFile}»`}`)

**Evidencia:** [ejecución] sonda a 390×844 como administrador: `main.scrollWidth = 445` sobre `clientWidth = 390`; el `p.mt-0.5.text-sub` con «Archivo «CONSOLIDADO_CHOME_COMBUSTIBLE_MANTENCION_INSPECCION.xlsx»» mide `scrollWidth = 408` en `clientWidth = 316`: es una sola palabra de 63 caracteres con guiones bajos, sin puntos de corte. El rastreo lo midió como `wellOverflowX = 55`.

**Impacto concreto:** en el teléfono la ficha de un trabajo histórico se desplaza 55 px hacia un lado: el título y los botones de la cabecera quedan parcialmente fuera de la pantalla y el usuario cree que la página está rota. Ocurre en todas las fichas del historial importado, no sólo en ésta.

**Corrección:** en `SectionCard` aplicar `break-words [overflow-wrap:anywhere]` a la descripción (capa compartida: cierra el caso para cualquier folio o nombre largo que alguien ponga ahí) y mostrar «Origen» como un dato con etiqueta, no como una bajada de tarjeta.

**Novedad:** Nuevo

**Origen:** PRC-04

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

---

#### UIUX-65 — Los desplegables `<summary>` hechos a mano miden 16–32 px de alto: 25 rutas móviles con el cabezal de «Avanzado» o «Ver más» bajo 44 px, 17 de ellas bajo 24 px

**Severidad:** Medium

**Regla incumplida:** blanco táctil ≥ 44 px en móvil (criterio de la auditoría; PRI-10 y PRI-11 lo tratan para otros controles); WCAG 2.2 · 2.5.8 Tamaño del objetivo, mínimo (AA, 24 px) en las 17 rutas con alto < 24 px; AGENTS.md «Reuse Before Creating» (no existe un primitivo de desplegable en `components/ui/`)

**Rutas afectadas:** `/admin/productos/nuevo`, `/admin/productos/[id]`, `/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/anomalias`, `/combustibles/anomalias/reglas`, `/combustibles/ajustes/reglas`, `/combustibles/consumo/motor-en-vacio`, `/combustibles/control/ralenti`, `/combustibles/cuadratura/sellos`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/mantencion/pautas/[id]`, `/mantencion/registros/historicos/[id]`, `/prevencion/capa/[id]`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/configuracion`, `/prevencion/miper`, `/prevencion/pdtp/[programId]`, `/prevencion/pdtp/[programId]/editar`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/pdtp/actividades`, `/prevencion/ppa/[id]`, `/ti/integraciones`

**Archivo y líneas:**
`app/(app)/admin/productos/product-form.tsx:731` (`<summary className="cursor-pointer text-sm font-medium …">Atributos avanzados`); `app/(app)/combustibles/revisar/page.tsx:323` (`<summary className="cursor-pointer text-sm font-medium …">Casos por semana y por regla</summary>`); `components/ui/onboarding-hint.tsx:54` (el único con relleno propio, `py-2`). `grep -rn "<summary" app components` da 103 usos en 81 archivos y sólo 28 declaran `min-h-11`, `min-h-12` o `h-11` en la línea del elemento; `components/ui/` no tiene un primitivo de desplegable.

**Evidencia:** [ejecución] 390×844, administrador y supervisor de faena: 48 nodos `summary` por debajo de 44 px en 25 rutas (se excluyó el control de atribución de MapLibre, que es de un tercero). Alto medido: 292×19 «Atributos avanzados» (`/admin/productos/nuevo`, `/admin/productos/[id]`); 324×19 «Casos por semana y por regla» (`/combustibles/anomalias`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/capa/[id]`); 358×16 «Ejecución por faena (6)» (`/prevencion/pdtp/actividades`); 324×16 «Agregar vínculo» (`/facturacion/facturas/[id]`); 356×32 y 356×43 «Revisión y aprobación» y «Por equipo y mes» (`/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/consumo/motor-en-vacio`). Sondeo de 25 rutas, no muestreo: es el recuento del rastreo.

**Impacto concreto:** en el teléfono el encabezado de un desplegable es una franja de texto de 16–19 px de alto: el pulgar la falla, y en PDTP, Incidentes y PPA son pantallas que se usan en terreno. Cada pantalla además dibuja su propio triángulo, o ninguno, así que no se reconoce como botón.

**Corrección:** crear `Disclosure` en `components/ui/` (envuelve `<details>`/`<summary>`, `min-h-11` en móvil, marcador/chevron propio como el de `onboarding-hint.tsx:54`, anillo de foco) y migrar los 103 usos; una regla `no-restricted-syntax` de ESLint contra `<summary` fuera de ese componente evita que vuelva a pasar.

**Novedad:** Nuevo

**Origen:** PRC-07

---

#### UIUX-66 — Los editores de roles y de usuarios muestran claves de módulo en bruto (10 de 21 en roles, 14 de 21 en usuarios) con dos mapas distintos

**Severidad:** Medium

**Regla incumplida:** A6 (nunca mostrar el valor crudo de un enum/clave); `components/AGENTS.md` (arreglar en la capa compartida; no mantener dos copias)

**Rutas afectadas:** /admin/roles (hoja «Editar/Nuevo rol»), /admin/usuarios (hoja «Nuevo/Editar usuario» → «Excepciones de permisos»)

**Archivo y líneas:**
app/(app)/admin/roles/role-form.tsx:48-65 (`MODULE_LABELS` con 12 claves, `moduleLabel` devuelve la clave si falta); app/(app)/admin/usuarios/user-form.helpers.ts:123-135 (`MODULE_LABELS` con 7 claves); consumidores app/(app)/admin/usuarios/permission-section.tsx:36,68

**Evidencia:** [ejecución] `select module, count(*) from permissions group by 1` → 21 módulos (admin, analytics, approvals, billing, combustibles, deliveries, feedback, flota, mantencion_equipos, operations, ppa, prevention, purchasing, receiving, reports, repuestos, requests, servicios, sst, ti, warehouse). Al abrir «Editar rol» las cabeceras de grupo sin etiqueta son: `analytics, billing, deliveries, feedback, mantencion_equipos, operations, ppa, repuestos, servicios, ti` (lista leída del DOM). En el editor de usuarios sólo 7 módulos tienen etiqueta, el resto aparece como `combustibles`, `flota`, `prevention`, `sst`, `ti`, `billing`… Captura: `qa/reports/uiux-2026-12-03/ADM-roles-modulos-crudos-desktop.png`.

**Impacto concreto:** quien asigna permisos (la tarea de mayor riesgo del panel) lee `mantencion_equipos` o `ppa` en vez de «Mantención de equipos» o «PPA» y, en el editor de usuarios, los 129 permisos de Prevención (de 310) aparecen bajo la clave `prevention`; con dos mapas distintos, el mismo módulo se llama distinto según la pantalla.

**Corrección:** un solo mapa derivado del registry (`modules/registry.ts`/manifest: etiqueta por módulo de permiso) importado por ambos formularios, con un test que falle si un `permissions.module` de la BD/seed no tiene etiqueta. Eliminar las dos copias locales.

**Novedad:** Nuevo

**Origen:** ADM-03

---

#### UIUX-67 — Editar los permisos de un rol se aplica a todos sus usuarios sin decir a cuántos ni mostrar qué cambia

**Severidad:** Medium

**Regla incumplida:** Checklist: destructive-action confirmation (consecuencias dichas en palabras); Prioridad: autorización

**Rutas afectadas:** /admin/roles

**Archivo y líneas:**
app/(app)/admin/roles/role-form.tsx:137-143 (el aviso «los cambios se aplican a todos los usuarios asignados» sólo existe para `isProtected`), 241-244 (guardar sin confirmación); app/(app)/admin/roles/actions.ts:30-100

**Evidencia:** [sólo estático + captura] La hoja «Editar rol» de `administrador` muestra el aviso (captura ADM-roles-modulos-crudos); para cualquier rol no protegido no hay aviso, ni conteo de usuarios con el rol, ni lista de permisos agregados/quitados; «Guardar cambios» envía directo. `RoleRow` no trae el número de usuarios.

**Impacto concreto:** quitar o dar un permiso a un rol cambia el acceso de todas las personas que lo tienen, en el acto; el administrador decide sin saber el alcance y sin poder revisar el delta antes de guardar.

**Corrección:** pasar `userCount` en `RoleRow` (consulta `count(user_roles)` en `roles/page.tsx`); en el pie de la hoja mostrar «N usuarios tienen este rol · +3 permisos, −1 permiso» y, si hay permisos `admin:*` agregados o el delta quita permisos, confirmar con `ConfirmDialog` que nombre el efecto. Mover el aviso de «afecta a todos» a todos los roles.

**Novedad:** Nuevo

**Origen:** ADM-04

---

#### UIUX-68 — El log de auditoría no muestra qué cambió, se corta en 500 eventos sin avisarlo y envía al navegador estados que no dibuja

**Severidad:** Medium

**Regla incumplida:** Checklist: 5-second comprehension / A4; Prioridad: integridad (trazabilidad usable)

**Rutas afectadas:** /admin/auditoria

**Archivo y líneas:**
app/(app)/admin/auditoria/page.tsx:27 (`.limit(500)` sin filtros de fecha/usuario/entidad), 59-60 (`oldState`, `newState` serializados), 40-50 (descripción «N eventos»); app/(app)/admin/auditoria/audit-log.tsx:16-17 (`oldState`/`newState` en el tipo, nunca renderizados), 129-131 (motivo en `line-clamp-1` sin `title`)

**Evidencia:** [ejecución] El encabezado dice «500 eventos · 6 acciones · 4 usuarios · 35 entidades» (captura ADM-auditoria-enums-desktop.png) y `select count(*) from audit_log` da 6.934 filas; la única ruta a más historia es la URL `?entidad=<id>` (no enlazada desde ninguna pantalla). Las columnas son fecha, usuario, acción, entidad, código y motivo: no hay «antes → después» aunque `old_state/new_state` viajan en el payload RSC de las 500 filas.

**Impacto concreto:** el administrador no puede responder «qué valor tenía antes» ni retroceder más allá de los últimos 500 eventos (en la base de auditoría, una semana: 22-11 a 28-11); el contador «500 eventos» se lee como total. El payload lleva JSON de estados que podrían incluir datos personales sin uso en pantalla.

**Corrección:** (1) detalle por fila (fila expandible o `Sheet`) con diff `oldState → newState` legible; (2) filtros de período, usuario y entidad en el servidor con paginación (`ServerPagination`) y el total real en la descripción; (3) no serializar `oldState/newState` hasta abrir el detalle (cargarlos por `id`); (4) `title` en el motivo truncado.

**Novedad:** Nuevo

**Origen:** ADM-06

---

#### UIUX-69 — «Plantillas de correo» vacío no ofrece forma de restaurar las plantillas base (la acción existe pero ninguna pantalla la usa)

**Severidad:** Medium

**Regla incumplida:** A4 (estado vacío con CTA real); Checklist: empty state + real CTA

**Rutas afectadas:** /admin/plantillas

**Archivo y líneas:**
app/(app)/admin/plantillas/template-list.tsx:36-50 (EmptyState: «Restaurar las plantillas base permite volver a enviar…» con CTA «Revisar configuración» → `/admin/configuracion`); app/(app)/admin/plantillas/actions.ts:69 (`seedTemplatesAction`, sin ningún importador: `grep -rn seedTemplatesAction app` → sólo su definición)

**Evidencia:** [ejecución] En la base de auditoría la lista está vacía y la única acción visible es el enlace «Revisar configuración» (captura `qa/reports/uiux-2026-12-03/ADM-plantillas-vacio-desktop.png`; `emptyHints` del crawl: «No hay plantillas de correo activas»). `/admin/configuracion` no contiene nada de plantillas.

**Impacto concreto:** con las plantillas vacías el sistema no envía invitaciones ni recuperaciones (el propio texto lo dice) y el administrador queda sin salida: el botón que debería «restaurar» lleva a otra pantalla.

**Corrección:** CTA «Restaurar plantillas base» que llame a `seedTemplatesAction` (con `ConfirmDialog` si ya hay plantillas personalizadas) y quitar el enlace a configuración; mostrar el mismo botón en la cabecera cuando falten claves.

**Novedad:** Nuevo

**Origen:** ADM-08

---

#### UIUX-70 — Inventario de faena: dos de los cuatro tiles no filtran al subconjunto que cuentan y «Vence» se muestra como fecha ISO cruda

**Severidad:** Medium

**Regla incumplida:** A1 («cada tile enlaza a su subconjunto, no al total»); TB7 (fechas con valor legal en `formatDate`); `app/(app)/AGENTS.md` A6; `AGENTS.md` «Reuse Before Creating» (`KpiCard href`)

**Rutas afectadas:** /admin/inventario-faena

**Archivo y líneas:**
app/(app)/admin/inventario-faena/inventory-list.tsx:146-147 (`onClick={() => setFilters({ vista: null, tipo: null })}` en «En mantención» y «Vencen en 30 días»: sólo limpian el filtro de tipo), 95-100 (`MetricButton` local en vez de `KpiCard`), 183 (`{row.lastMaintenanceAt ?? "—"}` y `{row.expiresAt ?? "—"}` sin `formatDate`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${service.subtotal.toLocaleString("es-CL")}` en vez de `formatCLP`)

**Evidencia:** [ejecución] Tile «Vencen en 30 días» = 3; al pulsarlo la URL sigue en `/admin/inventario-faena` y la tabla pasa de 59 a 59 filas (lo mismo con «En mantención» = 2). Las fechas se leen del DOM como `2027-04-08`, `2026-03-25 / 2027-03-25` y la de «Vence» se parte en dos líneas («2027-04-» / «08») porque la celda no es `nowrap`. Captura: `qa/reports/uiux-2026-12-03/ADM-inventario-faena-tiles-desktop.png`.

**Impacto concreto:** el tile promete «Vencen en 30 días: N» y al pulsarlo lleva a la lista completa; quien busca qué extintores vencen debe revisar fila por fila una columna de fechas `2026-05-12` (formato distinto del resto de la plataforma, `12-05-2026`).

**Corrección:** añadir parámetros `?estado=needs_maintenance` y `?vence=30` a `useUrlFilters`, aplicarlos en `visibleAssets` y marcar el tile activo; reemplazar `MetricButton` por `KpiCard href`/`SummaryBar`; `formatDate` en 183 y `formatCLP` en `[id]/page.tsx:233`.

**Novedad:** Nuevo

**Origen:** ADM-15

---

#### UIUX-71 — Respaldos: la configuración se carga en el cliente y desaparece si falla, la «hora UTC» está mal descrita, los cambios no se auditan y los errores llegan en inglés

**Severidad:** Medium

**Regla incumplida:** DESIGN.md «Estados de UI» (carga/error); Checklist: loading feedback, mutation feedback; Prioridad: correcto comportamiento de negocio (texto que no corresponde al dato); TB3 (`recordAudit`)

**Rutas afectadas:** /admin/backups

**Archivo y líneas:**
app/(app)/admin/backups/backup-settings-form.tsx:69 (`getBackupConfigAction().then(setConfig).catch(() => setConfig(null))`), 108 (`if (!config) return null`), 30-34 (`label: "Hora UTC del backup"`, descripción «0 = medianoche UTC, 3 = madrugada Chile»), 102 (`err.message` del servidor), 147 (`focus:ring-[var(--color-focus-ring)]`, ver ADM-25); app/(app)/admin/backups/page.tsx:33-37 (el servidor ya tiene `backupConfig` y lo pasa sólo a `BackupDestinationsForm`), 62 (enlace «Revisar configuración» → `#backup-settings`); lib/services/backups.ts:245-305 (`updateBackupConfig`: `throw new Error("retentionDays must be 1-365")`, sin `recordAudit`); app/(app)/admin/backups/actions.ts:221-228

**Evidencia:** [ejecución] La descripción literal en pantalla es «Hora del backup diario (0 = medianoche UTC, 3 = madrugada Chile)» (captura `qa/reports/uiux-2026-12-03/ADM-backups-config-desktop.png`): 03:00 UTC son las 23:00–00:00 en Chile (UTC−4/−3), no la madrugada; la madrugada chilena es 06:00–07:00 UTC. [ejecución] En la captura móvil (`qa/reports/uiux-2026-12-03/ADM-backups-mobile.png`, a los ~2 s) la sección «Configuración de respaldos» aún no existe entre las tarjetas de estado y «Destinos de respaldo» y aparece después, desplazando el contenido. [sólo estático] Si la lectura inicial falla, la sección entera desaparece sin mensaje y el enlace de la alerta «Aún no existe un respaldo verificable» apunta a un ancla inexistente; al guardar un valor fuera de rango el usuario ve el texto de excepción inglés (en producción Next lo enmascara a un mensaje genérico); `grep -n recordAudit lib/services/backups.ts` → vacío: cambiar retención (borra respaldos antiguos) o el destino no queda en la bitácora; cada campo se guarda con un botón «Guardar» de 11 px y el mensaje «Guardado» no dice cuál.

**Impacto concreto:** el administrador que quiere el respaldo «en la madrugada» elige 3 y lo programa a medianoche (23:00–00:00 en Chile), no a las 3 de la mañana; bajar «Días de retención» a 1 elimina respaldos sin confirmar ni dejar rastro; con la lectura caída no hay forma de ver ni corregir la política.

**Corrección:** pasar `backupConfig` desde la página (ya cargado en servidor) y quitar el `useEffect`; mostrar la hora en Chile (`HH:mm America/Santiago`) con conversión visible («03:00 UTC = 23:00 en Chile») o guardar la hora local; usar `Field`+`Input`+`Button`; validar en el servidor con mensajes en español y `recordAudit` con `oldState/newState`; `ConfirmDialog` al reducir la retención («Se eliminarán los respaldos de más de N días en la próxima corrida»).

**Novedad:** Nuevo (`BCK-001/002` de `registro-hallazgos.md` tratan de la vigilancia del estado, no de este formulario)

**Origen:** ADM-17

---

#### UIUX-72 — Folios: la serie de guías GDI se muestra como «Año 0» y su «Próximo código» (`GDI-0-0063`) no es el que emite el sistema (`GDI-000063`)

**Severidad:** Medium

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (dato que no corresponde); `AGENTS.md` «Reuse Before Creating» (`generateCode` de `lib/id.ts` es la fuente única); A6

**Rutas afectadas:** /admin/folios

**Archivo y líneas:**
app/(app)/admin/folios/sequence-list.tsx:36-39 (`formatCode` local: sólo `prefix === "SOL"` omite el año), 94,119 (se usa en la tarjeta y en la tabla), 146,178 (el texto de confirmación `<prefijo>-<año>` también usa `year`); lib/id.ts:14-35 (`CONTINUOUS_CODE_PREFIXES = { SOL: 4, GDI: 6 }` y `generateCode` → `GDI-000001`); lib/code-sequences.ts:15,37 (las series continuas se guardan con año 0)

**Evidencia:** [ejecución] En la tabla de /admin/folios la fila `GDI | 0 | 63 | — | GDI-0-0063` (captura `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`, última fila visible): columna «Año» = 0 y código «GDI-0-0063». `generateCode("GDI", 63)` produce `GDI-000063` (`lib/dispatch-guides` usa `nextCodeTx(tx, "GDI")`). Quien abre «Corregir» para GDI debe escribir «GDI-0» para confirmar.

**Impacto concreto:** el administrador que verifica un desfase de folio compara contra un código que el sistema no va a emitir y, al corregir la serie GDI, se le pide teclear un «año 0»; un prefijo continuo nuevo repetiría el error.

**Corrección:** usar `generateCode(prefix, nextValue, year)` en vez de `formatCode`, ocultar la columna «Año» (o mostrar «Serie continua») cuando `isContinuousCodePrefix(prefix)` y pedir como confirmación el prefijo solo; test que compare `formatCode` con `generateCode` para todos los prefijos de `CONTINUOUS_CODE_PREFIXES`.

**Novedad:** Nuevo

**Origen:** ADM-38

---

#### UIUX-73 — Las listas paginadas en servidor ordenan sólo la página cargada, pero la cabecera sugiere un orden global

**Severidad:** Medium

**Regla incumplida:** Checklist: «duplicate/consistent controls» · DESIGN.md Table («aria-sort miente») · app/AGENTS.md Search architecture (`disableInternalSearch` para listas de servidor)

**Rutas afectadas:** `/solicitudes`, `/compras` (registro de OC y cola de pendientes), `/recepcion`

**Archivo y líneas:**
`app/(app)/solicitudes/request-list.tsx:43-55` (`sortable: true` en 7 columnas) + `components/ui/data-table.tsx:230-245` (el sort es `useMemo` sobre `rows`, que son sólo las filas de la página); `app/(app)/compras/oc-list.tsx:16-25`; `app/(app)/compras/pending-purchase-list.tsx:34-45`; `app/(app)/recepcion/recepcion-table.tsx:56-69`.

**Evidencia:** [sólo estático] `DataTable` ordena `filtered` (las filas recibidas) y pagina después; las tres pantallas pasan una sola página (`SOLICITUDES_PAGE_SIZE`, `ORDERS_PAGE_SIZE`, `RECEPCION_PAGE_SIZE`) y `ServerPagination` debajo, con `viewKey` que además persiste `sol_sort`/`oc_sort` en la URL. `components/ui/data-table.types.ts:81-84` documenta `disableSort` justamente porque «la tabla ordenaría solo la página cargada y contradiría el orden del servidor»; Entregas (`deliveries-table.tsx:30-44`, BOD-01) y TI (`asset-table.tsx:52`) ya lo apagaron; estas tres lo dejaron.

**Impacto concreto:** con 163 solicitudes en 7 páginas, ordenar por «Fecha» o «Código» reordena 25 filas y deja la sensación de que ese es el orden de todo; quien busca «la más antigua» o «la de mayor monto» recibe una respuesta falsa sin aviso.

**Corrección:** en la capa compartida, hacer que `DataTable` reciba `serverPaginated` (o se derive de `disableInternalSearch` + `ServerPagination`) y quite `sortable`; para las columnas que sí interesen (Fecha, Urgencia, Total) añadir `?orden=` resuelto en SQL como propone BOD-01. Mientras tanto, `sortable: false` en estas columnas.

**Novedad:** Nuevo (el mismo defecto ya se corrigió en TI: docs/audits/AUDITORIA_MODULO_TI_2026-11-08.md R13, y en Entregas BOD-01)

**Origen:** ADQ-02

---

#### UIUX-74 — Las señales de cabecera («Urgencia crítica», «Facturación pendiente») no existen bajo 1024 px

**Severidad:** Medium

**Regla incumplida:** A1 (cifra accionable) · app/AGENTS.md regla 2 (`headerActions` sólo TopBar de escritorio) · TB6/faena (la tarjeta es la unidad principal)

**Rutas afectadas:** `/solicitudes`, `/compras`

**Archivo y líneas:**
`app/(app)/solicitudes/page.tsx:213,294` y `app/(app)/compras/page.tsx:363` (`headerActions={<HeaderSignals …/>}`); `components/ui/page-header.tsx:96-104` (el bloque móvil sólo pinta `actions`, y es `lg:hidden`); `components/layout/top-bar.tsx:296-300` (`header.actions` en `hidden … lg:flex`); `components/ui/header-signals.tsx:33` («el cuerpo cubre los breakpoints menores»).

**Evidencia:** [ejecución] A 390 px, `/compras` (admin) no muestra ninguna señal (`signals: []`), mientras que a 1440 px muestra «17 Facturación pendiente». `/solicitudes` en 390 px tampoco muestra «Urgencia crítica» aunque la base tiene 4 solicitudes críticas. Capturas: `qa/reports/uiux-2026-12-03/ADQ-02-compras-mobile.png`, `…/ADQ-02-solicitudes-mobile.png`. El comentario de `header-signals.tsx` promete una cobertura que estas dos pantallas no implementan.

**Impacto concreto:** en teléfono y tablet la persona de Compras no ve que hay 17 OC recibidas sin factura (el trabajo que la señal existe para empujar) ni la de Solicitudes que hay urgencias críticas; además `?factura=pendiente` queda sin ninguna vía de entrada visible salvo editar la URL.

**Corrección:** en la capa compartida: que `PageHeader` renderice `headerActions` también bajo `lg` (p. ej. fila bajo el título) cuando es `HeaderSignals`, o que `HeaderSignals` exporte una variante `inline` y las páginas la pongan en el cuerpo `lg:hidden`. Así deja de depender de que cada página recuerde duplicarla.

**Novedad:** Nuevo

**Origen:** ADQ-03

---

#### UIUX-75 — `DocumentChainStrip` (expediente) tiene objetivos táctiles de 17–21 px en las fichas de solicitud, OC y recepción

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 Target Size (Mínimo, 24 px) · app/(app)/AGENTS.md TB6 / DESIGN.md Accesibilidad («targets táctiles de 44×44 en mobile»)

**Rutas afectadas:** `/solicitudes/[id]`, `/compras/[id]`, `/recepcion/[id]`, `/seguimiento?tab=documento`

**Archivo y líneas:**
`components/documents/document-chain-strip.tsx:77-79` (chip `px-1.5 py-0.5 font-mono text-2xs`), `:177-179` («Ver expediente» `text-2xs`, sin `min-h`).

**Evidencia:** [ejecución] Sonda Playwright a 390 px sobre `/compras/EzdPF1-79WLizRlb2SeED`: `REP-2026-0004` 103×21, `OC-2026-0060` 96×21, `REC-2026-0105` 103×21 y «Ver expediente» 72×17. Captura: `qa/reports/uiux-2026-12-03/ADQ-26-compras-detalle-mobile.png`.

**Impacto concreto:** la tira es la forma de saltar entre solicitud → OC → recepción (la respuesta a «dónde está esto en el proceso»); en teléfono, con guantes, hay que acertar a un chip de 21 px o a un enlace de 17 px, y dos chips contiguos están a 4 px de separación.

**Corrección:** en el primitivo, `min-h-11 sm:min-h-6` + `px-2` en los chips y `inline-flex min-h-11 items-center sm:min-h-6` en «Ver expediente»; un cambio en una sola capa arregla las cuatro rutas.

**Novedad:** Nuevo

**Origen:** ADQ-08

---

#### UIUX-76 — La ficha de OC deja la acción siguiente (Emitir, Registrar recepción, Adjuntar factura) bajo todo el contenido en móvil

**Severidad:** Medium

**Regla incumplida:** Test de los 5 segundos / «qué acción se espera de él» · TB6 (vistas de faena)

**Rutas afectadas:** `/compras/[id]` (patrón compartido por `/recepcion/[id]`)

**Archivo y líneas:**
`app/(app)/compras/[id]/page.tsx:644-855` (grid `lg:grid-cols-[minmax(0,1fr)_320px]`: en una columna el `<aside>` con `OcReceptionCta`, `OcInvoiceCta` y `OcActions` queda después de las pestañas); `app/(app)/recepcion/[id]/page.tsx:312-427` (idem).

**Evidencia:** [ejecución] A 390 px, la primera pantalla de una OC cerrada es: título, tira de expediente, «Seguimiento del pedido» con 5 etapas apiladas (≈330 px) y la lista de ítems; ni el estado de la OC (`StateBadge` vive en el aside, `page.tsx:780`) ni el CTA aparecen sin desplazarse. Captura: `ADQ-26-compras-detalle-mobile.png`. (El `RequestProgressPanel` ya acepta `action`: la ficha de solicitud sí pone ahí su CTA, `solicitudes/[id]/page.tsx:576`.)

**Impacto concreto:** la persona de recepción en faena abre la OC desde `/recepcion` y tiene que desplazarse varias pantallas para encontrar «Registrar recepción»; con una OC en borrador, «Emitir OC» queda al final de una lista larga.

**Corrección:** pasar el CTA principal (`OcReceptionCta`/`OcInvoiceCta`) como `action` del `RequestProgressPanel` (como en la ficha de solicitud) o reordenar el aside antes de las pestañas bajo `lg`, y mostrar el `StateBadge` en `PageHeader.actions` (que sí se ve en móvil).

**Novedad:** Nuevo

**Origen:** ADQ-09

---

#### UIUX-77 — Un enlace de recuperación vencido o usado termina en el 404 en inglés de Next, sin salida

**Severidad:** Medium

**Regla incumplida:** Checklist: «empty state + real CTA», «mutation success/error feedback» · A4 · WCAG 3.3.1 (identificación del error) · idioma del producto (es-CL)

**Rutas afectadas:** `/recuperar/[token]`

**Archivo y líneas:**
`app/(auth)/recuperar/[token]/page.tsx:20-21` (`if (!result.valid) notFound()`); no existe `app/not-found.tsx` ni `app/(auth)/not-found.tsx` (`find app -name not-found.tsx` → sólo `app/(app)/not-found.tsx`).

**Evidencia:** [ejecución] `GET /recuperar/token-invalido-123` → 404 con `<title>Plataforma Chome</title>` y cuerpo «404 / This page could not be found.» (estilos de sistema, blanco y negro, sin marca, sin enlace).

**Impacto concreto:** el caso normal de este flujo (el enlace del correo dura poco o se abre dos veces) deja a la persona frente a un error en inglés que parece una caída del sitio; no sabe que debe pedir un enlace nuevo ni dónde.

**Corrección:** reemplazar `notFound()` por un estado propio dentro de `AuthShell` («El enlace venció o ya se usó» + botón «Pedir un enlace nuevo» → `/recuperar` y «Volver a iniciar sesión»), como ya hace `/registro` con `inviteError`; y añadir `app/not-found.tsx` en español para el resto de rutas públicas.

**Novedad:** Nuevo

**Origen:** ADQ-10

---

#### UIUX-78 — `/compras/dte`: la emisión sale como texto ISO, el filtro `tipo` no se ve ni se puede quitar y las filas «Sin vínculo»/«Discrepancia» no dicen qué hacer

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Date Formatting» (`formatDate`) · A2 (chips de filtros activos) · TB3 (una alerta dice qué hacer) · TB6/TB1

**Rutas afectadas:** `/compras/dte` (y su origen, el tile «Notas de crédito de combustible sin aplicar» de `/dashboard`)

**Archivo y líneas:**
`app/(app)/compras/dte/page.tsx:267` (`{r.fechaEmision}` crudo en `TableCell`), `:185,217-224` (el aviso «Mostrando sólo…» existe sólo para `vinculo`, no para `tipo`), `:254-255,272-285` (columnas «Vínculo» y «Discrepancia» sólo con `Badge`, sin enlace a la OC ni acción), `:247-286` (tabla cruda: columnas ocultas bajo `md/lg`, sin `renderMobileCard`); `app/(app)/dashboard/sections/fleet-section.tsx:193-202` (tile «Notas de crédito de combustible sin aplicar» → `?tipo=61`, que lista todas las NC del mes, no las «sin aplicar»).

**Evidencia:** [sólo estático] (en la base de auditoría `/compras/dte` muestra «Sincronización DTE sin configurar», `shots/admin-desktop/compras__dte.jpg`, así que la tabla no se pudo ver en ejecución). `fechaEmision` es la cadena `YYYY-MM-DD` guardada: se pinta «2026-11-04» mientras el resto del módulo usa «04-11-2026» (`formatDate`). Con `?tipo=61` la lista queda filtrada sin ningún rótulo y el empty state sólo dice «Prueba quitando el filtro» sin un control para hacerlo.

**Impacto concreto:** el contador del tablero («3 sin aplicar») y la lista que abre («17 notas de crédito») no cuadran; quien concilia ve una fecha en otro formato y no puede salir del filtro; para una fila «Sin vínculo» no hay camino directo a la OC donde se vincula.

**Corrección:** `formatDate(r.fechaEmision)`; chip «Tipo: Nota de crédito ✕» (mismo patrón que `vinculoLabel`) y el tile con `?tipo=61&vinculo=sin_oc`; en cada fila «Sin vínculo» un enlace «Buscar OC» (hacia `/compras?q=<RUT/folio>`) y en las discrepancias «Revisar factura»; mover la tabla a `DataTable` con `renderMobileCard`.

**Novedad:** Nuevo

**Origen:** ADQ-11

---

#### UIUX-79 — Aprobaciones: los formularios inline no anuncian el error, no usan `Field` y el campo de cantidad mide 28 px; un grupo de 1 ítem ofrece tres vías para aprobar

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «ALWAYS use Field» (label accesible + `error` con `role="alert"`) · Checklist: «mutation success/error feedback», «destructive-action confirmation» · DESIGN.md Accesibilidad (`role="alert"` en errores) · TB4/A5 (una acción, un control)

**Rutas afectadas:** `/aprobaciones`

**Archivo y líneas:**
`app/(app)/aprobaciones/approve-form.tsx:30,53` (`<label>` crudos), `:45` (`className="h-7 w-28"`), `:73` (`<p className="text-xs text-danger …">` sin `role`); `app/(app)/aprobaciones/reason-form.tsx:29,42` (idem); `app/(app)/aprobaciones/request-group.tsx:166-189` («Seleccionar todos» + «Aprobar todos (N)» por grupo) y `item-row.tsx:74-81,137-150` (casilla + «Aprobar» por ítem).

**Evidencia:** [ejecución] Captura `shots/admin-desktop/aprobaciones.jpg`: ocho solicitudes de 1 ítem muestran, cada una, «Seleccionar todos», «Aprobar todos (1)», una casilla del ítem y «Aprobar»/«Rechazar»: tres maneras de hacer lo mismo sobre un único registro. El `Input` de cantidad aprobada mide 28 px también en móvil, donde el resto de la plataforma usa 44. [sólo estático] los mensajes de error del servidor (`approveState.message`, `state.message`) se pintan en un `<p>` sin `role="alert"` ni `aria-live`.

**Impacto concreto:** quien aprueba con un lector de pantalla o en un teléfono con conexión lenta no se entera de que el servidor rechazó la decisión (cantidad inválida, ítem ya decidido) y la fila se queda abierta sin explicación; el campo de 28 px en la acción irreversible de la bandeja es el que más se falla con el pulgar; la redundancia de controles hace dudar qué hace cada casilla.

**Corrección:** `Field` + `Input`/`Textarea` del sistema (hereda `role="alert"`, altura 44 px en móvil); `role="alert"` en los dos `<p>` de error; ocultar «Seleccionar todos» y «Aprobar todos» cuando el grupo tiene un único ítem (la barra en lote y el botón del ítem cubren el caso).

**Novedad:** Nuevo

**Origen:** ADQ-14

---

#### UIUX-80 — Contraseña con espacios al borde: el registro y el restablecimiento la aceptan y el inicio de sesión la recorta, así que la cuenta queda inaccesible

**Severidad:** Medium

**Regla incumplida:** Prioridad: datos/seguridad (integridad de la cuenta) · WCAG 3.3.1 (el sistema debe aceptar lo que el usuario puede volver a escribir)

**Rutas afectadas:** `/login`, `/registro`, `/recuperar/[token]`

**Archivo y líneas:**
`app/(auth)/login/login-form.tsx:47` (`password = String(formData.get("password") ?? "").trim()`), `app/(auth)/registro/register-form.tsx:61-64` (credenciales del auto-login sin `trim`), `lib/validation/masters.ts:64` (`password: z.string().min(8, …)` sin `trim` ni rechazo de espacios), `app/(auth)/registro/actions.ts:92` (`bcrypt.hash(data.password, 12)` sobre el valor crudo).

**Evidencia:** [sólo estático] El registro hashea `"Clave2026 "` tal cual; el login envía `"Clave2026"`. El auto-login posterior al registro usa el valor sin recortar y entra, así que la cuenta parece funcionar hasta la siguiente sesión.

**Impacto concreto:** un usuario cuyo gestor de contraseñas o teclado añade un espacio final queda bloqueado en el segundo ingreso, y el restablecimiento (`/recuperar/[token]`) tiene la misma regla, de modo que puede repetir el bloqueo. Soporte lo ve como «contraseña correcta que no entra».

**Corrección:** una sola regla compartida: o el login no recorta (la contraseña es opaca) o los esquemas (`registerUserSchema` y el de restablecimiento) rechazan/recortan los espacios al borde con un mensaje; añadir una prueba que haga ida y vuelta registro → login con un espacio final.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `login-form.tsx:47` hace `.trim()` de la contraseña; `lib/validation/masters.ts:64` no recorta ni rechaza espacios.

**Origen:** ADQ-15

---

#### UIUX-81 — Facturación: acciones por fila como 3–4 enlaces de texto `text-xs`, la acción de cobro oculta en un menú y los grupos de Cobranza como chips caseros que empujan historial

**Severidad:** Medium

**Regla incumplida:** TB4 («como máximo una acción contextual por fila; Anular/Rechazar al menú») · TB3 (la fila dice qué hacer) · WCAG 2.5.8 · app/AGENTS.md «Navigation and scroll» (`Link` de filtro con `replace`+`scroll={false}`) · components/AGENTS.md (no reimplementar tabs)

**Rutas afectadas:** `/facturacion/propuestas`, `/facturacion/cobranza`, `/facturacion/pendientes`

**Archivo y líneas:**
`app/(app)/facturacion/propuestas/proposal-actions.tsx:95-127` (hasta Observar · Aprobar · Rechazar · Anular · Relacionar, cada uno `<button className="… text-xs …">` sin padding); `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:93-100` (una sola acción de fila, pero tras un `⋯`: «Registrar gestión»/«Registrar pago»); `app/(app)/facturacion/cobranza/page.tsx:89-103,253-285` (`GroupChip` local: `<Link>` sin `replace` ni `scroll={false}`, descripción sólo en `title`); `app/(app)/facturacion/pendientes/page.tsx:183-209` (columna «Situación» = «Sin propuesta», sin verbo ni enlace «Crear propuesta» por fila).

**Evidencia:** [sólo estático] Una propuesta `in_review` con un usuario que puede revisar, aprobar y anular muestra cuatro verbos en una línea de 12 px (aprox. 16 px de alto) entre los que está «Anular», contiguo a «Aprobar». [ejecución] En `/facturacion/cobranza` a 390 px los chips de grupo miden 33 px de alto (`Todas131` 83×33, `Vencidas129…` 179×33) y la lista de 131 filas no tiene ningún verbo visible; la guía de qué hacer con cada grupo («Requiere resolución antes de insistir», «hay que hacer seguimiento») sólo está en `title`/bajo el chip activo.

**Impacto concreto:** el aprobador de propuestas puede pulsar «Anular» creyendo pulsar «Aprobar» (blancos de 16 px y 12 px de separación); el cobrador no ve «Registrar gestión» en ninguna fila sin abrir un menú y tampoco qué corresponde (llamar, insistir) en cada situación; en Pendientes de facturar, cada línea acaba en «Sin propuesta» sin llevar a crearla (el botón único está en la cabecera, sin pre-llenar contrato ni período).

**Corrección:** `RowActions` con el resto de transiciones y una sola acción primaria visible según estado («Enviar a revisión», «Aprobar», «Registrar gestión»); `Link` del chip con `replace scroll={false}` o, mejor, `StageTabs`/`SegmentedControl` del sistema con los contadores sobre la pestaña; en Pendientes un «Crear propuesta» por fila que abra `ProposalDialog` con cliente/contrato/período cargados.

**Novedad:** Nuevo

**Verificación del agente principal:** El rastreo (axe, WCAG 2.2 `target-size`, impacto «serious») marcó 2 nodos de `/facturacion/propuestas` en escritorio: los verbos de fila `text-xs` descritos aquí.

**Origen:** ADQ-18

---

#### UIUX-82 — Seguimiento: el botón «Más filtros» no lleva contador, los controles miden 36 px en móvil y la hoja de filtros es una copia del patrón de `FilterToolbar`

**Severidad:** Medium

**Regla incumplida:** A2 («Más filtros» **con contador de activos») · components/AGENTS.md («Reuse Before Creating») · DESIGN.md Accesibilidad (44 px en móvil)

**Rutas afectadas:** `/seguimiento` (pestaña Solicitudes)

**Archivo y líneas:**
`app/(app)/seguimiento/_components/consolidated-filters.tsx:244-254` (`<Button …>Más filtros</Button>` sin `activeCount`), `:208-217,228,249` (`h-9`, `w-56`, `w-48` fijos, sin `h-11 sm:h-8` como el resto), `app/(app)/seguimiento/_components/consolidated-filters-advanced.tsx:55-56` (Sheet propio); el primitivo ya trae el patrón: `components/ui/filter-toolbar.tsx:86-98` (`overflowFilters` + `activeCount` + `aria-label` «Más filtros (N activos)», lo usan `/facturacion/facturas` y otras).

**Evidencia:** [sólo estático] Con categoría, proveedor, solicitante, fechas y «sólo pendientes» dentro de la hoja, el botón sigue diciendo «Más filtros»; el único aviso son los chips bajo la barra (que también viven en una barra de 4 controles + exportar). Los `Select` de faena y estado tienen ancho fijo (`w-56`, `w-48` = 416 px sumados) y 36 px de alto: en 390 px envuelven y quedan bajo el objetivo táctil del sistema.

**Impacto concreto:** quien vuelve a la pantalla con 3 filtros ocultos tras «Más filtros» no sabe que está viendo un subconjunto salvo que lea los chips; los controles de la barra son más bajos que los del resto de las listas de Adquisiciones.

**Corrección:** reemplazar la barra por `FilterToolbar` con `overflowFilters={<ConsolidatedFiltersAdvanced …/>}` y `activeCount` (como `invoice-filters.tsx`), con `h-11 sm:h-8` en los controles.

**Novedad:** Nuevo

**Origen:** ADQ-23

---

#### UIUX-83 — «Registrar movimiento» muestra el error crudo del navegador («Failed to fetch») y no ofrece reintentar al cargar los productos de la faena

**Severidad:** Medium

**Regla incumplida:** punto 8 del encargo (mala conectividad; lenguaje claro); DESIGN.md «Estados de UI» (Error = causa + reintentar)

**Rutas afectadas:** `/bodega`

**Archivo y líneas:**
`app/(app)/bodega/movement-sheet.tsx:144-164,320-324`

**Evidencia:** [sólo estático]
```
.catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "No se pudieron cargar las opciones") })
…
{error && ( <p …><Warning size={14} aria-hidden /> {error}</p> )}
```
Sin red, `fetch` rechaza con `TypeError: Failed to fetch` y ese texto en inglés es lo que se pinta; no hay botón «Reintentar» (hay que volver atrás y elegir otra vez la tarea, o cerrar y reabrir la hoja). Hoy `err.message` también deja pasar el mensaje del servidor tal cual.

**Impacto concreto:** el bodeguero no entiende qué falló ni qué hacer; sin señal, abre y cierra la hoja repetidamente.

**Corrección:** mapear el rechazo de red a «Sin conexión: no se pudieron cargar los productos de {faena}. Revisa la señal e inténtalo de nuevo.» con un botón `Reintentar` (que repita el `fetch` sin cambiar de tarea); reutilizar el detector `isOfflineFailure` de `use-operation.ts`.

**Novedad:** Nuevo

**Origen:** OPE-04

---

#### UIUX-84 — «Documentos de bodega» muestra el producto sin talla y repite la clave React `productName` en el detalle del conteo

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos / trazabilidad; consistencia con `/bodega` (`sizedName`); clave de lista única

**Rutas afectadas:** `/bodega/documentos`

**Archivo y líneas:**
`app/(app)/bodega/documentos/documents-table.tsx:98-99,128-130,181`; `lib/services/stock-documents.ts:175,206` (`product_name` crudo); `app/(app)/bodega/documentos/page.tsx:60-72` (no aplica `getProductAttributesByIds`/`formatVariantProductName`, que sí aplican `bodega/page.tsx:302-309` y la trazabilidad por trabajador)

**Evidencia:** [BD+estático] `select name,count(*) from products group by name having count(*)>1` → 42 nombres con variantes (p. ej. «Botín VFlex V81 Evalight» ×22, «Botin V-Flex Mujer Nobuck» ×13). `documents-table.tsx:128`: `<TableRow key={item.productName} …>`.

**Impacto concreto:** un ajuste, baja o conteo de una familia con tallas se lee «Botín VFlex V81 Evalight · dañado en faena» sin decir qué talla salió del stock; en el detalle de un conteo, 22 filas con el mismo nombre comparten `key` (aviso de React y filas que se re-usan mal al reordenar) y no se distingue cuál difiere.

**Corrección:** resolver el nombre con talla en el servicio (`listStockDocuments`/`getStockCountDetail` → `formatVariantProductName`) igual que el resto de Bodega, y usar `productId` como clave.

**Novedad:** Nuevo

**Origen:** OPE-08

---

#### UIUX-85 — Conteo físico: la cifra que se teclea en el teléfono mide 32 px (la regla es ≥ 44 px) porque la clase local pisa el alto del primitivo

**Severidad:** Medium

**Regla incumplida:** TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil); WCAG 2.2 2.5.8 (mínimo 24 px, aquí cumple) y objetivo de faena de 44 px

**Rutas afectadas:** `/bodega` (Registrar movimiento › Conteo físico)

**Archivo y líneas:**
`app/(app)/bodega/physical-inventory-panel.tsx:140` (buscador `className="h-8 pl-8 text-xs"`) y `:192-202` (`<Input … name="countedQuantity" className="h-8 text-right tabular-nums" />`); `components/ui/input.tsx:25` (el primitivo es `h-11 sm:h-[34px]`)

**Evidencia:** [estático] `className="h-8 text-right tabular-nums"` sin prefijo `sm:` → `twMerge` deja ganar `h-8` en todos los anchos. El conteo repite este input por cada producto (decenas por faena) en una grilla `grid-cols-[minmax(0,1fr)_92px_72px]`.

**Impacto concreto:** la tarea más repetitiva del bodeguero —tocar una fila y teclear la cantidad contada— se hace con un campo de 32 px de alto y 92 px de ancho, con guantes o con el teléfono en la otra mano; los toques caen en la fila vecina.

**Corrección:** `h-11 sm:h-8` en ambos (el patrón que ya usan `BodegaFilters` y `GuideFilters`: `h-11 … sm:h-8`) y `inputMode="decimal"` según `quantityStep`.

**Novedad:** Nuevo

**Origen:** OPE-21

---

#### UIUX-86 — Bodega en el teléfono: pestañas de 35 px, chips de cobertura de 32 px, menú de fila de 22–41 px de ancho y nombre del producto de 19 px de alto

**Severidad:** Medium

**Regla incumplida:** TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil; vistas de faena: la tarjeta es la unidad principal); WCAG 2.2 2.5.8

**Rutas afectadas:** `/bodega`, `/bodega/documentos` (las pestañas), `/bodega?vista=kardex`

**Archivo y líneas:**
`app/(app)/bodega/bodega-view-tabs.tsx:76-81` (`px-3.5 pb-2.5 pt-1 text-sm`, sin `min-h-11`); `components/charts/share-bar.tsx:97` (`min-h-8` sin variante móvil: leyenda «7 a 30 días 1», «Sin consumo 109»…, usada por `stock-coverage-strip.tsx:94`); `app/(app)/bodega/stock-row-menu.tsx:41-48` (`h-11 w-11` sin `shrink-0` dentro de `flex items-start justify-between` con un bloque `min-w-0`); `app/(app)/bodega/stock-table.tsx:276-292` (`ProductName`: enlace `inline-flex … text-sm` sin altura mínima)

**Evidencia:** [ejecución] crawl propio, admin 390×844, `/bodega` (237 blancos < 44 px): `Stock 57x35`, `Movimientos724 125x35`, `Documentos 98x35`; `7 a 30 días1 94x32`, `Más de 30 días14 122x32`, `Datos insuficientes10 143x32`, `Sin consumo109 119x32`; `Acciones para Filtro Activex… 22x44`, `… 24x44`, `… 41x44` (el botón «⋯» se encoge hasta el ancho del ícono); nombre del producto `Barbiquejo Gancho Plastico C/Mentonera 238x19`, `Guante Cabritilla Activex con Forro 204x19`; en el kárdex móvil (`/bodega?vista=kardex`, 25 tarjetas) el enlace al documento `EntregaENT-2026-0240 106x31`, `RecepciónREC-2026-0099 106x31`, `Guía de despachoGDI-000053 108x31` (`kardex-table.tsx:46-79`).

**Impacto concreto:** en la bodega el teléfono es el dispositivo; el menú «⋯» de cada producto (Ajustar, Dar de baja, Entregar, Ver movimientos) mide 22–41 px de ancho y el enlace que lleva al kárdex del producto 19 px de alto: con guantes se falla y se abre otra fila. Las pestañas Stock/Movimientos/Documentos, que cambian de vista, miden 35 px.

**Corrección:** `min-h-11 sm:min-h-0` en las pestañas y en el `itemClass` de `ShareBar` (primitivo compartido; arregla Panel, Guías y Stock), `shrink-0` en el botón del menú de fila y `min-h-11 inline-flex items-center` en `ProductName` bajo `md`.

**Novedad:** Nuevo

**Origen:** OPE-30

---

#### UIUX-87 — `/bodega/guias`: en el teléfono la primera guía por confirmar queda a 1.158 px, bajo dos gráficos de análisis y tres filas de filtros

**Severidad:** Medium

**Regla incumplida:** A3 (la página es la lista), test de los 5 segundos, TB6 (en vistas de faena la tarjeta es la unidad principal)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/page.tsx:148-163,165-188` (`GuideFilters` → `GuideCharts` → tabla); `app/(app)/bodega/guias/guide-charts.tsx:70-130`

**Evidencia:** [ejecución] admin, 390×844, `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` y sonda propia (`article` de la primera guía: `top = 1158 px`, viewport 844): título, descripción de 3 líneas, buscador, tres selects/fechas en 3 filas, el gráfico «Cuánto tardan los destinos en confirmar» (~480 px) y «Antigüedad de las guías por confirmar» ocupan toda la primera pantalla y media. En escritorio (`shots/admin-desktop/bodega__guias.jpg`) la tabla arranca a y=553.

**Impacto concreto:** la tarea del supervisor de faena es confirmar lo que llegó; abre la pantalla y no ve ninguna guía hasta desplazar ~1,4 pantallas. Los gráficos (mediana y P90 por destino) son para la oficina.

**Corrección:** en móvil poner la lista antes que los gráficos (o plegar «Análisis» en un `<details>` cerrado) y dejar la tira de antigüedad como filtro de la lista; mantener el orden actual desde `lg`.

**Novedad:** Nuevo

**Origen:** OPE-32

---

#### UIUX-88 — Una carga «pendiente» no se puede reintentar ni ver: sólo hay un contador gris de 14 px y el formulario se reinicia

**Severidad:** Medium

**Regla incumplida:** Interfaces de terreno (estados pendiente/error/reintento; que nada se pierda al fallar la red); A4/feedback de mutación (checklist: «mutation success/error feedback»)

**Rutas afectadas:** `/tae`

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:122-136` (`syncPending` sólo corre al abrir y al cambiar `online`), `app/(public)/tae/tae-form.tsx:196` (único indicador), `components/combustibles/field-load/field-load-wizard.tsx:248-251` (toast + `startOver()`), `app/(public)/tae/tae-outbox.tsx` (sólo lista las `failed`)

**Evidencia:** [ejecución] Sin red se envía una carga: vuelve a «Paso 1 de 6» con un toast y la única huella es «Sin conexión · 1 pendiente(s)» en `text-sm` gris bajo el título (`CMB1-tae-offline-encolada-t6-mobile.png`). Al volver la red con el servidor respondiendo 503 el encabezado pasa a «Conectado · 1 pendiente(s)» y se contaron **0** botones de reintento (`getByRole('button', {name:/enviar ahora|reintentar/i})`): `CMB1-tae-pendiente-503-mobile.png`. `grep` de `setInterval|visibilitychange|Enviar ahora` en la PWA: sin resultados; el único reintento es el evento `online`, la apertura y la sincronización en segundo plano del service worker (no existe en Safari/iOS).

**Impacto concreto:** tras un 503 o una caída del servidor con el teléfono «conectado» la carga queda en la cola indefinidamente y el trabajador no puede saberlo ni empujarla; en iOS la cola sólo se vacía al reabrir la app. Cada carga encolada lleva 4 fotos que ocupan el almacenamiento del teléfono sin que nadie lo vea.

**Corrección:** en `TaeForm` una franja visible (no sólo texto) cuando `pendingCount > 0`: «N cargas sin enviar» con botón `Enviar ahora` (llama a `syncPending`) y reintento automático cada 30–60 s mientras `navigator.onLine`; tras encolar, mostrar una pantalla de confirmación «Guardada en este teléfono, falta enviarla» en vez de volver al paso 1; listar las pendientes en `TaeOutbox` con fecha y equipo.

**Novedad:** Nuevo

**Origen:** CMB1-02

---

#### UIUX-89 — Interruptor «Activa» de las reglas de detección: sin manejo de fallo de red (queda bloqueado mostrando un estado que no se guardó) y sin confirmación

**Severidad:** Medium

**Regla incumplida:** Checklist: «mutation success/error feedback» y «destructive-action confirmation»; Prioridad: integridad de datos; `useOperation` (AGENTS.md, patrón de formularios)

**Rutas afectadas:** `/combustibles/ajustes/reglas` (también `/combustibles/anomalias/reglas` por redirección)

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/reglas/rule-catalog.tsx:34-44` (función `toggle` con `await` sin `try/finally`), `:85` (`Switch`)

**Evidencia:** [sólo estático — el servidor de pruebas :3180 se cayó antes de poder abortar la Server Action desde el navegador] el código hace `setPendingId(row.id); setShown(...next); const result = await setAnomalyRuleStatusAction(...)` y recién después `setPendingId(null)`. `useOperation` (`lib/hooks/use-operation.ts:92-107`) existe justamente para capturar la excepción de red; esta función la saltea. Si la Server Action no llega al servidor, la promesa rechaza: no se ejecuta `setPendingId(null)` ni el rollback de `shown`.

**Impacto concreto:** el supervisor desactiva una regla en una faena con mala señal; el interruptor queda deshabilitado y mostrando «inactiva» aunque el servidor nunca lo recibió (hasta recargar), y la regla sigue abriendo —o dejando de abrir— casos sin que nadie lo sepa. Además desactivar una regla de detección no pide confirmación ni motivo (ver CMB1-04).

**Corrección:** reemplazar el manejador manual por `useOperation({ feedback: "toast" })` (`run(() => setAnomalyRuleStatusAction(...), undefined, rollback)`), como ya hacen `mandantes-table.tsx` y `equipment-families-table.tsx`; desactivar (no activar) pasa por `ConfirmDialog`.

**Novedad:** Nuevo

**Origen:** CMB1-03

---

#### UIUX-90 — «Vincular» una patente, equipo o faena en la ficha de un archivo importado: `Select` sin búsqueda ni identidad, sin confirmación y con efecto permanente

**Severidad:** Medium

**Regla incumplida:** Checklist: «destructive-action confirmation» y «terminology consistency»; Prioridad: integridad de datos; TB1 (vehículos con `VehicleIdentity`); components/AGENTS.md (primitivos compartidos: `OptionSelect`/`Combobox` existen)

**Rutas afectadas:** `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta` y `planilla`)

**Archivo y líneas:**
`app/(app)/combustibles/importar/batch-detail-actions.tsx:35-43` (`LinkPlateForm`), `app/(app)/combustibles/importar/operaciones/batch-detail-actions.tsx:35-43,70-78` (`LinkOperationVehicleForm`, `LinkOperationWorksiteForm`), `app/(app)/combustibles/actions-consumos.ts:526-560` (la acción actualiza todos los registros del lote **y** inserta un `fuelProviderMappings` activo para los reportes futuros)

**Evidencia:** [sólo estático] `SelectItem` = `{v.plate}` solamente (sin código interno ni tipo de equipo); lista completa de equipos del alcance en un `Select` de Radix sin búsqueda; `aria-label="Elegir vehículo…"` idéntico en todas las filas de «Patentes sin vincular» (el nombre no dice de qué patente es); el botón `Vincular` ejecuta directamente. El texto de la sección dice «quedan vinculadas para los próximos reportes» (`tarjeta-detail.tsx:83`).

**Impacto concreto:** vincular mal una patente a otro equipo reasigna litros y rendimiento de todo el lote y queda como mapeo vigente para los siguientes reportes de Copec; no hay confirmación y la única salida es revertir el archivo entero.

**Corrección:** reemplazar el `Select` por el `Combobox`/`OptionSelect` compartido con búsqueda y opción «código · patente · tipo» (`VehicleIdentity`), poner la patente en el `aria-label` («Equipo para la patente AB1234») y pasar «Vincular» por `ConfirmDialog` que diga «Todas las cargas de AB1234 de este archivo y los reportes futuros irán a EQ-012».

**Novedad:** Nuevo

**Origen:** CMB1-05

---

#### UIUX-91 — Revisión de Copec: lista truncada a 25 sin decirlo (hay 92 abiertas), sin agrupar y de a una con diálogo y motivo obligatorio

**Severidad:** Medium

**Regla incumplida:** A4/A2 (lista sin contador ni paginación); Checklist: «loading/empty states… discoverability»; Prioridad: negocio (el barrido de Copec no avanza hasta decidir)

**Rutas afectadas:** `/combustibles/fuentes`

**Archivo y líneas:**
`lib/combustibles/copec-sync.ts:164` (`listOpenCopecRejections({ limit: 25 })`), `app/(app)/combustibles/fuentes/copec-period-review.tsx:96-122` (una tarjeta por fila, sin total, sin «ver más»), `:126-190` (dos `ConfirmDialog` con motivo obligatorio, uno por cada fila decidida)

**Evidencia:** [ejecución] base mock: `select count(*) from fuel_provider_rejections where status='open'` = 92; la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra ~25 tarjetas casi idénticas («La tarjeta TAE 1-242269-00258-9-8 no tiene estanque activo para Diésel» repetida 9 veces para una misma tarjeta) cada una con «Marcar revisada». Nada dice «25 de 92».

**Impacto concreto:** quien revisa no sabe que hay 67 filas más ni que 9 de las 25 son el mismo problema (una sola tarjeta sin estanque); decide una por una, cada vez con un motivo escrito, y la lista se rellena sola al cerrar.

**Corrección:** encabezar con el total («92 filas por revisar») y paginar; agrupar por causa y tarjeta/patente («Tarjeta 1-242269-00258-9-8 · 9 cargas · sin estanque activo») con una sola decisión y un solo motivo para el grupo; enlazar a la corrección real (asignar la tarjeta a un estanque).

**Novedad:** Nuevo

**Origen:** CMB1-09

---

#### UIUX-92 — Los importadores de Combustible traen tres zonas de carga propias, duplicando `FileDropzone`, y las dos primeras no muestran el foco del teclado

**Severidad:** Medium

**Regla incumplida:** components/AGENTS.md y AGENTS.md raíz («Reuse Before Creating»); WCAG 2.2 2.4.7 (foco visible) y 2.1.1 (teclado); DESIGN.md § Accesibilidad («Foco: `:focus-visible` … aplicado de forma consistente»)

**Rutas afectadas:** `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`, `/combustibles/fuentes?agregar=telemetria|surtidor` (y su puente `/combustibles/control/importar`), `/combustibles/fuentes?agregar=facturas`

**Archivo y líneas:**
`app/(app)/combustibles/importar/import-wizard-primitives.tsx:73-120` (`ImportFileDropzone`, que además usan los diálogos de telemetría y surtidor en `control/importar/import-wizard.tsx:145-153`: `<label>` + `<input className="sr-only">` sin `focus-within`/`has-[:focus-visible]`), `app/(app)/combustibles/import-fuel-modal-upload.tsx:23-55` (otra copia, `label` sin estilo de foco y `<input>` sin `aria-label`); existe `components/ui/file-dropzone.tsx:54-72`, cuyo comentario explica justo este arreglo («El anillo de foco se pinta acá con `has-[:focus-visible]` porque el input que recibe el foco es visualmente oculto»)

**Evidencia:** [ejecución] en `/combustibles/fuentes/agregar/tarjeta`, con el `input[type=file]` enfocado por teclado (`:focus-visible` verdadero): `getComputedStyle(label).outlineStyle = "none"` y `boxShadow = "none"`; el único contorno es el del propio `input`, que es `sr-only` (1 px recortado) y no se ve. [sólo estático] la copia de `import-fuel-modal-upload.tsx` tampoco define `outline`/`ring` al enfocar.

**Impacto concreto:** quien navega con teclado llega al control de subir archivo sin ver dónde está en cuatro de los cinco importadores (tarjeta, planilla, telemetría/surtidor y facturas); sólo el de sellos tiene su propia copia con `focus-within` (`tae-import-report-form.tsx:106`), así que «Agregar datos» se comporta distinto según el tipo de archivo.

**Corrección:** borrar `ImportFileDropzone` y `UploadStep` y usar `FileDropzone` de `components/ui` (acepta `accept`, `description`, `id`), ampliándolo con el estado de error y el nombre del archivo que hoy dan las copias; cada importador (`ImportWizard`, `OperationsImportWizard`, `ControlImportWizard`, `ImportFuelLoadsModal`) pasa a la misma pieza.

**Novedad:** Nuevo (el mismo defecto del primitivo `components/ui/file-dropzone.tsx` se reportó en `docs/audits/AUDITORIA_INTEGRAL_CHOME_2026-09-12.md` y allí está corregido; las copias locales de Combustible no)

**Origen:** CMB1-11

---

#### UIUX-93 — «Importar facturas en Excel» crea vehículos, proveedores y faenas sin decir cuántos y con colores literales, fechas ISO y mensajes de error crudos

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos; prompt de auditoría («importaciones: confirmación y resumen del efecto»); DESIGN.md (tokens, no hay dark mode); A6 (fechas con `formatDate`, siglas con título)

**Rutas afectadas:** `/combustibles/fuentes?agregar=facturas`

**Archivo y líneas:**
`app/(app)/combustibles/import-fuel-modal-preview.tsx:70-79` (casilla «Crear automáticamente vehículos y proveedores faltantes» sin cuenta), `:84-135` (opciones «Crear faena «X»» y «Omitir estas filas» en un `Select`), `:226` (`{l.loadDate}` ISO), `:209` («Serv.» sin título), `:239-242` (`toLocaleString`), `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`), `app/(app)/combustibles/import-fuel-modal.tsx:100,154` (`toast.error(\`Error al importar: ${err.message}\`)`)

**Evidencia:** [sólo estático] la casilla de «crear» y el `Select` de faenas son lo que decide si el import crea registros maestros, pero la vista previa sólo dice «N cargas», «Errores» y «Duplicados»; en el importador de planilla la misma casilla sí lleva la cuenta («Crear automáticamente los N vehículos sin catálogo»). `bg-blue-50` y las variantes `dark:` son colores literales fuera de los tokens (la plataforma es sólo clara). Al fallar la red el aviso queda «Error al importar: Failed to fetch».

**Impacto concreto:** quien confirma un Excel de facturas no sabe cuántos vehículos, proveedores o faenas nuevos va a crear en el catálogo (datos que luego no se pueden revertir desde «Archivos importados»); el mensaje de red en inglés no le dice qué hacer.

**Corrección:** calcular en la vista previa «Se crearán N vehículos, M proveedores y K faenas» (misma lógica que ya recorre `loads`) y mostrarlo junto al botón de confirmar; reemplazar el aviso azul por `Callout tone="info"`; `formatDate(l.loadDate)`, `formatQty`/`formatCLP`; traducir el fallo de red a «No se pudo enviar el archivo. Revisa la conexión e inténtalo de nuevo».

**Novedad:** Nuevo

**Origen:** CMB1-14

---

#### UIUX-94 — Ajustes: las tablas de Puntos de carga y Reglas (`min-w-[860px]`) no caben en el área de contenido a 1440 px: el botón «Generar QR» queda cortado y hay scroll horizontal; ninguna de las tablas de Ajustes tiene versión de tarjetas en móvil

**Severidad:** Medium

**Regla incumplida:** Checklist: «responsive overflow and clipping»; app/(app)/AGENTS.md TB6 y DESIGN.md § Mobile («`renderMobileCard` en tablas»); WCAG 2.2 1.4.10

**Rutas afectadas:** `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas` (desbordan en escritorio); `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/familias` (sin tarjetas en móvil)

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/layout.tsx:29-33` (columna de submenú `md:w-72` + `PageContainer` con su propio `px-8` dentro de `flex-1`), `ajustes/puntos-de-carga/loading-points-panel.tsx:97` (`<Table className="min-w-[860px]">`), `ajustes/reglas/rule-catalog.tsx:61` (`min-w-[860px]`), `:101` (tabla «Avanzado» `min-w-[680px]`); las cinco tablas usan `TableRoot`/`Table` crudos, no `DataTable` con `renderMobileCard`

**Evidencia:** [ejecución] `crawl.ndjson` a 1440×900: `/combustibles/ajustes/puntos-de-carga` → `tables[0].scrollWrapper = {scrollW: 860, clientW: 838}` y `/combustibles/ajustes/reglas` → `{scrollW: 860, clientW: 838}`; la captura `shots/admin-desktop/combustibles__ajustes__puntos-de-carga.jpg` muestra «Generar QR» recortado en el borde derecho de todas las filas. [ejecución] a 390×844 (`qa/reports/uiux-2026-12-03/CMB1-ajustes-puntos-mobile.png`): la tabla mide 860 px dentro de 356 px, así que sólo se ven «Punto de carga», «Faena» y «Tipo»; «Estanque» y «Generar QR» quedan fuera de pantalla; el submenú de Ajustes es una fila de 1492 px dentro de 390 px donde la sección actual («Puntos de carga y QR») ni siquiera está a la vista. [sólo estático] en las otras cuatro tablas el código tampoco ofrece tarjetas.

**Impacto concreto:** a 1440 px (el escritorio habitual) la acción principal de cada fila de Puntos de carga está parcialmente fuera de la tabla y obliga a desplazar; en el teléfono la jefatura que revisa reglas o medios lee tablas de 6–7 columnas con scroll lateral.

**Corrección:** bajar los `min-w` a lo que de verdad caben (≈ 780 px) o quitar columnas (CMB1-15); reducir el submenú de Ajustes a pestañas horizontales bajo 1536 px (el componente móvil ya existe en `AjustesNav`) para devolver 288 px al contenido; `DataTable` + `renderMobileCard` (identidad + una señal + dos datos) en las cinco tablas.

**Novedad:** Nuevo

**Origen:** CMB1-16

---

#### UIUX-95 — PWA de terreno: el conductor (y el supervisor) de la carga anterior reaparecen como «Verificado» en la carga siguiente

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos (atribución de la carga); interfaces de terreno (que el dato no se arrastre sin que la persona lo note)

**Rutas afectadas:** `/tae`

**Archivo y líneas:**
`components/combustibles/field-load/use-field-identity.ts:40-56` (`loadCached` lee `getTaeIdentity(scopeKey, role)` y `onMatched` guarda la última verificación), `lib/hooks/use-rut-identity.ts:47-53` (al montar, `loadMatched()` fija `matched`), `components/combustibles/field-load/payload.ts:36-40` (`driverWorkerId: driver.matched?.id`, `manualIdentity: !driver.matched || !supervisor.matched`), `components/combustibles/field-load/field-load-wizard.tsx:205-221` (`startOver` limpia el estado en memoria, no el caché de IndexedDB)

**Evidencia:** [sólo estático — el servidor de pruebas se cayó antes de ejecutar la reproducción] la clave del caché es `identity:<faena>:<punto>:<rol>`: cada vez que se abre la PWA (nueva carga) el paso «Personas» parte con el conductor y el supervisor de la última verificación hecha en ese teléfono, y la carga viaja con su `workerId` y **sin** la marca `manualIdentity`, es decir, sin el aviso de revisión que sí genera escribir el nombre a mano.

**Impacto concreto:** en un surtidor donde cada equipo trae un conductor distinto, un operador apurado toca «Siguiente» y la carga queda atribuida, como verificada, al conductor anterior; el supervisor de la revisión no ve ninguna alerta.

**Corrección:** restaurar del caché sólo cuando no hay red (que es lo que dice el comentario del hook: «reutilizable offline»), o mostrarlo como sugerencia («¿Es Juan Pérez? Sí / Cambiar») en vez de «Verificado»; no restaurar el conductor y sí, con confirmación, el supervisor del turno.

**Novedad:** Nuevo

**Origen:** CMB1-17

---

#### UIUX-96 — `Switch` compartido: objetivo de 36×20 px y sin indicador de foco de teclado (22 interruptores en Reglas de detección; también los de los diálogos de Integraciones)

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 (tamaño mínimo 24×24 px) y 2.4.7 (foco visible); DESIGN.md § Accesibilidad («Foco: `:focus-visible` con outline 2px … aplicado de forma consistente»; «Targets táctiles de 44×44 px en mobile»); components/AGENTS.md (arreglar en el primitivo)

**Rutas afectadas:** `/combustibles/ajustes/reglas` (22 filas), `/combustibles/ajustes/integraciones` (interruptor «Actualización diaria» dentro de «Configurar Copec/VisionLink», `components/admin/integration-settings-dialog.tsx:180-185`); el primitivo lo usa además cualquier pantalla que importe `components/ui/switch.tsx` (no verificadas fuera de esta área)

**Archivo y líneas:**
`components/ui/switch.tsx:21-45` (`<label className="… h-5 w-9 …">` con `<input className="sr-only">`, sin `focus-within`/`has-[:focus-visible]`; es un `checkbox`, sin `role="switch"`)

**Evidencia:** [ejecución] en `/combustibles/ajustes/reglas`, medido con Playwright: tamaño del `label` = 36×20 px; con el `input` enfocado por teclado (`:focus-visible` verdadero) `outlineStyle = "none"` y `boxShadow = "none"` en el `label`. El `input` es `sr-only` (1 px), así que su contorno no se ve.

**Impacto concreto:** al pasar con Tab por la lista de 22 reglas no se ve cuál está enfocada; en el teléfono el interruptor de 20 px de alto se acierta mal (y, según CMB1-03/04, una pulsación errónea desactiva una regla de detección sin confirmación).

**Corrección:** en `Switch`, `has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-primary)]` y un área táctil de ≥ 44 px bajo `sm` (padding o `min-h-11`) con la pista visual de 36×20 dentro; exponerlo como `role="switch"` con `aria-checked`.

**Novedad:** Nuevo

**Origen:** CMB1-22

---

#### UIUX-97 — Las frases de periodo salen sin preposición: «Aún no hay cargas diciembre»

**Severidad:** Medium

**Regla incumplida:** A4 (estados vacíos en lenguaje de usuario) / terminología consistente (Checklist: «terminology consistency»)

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/cargas/tarjetas`, `/combustibles/pagos`, `/combustibles/revisar?vista=decididas` (verificadas en ejecución Cargas y Facturas; Tarjetas Copec y «Decididas» sólo en código)

**Archivo y líneas:**
`app/(app)/combustibles/cargas/cargas-workbench.tsx:113`, `:116`, `:138`; `app/(app)/combustibles/cargas/tarjetas/page.tsx:207`; `app/(app)/combustibles/pagos/page.tsx:106`, `:130`; `app/(app)/combustibles/revisar/page.tsx:239`

**Evidencia:** `title={`Aún no hay cargas ${period.inLabel}`}` (cargas-workbench.tsx:138). `ResolvedFuelPeriod.inLabel` es «sin preposición» (así lo documenta `lib/combustibles/cargas-attention.ts:45-49`, que ya corrigió este mismo defecto en la tira de atención poniendo `en ${inLabel}`). [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png`: «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: «No hay facturas diciembre». En la lista con datos el contador dice «340 cargas octubre · mostrando 1 a 50» (línea 116; `CMB2-cargas-nov-desktop.png`) y el resumen de Facturas «Se facturaron 34 facturas por $9.668.510 octubre, a $1.540 por litro» (línea 106; `CMB2-pagos-nov-desktop.png`); en «Decididas» (sólo código) saldría «Lo que se decidió octubre.».

**Impacto concreto:** es el texto de la lista principal del módulo (cada carga/factura/decisión, todos los meses) y del estado vacío que explica por qué no hay filas. Se lee como error de tipeo y resta confianza en cifras monetarias.

**Corrección:** un solo helper en `lib/combustibles/period` (p. ej. `inPeriod(period)` → `en ${inLabel}`) y usarlo en estos 7 sitios; o exponer `ResolvedFuelPeriod.inPhrase` con la preposición incluida. Añadir un test que renderice «Aún no hay cargas en diciembre» y «N cargas en octubre».

**Novedad:** Nuevo

**Origen:** CMB2-01

---

#### UIUX-98 — Ficha de factura: «Registrar» y «Eliminar» son handlers imperativos sin estado pendiente; el diálogo de eliminar muestra el `isPending` de otra acción

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form Operation Pattern» (handler imperativo → `useOperation`), Checklist «loading feedback» y «destructive-action confirmation»

**Rutas afectadas:** `/combustibles/cargas/factura/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:106-123` (`handleDelete`, `handleRegister`), `:132` (botón «Registrar» sin `loading`/`disabled`), `:341-349` (`<ConfirmDialog … loading={isPending} onConfirm={handleDelete}/>`)

**Evidencia:** [sólo estático] `handleDelete` ejecuta `setConfirmDeleteOpen(false)` antes del `await deleteFuelLoadAction`, de modo que el diálogo se cierra al instante y no hay indicación de que se está eliminando; el `loading` del `ConfirmDialog` está atado a `isPending` de `updateFuelLoadAction`, que no interviene. `handleRegister` no tiene estado: «Registrar» (borrador → registrada, deja de ser editable) puede pulsarse dos veces y el segundo clic responde con el toast de error «La carga ya no está en borrador» (`actions-module/loads.ts:577`, `:605`).

**Impacto concreto:** en conexión lenta de oficina regional el usuario no sabe si la eliminación o el registro corrió; el doble clic produce un error que parece fallo de una operación que sí se hizo. «Registrar» además cambia el estado y cierra la edición sin avisarlo en el momento (sólo lo dice el texto de la sección: «Registrarla la cierra para edición»).

**Corrección:** `useOperation` en ambos handlers (`pending` en el botón y en `ConfirmDialog loading`, éxito/error vía su `message`); el `ConfirmDialog` se cierra al terminar; «Registrar» pasa a `ConfirmDialog` o dice en el botón/descripción el efecto («Registrar y cerrar edición»).

**Novedad:** Nuevo

**Origen:** CMB2-10

---

#### UIUX-99 — Panel de combustible al iniciar cada mes: la tira de cifras de «Consumo» se vuelve cuatro frases largas apiladas, y el paso 2 repite su cifra

**Severidad:** Medium

**Regla incumplida:** A1 («un tile en estado vacío muestra la acción para dejar de estarlo, nunca “0”/“—” pelados»; cada cifra de la tira, accionable y corta), A5 (la misma cifra dos veces en un tile), test de los 5 segundos. La excepción declarada (5 pasos, tope de 5 tiles) NO se discute.

**Rutas afectadas:** `/combustibles` (jefatura/consulta)

**Archivo y líneas:**
`app/(app)/combustibles/_indicadores/consumo-section.tsx:64`, `:200` (`value: figure.emptyHint, valueKind: "text"` y `value: "Sin datos del proveedor en este período"`); `lib/combustibles/panel/figures.ts:204`, `:215`, `:226` (`emptyHint` de 40-65 caracteres); `lib/combustibles/panel/steps.ts:218-235` (cifra `123` + `figureNote` «por decidir» y frase «123 cargas por decidir…»)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png` (periodo por defecto = diciembre, día 3): bajo «Consumo» la `SummaryBar board` muestra «Litros cargados Todavía no hay cargas en este período. · Costo del libro de Copec Sin datos del proveedor en este período · Camiones · km/L Aparece cuando hay cargas de camiones con lectura de medidor. · Maquinaria · L/h Aparece cuando hay cargas de maquinaria con lectura de horómetro.», en tres líneas de texto corrido, sin cifra ni acción visible (cada celda es un enlace, pero se lee como párrafo). En el paso 2: «123 por decidir» (cifra) y debajo «123 cargas por decidir. Lo más antiguo espera hace 30 días. 330 casos en seguimiento.» (misma cifra dos veces en la misma tarjeta). Además la cabecera a 1440 px (faena + periodo + Agregar datos + Exportar Excel + ?) comprime título y migas a 170 px: «Control operaci… / Combus…» y la descripción en dos líneas.

**Impacto concreto:** el Panel se abre con el mes en curso por defecto, así que los primeros días de cada mes jefatura ve esa estampa en lugar de la tira «litros · costo · km/L · L/h»; no se entiende qué falta ni qué hacer (las celdas llevan a Cargas/Consumo pero parecen texto). Las migas truncadas no sirven para navegar.

**Corrección:** en `figureStat` con `figure.value === null`, omitir la celda vacía (ni «—» ni la frase de ayuda) (la tira queda con las que tienen dato y el mensaje único «Todavía no hay cargas en diciembre» + enlace «Ver cargas» en la descripción de la sección), y en el paso 2 no repetir la cifra en la frase («Lo más antiguo espera hace 30 días. 330 casos en seguimiento.»). Para la cabecera, mover «Exportar Excel» a un menú o dejar la faena en la fila de filtros del tablero (capa `FuelHeaderActions`/`BoardScope`).

**Novedad:** Nuevo

**Origen:** CMB2-15

---

#### UIUX-100 — Cuadratura › Sellos: vistas vacías sin acción, «Exportar Excel» activo sin filas y cifras de alerta sin destino

**Severidad:** Medium

**Regla incumplida:** A4 (estado vacío = significado + qué hacer + CTA real), A1/TB3 (una cifra de alerta es accionable: lleva a su subconjunto), consistencia de `ExportButton` (litros y rendimiento sólo exportan con datos)

**Rutas afectadas:** `/combustibles/cuadratura/sellos` (Por supervisor, Historial de sellos, Detalle por equipo)

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:33-41` (acción sólo si hay `clearHref`); `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:56-63` (ídem); `app/(app)/combustibles/cuadratura/sellos/page.tsx:175` (`SealsExportButton` siempre que `canExport`); `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:15-18`, `:90-96` (`Alert` = número rojo sin enlace)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-desktop.png` (diciembre): «No hay cargas en terreno con estos filtros / Prueba con otro período, quita el equipo elegido o revisa la faena.» sin botón, y «Exportar Excel» habilitado en la cabecera. `getSealHistory` vacío ídem (`clearHref ? … : undefined`). En «Por supervisor», las columnas «Sin sello retirado», «Sin sello nuevo» y «Cadena rota» son cifras en rojo (`Alert`) que no enlazan a las cargas afectadas aunque `cargasHref` ya se calcula en la página (sólo se usa en el vacío).

**Impacto concreto:** el supervisor que ve «12 cargas sin sello» no tiene un clic para verlas; con el periodo recién iniciado la vista queda sin salida; se baja un Excel vacío.

**Corrección:** en el vacío por periodo, CTA «Ver el período anterior» (`period.prev`, como hace `StorageLevelTrend`); `Alert` enlaza a `Cargas?sello=faltante&supervisor=…` (o `evidencia=faltante`) con `scroll={false}`; `SealsExportButton` sólo con filas (como `litros/page.tsx:192`).

**Novedad:** Nuevo

**Origen:** CMB2-16

---

#### UIUX-101 — Tablas anchas que se salen del pozo a 1440 px: en Facturas «Total» y «Estado» quedan fuera de pantalla

**Severidad:** Medium

**Regla incumplida:** Checklist «responsive overflow and clipping»; DESIGN.md § Table («primero intenta que las columnas quepan»); TB2 (sobran columnas); TB6 (en móvil, tarjeta)

**Rutas afectadas:** `/combustibles/pagos` (1403 px de tabla en 1126 px de pozo), `/combustibles/cargas` (1171 en 1126); por estructura también `/combustibles/cuadratura/sellos?vista=detalle` (13 columnas con `whitespace-nowrap`, sin `min-w`) y `/combustibles/consumo/motor-en-vacio` (11 columnas)

**Archivo y líneas:**
`app/(app)/combustibles/pagos/invoices-table.tsx:94-111` (13 `TableHead`, `min-w-[1040px]`); `app/(app)/combustibles/cargas/bitacora-table.tsx:239` (`min-w-[1000px]`); `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:46-62`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:35-49`

**Evidencia:** [ejecución] sondeo propio a 1440×900, `?periodo=2026-10`: Facturas → tabla 1403 px, contenedor 1126 px (277 px de desplazamiento horizontal); Cargas → 1171 vs 1126 px. Captura `qa/reports/uiux-2026-12-03/CMB2-pagos-nov-desktop.png`: la última columna visible es «IVA»; «Total», «Estado» y «Ver» exigen desplazar. Captura `qa/reports/uiux-2026-12-03/CMB2-sellos-det-oct-desktop.png` (Sellos › Detalle por equipo, octubre): la columna «Cadena de sellos» —lo que esa vista existe para revisar— queda cortada en el borde derecho («Cadena…»), y «Observaciones» y «Fotos» están fuera de pantalla. No hay `scrollHint` en ninguna de estas tablas (`TableRoot scrollHint` está apagado por defecto). En 390 px, Sellos › Detalle por equipo sigue siendo la tabla de 13 columnas con desplazamiento horizontal, sin `renderMobileCard` (`qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-mobile.png`; sus enlaces de equipo miden 34×13 px).

**Impacto concreto:** en Facturas, la cifra que importa (Total a pagar) y el estado de la factura son justo lo que queda escondido, y en Sellos lo es la cadena rota; el usuario no sabe que hay más columnas porque no hay pista de desplazamiento.

**Corrección:** reducir columnas (quitar «Estado» y «Ver», fundir Proveedor+Tarjeta y Faena+Producto en una celda, TB1/TB2), mover «Total» junto a la identidad o a la primera columna numérica, y activar `scrollHint` en las que sigan siendo anchas.

**Novedad:** Nuevo

**Origen:** CMB2-20

---

#### UIUX-102 — «En seguimiento»: el filtro por regla (`?regla=`) sólo se alcanza desde un `<details>` cerrado bajo la lista de hasta 50 grupos

**Severidad:** Medium

**Regla incumplida:** A2 (filtros activos descubribles; los primarios a la vista), A5 (la dimensión «regla» tiene una sola representación interactiva, y ésa debe encontrarse), DESIGN.md § Drill-down («el segmento del gráfico es el selector de ese filtro»)

**Rutas afectadas:** `/combustibles/revisar?tipo=caso` (pestaña «En seguimiento»)

**Archivo y líneas:**
`app/(app)/combustibles/revisar/page.tsx:295` (la barra sólo ofrece faena, gravedad y estado), `:317` (paginación), `:321-359` (`<details>` «Casos por semana y por regla» con el `RankedList` cuyo `href` fija `regla`; línea 356)

**Evidencia:** [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-revisar-casos-desktop.png` (octubre): sobre la lista sólo hay tres selectores («Todas las faenas», «Toda gravedad», «Cualquier estado») y 77 grupos agrupados por equipo y causa, sin selector de regla. El único control que escribe `regla=` es el ranking «Pendientes por regla» dentro de un `<details className="mt-6">` colapsado que va DESPUÉS de la lista y su paginación; en este entorno hay 330 casos abiertos agrupados por equipo y causa, paginados de a 50. El chip de la regla aparece sólo una vez puesto el filtro (`inBar` falso) y no hay `Select` de regla en `InboxFilterBar`.

**Impacto concreto:** quien quiere trabajar «todos los casos de la regla X» (la cola por causa que el rediseño de 2026-11-15 buscaba) debe adivinar que hay un bloque plegado al final de la página; con 6+ grupos por página ese bloque queda a 2-3 pantallas.

**Corrección:** poner la distribución por regla (o un `Select`/segmentado «Regla») sobre la lista, junto a Gravedad y Estado en `InboxFilterBar`, y dejar sólo la serie semanal plegada; el chip de regla ya es `removible`.

**Novedad:** Nuevo

**Origen:** CMB2-21

---

#### UIUX-103 — En móvil la cabecera y los filtros empujan la primera tarjeta bajo el pliegue; el ícono «¿Qué significa?» queda solo en una fila

**Severidad:** Medium

**Regla incumplida:** A2/A3 (la página es la lista), TB6 («en vistas de faena la tarjeta es la unidad principal»), test de los 5 segundos

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/revisar`, `/combustibles/pagos` (verificadas a 390×844); misma composición en `/combustibles/pagos/estados` y `/combustibles/cuadratura/*` (cabecera con período + acciones)

**Archivo y líneas:**
`components/combustibles/fuel-header-actions.tsx:35-56` (período en su fila + acciones en `flex-wrap` + `FuelGlossaryButton` al final); `app/(app)/combustibles/cargas/cargas-workbench.tsx:92-98`; `app/(app)/combustibles/cargas/cargas-filters.tsx:289-319` (4 filtros primarios + «Más filtros» apilados a ancho completo); `app/(app)/combustibles/pagos/invoice-filters.tsx:75-156`

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-mobile.png` (390×844): período (1 fila), «Agregar datos / Exportar Excel / Registrar carga» (1 fila) y el ícono «?» solo en una tercera; luego pestañas, 4 celdas de atención (2 filas), búsqueda, 3 filas de selectores y «340 cargas octubre…»: la primera tarjeta empieza en y≈716 de 844 px. `CMB2-revisar-mobile.png`: período + «?» huérfano, pestañas, segmentado en 2 filas y faena antes de la primera carga (y≈590); cada fila es una tarjeta de ~250 px con siete líneas (insignia, equipo, faena, dato, «Datos de marzo 2026», «Venció el 10 nov», «Espera 31 días») y su botón «Decidir» en una línea aparte. `CMB2-pagos-mobile.png`: período, dos filas de botones (Exportar Excel, Agregar datos, Nueva factura), pestañas, resumen, búsqueda y cuatro filtros apilados antes de la primera factura (y≈700).

**Impacto concreto:** quien revisa desde el teléfono tiene que desplazarse ~700 px antes de ver la primera carga; con 50 tarjetas por página «Por revisar» obliga a recorrer ~12.000 px.

**Corrección:** en `< sm`, «Exportar Excel» y «Agregar datos» pasan a un menú «Más acciones» (la acción primaria queda visible) y el glosario va en la misma fila que el período; los filtros tras un botón «Filtros (N)» (`FilterToolbar` ya tiene `overflowFilters`); la tarjeta de la bandeja muestra identidad + motivo + «Espera N días» y el resto en la hoja de decisión (TB6).

**Novedad:** Nuevo

**Origen:** CMB2-26

---

#### UIUX-104 — Cuadratura de estanques: la misma cantidad se escribe con 0 y con 1 decimal, el signo aparece sólo en un lado y la cifra de la diferencia se parte en dos líneas

**Severidad:** Medium

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (cifras que no cuadran a la vista) / DESIGN.md «una cifra con su unidad no se parte en dos líneas» (`TableCell nowrap`); cuadratura: consistencia de cifras

**Rutas afectadas:** `/combustibles/cuadratura/estanques`

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:28` (`stageAmount`, `maximumFractionDigits: 0`) frente a `app/(app)/combustibles/cuadratura/_components/format.ts:6-7` (`litersText`, 1 decimal) y `estanques-sections.tsx:48-52` (`cycleAnswer` usa `Math.abs`); `app/(app)/combustibles/cuadratura/estanques/page.tsx:132-148` (los tres tiles con `stageAmount`, la diferencia con `litersText` sin valor absoluto); `components/ui/kpi-card.tsx` (el valor no lleva `whitespace-nowrap`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cuad-estanques-mobile.png` (octubre, 390 px): frase «se entregaron 64.154,4 L a equipos… la diferencia es 32.020,4 L (49,9 %)»; tiles «Recibido 32.134 L», «Entregado 64.154 L» y «Diferencia −32.020,4 L», es decir 32.134 − 64.154 = −32.020, no −32.020,4. La frase da la diferencia sin signo y el tile con signo; en el tile el «L» cae a una segunda línea («−32.020,4» / «L»).

**Impacto concreto:** en la pantalla cuyo propósito es cuadrar litros, las tres cifras no se leen como una resta y el signo (faltante o sobrante) sólo está en un lugar; quien concilia con calculadora ve 0,4 L de diferencia que no existe en pantalla.

**Corrección:** una sola regla de formato para litros del ciclo (1 decimal en tiles, frase y tabla, o 0 en todos) en `lib/combustibles` y la diferencia siempre con signo y la etiqueta «faltan / sobran N L» en la frase; `KpiCard` con `value` `whitespace-nowrap` (o `text-xl` en móvil) para que cifra y unidad no se separen.

**Novedad:** Nuevo

**Origen:** CMB2-27

---

#### UIUX-105 — La tecla «R» marca el registro como revisado desde cualquier parte de la página, sin confirmar, sin deshacer y sin forma de apagarla

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.1.4 (Atajos con teclas de carácter, nivel A) · Checklist: «mutation success/error feedback» y «destructive-action confirmation» (la revisión cierra observaciones y no se revierte)

**Rutas afectadas:** `/mantencion/registros/[id]` (sólo cuando se llegó desde una lista: `?lista=`; verificado el montaje en `registros/[id]/page.tsx` por el prop `queue`)

**Archivo y líneas:**
`components/mantencion/jefatura/registros/record-actions.tsx:48,54-61,98,130-141,161-166`; efecto en servidor `lib/services/mantencion/record-lifecycle.ts:236-262`

**Evidencia:** [sólo estático]
```
const shortcutOn = queue !== null && active && canReview && review !== "revisado" && !reviewOp.pending      // :98
document.addEventListener("keydown", onKeyDown)                                                           // :138 (document, no el botón)
if (event.key !== "r" && event.key !== "R") return false                                                  // :58
const closed = (await closeOpenObservations(tx, [record.id], viewer.userId)).get(record.id) ?? 0         // record-lifecycle.ts:248
```
`aria-keyshortcuts="R"` sólo lo declara; no hay ajuste para desactivarlo ni para reasignarlo, y el filtro `isEditableTarget` no cubre un `role="combobox"` ni un `contenteditable` hijo de un widget de terceros.

**Impacto concreto:** quien revisa una cola de registros con reconocimiento de voz, con un teclado de un solo dedo o simplemente al teclear una «r» con el foco fuera de un campo dispara «Marcar revisado y siguiente». La acción persiste `review = 'revisado'`, **cierra sin respuesta las observaciones abiertas del registro** (`observationsClosedWithoutResponse`) y salta al siguiente registro; el único aviso es un toast breve del registro anterior, y no existe la acción inversa (sólo «Observar» lo vuelve a «observado»). Una revisión hecha por error pasa al siguiente registro sin que quien revisa lo note.

**Corrección:** (1) quitar el atajo de letra sola, o exigir un modificador (`Alt+R`/`Shift+R`) y mostrarlo en el `title`; (2) si se conserva, activarlo sólo con el foco dentro de la barra de acciones del registro (patrón «activo sólo con foco», 2.1.4c) y ofrecer «Deshacer» en el toast de éxito (`toast.success(..., {action})` ya existe en `ot-actions.tsx:182`). La capa correcta es `RecordActions` (única consumidora).

**Novedad:** Nuevo

**Origen:** MAN-01

---

#### UIUX-106 — La app del mecánico dice «Necesitas señal para entrar» cuando la plataforma sólo está lenta: la sonda de 5 s decide y no se intenta registrar el teléfono

**Severidad:** Medium

**Regla incumplida:** Checklist: «loading feedback» / interfaces de faena con mala conectividad (punto 8 del encargo) · app/AGENTS.md (mensajes que corresponden a la causa)

**Rutas afectadas:** `/m/mantencion` (primer ingreso en un teléfono; también tras vaciar datos del navegador)

**Archivo y líneas:**
`lib/mantencion/client/freshness.ts:39-40,86-90`; `lib/mantencion/client/bootstrap.ts:79-81,116`; `components/mantencion/app/boot-screens.tsx:20-23`; `components/mantencion/app/mant-app.tsx:220`

**Evidencia:** [ejecución, reproducido a propósito] mecánico, 390 px, servidor sano: con `page.route` retrasando 7 s SÓLO la sonda `HEAD /api/mantencion/dispositivo`, la app mostró «Necesitas señal para entrar · La primera vez que entras en este teléfono hace falta señal» con el navegador en línea; el registro de peticiones a `/api/mantencion/*` contiene una sola entrada, el `HEAD` (abortado: `net::ERR_ABORTED`), y ningún `POST /api/mantencion/dispositivo`: la app nunca intentó registrar el teléfono. Captura: `qa/reports/uiux-2026-12-03/MAN-pwa-necesita-senal-mobile.png`. Se observó lo mismo, sin simulación, al cargar la ruta con el `next dev` saturado (dos cargas seguidas; el servidor registró `HEAD … 204 in 3.2s`, `next-dev.log:1276`).
```
const PROBE_TIMEOUT_MS = 5_000                                   // freshness.ts:39
if (last.kind !== "offline" || last.timedOut) break             // :89  (tras un tiempo agotado no reintenta)
const needsCredential = input.fresh && (!sessionAccount || ...) // bootstrap.ts:79 (sin sonda ok → fresh=false → no registra)
if (!target && !blocker) blocker = serverDown ? "server-down" : "needs-signal"   // :116
```

**Impacto concreto:** en el primer uso (el único momento en que se exige señal) una conexión de 3G/limitada en faena que tarde más de 5 s en contestar una petición `HEAD` deja al mecánico en un callejón: la app declara «sin señal» sin haber intentado registrar el dispositivo (la petición real tiene 45 s de plazo, `api.ts:44`), «Reintentar» recarga toda la página y repite la misma apuesta de 5 s. Es el mismo síntoma que `qa/reports/mantencion-auditoria-2026-11-16.md` APP-1 describió para el reloj del teléfono: el arreglo cambió la causa (ahora un umbral de 5 s) pero no el efecto.

**Corrección:** en `bootstrapDevice`, cuando NO hay ninguna cuenta guardada y la sonda dio `offline` por tiempo agotado, intentar `register()` igualmente (su plazo es 45 s y distingue 5xx/red) y sólo declarar `needs-signal` si ese intento falla por red; o subir el plazo de la sonda a 15–20 s cuando no hay cuenta. El texto debe distinguir «sin señal» de «la plataforma tarda»: `NeedSignal` hoy sólo sabe decir lo primero.

**Novedad:** Nuevo (variante residual de APP-1, `qa/reports/mantencion-auditoria-2026-11-16.md`)

**Origen:** MAN-02

---

#### UIUX-107 — En la correctiva, la «X» de una foto del trabajo la borra al instante (sin deshacer) y la deja sin respaldo

**Severidad:** Medium

**Regla incumplida:** Checklist: «destructive-action confirmation»; interfaces de faena: «que no se pierda lo tecleado/capturado» (punto 8 del encargo); objetivos táctiles

**Rutas afectadas:** `/m/mantencion` → «Registrar correctiva» → paso «Fotos»

**Archivo y líneas:**
`components/mantencion/app/photo-slot.tsx:119-126,131-152`; `app/(mecanico)/mant-screens.css:119-120`

**Evidencia:** [sólo estático]
```
<button type="button" onClick={() => onRemove(photoId)} aria-label={`Quitar foto ${index + 1}`}><IconClose /></button>   // :125
onRemove={(removed) => { onRemove(removed); void releasePhoto(removed) }}                                          // :148
.thumb button { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; ... }                           // mant-screens.css:120
```
La foto de la preventiva (`PhotoSlot`) ya tiene «Deshacer» 5 s (`useUndoRemove`, :27-70); la miniatura de la correctiva no: borra del borrador y suelta el blob en el mismo toque.

**Impacto concreto:** el botón de 44 px se superpone en la esquina de la foto (4 px del borde); al desplazar la pantalla con el pulgar sobre una foto basta un toque de refilón para perderla. La foto es la evidencia del trabajo (se timbra con fecha y patente) y el equipo puede haber salido del taller: no siempre se puede repetir.

**Corrección:** el mismo `useUndoRemove` de `PhotoSlot`, aplicado en `Thumb` (el primitivo ya existe en este archivo); mientras corre la ventana, mostrar «Foto quitada · Deshacer» en lugar de la miniatura.

**Novedad:** Ya reportado (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-APP-31, cierre «Parcial: las miniaturas de la correctiva siguen quitando al instante») — sigue vigente

**Origen:** MAN-03

---

#### UIUX-108 — En Equipos a 1440 px la columna de acciones («Crear OT» / «Ver OT-…») queda cortada 57 px, y la que la empuja, «Estimación GPS», trae «—» en 48 de 50 filas

**Severidad:** Medium

**Regla incumplida:** TB2 (valor repetido ≥ 80 % no es columna) · A1/checklist «responsive overflow and clipping» · DESIGN.md § Table («Primero intenta que las columnas quepan»; `scrollHint` apagado por defecto)

**Rutas afectadas:** `/mantencion/equipos` (admin, 1440×900, menú abierto). Misma tabla en el teléfono: la tarjeta (ver MAN-06).

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-table.tsx:156-163,237,242,296-300`; `lib/services/mantencion/equipment-list.ts` (`gpsState`)

**Evidencia:** [ejecución] `scrollWidth − clientWidth` del contenedor «Equipos de mantención» = 57 px con `clientWidth` 1126 (el pozo mide 1.126 px útiles a 1440). Captura: `qa/reports/uiux-2026-12-03/MAN-equipos-desktop.png`: la última columna muestra «Cre…» y «Ver OT-HOR-…» cortados. Recuento de la columna «Estimación GPS» en las 50 filas visibles: 48 con «—» (96 %).
```
const showGps = canViewGps && visible.some((row) => row.gpsState !== null)       // :156: basta UNA fila con dato para dibujar la columna entera
<TableRoot aria-label="Equipos de mantención" className="hidden md:block">          // :237: sin `scrollHint`
{showActions && <TableHead><span className="sr-only">Acciones</span></TableHead>}    // :242: la acción de la fila es la última columna
```

**Impacto concreto:** «Crear OT» es la acción de fila que agregó `666ff4ae7` para ir de «Mantenciones vencidas» del Panel a la orden, y a la resolución de referencia queda recortada y sin pista de que hay más a la derecha; para llegar a ella hay que desplazar la tabla de lado. La columna que la empuja casi no informa: 2 de 50 equipos tienen estimación GPS.

**Corrección:** (1) `showGps` sólo si ≥ 20 % de las filas tienen dato (TB2) y, si no, mostrar la estimación como un aviso junto al estado de las pocas filas que la tienen; (2) `scrollHint` en este `TableRoot` como respaldo; (3) la acción de la fila va junto a la identidad o antes de «Estado de mantención», no al final de ocho columnas.

**Novedad:** Nuevo (el recorte de tablas a 1440 px lo trató `66b0a8bfd`, antes de que Equipos ganara la columna «Acciones»)

**Origen:** MAN-15

---

#### UIUX-109 — Una foto de respaldo que no carga se trata mal: sin respaldo en el detalle del registro (texto desbordado y visor roto) y como «Sin foto» en alerta en el Panel, contra la cifra de su propia tira

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Estados de UI («Error: causa + reintentar») · Checklist: console errors, failed network requests · primitivo ya resuelto en el Panel (`work-photo.tsx`)

**Rutas afectadas:** `/mantencion/registros/[id]` (galería «Fotos de respaldo» y visor); `/mantencion/panel?pestana=correctivo` (columna «Respaldo»); el mismo `<img>` sin respaldo está en `matrix-photos.tsx:50` y `check-evidence.tsx:56` (Preventivo)

**Archivo y líneas:**
`components/mantencion/jefatura/registros/photo-gallery.tsx:36`; `components/mantencion/jefatura/registros/photo-lightbox.tsx:124`; el patrón con respaldo pero con el rótulo equivocado: `components/mantencion/panel/looker/work-photo.tsx:41-60,71,85` (usado por `corrective-table.tsx:31-40`)

**Evidencia:** [ejecución] `/mantencion/registros/mock-mant-rec-00020` (admin): dos `GET /api/mantencion/fotos/<id>` → 404 (consola: `Failed to load resource … 404` ×2). Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`: dentro de cada miniatura de 4:3 se pinta el `alt` completo («Filtros usados del equipo KCH-92; el sello dibujado en la foto trae la fecha, la hora, el equipo y la patente») cortado y encima de «Ampliar».
```
<img src={`/api/mantencion/fotos/${photo.id}`} alt={photo.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />   // photo-gallery.tsx:36 (sin onError)
onError={() => setFailed(true)} ... <span className="text-2xs ...">Sin foto</span>                                                 // work-photo.tsx:71 (el Panel sí lo resuelve)
```
Y en el Panel: `/mantencion/panel?pestana=correctivo` muestra «Sin foto» en naranja con ícono de aviso en las 6 OT del período (`MAN-panel-correctivo-tabla-desktop.png`) mientras la tira de arriba dice «Sin foto de respaldo 0 · 0 % de las OT y registros» (`loadCorrectiveStats`, `corrective-summary.ts:57-60`, cuenta sólo `photoId`/`photoUrl` nulos): las OT sí tienen foto, el archivo es el que no cargó, y `WorkPhoto` convierte el `onError` en «Sin foto».

**Impacto concreto:** la revisión de un registro (la tarea de «Marcar revisado») se apoya en esas dos fotos; si el archivo falta o el servidor tarda, quien revisa ve un cuadro con texto cortado en vez de «No se pudo cargar la foto», no sabe si es la foto o su conexión, y «Ampliar» abre una imagen rota sin salida. La base mock tiene las filas de fotos sin archivo, pero el mismo estado ocurre en producción ante un 5xx o un archivo faltante.

**Corrección:** extraer el estado de error de `WorkPhoto` a un `PhotoThumb` compartido (miniatura + `onError` → caja `bg-surface-2` con «No se pudo cargar la foto» —distinto de «Sin foto», que sólo debe decir la base— y botón «Reintentar» que cambia un `?v=`), y usarlo en `PhotoGallery`, `PhotoLightbox`, `matrix-photos`, `check-evidence` y `WorkPhoto`. Además acortar el `alt` de la galería (`registros/[id]/page.tsx:54`: «…; el sello dibujado en la foto trae la fecha, la hora, el código y la patente» en cada foto) a «Filtros usados · KCH-92»: la explicación del sello va una vez en el pie.

**Novedad:** Nuevo

**Origen:** MAN-17

---

#### UIUX-110 — En el inicio de la app, «Le toca mantención» pinta la etiqueta «Vencida» encima del texto que dice cuánto está vencido

**Severidad:** Medium

**Regla incumplida:** Checklist: «responsive overflow and clipping» · punto 8 del encargo (lenguaje claro: la cifra que decide qué hacer no puede quedar tapada) · UI-FIC-8 (que la cifra y su unidad no se partan: el arreglo creó este desborde)

**Rutas afectadas:** `/m/mantencion` (inicio, con equipos vencidos o próximos)

**Archivo y líneas:**
`components/mantencion/app/home-lists.tsx:19-27`; `app/(mecanico)/mant-screens.css:21-24`

**Evidencia:** [ejecución] mecánico, 5 equipos vencidos de la faena Cholguán. A 360 px: el borde derecho del texto («Toca la de 160.000 km · pasada por 2.831 km») queda en x = 312 y la etiqueta «Vencida» empieza en x = 228: 84 px de la frase quedan debajo de la etiqueta; las cinco filas se solapan (14, 22, 65, 65 y 84 px). A 390 px se solapan tres de las cinco (se lee «pasada por 2.8▮▮ km»). Capturas: `qa/reports/uiux-2026-12-03/MAN-pwa-vencidas-360-mobile.png`, `MAN-pwa-inicio-mobile.png`.
```
<div className="d nw">{dueText(row.status, row.eq.unit)}</div>        // home-lists.tsx:23 (white-space: nowrap)
.duerow .c { ... white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }   // mant-screens.css:22 (el código sí recorta)
.duerow .d { font-size: 15px; color: var(--gr); margin-top: 3px; }                  // :23 (la línea de «cuánto» no recorta ni parte)
```

**Impacto concreto:** «pasada por 2.831 km» es el dato que le dice al mecánico qué tan urgente es (y es lo que lo diferencia de «Próxima»); en un teléfono de 360 px queda tapado en las cinco filas (de 14 a 84 px) y en la de 160.000 km se lee «Toca la de 160.000 km · pasada por 2.» seguido de la etiqueta.

**Corrección:** en `DueSection`, la frase puede partir en dos líneas pero sin cortar cifra y unidad: quitar `nw` del contenedor y envolver sólo «pasada por 2.831 km» y «160.000 km» en `<span className="nw">`; o poner la etiqueta «Vencida»/«Próxima» en su propia línea bajo el código (`flex-wrap`). Añadir `overflow-wrap:anywhere` a `.duerow .d` como red. El resto de las filas con `nw` de la PWA (`ot-lists.tsx:29`, `home-lists.tsx:97`) usan `nw` sólo sobre spans cortos y no tienen el problema.

**Novedad:** Nuevo (introducido al arreglar `UI-FIC-8`)

**Origen:** MAN-19

---

#### UIUX-111 — /prevencion/pdtp/actividades abre con cinco filas de controles antes de la primera actividad (muro de filtros)

**Severidad:** Medium

**Regla incumplida:** A2 (4–6 filtros primarios + «Más filtros»), 5-second test; DESIGN.md A2 (controles con rótulo adentro, nunca eyebrow encima)

**Rutas afectadas:** /prevencion/pdtp/actividades (también /prevencion/pdtp/[programId], que repite Hoja/Faena/Vista y los chips por faena)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:127-262; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:406-444; app/(app)/prevencion/pdtp/actividades/page.tsx:220-228; app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg (1440×900): fila 1 Faena · Período · Hoja · «Más filtros» · Vista; fila 2 seis píldoras informativas por faena («Biodiversa: Plan 319 · ejecutado 409 (exigible)»); fila 3 siete chips de estado (incluidos «No realizadas 0» y «En cero 0») + conmutador de densidad + «Cifras: Histórico completo | Exigible desde activación»; fila 4 «Ver todos los meses (2/12)»; fila 5 párrafo explicativo. La primera actividad empieza en y≈487 de 900. Las píldoras por faena parecen filtros pero no son interactivas.

**Impacto concreto:** la persona que debe registrar una ejecución (supervisor/jefe) llega a la tabla tras ~10 controles; 2 de los 7 chips muestran 0 y «En cero» se superpone con Pendientes + Atrasadas (el contador no suma a «Todas»), lo que obliga a razonar para entender las cifras.

**Corrección:** dejar como primarios Faena, Período, Hoja y el segmentado de estado reducido (Todas · Pendientes · Atrasadas · Ejecutadas, con contador) —A5—; mover densidad, «Cifras» y meses a un menú «Opciones de tabla»/«Más filtros (N)»; convertir las píldoras por faena en una columna o en el detalle expandible de cada fila; ocultar chips con 0 o agruparlos en «Otros».

**Novedad:** Nuevo

**Origen:** PV1-04

---

#### UIUX-112 — PPA: la tira de pestañas mezcla dos dimensiones (resultado y estado) y los contadores no suman; dos pestañas sin contador

**Severidad:** Medium

**Regla incumplida:** A5 (una dimensión = una representación; los contadores van sobre las pestañas), A6 (abreviaturas)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-list.tsx:23-32 (QUICK_FILTERS), :149-186 (pestañas `aria-pressed` hechas a mano)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: «Todos 211 · Por revisar 5 · Detenidos 20 · Autorizados 3 · Rechazados 2 · Aprob. auto 191 · En corrección · Cerrados». 5+20+3+2+191 = 221 ≠ 211: «Detenidos» (resultado) se solapa con Por revisar/Autorizados/Cerrados (la tabla muestra filas «Detenido» con estado «Cerrado»). «En corrección» y «Cerrados» no tienen contador; «Aprob. auto» es una abreviatura sin `title`.

**Impacto concreto:** la cifra de la pestaña no responde «cuántos hay en este estado»; quien suma las pestañas no cuadra con «Todos». El tile «Tasa de detención 20 de 211» y la pestaña «Detenidos 20» repiten además la misma cifra.

**Corrección:** dejar una sola dimensión en las pestañas (estado del flujo: Por revisar · En corrección · Autorizados · Rechazados · Cerrados · Aprobados automáticamente) con contador en todas, y «Detenidos» como filtro aparte («Sólo trabajos detenidos») en la barra; escribir «Aprobados automáticamente» o poner `title`. Evaluar usar `StageTabs`/`Tabs` de `components/ui/` en vez de botones propios.

**Novedad:** Nuevo (A5 cita esta pantalla como referencia: la referencia misma incumple)

**Origen:** PV1-08

---

#### UIUX-113 — PPA: «Resultado» y «Estado» repiten el mismo dato en 90 % de las filas (TB2) y cada fila son seis enlaces idénticos

**Severidad:** Medium

**Regla incumplida:** TB2, TB4 («el detalle se abre con clic en la fila o en la identidad»), WCAG 2.2 2.4.4 / 1.3.1 (enlaces redundantes)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-list.tsx:272-307 (seis `<Link href={href} className="block">`, una por celda), :296-302 (columna Resultado), :303-307 (columna Estado)

**Evidencia:** [ejecución] `tables[2]`: `Resultado = «Sin detención»` en 90 % de 20 filas y `Estado = «Aprob. auto»` en 90 % (`repeated` del rastreo); `maxActionsPerRow=5` (+ el enlace de la primera celda = 6 destinos por fila, mismo `href`).

**Impacto concreto:** dos columnas casi idénticas (sin detención ⇒ aprobado automático) ocupan ~20 % del ancho y esconden las pocas filas que importan (Detenido); 20 filas × 6 = 120 paradas de Tab en una página para el mismo destino, y el lector de pantalla anuncia seis enlaces por fila.

**Corrección:** una sola columna «Estado» que sólo marca la excepción («Detenido», «Por revisar») y deja en blanco/atenuado lo normal; el enlace único en «Trabajador» (identidad) y la fila clicable por CSS/`onClick` con foco, sin repetir `<Link>`.

**Novedad:** Nuevo

**Origen:** PV1-09

---

#### UIUX-114 — Permisos de trabajo (lista): tiles por estado y Select de estado representan la misma dimensión; columna LOTO vacía en 95 %

**Severidad:** Medium

**Regla incumplida:** A5, A1 (tiles accionables con primitivo compartido), TB2, TB5

**Rutas afectadas:** /prevencion/permisos

**Archivo y líneas:**
app/(app)/prevencion/permisos/work-permit-list.tsx:101-143 (4 `<button>` armados a mano), :151-157 (Select «Estado del permiso»), :77-78 (columnas Acuses/LOTO), :175-196 (tarjeta móvil con botón «Ver permiso»)

**Evidencia:** [ejecución] `tables[0]`: columna `LOTO` = «—» en 95 % de 20 filas. Código: tiles «Vigentes en terreno / Esperando aprobación / Suspendidos» (estado) más `<Select aria-label="Estado del permiso">` con los mismos estados; los conteos de los tiles se calculan sobre todos los permisos y no sobre la lista filtrada.

**Impacto concreto:** dos controles para la misma pregunta y cifras que no cuadran con la lista cuando hay filtro de faena; falta «Requiere tu atención» (aprobar, acusar, verificar) que es lo accionable; la columna LOTO ocupa espacio para «—».

**Corrección:** `SummaryBar`/`KpiCard` (con `href`) en lugar de botones propios y quitar el Select de estado, o pestañas por estado con contador (A5); filtro `Todos · Requiere tu atención (N)` calculado en servidor (TB5); la columna LOTO pasa a insignia «LOTO abierto» en la columna Estado sólo cuando aplica; quitar el botón «Ver permiso» de la tarjeta móvil (el código ya enlaza).

**Novedad:** Nuevo

**Origen:** PV1-11

---

#### UIUX-115 — Ficha de permiso: botones de fila con el mismo nombre, jerarquía invertida en la cabecera y «Estado» duplicado

**Severidad:** Medium

**Regla incumplida:** TB4 (nombre con identidad), WCAG 2.2 2.4.6/4.1.2, A5 (misma dimensión dos veces), DESIGN.md Button (primary para la acción que crea trabajo)

**Rutas afectadas:** /prevencion/permisos/[permitId]

**Archivo y líneas:**
app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:684 («Verificar» ×N), :765 («Aplicar» ×N), :787 («Retirar» ×N), :195 (hecho «Estado» en la rejilla) y la insignia de estado bajo la rejilla

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: «Verificar» ×4, «Aplicar» ×2, «Enlace de acuse (sin cuenta)» ×2 sin nombre de control/candado/persona; «Pendiente de aprobación» aparece en la rejilla y otra vez como insignia; en la cabecera «Aprobar» es un botón contorno junto a «Rechazar» y «Cancelar» (los dos rojos), de modo que la acción positiva pesa menos que las destructivas.
`<DialogTrigger asChild><Button size="sm" variant="secondary">Verificar</Button></DialogTrigger>` (sin `aria-label`).

**Impacto concreto:** un lector de pantalla no distingue qué control se verifica; el supervisor ve dos botones rojos de igual peso antes que el verde.

**Corrección:** `aria-label={\`Verificar ${control.description}\`}` (y análogos); quitar «Estado» de la rejilla (queda la insignia); «Aprobar» `variant="primary"`, «Rechazar»/«Cancelar» en menú o `secondary` con confirmación.

**Novedad:** Nuevo

**Origen:** PV1-13

---

#### UIUX-116 — «A demanda y por evento»: el tile «Vencidas 6» contradice la lista vacía, dos tiles muestran «0» pelado y el botón primario está deshabilitado sin explicar por qué

**Severidad:** Medium

**Regla incumplida:** A1 («un tile en estado vacío muestra la acción… nunca “0” pelado»), A4, A5 (tiles por estado + Select de estado), Checklist: real CTA

**Rutas afectadas:** /prevencion/pdtp/obligaciones

**Archivo y líneas:**
app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:92 (`disabled={activities.length === 0 || worksites.length === 0}`), :106-108 (tiles Pendientes/Vencidas/Por aprobar), :137 (EmptyState sin acción)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__obligaciones.jpg: «Pendientes 0 · Vencidas 6 · Por aprobar 0» sobre un estado vacío «No hay actividades operables por evento / Activa un programa…»; «Registrar necesidad o evento» aparece en verde apagado (deshabilitado) sin texto ni tooltip; el estado vacío no trae botón (el programa existe en borrador, ver PV1-02). Además hay un Select «Trabajo abierto» que repite la dimensión de los tiles.

**Impacto concreto:** la jefatura ve seis obligaciones vencidas que no puede abrir ni registrar; no sabe si es un error o falta una acción previa.

**Corrección:** calcular tiles y lista sobre el mismo conjunto (o decir «6 vencidas de programas anteriores/no vigentes»); tiles en 0 → texto de estado («Sin pendientes») con `valueKind: "text"`; botón deshabilitado con motivo visible («Activa el programa para registrar eventos») y `EmptyState.action` hacia el programa en borrador; quitar el Select de estado o los tiles (A5).

**Novedad:** Nuevo

**Origen:** PV1-15

---

#### UIUX-117 — Evaluaciones SST (checklist): botones de respuesta propios de 32 px con borde hairline, mientras la captura de Inspecciones ya usa `ChoiceCardGroup` de 44 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md Accessibility («targets táctiles de 44×44 px en móvil»), WCAG 2.2 2.5.8, 1.4.11 (borde de control ≥ 3:1), Método 8 (interfaces de faena), Método 6

**Rutas afectadas:** /prevencion/[id] (evaluación SST), /prevencion/nueva

**Archivo y líneas:**
app/(app)/prevencion/[id]/checklist-section-item.tsx:17-58 (`StatusButton`: `h-8 px-3 text-xs`, `border-(--color-border)`, `shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]`), :133-148 (botón «Agregar nota» `h-8`), :309-324 (opciones multiselect `h-8`); referencia correcta: app/(app)/prevencion/inspecciones/[runId]/_components/item-answer-control.tsx:67-77

**Evidencia:** [ejecución] viewport móvil 390×844 (admin): 21 blancos < 44 px en la primera sección; «Cumple» 66×32, «No cumple» 81×32, **«N/A» 46×32**, «Agregar nota» 110×32 px (medidos con getBoundingClientRect). Escritorio: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg. `const base = "h-8 px-3 text-xs font-semibold rounded-(--radius) border …"`.

**Impacto concreto:** la evaluación de un trabajador se llena en terreno, con guantes y de pie; los botones de 32 px con contorno `--color-border` (hairline decorativa, no de control) fallan el blanco táctil y el contraste de contorno; la misma tarea en Inspecciones ya se resolvió.

**Corrección:** usar `ChoiceCardGroup variant="compact"` (con `stableHeight`/44 px móvil) en `ItemField`; «Agregar nota» como `Button size="sm"` (h-11 móvil); borde `--color-border-control`.

**Novedad:** Nuevo

**Origen:** PV1-18

---

#### UIUX-118 — Evaluaciones SST: «Cumplimiento 100.0 %» junto a «Avance 48 %», decimales con punto y pluralización «ítem(s)»/«brecha(s)»

**Severidad:** Medium

**Regla incumplida:** A5/UX-I-15 (el denominador debe decirse), DESIGN.md Tipografía («formateadas en es-CL»), A6 (vocabulario)

**Rutas afectadas:** /prevencion/[id], /prevencion/trabajador/[workerId] (tarjetas), EPP /prevencion/epp-preventivo

**Archivo y líneas:**
app/(app)/prevencion/[id]/evaluation-detail/evaluation-info-section.tsx:116 y :128 (`toFixed(0)`, `toFixed(1)`), :148 («ítem(s) obligatorio(s)»); app/(app)/prevencion/[id]/evaluation-detail/evaluation-acta-section.tsx:53; app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:77; app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:83,102; epp-requirement-list.tsx:43; coverage-data-health.tsx:30,34

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg: «Avance 48 % · 13/27 ítems respondidos» y «Cumplimiento 100.0 % · 13 cumple, 0 no cumple», con «Cierre bloqueado: faltan 14 ítem(s) obligatorio(s)». El PPA, en cambio, muestra «9,5 %».
`evaluation-info-section.tsx:128: Cumplimiento {compliance.percentage.toFixed(1)}%`

**Impacto concreto:** «100 %» de cumplimiento sobre la mitad de la lista se lee como «aprobado»; el punto decimal y los plurales con paréntesis rompen el lenguaje de la plataforma.

**Corrección:** rotular «Cumplimiento sobre lo respondido (13 de 27)» o no mostrarlo hasta cerrar la sección; `formatQty`/`Intl es-CL` para porcentajes; `countOf` para los plurales.

**Novedad:** Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-15 para Inspecciones; no cubierto en SST) — sigue vigente en SST

**Origen:** PV1-19

---

#### UIUX-119 — Formularios PDTP: `<input>` crudos dentro de `Field` (sin foco/error del primitivo, sin mensaje por campo) y un diálogo de motivo que reimplementa `ConfirmDialog`

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (`Field` + `Input`), Método 6, components/AGENTS.md

**Rutas afectadas:** /prevencion/pdtp/actividades (Registrar ejecución), /prevencion/constancias, /prevencion/pdtp/[programId] (ciclo de vida), /prevencion/epp-preventivo (nuevo requisito), /prevencion/trabajador/[workerId] (diálogo «Iniciar evaluación»)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/pdtp-execution-form.tsx:224-237 (`<input name="executedQuantity" … className="h-9 rounded-md border …" aria-label="Cantidad">`) y :255-265 (`<input name="evidenceText" …>`; `state.fieldErrors` sólo alimenta `aria-invalid`, nunca `Field error`), :275-279; app/(app)/prevencion/pdtp/[programId]/program-lifecycle-controls.tsx:396-427 (`<label>` + `Textarea` + párrafo «Mínimo 10 caracteres», cuando `ConfirmDialog` ya trae `reasonLabel`/umbral único); app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:122 (`<input name="scopeValue" … className="h-10 … bg-transparent">`); app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-create-dialog.tsx:140,151,246,260 (cuatro `<input>` con las clases de `Input` copiadas a mano, dos de ellos `disabled` con `opacity-70`)

**Evidencia:** [sólo estático] (no se enviaron formularios). `pdtp-execution-form.tsx:226: <input id="exec-qty" name="executedQuantity" type="number" … className="h-9 rounded-md border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2 text-sm …" aria-invalid={!!state?.fieldErrors?.executedQuantity} />`. El `Field` envolvente no recibe `error`, de modo que una cantidad inválida marca `aria-invalid` sin texto ni borde rojo.

**Impacto concreto:** quien registra una ejecución con cantidad fuera de rango sólo ve el mensaje genérico de abajo (o un toast) y ningún campo marcado; el input crudo no muestra foco/error con los tokens del sistema; la altura fija (h-9/h-10) tampoco sube a 44 px en móvil.

**Corrección:** `Input` + `Field error={state.fieldErrors?.executedQuantity?.[0]}`; `ConfirmDialog` con `reasonLabel` en lugar de `ReasonDialog`; `Input`/`Combobox` de cargos en EPP.

**Novedad:** Nuevo

**Origen:** PV1-21

---

#### UIUX-120 — Ficha del programa PDTP: seis bloques apilados antes de las actividades, jerga de sistema («Libro de cumplimiento», «reintento», mensaje de error crudo) y título largo que trunca la miga

**Severidad:** Medium

**Regla incumplida:** 5-second test, A3, A4/lenguaje de usuario, DESIGN.md TopBar (miga legible)

**Rutas afectadas:** /prevencion/pdtp/[programId]

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/page.tsx (bloques: preparación, toma de conocimiento, libro de cumplimiento, estado del programa, hoja/faena/vista, control de cambios); app/(app)/prevencion/pdtp/[programId]/fulfillment-backlog-panel.tsx

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1.jpg (1440×900): la primera pantalla muestra «Actividades listas para ejecutar 80 de 82» y «Toma de conocimiento» (7 filas «0 de N»); «Libro de cumplimiento: 751 hechos esperando que el programa esté vigente · 40 eventos pendientes de reintento» con «Último error: Sin programa PDTP vigente que cubra la faena Santa Fe para higiene y vigilancia del 26-10-2026…»; el estado «Enviar a revisión» deshabilitado aparece recién en el cuarto bloque; la miga queda como «In… / Preven… / Programa de t… / Programa de Trabajo Preventivo S…» por el título largo más tres acciones.

**Impacto concreto:** la jefatura que debe activar el programa no ve cuál es el siguiente paso; el mensaje de error técnico se expone sin acción; la miga es ilegible a 1440 px.

**Corrección:** abrir con «Estado del programa» + una sola acción siguiente; plegar Toma de conocimiento, Libro y Control de cambios; traducir el error a «Hay 751 hechos guardados que se acreditarán al activar el programa»; título de página corto (el nombre completo va en la descripción).

**Novedad:** Nuevo

**Origen:** PV1-25

---

#### UIUX-121 — Aplicabilidad por faena: texto «&lt;» literal en la insignia, botones de ícono sin etiqueta y columna «Estado faena» repetida

**Severidad:** Medium

**Regla incumplida:** Método 10 (errores de sintaxis de la UI), TB2, TB4, WCAG 2.2 2.5.3 / 4.1.2

**Rutas afectadas:** /prevencion/pdtp/aplicabilidad

**Archivo y líneas:**
app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:213 (`label: "No aplica (&lt;25 trab.)"`), :251-268 (dos `Button size="icon"`/`size="sm"` con sólo `title`), :209-219 y :238-247 (columnas «Estado faena» = «Aplica» y «Asignada a» = «Todo el cargo responsable» en casi todas las filas), :198 (`--color-surface-muted`, ver PV1-03), :131 (`<label className="text-eyebrow">`)

**Evidencia:** [sólo estático] (con el programa en borrador la tabla no se dibuja, ver PV1-02). `pdtp-aplicabilidad-client.tsx:213: <MetaBadge meta={{ label: "No aplica (&lt;25 trab.)", variant: "warning" }} title="Auto-excluida por CPHS < 25 trabajadores (R4)" />`: en una cadena JS la entidad no se decodifica, así que la insignia mostrará «&lt;» tal cual.

**Impacto concreto:** en las faenas de menos de 25 trabajadores (6 de las 8 con dotación: Teno 3, Horcones 5, Oficina Central 8, Masisa 19, Biodiversa 20, Santa Fe 21) la insignia sale con el texto «No aplica (&lt;25 trab.)»; los íconos ⚙ y ✕/✓ no tienen nombre visible (sólo `title`, inaccesible al tacto) y ✕ excluye una actividad de la faena; «Aplica» ocupa una columna para decir lo normal.

**Corrección:** `label: "No aplica (menos de 25 trabajadores)"`; `RowActions` («Configurar parámetros», «Excluir de esta faena») con `aria-label="Acciones de N°{n}"`; la columna de estado sólo marca excepciones (TB2); «R1/R2» con tooltip o renombrar.

**Novedad:** Nuevo

**Origen:** PV1-27

---

#### UIUX-122 — Panel de seguimiento del PPA: las validaciones se avisan sólo con toast (sin `Field error`) y con umbrales de 3/5 caracteres distintos del umbral único del repositorio

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (`Field` con `error`), Checklist: mutation success/error feedback, `lib/validation/reason-thresholds.ts` (umbral único)

**Rutas afectadas:** /prevencion/ppa/[id]

**Archivo y líneas:**
app/(app)/prevencion/ppa/[id]/ppa-workflow-panel.tsx:96-100 (referencia ≥ 3), :115-117, :127-135 (≥ 5), :155-160 (≥ 5), :163-168 (≥ 5), sin ningún `error=` en el archivo (`grep error= → 0`); comparar con review-panel.tsx:82-84 (`isValidReason` + `Field error`)

**Evidencia:** [sólo estático] `if (!capa || evidenceReference.trim().length < 3) { toast.error("Indica una referencia verificable para la evidencia."); return }`; `cancelPpaAction` exige «al menos 5 caracteres» mientras el panel de revisión usa `isValidReason` (10).

**Impacto concreto:** el aviso desaparece a los pocos segundos y no marca el campo; en una cancelación o cierre de un trabajo detenido, quien escribe 4 caracteres no ve cuál campo falla; el criterio de motivo cambia entre pantallas del mismo flujo.

**Corrección:** `Field error` + `aria-invalid` por campo y `isValidReason`/`reasonRequiredMessage` en todos los motivos del flujo.

**Novedad:** Nuevo

**Origen:** PV1-32

---

#### UIUX-123 — Evaluaciones SST (lista): corta en 50 trabajadores sin avisar ni paginar, la búsqueda del TopBar no filtra y no hay tarjeta móvil

**Severidad:** Medium

**Regla incumplida:** A2/Search architecture (filtro o búsqueda real en listas largas), TB5, TB6, Método 6 (`DataTable`), Checklist: loading/limits visibles

**Rutas afectadas:** /prevencion/evaluaciones

**Archivo y líneas:**
app/(app)/prevencion/evaluations-page.tsx:25 (`listEvaluationsGroupedByWorker(worksiteIds, 50, 0)`), app/(app)/prevencion/evaluation-list.tsx:48-58 (`TableRoot` con 6 columnas, sin `renderMobileCard`, sin filtros), :69-80 (fila `role="link"` con `onClick` + `<Link>` interno), :52-53 y :114-136 («Pendiente» como texto plano en cada rol sin evaluación), :54 (`ADMIN_CONTRATO_DEFAULT_LABEL` fijo en la cabecera)

**Evidencia:** [sólo estático] el límite 50 y el offset 0 están fijos en la página; no existe «Ver más», paginación ni contador. La lista no usa `DataTable`, así que el input «Filtrar en esta página…» (visible en la ruta) no filtra nada. En la ficha del trabajador la etiqueta del segundo rol sale por faena (`adminContratoLabel(worker.adminContratoLabel)`), mientras la cabecera de la lista usa siempre el rótulo por defecto.

**Impacto concreto:** con más de 50 trabajadores evaluados el prevencionista no encuentra a los restantes ni sabe que existen (la búsqueda no los alcanza porque nunca se cargan); en el teléfono la tabla de 6 columnas obliga a desplazarse; «Pendiente» en las tres columnas de estados no distingue «sin iniciar» de «no aplica a su cargo».

**Corrección:** `DataTable` con `searchKeys` (nombre, RUT, faena), paginación de servidor o «Cargar más» con total visible, `renderMobileCard` (trabajador + RUT, faena, siguiente evaluación pendiente), filtro «Requiere tu atención» (TB5); cabecera con el rótulo de la faena o «Supervisor / Administrador de contrato»; «Pendiente» como `MetaBadge` sólo cuando la evaluación corresponde al cargo.

**Novedad:** Nuevo

**Origen:** PV1-33

---

#### UIUX-124 — PPA público: sin red, «Verificar RUT» falla con un mensaje genérico y nada guía a la identificación manual

**Severidad:** Medium

**Regla incumplida:** interfaces de faena (mala conectividad: estados de error con salida); UI Audit Checklist «mutation success/error feedback»

**Rutas afectadas:** /ppa (paso 1)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-steps.tsx:81-102 y :148-154; lib/hooks/use-rut-identity.ts:77-80; components/pwa/offline-banner.tsx:43

**Evidencia:** [ejecución] Móvil, `setOffline(true)`, RUT `12345678-5` + «Verificar» → único aviso: toast «Error al buscar el trabajador.». El banner dice «Sin conexión: tu PPA se guardará y enviará automáticamente», pero `nextStep()` exige trabajador verificado o nombre manual, así que el trabajador queda atascado en el paso 1 sin saber que debe pulsar «No estoy en la lista (identificación manual)». Captura `qa/reports/uiux-2026-12-03/PV2-ppa-offline-rut-mobile.png`.

**Impacto concreto:** la promesa «Funciona sin conexión a internet» del encabezado se rompe en el primer paso justo en el escenario offline; el trabajador sin señal cree que el formulario está roto. Además el RUT pide «sin puntos, con guion» y no formatea por el usuario.

**Corrección:** en `useRutIdentity`/`PpaIdentityStep`, si `!online` mostrar bajo el campo «Sin conexión: no podemos verificar tu RUT. Usa «Identificación manual»; tu PPA quedará pendiente de validación», o conmutar solo a modo manual; normalizar el RUT al escribir (puntos y guion automáticos, `inputMode="text"`, `autoComplete="off"`).

**Novedad:** Nuevo

**Origen:** PV2-03

---

#### UIUX-125 — Formularios públicos de faena con blancos de 19–24 px en vez de ≥ 44 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad («targets táctiles de 44×44 px en mobile»); WCAG 2.2 2.5.8; interfaces de faena (guantes)

**Rutas afectadas:** /ppa (paso 1 y 2), /ppa/result/[token] (estática: requiere token), /acuse/... (estática)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-steps.tsx:148-154 (botón «No estoy en la lista», sólo texto subrayado) y :247-252 (8 casillas de controles); components/ui/checkbox.tsx:26-35 (`min-h-6`, casilla 16 px); app/(public)/ppa/result/[token]/page.tsx:115-117 (enlace «Realizar otro PPA»)

**Evidencia:** [ejecución] Móvil 390 px: botón «No estoy en la lista…» 228×19 px; las 8 filas de «¿Tengo todos los controles implementados?» miden 324×24 px, separadas por 8 px; casilla 16×16. Captura `PV2-ppa-paso2-mobile.png`.

**Impacto concreto:** tocar la casilla equivocada entre filas de 24 px, con guantes, es lo normal; es la lista que decide si el trabajo parte («controles mínimos»). El atajo manual (única salida cuando el trabajador no está en la lista) es el enlace más difícil de acertar.

**Corrección:** en el primitivo `Checkbox` una variante `touch` (o `min-h-11` bajo `sm`) y usarla en los formularios públicos; el botón manual como `Button variant="ghost"` de ancho completo; el enlace del resultado como `Button asChild variant="secondary"`.

**Novedad:** Nuevo

**Origen:** PV2-04

---

#### UIUX-126 — CAPA: el buscador filtra sólo las 50 filas de la página y «vencida» se dice sólo con color

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md «Search architecture» (listas con paginación de servidor: input propio + `disableInternalSearch`); WCAG 2.2 1.4.1 (uso del color); TB3 (la alerta dice qué hacer)

**Rutas afectadas:** /prevencion/capa

**Archivo y líneas:**
app/(app)/prevencion/capa/capa-list.tsx:70,87,97 (filtro local por `searchQuery`) y :237 (`overdue ? "font-semibold text-[var(--color-danger)]" : "tabular-nums"`); app/(app)/prevencion/capa/page.tsx:29-34,47-48 (`pageSize = 50`, `listCapaActionsPage`)

**Evidencia:** [ejecución] `/prevencion/capa` (mock): `table.rows = 50` con 155 CAPA en base (65 pendientes, 54 cerradas, 14 en curso…) → más de una página (50 por página); el input de la barra superior recorta sólo esas 50 filas. El plazo vencido difiere de uno vigente únicamente en color y peso, sin texto («Vencida hace N días») ni acción.

**Impacto concreto:** quien busca «CAPA-2026-0127» o una faena que cae en la página 2–4 ve «No hay acciones con estos filtros» y concluye que no existe; quien no distingue el rojo del gris (o imprime) no ve cuáles vencieron.

**Corrección:** agregar `/prevencion/capa` a `ROUTES_WITH_OWN_SEARCH` y un buscador propio rotulado que viaje por `?q=` al servicio (como `documentacion`), o paginar en cliente; mostrar «Vencida · 12 d» como texto + `Badge` y en móvil usar tarjeta.

**Novedad:** Nuevo

**Origen:** PV2-10

---

#### UIUX-127 — Incidentes: la alerta de plazo vencido no llega a la fila y la tarjeta móvil lleva seis datos más un botón «Ver»

**Severidad:** Medium

**Regla incumplida:** TB3, TB4 («el detalle se abre con clic en la fila, no con un botón Ver»), TB6 (identidad + señal + máx. dos datos), TB5

**Rutas afectadas:** /prevencion/incidentes

**Archivo y líneas:**
app/(app)/prevencion/incidentes/incident-list.tsx:45 (`hasOverdueNotifications` está en el tipo y nunca se lee), :90 (tile «Plazos atrasados»), :146-163 (`renderMobileCard` con Faena, Empresa, Ocurrió, Gravedad, Ubicación + `actions={<Button>Ver incidente`)

**Evidencia:** [código] `grep hasOverdueNotifications incident-list.tsx` → sólo la declaración del tipo (línea 45). El tile «Plazos atrasados · DIAT/DIEP/autoridad» filtra por `?quick=overdue`, pero las filas resultantes no muestran cuál plazo venció ni ofrecen «Registrar DIAT». La tarjeta móvil repite Faena/Empresa/Ocurrió/Gravedad/Ubicación.

**Impacto concreto:** el supervisor filtra «Plazos atrasados» y recibe filas idénticas a las demás; el plazo legal (DIAT/DIEP) es la condición que más importa de la lista. En móvil la tarjeta pasa de largo de lo que importa.

**Corrección:** mostrar en la celda de Estado una insignia/acción TB3 («Registrar DIAT», «Notificar Seremi») cuando `hasOverdueNotifications`; reducir la tarjeta a código + tipo, gravedad/estado y fecha; quitar el botón «Ver incidente» (la identidad ya enlaza); ofrecer `Todos · Requiere tu atención (N)` (TB5).

**Novedad:** Nuevo (el buzón truncado a 20 de `PublicIncidentReportsPanel` es Ya reportado: AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md INC-09, sigue vigente: `listPublicIncidentReports({ ..., limit: 20 })` en public-reports-panel.tsx:19 y el contador `String(reports.length)` en :26)

**Origen:** PV2-11

---

#### UIUX-128 — Emergencias: la paginación recarga la página completa y el inventario de equipos vencidos no lleva a ningún lado

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md «Navigation and scroll preservation» (paginación = `router.replace` + `scroll:false`); A1/TB3 (un número que no cambia ninguna decisión, o la cifra sin acción)

**Rutas afectadas:** /prevencion/emergencias

**Archivo y líneas:**
app/(app)/prevencion/emergencias/emergency-list.tsx:93-97 (`window.location.search = params.toString()`) y :127-134 + :160-171 (franja «Inventario de emergencia»)

**Evidencia:** [código] `navigatePlansPage` asigna `window.location.search`: navegación de documento completa (pierde scroll, estado de las pestañas y el estado del TopBar). La franja muestra «Equipos / Vencidos / Inspección atrasada / Fuera de servicio» como `<dl>` de texto; el comentario del archivo admite que «no filtra ninguna de las dos pestañas» y «los vencimientos llegan a la bandeja».

**Impacto concreto:** el único lugar que cuenta extintores vencidos de la faena no deja abrir cuáles son; el supervisor tiene que adivinar en qué plan está cada equipo. Paginar parpadea la pantalla entera.

**Corrección:** `router.replace(\`?${params}\`, { scroll: false })` (como `capa-list.tsx`); convertir «Vencidos» e «Inspección atrasada» en enlaces a la lista de recursos por plan con el filtro (o a la fila de «Atención requerida» de la portada).

**Novedad:** Nuevo

**Origen:** PV2-14

---

#### UIUX-129 — Solicitudes de derechos (ARCO): hasta cinco botones por fila y el plazo legal no se señala

**Severidad:** Medium

**Regla incumplida:** TB4 (una acción contextual a la vista, el resto en `RowActions`), TB3, TB5, TB7

**Rutas afectadas:** /prevencion/privacidad/solicitudes

**Archivo y líneas:**
app/(app)/prevencion/privacidad/solicitudes/privacy-requests-workbench.tsx:179 (`Vence {formatDate(row.dueAt)}`) y :181-187 (Gestionar, acción rápida, Retener, Completar, Rechazar, Exportar)

**Evidencia:** [código] Una solicitud `en_proceso` muestra «Gestionar» + «Retener» + «Completar» + «Rechazar» (+ «Exportar» si procede) en la misma fila; «Completar» (primario) y «Rechazar» (terminal) quedan contiguos. El plazo `Vence …` se pinta igual para vencidas, próximas y para `completada`/`rechazada` (no hay distinción de estado ni de `todayInChile()`); no existe filtro «Requiere tu atención».

**Impacto concreto:** un clic mal dirigido cierra un derecho del titular; el responsable no ve cuáles solicitudes están fuera de plazo, que es la obligación legal de este módulo.

**Corrección:** dejar sólo la acción TB3 de la etapa («Confirmar identidad», «Completar») y mover Retener/Rechazar/Exportar a `RowActions`; insignia «Vence en N d» / «Vencida hace N d» sólo si el estado está abierto; segmentado `Todos · Requiere tu atención (N)`.

**Novedad:** Nuevo (estados y derechos sí están mapeados a etiquetas: `PRIVACY_REQUEST_STATUS_META`, `PRIVACY_RIGHT_LABELS`)

**Origen:** PV2-15

---

#### UIUX-130 — Auditoría de accesos sensibles: el «actor» es un ID, la acción y el dominio son códigos y no hay estado vacío

**Severidad:** Medium

**Regla incumplida:** A6 (nunca el valor crudo de un enum/ID), A4 (estado vacío con significado + CTA), Checklist «empty state»

**Rutas afectadas:** /prevencion/privacidad/auditoria

**Archivo y líneas:**
app/(app)/prevencion/privacidad/auditoria/page.tsx:53-59 y :77-87 (`entry.domain`, `entry.action`, `entry.actorUserId ?? "sistema"`, `entry.dataClass · entry.confidentiality`, en `font-mono`); :40 (botón primario armado a mano con `<Link className="inline-flex h-8 … bg-[var(--color-primary)]">` en vez de `Button asChild`)

**Evidencia:** [código] las dos tablas se pintan con `.map` sin ramas para 0 filas (sólo cabeceras); `actorUserId` es el id de usuario sin resolver a nombre; `domain`/`action` salen como `health`, `view_clinical` etc. [sólo estático para datos: la base mock no trae filas de auditoría sensibles visibles en la visita]. El botón de página mide 32 px y no usa el primitivo.

**Impacto concreto:** quien revisa «quién abrió datos clínicos» ve identificadores opacos y snake_case; no puede completar la revisión sin consultar la base. Una auditoría vacía parece una tabla rota.

**Corrección:** resolver `actorUserId` a nombre/rol (como en la bitácora de TI), mapear `domain`/`action`/`dataClass` con catálogos en español + `Badge`, `EmptyState` «Sin accesos sensibles en el período», `Button asChild` para el enlace de cabecera. (La truncación a 500 filas y los duplicados: Ya reportado PRIV-04.)

**Novedad:** Nuevo

**Origen:** PV2-16

---

#### UIUX-131 — Alcotest y CGRD: un fallo de red en el diálogo se traga el error; fecha-hora nativa en vez de `DateTimePicker`

**Severidad:** Medium

**Regla incumplida:** Checklist «mutation success/error feedback»; interfaces de faena (reintento sin perder lo tecleado); A6 (`DateTimePicker`/`DatePicker` del sistema)

**Rutas afectadas:** /prevencion/alcotest, /prevencion/cgrd (+ /prevencion/cphs/[committeeId], /prevencion/cphs para la fecha-hora)

**Archivo y líneas:**
app/(app)/prevencion/alcotest/alcotest-workbench.tsx:342-364 (`save()`: `try { … uploadAlcotestEvidence(fetch) … recordAlcoholTestAction } finally { setPending(false) }`, sin `catch`) y :397 (`<Input type="datetime-local">`); el mismo patrón en `DispatchDialog` (:444, `save()` en :488); app/(app)/prevencion/cgrd/cgrd-workbench.tsx:472-480, 501-508, 525-532 (+4 más: `try … finally { setPending(false) }` sin `catch`); fecha-hora nativa en cphs/cphs-dialogs.tsx:118, cphs/[committeeId]/committee-detail.tsx:436 y :529. `components/ui/date-time-picker.tsx` existe y lo usan Emergencias, CGRD y RE-20.

**Evidencia:** [código] `uploadAlcotestEvidence` usa `fetch` (lanza `TypeError` sin red) y no hay `catch`: la promesa rechazada queda sin manejar, `finally` re-habilita «Registrar» y el diálogo no muestra nada. Con red caída el supervisor que registró un control de alcotest (positivo/negativo, con evidencia) no recibe aviso de que no se guardó.

**Impacto concreto:** control de alcotest tomado en terreno que parece guardado y no lo está; una evidencia ya subida de una casilla previa queda sin registro asociado. En escritorio (CGRD), un error de red desaparece sin mensaje.

**Corrección:** `useOperation` (traduce la caída de red a «Sin conexión: no se pudo enviar…») o `catch` con `setError`; sustituir los `datetime-local` por `DateTimePicker` dentro de `Field`.

**Novedad:** Nuevo

**Origen:** PV2-18

---

#### UIUX-132 — Reportar incidente (autenticado): formulario largo para una «captura rápida», etiquetas sin `Field` y obligatorios sin marca

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (ALWAYS `Field` con `required`/`error`/`helper`); interfaces de faena (pocos pasos); WCAG 2.2 3.3.2 y 1.3.1

**Rutas afectadas:** /prevencion/incidentes/reportar, /prevencion/incidentes/re20-offline (reutiliza el formulario)

**Archivo y líneas:**
app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:297-379 (`<Label>` + `<div className="space-y-2">` a mano; «Ocurrencia» :315, «Conocimiento» :322, «Gravedad real» :340 y «Gravedad potencial» :354 son `<Label>` sin `htmlFor`), :366-370 (`required` condicional de «Medidas inmediatas» y casilla «Operación suspendida» sin sugerir nada para grave/fatal)

**Evidencia:** [código] al menos 9 controles obligatorios (faena, empresa, tipo, 2 fechas, 2 horas, lugar y relato; más medidas inmediatas y 2 de la persona según el caso) en una sola página para una pantalla que se describe como «Captura rápida móvil» (page.tsx: description); `occurredDate`/`knownDate` usan `DatePicker` sin `ariaLabel` y su `<Label>` no los asocia; ninguno de los `required` muestra `*`; al elegir «Grave» o «Fatal» el campo «Medidas inmediatas» pasa a obligatorio sin aviso y «Operación suspendida» no se marca.

**Impacto concreto:** quien reporta desde una faena rellena el doble de campos que el canal público (5) y descubre al enviar —por el aviso nativo— que «Medidas inmediatas» era obligatoria; el lector de pantalla anuncia dos controles de fecha sin nombre.

**Corrección:** usar `Field` (con `required`) en cada campo; fijar «Conocimiento = Ocurrencia» por defecto dentro de un `<details>` «Si lo supiste después»; al elegir grave/fatal mostrar un `Callout` («Suspende la operación y documenta medidas inmediatas») y preseleccionar «Operación suspendida».

**Novedad:** Nuevo

**Origen:** PV2-23

---

#### UIUX-133 — Indicadores de daño material/ambiental: gráficos con colores de estado como categorías (2,5–2,7:1) y sin «Ver datos»

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos (estado ≠ categoría; ≥3:1; «cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`); WCAG 2.2 1.4.11; app/AGENTS.md regla 8

**Rutas afectadas:** /prevencion/indicadores-material-ambiental (pestaña «Gráficos»)

**Archivo y líneas:**
app/(app)/prevencion/indicadores-material-ambiental/material-environmental-charts.tsx:9-19 (`ChartCard` local), :54-56, :67-69, :80-82, :93-95 (`fill="var(--color-signal)"`, `var(--color-warning)`, `var(--color-info)`), :60 y :86 (textos «su tabla equivalente está en esa tarjeta»)

**Evidencia:** [cálculo sobre los tokens de globals.css] `--color-signal` = 2,73:1 y `--color-warning` = 2,53:1 sobre blanco (< 3:1 de WCAG 1.4.11); sólo `--color-info` pasa (5,44:1). El naranja `signal` está reservado a «pendientes», aquí codifica «Inc. peligrosos». Cuatro gráficos usan `ChartCard` local, no `ChartSection`/`ChartDataTable`: la tabla equivalente vive en otra pestaña («Desglose mensual») y el texto remite a «esa tarjeta», que no existe en la pantalla de gráficos.

**Impacto concreto:** las series naranja y amarilla son casi indistinguibles entre sí y del fondo para personas con baja visión o daltonismo; quien navega con lector de pantalla y llega a «Gráficos» no tiene alternativa de datos a mano (el texto lo manda a una tarjeta inexistente).

**Corrección:** `CHART_COLORS`/`CHART_SERIES` de `lib/chart-palette.ts` para categorías (tipo de evento); `ChartSection` con `data` («Ver datos»); eliminar las dos frases de remisión.

**Novedad:** Nuevo

**Origen:** PV2-24

---

#### UIUX-134 — Higiene: columnas que repiten el mismo valor en todas las filas y un ciclo vencido que la fila llama «Pendiente»

**Severidad:** Medium

**Regla incumplida:** TB2 (≥ 80 % iguales no es columna), TB3 (la alerta dice qué hacer y el estado vence), TB7

**Rutas afectadas:** /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]

**Archivo y líneas:**
app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:126-127 y :138 (columna «Retirado»: `{member.leftOn ?? "—"}`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:63 (`overdue` se calcula con `item.dueOn < todayInChile()`), :108-122 (columnas «Matriculado», «Vence» y «Estado», este último con `SURVEILLANCE_STATUS_LABELS[item.status]`)

**Evidencia:** [ejecución] GES-CHA-RUI-01: «Retirado» = «—» en las 6 filas (100 %). Programa PV-CHA-PREXOR: la cabecera dice «Vencidos 6», pero las 6 filas muestran «Estado: Pendiente» con «Vence 2026-11-20» (anterior al 2026-12-03); la acción «Registrar resultado» sí aparece. El estado de la fila no refleja el vencimiento que la cabecera cuenta.

**Impacto concreto:** una columna siempre vacía ocupa ancho y obliga a leer 6 guiones; quien mira sólo la tabla cree que el control está «pendiente» en plazo cuando ya incumplió el ciclo de vigilancia de salud (obligación legal).

**Corrección:** quitar «Retirado» (mostrar «Retirado el …» sólo en la fila que lo tenga, `Badge`) y «Matriculado» (sube a texto secundario); en «Estado» usar «Vencido hace N días» (`Badge` warning/danger) cuando `dueOn < todayInChile()` y el estado es `pending`/`summoned`, manteniendo «Registrar resultado» como acción TB3.

**Novedad:** Nuevo

**Origen:** PV2-31

---

#### UIUX-135 — Ficha de CAPA: prioridad, conciliación, eficacia y tipo de cambio salen como enum crudo y la fecha en ISO

**Severidad:** Medium

**Regla incumplida:** A6 (nunca el valor crudo de enum; mapear a etiqueta + `Badge`), TB7

**Rutas afectadas:** /prevencion/capa/[id]

**Archivo y líneas:**
app/(app)/prevencion/capa/[id]/page.tsx:80 (`${bundle.action.priority} · ${bundle.action.targetDate}`), :81 (`value={bundle.action.reconciliationStatus}`), :82-84 (`effectivenessStatus`), :121-123 (`item.changeType` cuando no es `status`)

**Evidencia:** [ejecución] `/prevencion/capa/mock-prev-a-capa-0088` (admin): «Prioridad / plazo: medium · 2026-11-01», «Conciliación: needs_assignment», «Eficacia: effective · Verificado en recorrido…» y filas del «Historial inmutable» tituladas «evidence» y «created». La lista (`capa-list.tsx`) sí traduce prioridad y estado (`PRIORITY_LABEL`, `CAPA_STATUS_LABELS`).

**Impacto concreto:** la ficha de la acción correctiva —el documento al que llega todo el equipo desde la lista, el PPA o un incidente— mezcla español con identificadores internos y un plazo sin formato; la jefatura no puede leer a primera vista si la CAPA está conciliada o fue eficaz.

**Corrección:** reutilizar `PRIORITY_LABEL` y mapas `CAPA_RECONCILIATION_LABELS`/`CAPA_EFFECTIVENESS_LABELS`/`CAPA_CHANGE_LABELS` (en `lib/prevention/capa.ts`) con `MetaBadge`, y `formatDate(targetDate)`; el hallazgo generado desde PPA (`Carlos Saez Ferreira · conductor_batea`) debería traducir `tipoTrabajo` con `tipoTrabajoLabel` al componerse en el servicio.

**Novedad:** Nuevo

**Origen:** PV2-32

---

#### UIUX-136 — Mapa de riesgos: marcadores de 16 px dentro de un `role="button"` y nivel de riesgo sólo por color, sin leyenda

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 4.1.2 (axe `nested-interactive`), 2.5.8 (blanco ≥ 24 px; 44 px en móvil según DESIGN.md), 1.4.1 (uso del color); DESIGN.md § Gráficos («Estado ≠ categoría», leyenda)

**Rutas afectadas:** /prevencion/cgrd/mapa

**Archivo y líneas:**
app/(app)/prevencion/cgrd/mapa/risk-map-panel.tsx:147-154 (contenedor `role="button"` con `tabIndex` y `onClick` cuando `canEdit`) y :169-177 (cada marcador es un `<button className="absolute size-4 …" style={{ backgroundColor: riskLevelColor(…) }}>`); lib/prevention/risk-levels.ts:61-64

**Evidencia:** [código] el contenedor es `role="button"` (con `aria-label` que invita a hacer clic para ubicar un marcador) y contiene botones hijos: los hijos de un `role=button` son presentacionales, así que lector de pantalla y teclado no alcanzan los marcadores como controles independientes; cada marcador mide 16×16 px. No hay leyenda visible del color (`riskLevelColor`); el nivel sólo está en `aria-label`/`title` (tooltip al pasar el puntero).

**Impacto concreto:** en un teléfono (o con baja visión) es imposible tocar un marcador concreto cuando hay varios cercanos; quien ve el plano no sabe qué color es «Importante» o «Intolerable» sin pasar el mouse por cada punto.

**Corrección:** contenedor `div` con un botón explícito «Agregar marcador» (y el clic sobre el plano como atajo de puntero), marcadores `size-6` (≥ 24 px, 44 px con zona de toque) con forma además de color (círculo/triángulo/cuadrado por nivel) y una leyenda `RiskLevelLegend` bajo el plano.

**Novedad:** Nuevo

**Origen:** PV2-34

---

### Low (120)

#### UIUX-137 — Insignias de estado armadas a mano (`<span class="rounded-full bg-…-tint">`) en vez de `Badge`/`StateBadge`/`MetaBadge`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Badge («un solo tratamiento tipográfico para todas las variantes»); `no-raw-badge-variant-map` (sólo mira `<Badge variant>`)

· components/AGENTS.md («Reuse Before Creating», un solo tratamiento tipográfico de `Badge`) · DESIGN.md Badge · A5 (una dimensión, una representación)

**Rutas afectadas:** `/compras` (lista), `/solicitudes/nueva` y edición (editor de ítems), `/seguimiento/[itemId]`, `/seguimiento`, `/admin/usuarios`, `/admin/productos`, `/prevencion/ppa/[id]`

Además (ADQ-20): `/compras`, `/aprobaciones`, `/solicitudes/[id]` (editor de ítems)

**Archivo y líneas:**
`app/(app)/compras/oc-list-rows.tsx:30`, `:33`, `:36`, `:172`; `app/(app)/solicitudes/item-editor.tsx:194`, `:270`; `app/(app)/solicitudes/request-form.tsx:277`; `app/(app)/seguimiento/[itemId]/trazabilidad-item-tables.tsx:364`, `:401`; `components/states/request-progress-panel.tsx:37`; `app/(app)/admin/usuarios/permission-section.tsx:45`; `app/(app)/admin/productos/epp-variant-preview.tsx:24`; `app/(app)/prevencion/ppa/[id]/revoke-token-button.tsx:19`

Además (ADQ-20): `app/(app)/compras/oc-list-rows.tsx:30,33,36,166,172` (cinco `<span className="inline-flex … rounded-full bg-…-tint …">`: «Factura pendiente de conciliar», «Facturación parcial», «Recepción pendiente», contador de facturas, «Sin factura»), `app/(app)/aprobaciones/request-group.tsx:121` («N pendientes»), `app/(app)/solicitudes/item-editor.tsx:194,270` (insignias de producto inactivo).

**Evidencia:** [sólo estático]
```
oc-list-rows.tsx:30  <span className="inline-flex items-center rounded-full bg-warning-tint px-2 py-0.5 text-xs font-medium text-warning-ink">Factura pendiente de conciliar</span>
oc-list-rows.tsx:172 <span className="… bg-signal-tint … text-signal-ink">Sin factura</span>
```

Evidencia adicional (ADQ-20): [sólo estático] Cada una repite colores y tamaños (`px-2 py-0.5 text-xs`, `px-1.5 py-px text-2xs`) en vez de `MetaBadge meta={{ label, variant }}`; en la lista de OC conviven en una misma fila el `StateBadge` de la OC y estas píldoras de factura con tamaños distintos.

**Impacto concreto:** la bandeja de Compras muestra «Sin factura», «Factura pendiente de conciliar», «Facturación parcial» y «Recepción pendiente» con pills propios (mismo tono que `Badge` hoy, pero ajustes de `Badge` —tamaño, punto, tono— no los alcanzan); el enlace entre estado y color lo decide cada archivo.

También (ADQ-20): cualquier ajuste del `Badge` (contraste, punto, tamaño) no las alcanza y las filas de la bandeja de Compras mezclan tres alturas de píldora.

**Corrección:** `<Badge variant="warning|info|signal|neutral">` (o `StateBadge`); un `no-restricted-syntax` sobre `bg-*-tint`+`text-*-ink` en `span` fuera de `components/ui/badge.tsx`.

Variante (ADQ-20): reemplazarlas por `MetaBadge` (variantes `warning`, `info`, `neutral`, `signal`) y, en el caso del contador, un `Badge variant="neutral"`.

**Novedad:** Nuevo

**Origen:** SCN-19, ADQ-20

---

#### UIUX-138 — Vistas de impresión mandan a `/login` a quien ya tiene sesión pero no el permiso; `PrintTrigger` copiado cinco veces

**Severidad:** Low

**Regla incumplida:** Checklist: «mutation success/error feedback» · components/AGENTS.md («Reuse Before Creating», no duplicar la lógica de descarga) · Prioridad: autorización visible (el destino del rechazo debe decirlo)

· Estados de UI («Sin permisos → `/forbidden`»), DESIGN.md Estados de UI

**Rutas afectadas:** `/compras/[id]/print`, `/sst/[id]/print`, `/entregas/[id]/print`

Además (PV1-35): /prevencion/inspecciones/[runId]/print

**Archivo y líneas:**
`app/(print)/compras/[id]/print/page.tsx:19-20` (`redirect("/login")` también cuando la sesión existe pero falta `purchasing:view`/`receiving:view`), `app/(print)/sst/[id]/print/page.tsx:14-16` (idem con `sst:view`), frente a `app/(print)/entregas/[id]/print/page.tsx:27-28` (`redirect("/forbidden")`); `print-trigger.tsx` duplicado en `app/(print)/{compras/[id],entregas/[id],sst/[id]}/print/`, `app/(print)/ti/actas/[assignmentId]/print/` y `app/(print)/bodega/guias/[id]/print/` (misma `handleDownload` con `fetch`+`Blob`+`<a download>`; línea de error `<span className="print-error" role="status">`, p. ej. `app/(print)/compras/[id]/print/print-trigger.tsx:66`).

Además (PV1-35): app/(print)/prevencion/inspecciones/[runId]/print/page.tsx:30-38 (`try { requirePermission(...) } catch { return "sin-acceso" }`), :50 (`if (data === "sin-acceso") redirect("/login")`)

**Evidencia:** [sólo estático] Tres vistas de impresión resuelven la falta de permiso de tres maneras (`/login`, `/forbidden`, `notFound()`); `/login` con sesión activa reencamina silenciosamente al inicio, sin decir que faltó permiso. Los cinco `PrintTrigger` difieren sólo en el rótulo del enlace de vuelta. El error de generación del PDF sale con `role="status"` (educado) en vez de `role="alert"`.

Evidencia adicional (PV1-35): [sólo estático] el mismo `catch` cubre «sin sesión» y «sin permiso»: ambos van a `/login`; la sesión existente hace que el login rebote al inicio sin explicar por qué no se abrió el acta.

**Impacto concreto:** bajo; la persona sin permiso no entiende por qué «Imprimir» la llevó al inicio; un arreglo del botón (p. ej. mensaje de error accesible, estado de carga) hay que repetirlo en cinco archivos.

También (PV1-35): un jefe de faena que abre el enlace del acta en una faena fuera de su alcance (o sin `prevention:inspections:view`) ve cómo la pantalla «parpadea» entre login e Inicio; no entiende que no tiene acceso (la autorización sí se aplica en servidor: no es un problema de seguridad).

**Corrección:** `redirect("/forbidden")` (o `notFound()`) en las dos vistas; un único `PrintTrigger` en `components/print/` con `backHref/backLabel` y `role="alert"` en el error.

Variante (PV1-35): distinguir `UnauthorizedError` (→ `/login?next=…`) de `ForbiddenError` (→ `/forbidden?desde=…`), como hacen las demás pantallas de Prevención.

**Novedad:** Nuevo

**Origen:** ADQ-29, PV1-35

---

#### UIUX-139 — Enlaces de descarga de Excel armados a mano (`<a download>` y Blob) con seis rótulos distintos, fuera de `ExportButton`/`ExportLink`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Exportar («No se arman enlaces de descarga a mano»; rótulo «Exportar Excel», ícono `EXPORT_ICON`, variante `secondary`); AGENTS.md §Export Pattern

· app/(app)/AGENTS.md A6 «Exportar» (`ExportLink`, rótulo «Exportar Excel», `EXPORT_ICON`, variante `secondary`; «no se arman enlaces de descarga a mano»)

**Rutas afectadas:** `/prevencion/epp-preventivo`, `/prevencion/documentacion/regularizacion`, `/prevencion/pdtp/[programId]/cierres` y `/cierres/[closureId]`, `/prevencion/miper/[id]`, `/combustibles/importar` (errores de importación)

Además (PV2-17): /prevencion/documentacion/regularizacion, /prevencion/documentacion/[id]

**Archivo y líneas:**
`app/(app)/prevencion/epp-preventivo/page.tsx:61` («Exportar cobertura Excel», `variant="secondary"`); `app/(app)/prevencion/documentacion/regularizacion/page.tsx:43` («Exportar hallazgos Excel», botón primario); `app/(app)/prevencion/pdtp/[programId]/cierres/[closureId]/page.tsx:76-80` («Descargar el Excel del cierre»); `app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:162`; `app/(app)/prevencion/miper/[id]/history-panel.tsx:59` («Descargar Excel», enlace subrayado); `app/(app)/prevencion/miper/[id]/workflow-bar.tsx:72`; `lib/combustibles/wizard-helpers.tsx:23-30` (Blob + `createObjectURL` + `link.click()`, sin `catch`)

Además (PV2-17): app/(app)/prevencion/documentacion/regularizacion/page.tsx:42-44 (`<Button asChild size="sm"><a href=… download>Exportar hallazgos Excel</a>`, variante primaria); app/(app)/prevencion/documentacion/[id]/page.tsx:142 (`Exportar expediente Excel`, `variant="secondary"` sin ícono)

**Evidencia:** [sólo estático] Exportación CSV: 0 (`rg -i 'text/csv|\.csv\b|toCsv'` sin coincidencias de exportación). 6 `<a href="/api/…/export" download>` y 1 descarga por Blob frente a 21 usos de `ExportLink`.

Evidencia adicional (PV2-17): [código] el resto de Prevención sí usa `ExportLink` (capa/page.tsx:68, incidentes/page.tsx:84, indicadores, requisitos legales).

**Impacto concreto:** la misma acción lleva 6 rótulos distintos y botón primario vs secundario según módulo; la descarga por Blob no muestra error si `writeBuffer` falla.

También (PV2-17): en Regularización el botón primario de la página es una exportación (el primario debe ser «la acción que crea trabajo»), y ambos pierden el ícono/rótulo estándar.

**Corrección:** `ExportLink href=… label=…` (el componente ya acepta calificativo) en los 6 sitios y `ExportButton` + acción de servidor para el Excel de errores de importación.

Variante (PV2-17): `<ExportLink href=… label="Exportar hallazgos" />` / `label="Exportar expediente"`.

**Novedad:** Ya reportado en parte — SCN-20: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `wizard-helpers.tsx:22-29`, «sigue vigente»); los 6 enlaces Nuevo. El resto: Nuevo.

**Origen:** SCN-20, PV2-17

---

#### UIUX-140 — Error de React en consola al abrir Fuentes de datos: «Each child in a list should have a unique key» (`CopecSyncStatus`)

**Severidad:** Low

**Regla incumplida:** Checklist «console errors»

· Checklist: «console errors»; AGENTS.md raíz (Definition of Done: «no unexplained console/network errors»)

**Rutas afectadas:** `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar` (las tres montan `CopecSyncStatus` desde `FuentesPage`)

Además (CMB1-21): `/combustibles/fuentes`

**Archivo y líneas:**
`app/(app)/combustibles/fuentes/copec-sync-status.tsx:155` (componente), `:408` (`{qualityExport}`) y `app/(app)/combustibles/fuentes/page.tsx:150-162`, `:158`

Además (CMB1-21): `app/(app)/combustibles/fuentes/copec-sync-status.tsx` (componente citado por React), `app/(app)/combustibles/fuentes/page.tsx:150-165` (el elemento pasado desde `FuentesPage`)

**Evidencia:** [ejecución] `crawl.ndjson` admin/desktop, mensaje idéntico en las 3 rutas: `error: Each child in a list should have a unique "key" prop … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage.` Las `map` visibles del archivo (`:42`, `:355`) sí llevan `key`; el hijo sin clave es un elemento que `FuentesPage` pasa por prop (`qualityExport`, `:158`) o el fragmento `actions` (`:307-345`) y que el componente reparte dentro de una lista.

Evidencia adicional (CMB1-21): [ejecución] `crawl.ndjson` (admin, escritorio): `console: ["error: Each child in a list should have a unique \"key\" prop.%s%s See https://react.dev/link/warning-keys … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage."]`; el indicador de Next en la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra «1 issue». No se pudo localizar la lista sin `key` por lectura (todas las `.map` de `copec-sync-status.tsx` y de `SourceRow` llevan `key`); la repetición dirigida con el componente stack de React en desarrollo la resuelve.

**Impacto concreto:** ruido de error en la consola de la pantalla principal de Combustible; indica un hijo reutilizado sin clave estable (reordenar o actualizar la corrida puede remontar el botón de exportar y perder su estado `loading`).

También (CMB1-21): ruido en el CI/E2E y, si la lista cambia de orden, estado mezclado entre filas.

**Corrección:** depurar con el stack de desarrollo y añadir `key` al elemento pasado (o evitar repartir `qualityExport` dentro de un arreglo); añadir esta consola a las comprobaciones de `e2e` de Fuentes (un `page.on('console')` que falle con «unique "key" prop»).

Variante (CMB1-21): reproducir con `npm run dev` y la pila de componentes del aviso, y dar a ese elemento una `key` estable.

**Novedad:** Nuevo

**Origen:** SCN-34, CMB1-21

---

#### UIUX-141 — Filtros que no usan `router.replace(url, { scroll: false })`: PPA (replace sin `scroll:false`, doble consulta) y Pendientes (paginación con `push`)

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md «Navigation and scroll preservation pattern» §1

· app/AGENTS.md «Navigation and scroll preservation» (checklist: ¿se pasa `{ scroll: false }`?); A3 (la página es la lista)

**Rutas afectadas:** `/prevencion/ppa`, `/pendientes`

Además (PV1-10): /prevencion/ppa

**Archivo y líneas:**
`app/(app)/prevencion/ppa/ppa-list.tsx:121` (`router.replace(buildPpaListHref(filterState, page))` sin opciones; además dispara `listPpaAction` en paralelo, `:122-130`); `app/(app)/pendientes/work-queue-workbench.tsx:99-106` (`router.push(…, { scroll: false })` en «Siguiente página»)

Además (PV1-10): app/(app)/prevencion/ppa/ppa-list.tsx:121 (`router.replace(buildPpaListHref(filterState, page))`); app/(app)/prevencion/ppa/page.tsx:100-134 (orden: tira → gráfico mensual → dos rankings → lista → ranking de tareas)

**Evidencia:** [sólo estático] 108 `router.replace(` en el repo; 8 sin `scroll:false`, de los cuales 6 son navegaciones tras una acción (correctas) y 1 es `useUrlFilters`, que lo pasa desde su parámetro `scroll = false` por defecto (`lib/hooks/use-url-filters.ts:13`). `<Link>` de paginación sin `scroll={false}`: 0; `router.push` con query en filtros: 1 (`pendientes`).

Evidencia adicional (PV1-10): [sólo estático] el scroll no pudo reproducirse en mi prueba (el servidor tardó >25 s en resolver el `replace`; `scrollTop` seguía en 1000 y la URL no había cambiado). Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: la barra de pestañas está en y≈1125 (1440×900), el «ranking de tareas» queda debajo de la lista.

**Impacto concreto:** en `/prevencion/ppa` cada cambio de filtro devuelve el scroll al inicio y pide los datos dos veces; en `/pendientes` cada página de la cola agrega una entrada de historial (Atrás recorre la paginación en vez de volver a la pantalla anterior).

También (PV1-10): el filtrado ocurre en la parte baja de una página larga; si Next resetea el scroll, la persona pierde la lista tras cada pestaña o cada tecla (el buscador dispara `replace` con rebote de 250 ms más una segunda llamada a `listPpaAction`).

**Corrección:** `router.replace(url, { scroll: false })` en los dos y, en PPA, que la URL sea la fuente (el `listPpaAction` redundante se elimina).

Variante (PV1-10): `router.replace(url, { scroll: false })` (o `useUrlFilters`); subir la lista sobre los rankings o pasar los gráficos a un colapsable; un solo camino de datos (URL → servidor) en vez de URL + acción de servidor.

**Novedad:** Nuevo

**Origen:** SCN-30, PV1-10

---

#### UIUX-142 — Colores literales (`oklch()`, hex) y peso 700 en íconos de archivo, mapa GPS y pantallas públicas

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Reglas de uso («Nunca hardcodear `oklch()` en componentes»); DESIGN.md §Gráficos («No hay hex»)

· DESIGN.md § Color («nunca hardcodear oklch()/slate-*») y § Tipografía (pesos 400–600; 700 sólo para la marca)

**Rutas afectadas:** `/prevencion/documentacion` (vista de lista, cuadrícula, papelera), `/flota/monitoreo`

Además (PV2-21): /ppa (módulo apagado), /reportar-incidente, /prevencion/documentacion, …/papelera, …/[id]

**Archivo y líneas:**
`lib/prevention/file-icon.ts:38-204` (30 literales; consumido por `components/prevention/document-tile.tsx:112`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:60`, `app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:166`); `app/(app)/flota/monitoreo/fleet-gps-map.tsx:27-30`, `:167`, `:173` (hex `#005c3f`, `#475569`, `#64748b`, `#ffffff`)

Además (PV2-21): app/(public)/ppa/layout.tsx:30-32 (`border-slate-200 bg-white text-slate-950 text-slate-600`); app/(public)/reportar-incidente/page.tsx:31 (`font-bold`); lib/prevention/file-icon.ts:38-100 (27 literales `color: "oklch(0.55 0.18 27)"` etc., usados en document-tile.tsx:57 y papelera-view.tsx:254 con `style={{ color: meta.color }}`)

**Evidencia:** [sólo estático]
```
file-icon.ts:38  return { Icon: FilePdf, label: "PDF", color: "oklch(0.55 0.18 27)" }
file-icon.ts:71  return { Icon: FileTs,  label: "TypeScript", color: "oklch(0.55 0.13 240)" }
fleet-gps-map.tsx:28  const POINT_OFF = "#475569"
```

Evidencia adicional (PV2-21): [código] `ppa/layout.tsx` es la pantalla «PPA Digital no disponible»; el h1 de /reportar-incidente mide `font-weight: 700` (ejecución en PV2-publico-reportar-mobile.png).

**Impacto concreto:** un arcoíris de íconos por tipo de archivo (incluidos TypeScript/CSS/JS que un documento de prevención nunca es) fuera de la paleta; los colores del mapa (MapLibre pide literales) no pasan por `lib/chart-palette.ts`.

También (PV2-21): bajo; son los únicos literales de color de Prevención y no se ven afectados por un cambio de tokens.

**Corrección:** `file-icon.ts` devuelve token (`var(--color-danger)`, `var(--color-info)`, `var(--color-text-muted)`…) con 4 familias (documento, hoja, imagen, otro); el mapa lee los tokens con `getComputedStyle` una vez al montar.

Variante (PV2-21): tokens `--color-*` (y `chart-*` para los íconos de tipo de archivo), `font-semibold`.

**Novedad:** Nuevo

**Origen:** SCN-11, PV2-21

---

#### UIUX-143 — Acciones exportadas sin ninguna comprobación (código muerto alcanzable)

**Severidad:** Low

**Regla incumplida:** Prioridad: autorización; data-security.md:281-291 (id removido del bundle ≠ autorización); app/(app)/AGENTS.md TB3.

**Rutas afectadas:** ninguna pantalla las usa (0 referencias en `app/`, `components/`, `lib/`).

**Archivo y líneas:**
- `app/(app)/combustibles/cargas/actions.ts:31-37` `resolveEntityWorksite(entityType, entityId)`: devuelve faena y rótulo «código · litros» de cualquier carga/TAE/registro por id, sin sesión
- `app/(app)/admin/parametros-operativos/actions.ts:45-47` `getOperationalSettingsAction()`: lee los parámetros operativos sin sesión
- `app/(app)/admin/pdtp-catalogos/actions.ts:178-180` `loadAdminRoleSlugsAction()`: lista los slugs de rol sin sesión
- `app/(app)/combustibles/actions-module/export.ts:21` `optionalNumber` y `app/(app)/combustibles/actions-module/loads.ts:142` `dbErrMsg`: helpers puros exportados como acciones (sin datos)

**Evidencia:** [sólo estático]
```
// cargas/actions.ts:31-37
export async function resolveEntityWorksite(entityType: string, entityId: string) {
  const ctx = await resolveFuelLogEntity(entityType, entityId)
  return ctx && ctx.worksiteId ? { worksiteId: ctx.worksiteId, worksiteName: ctx.worksiteName, label: ctx.label } : null
}
```

**Impacto concreto:** baja mientras Next quite los ids no referenciados; si alguien los referencia mañana (o el id se filtra) son lecturas sin sesión, y `resolveEntityWorksite` revela a qué faena y equipo pertenece una carga ajena.

**Corrección:** borrarlas (no tienen llamadores) y mover `optionalNumber`/`dbErrMsg` a un módulo sin `"use server"`; si alguna se conserva, `guardPermission(...)` + `canAccessWorksite` antes de leer.

**Novedad:** Nuevo.

**Origen:** AUT-07

---

#### UIUX-144 — Cada tabla es una parada de Tab y un landmark «Tabla con desplazamiento horizontal» aunque no desborde

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.4.3/2.4.1 (landmarks únicos, bloques repetidos); Checklist: keyboard accessibility; axe `landmark-unique`

**Rutas afectadas:** toda tabla de `DataTable`/`TableRoot`: `/solicitudes` (1 región, `overflowing: 0`), `/admin/usuarios` (región de 1128×1602 px enfocable), todas las rutas con tablas; las pantallas con varias tablas repiten el mismo nombre

**Archivo y líneas:**
components/ui/table.tsx:88-114 (`tabIndex={0}`, `role="region"`, `aria-label="Tabla con desplazamiento horizontal"` fijos)

**Evidencia:** [ejecución] `/solicitudes` desktop: `{"count":1,"overflowing":0,"visible":1,"visibleOverflowing":0}`; en la secuencia de Tab la región aparece como parada 12 («Tabla con desplazamiento hor…», 1128×1600 px) con anillo de 2 px alrededor de toda la tabla. `/admin/usuarios`: ídem, parada propia antes de los botones de orden.
```
tabIndex={0}  role="region"  aria-label="Tabla con desplazamiento horizontal"
```

**Impacto concreto:** una persona con teclado tabula por una «región» que no desplaza nada; el lector anuncia el mismo nombre en cada tabla (y `caption` de `DataTable`, que ya es el nombre real, no se usa). Con 3–4 tablas por pantalla (Panel, Control operacional) son 3–4 paradas y landmarks idénticos.

**Corrección:** en `table.tsx` activar `tabIndex`/`role="region"` sólo cuando `scrollWidth > clientWidth` (ResizeObserver en el cliente; el primer pintado va sin) y tomar el nombre de una prop (`aria-label` ya se puede sobrescribir) que `DataTable` rellene con `caption`.

**Novedad:** Nuevo

**Origen:** PRI-09

---

#### UIUX-145 — Los atajos de una sola tecla (`/` y `n`) no se pueden apagar y `n` sólo existe en la rama «lista vacía» de Solicitudes

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.1.4 Atajos de teclado de un carácter (A)

**Rutas afectadas:** todas (`/` en `TopBar`); `n`: `/solicitudes` y `/compras`

**Archivo y líneas:**
components/layout/top-bar.tsx:144-156 (`/` enfoca el filtro); components/ui/page-header.tsx:40-53 (`n` navega a `newShortcutHref`); app/(app)/solicitudes/page.tsx:203-204 (único `newShortcutHref`, dentro de `if (pageRequests.length === 0)`) frente a la cabecera de la lista con filas en :285-296 (sin `newShortcutHref`); app/(app)/compras/page.tsx:354

**Evidencia:** [sólo estático]
```
if (event.key !== "n" || event.metaKey || event.ctrlKey || event.altKey) return   // page-header.tsx:44
if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return            // no cubre button/combobox/[role=dialog]
```
Los dos listeners son de `window`, no se activan «sólo con foco en el componente» ni hay forma de desactivarlos o reasignarlos. La guarda sólo excluye `INPUT/TEXTAREA/SELECT`: con el foco en un `button` (p. ej. un `Select` de Radix, que es `button[role=combobox]`) o dentro de un diálogo, la tecla `n` sigue navegando (no se logró reproducir el choque con el typeahead de Radix en ejecución por la saturación del servidor).

**Impacto concreto:** quien usa dictado por voz o tiene un teclado accesible dispara navegación sin querer al decir/teclear «n» o «/»; además el atajo `n` de Solicitudes desaparece justo cuando hay solicitudes (el caso normal), por lo que el documento de la regla M-13 no se cumple.

**Corrección:** en `page-header.tsx`/`top-bar.tsx` exigir foco dentro de `main`/`body` y excluir `[role=dialog]`, `button`, `[role=combobox]` y `[contenteditable]`; ofrecer un interruptor «Atajos de teclado» en el menú de usuario (WCAG 2.1.4) y, en `solicitudes/page.tsx`, pasar `newShortcutHref` también en la cabecera de la lista con filas.

**Novedad:** Nuevo

**Origen:** PRI-17

---

#### UIUX-146 — `StateBadge`/`MetaBadge` muestran el valor crudo del enum cuando el estado no está en el mapa

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md A6 («nunca muestres el valor crudo de enum (`SUBMITTED`)»); Checklist: terminology consistency

**Rutas afectadas:** toda pantalla con `StateBadge`/`MetaBadge`/`metaFor` (≈ 30 archivos); el rastreo no encontró casos en las 220 rutas leídas (`rawEnums` sólo trae variables de entorno y `HISTORICAL_UNSPECIFIED` en `/admin/flota-catalogos/productos-combustible`, que no es un badge)

**Archivo y líneas:**
components/states/state-badge.tsx:262-269 (`?? { label: state, variant: "default", family: "neutral" }` en cada rama de `getStateMeta`), 320 (`metaFor`: `map[state] ?? { label: state, variant: "default" }`)

**Evidencia:** [sólo estático]
```
default: return ITEM_STATE_META[state as ItemStatus] ?? { label: state, variant: "default", family: "neutral" }
```
Un estado nuevo en el esquema (`pending_review`, `PARTIALLY_RECEIVED`) se pinta tal cual como texto gris sin aviso ni test que lo detecte; además las descripciones largas de cada estado van sólo en `title` (no accesibles por teclado ni táctiles).

**Impacto concreto:** la próxima migración que agregue un estado deja una insignia con el identificador interno en pantalla hasta que alguien lo note; el glosario por `title` no llega al teléfono.

**Corrección:** en `state-badge.tsx` el fallback debe humanizar (`state.replace(/_/g, " ")` en caja de oración) y registrar un `console.warn` fuera de producción; un test que recorra los enums de `lib/validation` contra `*_STATE_META` (como `modal-alto-estable.test.ts`); la descripción larga a `Tooltip` con botón enfocable o al texto secundario de la fila.

**Novedad:** Nuevo

**Origen:** PRI-19

---

#### UIUX-147 — `ExportDialog` usa el ícono de filtro (`Funnel`) en «Descargar» y rótulos locales en vez de `Field`

**Severidad:** Low

**Regla incumplida:** AGENTS.md raíz («ALWAYS use `Field`…»; `EXPORT_ICON` único: DESIGN.md § Exportar, UX-08); app/(app)/AGENTS.md A6 (exportar: ícono `EXPORT_ICON`)

**Rutas afectadas:** toda pantalla con `ExportDialog` (Bodega, Entregas, Compras, Facturación…)

**Archivo y líneas:**
components/export-dialog.tsx:4 (`import { Funnel }`), 189-193 (botón «Descargar» con `<Funnel size={13}>`), 149-151 y 163-165 (`<label className="text-xs font-medium text-[var(--color-text-subtle)]">`)

**Evidencia:** [sólo estático]
```
<a href={buildUrl()} download><Funnel size={13} className="mr-1.5" />Descargar</a>
```
El disparador del diálogo sí usa `EXPORT_ICON` (línea 123); el botón que descarga lleva un embudo (ícono de «filtrar»). Los rótulos de «Faena» y «Estado» son `<label>` crudos en `text-subtle` de 12 px, no `Field`; el `Select` de estado además se nombra «Filtrar por estado» (`aria-label`), distinto del rótulo visible «Estado» (WCAG 2.5.3).

**Impacto concreto:** el ícono de la acción final no corresponde a lo que hace (descargar un Excel) y el diálogo no hereda helper/error de `Field`.

**Corrección:** `export-dialog.tsx` → `<EXPORT_ICON/>` en «Descargar», `Field label="Faena"`/`"Estado"` con `htmlFor`, y quitar el `aria-label` del `SelectTrigger` (o hacerlo coincidir con el rótulo).

**Novedad:** Nuevo

**Origen:** PRI-21

---

#### UIUX-148 — La campana de notificaciones muestra «Sin notificaciones» cuando la consulta falla y revierte en silencio «Marcar todas leídas»

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Estados de UI (Error: «causa + reintentar»); interfaces de faena: mala conectividad (estados pendiente/error/reintento); Checklist: mutation success/error feedback

**Rutas afectadas:** todas las del shell `(app)` (la campana está en la `TopBar`)

**Archivo y líneas:**
components/layout/notification-bell.tsx:13 (`const { data, isLoading } = useNotifications()`, sin `isError`) y 139-143 (`isLoading ? "Cargando..." : "Sin notificaciones"`); lib/hooks/use-notifications.ts:25-29 (`throw new Error("Error al cargar notificaciones")`), 70-74 y 104-108 (`onError` sólo restaura el caché)

**Evidencia:** [sólo estático]
```
{!data || data.items.length === 0 ? ( ... <p>{isLoading ? "Cargando..." : "Sin notificaciones"}</p>
onError: (_err, _vars, context) => { if (context?.prev) queryClient.setQueryData([NOTIFICATIONS_KEY], context.prev) }   // sin toast
```
Con `/api/notifications` caído (`!res.ok` o sin red) `data` es `undefined` y el panel afirma que no hay notificaciones; «Marcar todas leídas» baja el contador a 0 de inmediato y, si la acción falla, lo devuelve sin ningún aviso.

**Impacto concreto:** en una faena con señal intermitente la persona lee «Sin notificaciones» en vez de «No se pudo cargar», y puede creer que marcó como leídas notificaciones que siguen pendientes (aprobaciones, avisos de recepción).

**Corrección:** en `notification-bell.tsx` leer `isError` y mostrar «No se pudieron cargar las notificaciones» con un botón «Reintentar» (`refetch`); en `use-notifications.ts` llamar a `toast.error` en los dos `onError`. El panel (desktop y móvil) comparte `NotificationPanel`, así que se arregla una vez.

**Novedad:** Nuevo

**Origen:** PRI-22

---

#### UIUX-149 — Primitivos documentados que no existen o no hacen lo que dice la documentación (`ErrorState`, `RowActions`, `icon-mobile`)

**Severidad:** Low

**Regla incumplida:** components/AGENTS.md («Fix Shared UI Problems at the Correct Layer»); DESIGN.md § Componentes, § Estados de UI, § Button

**Rutas afectadas:** no aplica (documentación); consecuencia en las pantallas que debían usar los primitivos (ver PRI-07 para `RowActions`)

**Archivo y líneas:**
DESIGN.md (tabla «Estados de UI»: «Error | `<ErrorState>` (causa + reintentar)»; § Componentes: «EmptyState / ErrorState»; § Button: «`icon-mobile`/`icon-mobile-sm` (fuerzan el tamaño táctil también en desktop)», «6 variantes + 7 tamaños»; «Componentes (`components/ui/`, 50)»); components/ui/button.tsx:20-52 (7 variantes: existe `ghost-danger`) y 60-61; ls components/ui

**Evidencia:** [ejecución de `grep`/`ls`, estático]
- `grep -rn "ErrorState" app components lib` → sin definición ni uso; `ls components/ui | grep -i error` vacío. Un error de carga de una lista o de un panel no tiene componente compartido: la única salida es `error.tsx` de ruta.
- `components/ui/button.tsx:60-61`: `"icon-mobile": "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0"` e `"icon-mobile-sm": "h-11 w-11 sm:h-[30px] sm:w-[30px] p-0"` son idénticos a `icon` e `icon-sm`: no «fuerzan el tamaño táctil también en desktop».
- `components/ui/` tiene 83 `.tsx` sin contar pruebas (DESIGN.md dice 50) y `Pagination` (cliente) convive con `ServerPagination`, mientras DESIGN.md afirma «Pagination: componente compartido único».
```
"icon-mobile":    "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0",   // = "icon"
```

**Impacto concreto:** quien confía en la documentación usa `icon-mobile` creyendo obtener 44 px en escritorio (documentación y cobranza lo usan para `⋯`), busca un `ErrorState` que no existe y termina armando un aviso local; los agentes que siguen AGENTS.md citan `RowActions` y `ErrorState` como si existieran.

**Corrección:** o se crean (`ErrorState` con título, causa y `onRetry`; `RowActions`, ver PRI-07) o se quitan de DESIGN.md/AGENTS.md; en `button.tsx` dar a `icon-mobile`/`icon-mobile-sm` `sm:h-11 sm:w-11` (o eliminarlos y documentar `icon`); actualizar el conteo y la nota de paginación.

**Novedad:** Nuevo

**Origen:** PRI-23

---

#### UIUX-150 — Estados compartidos silenciosos: la carga de `DataTable`, el cambio de página y el error de ruta no se anuncian

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 4.1.3 Mensajes de estado (AA); DESIGN.md § Estados de UI («Carga parcial: Skeleton / loading en DataTable»; «Error: causa + reintentar»); ya cubierto en `SkeletonPage` (`role="status"`, UI-TRV-3)

**Rutas afectadas:** toda tabla (`DataTable`), toda paginación cliente, cualquier ruta que caiga en `app/(app)/error.tsx`

**Archivo y líneas:**
components/ui/data-table.tsx:426-433 y 463-466 (skeleton sin `aria-busy` ni texto); components/ui/pagination.tsx:34-41 (`<div>`, no `<nav>`; sin región viva para «21 – 40 de 163») frente a components/ui/server-pagination.tsx:17-20 (`<nav aria-label="Paginación">`); app/(app)/error.tsx:23-44 (`EmptyState as="h1"` sin `role="alert"` ni foco)

**Evidencia:** [sólo estático] `grep -n "aria-busy\|role=\"status\"" components/ui/data-table.tsx components/ui/pagination.tsx components/ui/empty-state.tsx "app/(app)/error.tsx"` → vacío. El `EmptyState` de «Sin resultados» (cuando el filtro del TopBar vacía la tabla) tampoco se anuncia. `error.tsx` además pasa `icon={<Warning size={24} />}` a una prop que ya no se pinta.

**Impacto concreto:** con lector de pantalla, filtrar una tabla, paginar o llegar a «Algo salió mal» no produce ningún anuncio, y el foco se queda en un control que desapareció (queda en `body`).

**Corrección:** `DataTable`: `aria-busy={loading}` en el contenedor y un `<span className="sr-only" role="status">` con «Cargando…», `role="status"` en el contador de filas/`EmptyState`; `pagination.tsx`: `<nav aria-label="Paginación">` y `aria-live="polite"` en el rango; `error.tsx`: `role="alert"` y enfocar el título al montar.

**Novedad:** Nuevo

**Origen:** PRI-24

---

#### UIUX-151 — La barra superior mezcla alturas de 28, 30, 32 y 34 px y la miga de pan sólo existe desde 1280 px

**Severidad:** Low

**Regla incumplida:** DESIGN.md § TopBar («Desktop: el breadcrumb lo pasa cada página…») y A2 («los controles de la barra miden lo mismo, 34 px desde `sm`»); Checklist: terminology/control consistency

**Rutas afectadas:** todas las del shell a ≥ 1024 px (medido `/admin/usuarios` a 1440 px); miga: toda pantalla con `breadcrumb` (detalles: `/compras/[id]`, `/solicitudes/[id]`, `/mantencion/equipos/[id]`…)

**Archivo y líneas:**
components/layout/top-bar.tsx:232-236 (`<div className="hidden min-w-0 xl:block …">` para el `breadcrumb`), 316-326 («Ir a…» `sm:h-[34px]`), 342 (búsqueda `h-[34px]`); components/ui/page-header.tsx:80-108 (el `breadcrumb` sólo va al contexto, el bloque local nunca lo dibuja); components/layout/notification-bell.tsx:29 y app-launcher.tsx:87 (`h-8 w-8`); acciones de página con `Button size="sm"` (30 px)

**Evidencia:** [ejecución] `/admin/usuarios` a 1440 px, medidas por Tab: «Nuevo usuario» 120×30 y «Invitar» 75×30 (`size="sm"`), «Ir a…» 130×34, «Filtrar en esta página» 224×34, «Apps» y «Notificaciones» 32×32; los enlaces de la miga miden 28×16 y 78×16. [estático] la miga se pinta sólo desde `xl` (≥ 1280 px) y nunca bajo `lg`.

**Impacto concreto:** una fila con cuatro alturas distintas parece desalineada; entre 1024 y 1279 px (el ancho de un laptop con el menú abierto) y en el teléfono no hay miga ni «Volver» en las pantallas de detalle, que DESIGN.md dice mostrar «en Desktop».

**Corrección:** `top-bar.tsx`: miga desde `lg` (con `[&_a]:truncate` ya presente) o documentar `xl` en DESIGN.md; llevar las acciones de página a `size="default"` (34 px) dentro de la TopBar o unificar `Apps`/campana a 34 px (`h-[34px] w-[34px]`); en móvil, dibujar el penúltimo nivel como un enlace «‹ {nivel}» en el bloque local de `PageHeader`.

**Novedad:** Nuevo

**Origen:** PRI-25

---

#### UIUX-152 — El filtro de la TopBar muestra dos «×» (la nativa de Chrome y la propia) y la propia mide 16×16 px

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.5.8 Tamaño del objetivo (mínimo 24 px; la excepción «Equivalente» no aplica: el campo no ofrece otro control de 24 px); Checklist: duplicated text search / terminology consistency

**Rutas afectadas:** todas las que muestran el filtro del shell (≥ 640 px): `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, etc. (medido en `/admin/usuarios`)

**Archivo y líneas:**
components/layout/top-bar.tsx:330-358 (`<input type="search">` más un `<button aria-label="Limpiar filtro" className="… h-4 w-4 …">` propio en 350-357); app/globals.css (sin regla `::-webkit-search-cancel-button`: `grep -n "search-cancel" app/globals.css` vacío)

**Evidencia:** [ejecución] `/admin/usuarios` a 1440 px, tras escribir «ale»: `button[aria-label="Limpiar filtro"]` = 16×16 px y, junto a él, la «×» azul nativa de Chrome para `type=search`. Captura `qa/reports/uiux-2026-12-03/PRI-topbar-search-clear-desktop.png`.
```
<input type="search" ... />          // Chrome dibuja su propio cancelar
{searchQuery && <button ... className="absolute right-1.5 flex h-4 w-4 ..." aria-label="Limpiar filtro"><X size={11} /></button>}
```

**Impacto concreto:** dos controles que hacen lo mismo, uno azul y fuera del sistema de colores, y el propio de 16 px (difícil de acertar con ratón o trackpad); el foco por teclado ya limpia con Esc, pero eso no se anuncia.

**Corrección:** en `top-bar.tsx` ocultar la nativa con `[&::-webkit-search-cancel-button]:appearance-none` (o una regla global en `globals.css`) y llevar el botón propio a ≥ 24 px (`h-6 w-6`, ícono de 12 px).

**Novedad:** Nuevo

**Origen:** PRI-26

---

#### UIUX-153 — En el teléfono «Columnas» sigue visible y no cambia nada: las tarjetas móviles ignoran la visibilidad de columnas

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md TB6 (la tarjeta móvil es la unidad principal); Checklist: responsive overflow and clipping / control que no hace nada

**Rutas afectadas:** `/solicitudes` (verificada a 390 px) y las otras 10 listas que combinan `enableColumnToggle` con `renderMobileCard`: `/compras`, `/control-operacional` (activos), `/ti/bajas`, `/ti/tickets`, `/ti/asignaciones`, `/ti/mantenciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/taxonomia-sst`, `/admin/desviaciones`

**Archivo y líneas:**
components/ui/data-table.tsx:285-301 (la barra con «Columnas» sólo se oculta bajo `sm` cuando `!enableColumnToggle`, línea 300), 340-375 (el menú actúa sobre `visibleKeys`), 382 (`TableRoot … className="hidden md:block"` cuando hay `renderMobileCard`), 456-482 (las tarjetas las emite `renderMobileCard` sin `visibleKeys`)

**Evidencia:** [ejecución] captura `qa/reports/uiux-2026-12-03/PRI-audit-solicitudes-mobile.png`: a 390 px el botón «Columnas» (con engranaje) aparece sobre la lista de tarjetas; la tabla está oculta, así que marcar o desmarcar columnas no modifica ninguna tarjeta.
```
onlyTableControls && !enableColumnToggle && "max-sm:hidden",     // con enableColumnToggle la fila se queda en móvil
<TableRoot ... className={renderMobileCard ? "hidden md:block" : undefined}>
```

**Impacto concreto:** en el teléfono hay un control con aspecto de configuración que no tiene efecto; se suma a la fila de filtros (más alto que el resto) y confunde a quien espera ocultar datos de la tarjeta.

**Corrección:** en `data-table.tsx` ocultar el selector de columnas y la densidad bajo `md` cuando hay `renderMobileCard` (`max-md:hidden` sobre el contenedor de «Columnas»); el resto de la fila (buscador, acciones) sigue.

**Novedad:** Nuevo

**Origen:** PRI-27

---

#### UIUX-154 — `SummaryBar`: un valor en texto como «$116.076.702» o «0,4 %» se atenúa como si fuera cero y su `tone` se pierde

**Severidad:** Low

**Regla incumplida:** DESIGN.md § KpiCard/SummaryBar («cifra como número (es-CL)»; los ceros se atenúan, las señales >0 usan `signal`/`danger`); app/(app)/AGENTS.md A6 (las cifras se pasan como número y las palabras con `valueKind: "text"`)

**Rutas afectadas:** `/combustibles` (Panel de combustible, sección «Consumo», celda «Costo del libro de Copec»); cualquier `SummaryBar`/`board` cuyo `value` sea un string formateado que no empiece por dígito

**Archivo y líneas:**
components/ui/summary-bar-compact-strip.tsx:32 y :44; components/ui/summary-bar-tone.ts:13-14; contraste con components/ui/summary-bar-stat-cell.tsx:10 (la celda grande sólo atenúa si `typeof value === "number"`); app/(app)/combustibles/_indicadores/consumo-section.tsx:205 (`value: formatCLP(cost.amount)`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-oct-desktop.png` (octubre, con datos): en la tira de «Consumo» «Litros cargados 67.015 L», «Camiones 3 km/L» y «Maquinaria 11,5 L/h» salen en negro; «Costo del libro de Copec $116.076.702» sale en gris. Muestreo de píxeles del color más oscuro de cada cifra: `67.015 L` = rgb(18,17,17) (`--color-text`); `$116.076.702` = rgb(110,109,109) (≈ `--color-text-faint`, el de un cero). Recorte ampliado en `qa/reports/uiux-2026-12-03/GRF-summarybar-costo-atenuado-desktop.png`. Causa:
```
const numeric = typeof stat.value === "number" ? stat.value : Number.parseFloat(String(stat.value)) || 0   // compact-strip.tsx:32 y summary-bar-tone.ts:13
node: Number.parseFloat("$10.600.000") || 0 → 0 ; Number.parseFloat("0,4 %") || 0 → 0 ; Number.parseFloat("12,5 %") → 12
```

**Impacto concreto:** la cifra de dinero —la más importante de la tira— se pinta como «cero» y nunca recibe `tone="danger"`/`"signal"` aunque el llamador lo pida; con coma decimal (es-CL) «0,4 %» también se lee como cero. Mismas cifras, tratamiento visual distinto según cómo se formateó el string.

**Corrección:** en `summary-bar-tone.ts` y `summary-bar-compact-strip.tsx` decidir «cero» sólo cuando `typeof value === "number"` (como ya hace `SummaryBarStatCell`) o agregar `SummaryStat.numeric?: number` para los valores formateados; un test con `value: "$5.000"` + `tone: "danger"` que espere la clase `-ink`.

**Novedad:** Nuevo

**Origen:** GRF-06

---

#### UIUX-155 — Bajo daltonismo, pares de la paleta quedan casi idénticos (`success`≈`danger` en protanopia, `signal`≈`warning`, `chart-1`≈`chart-6`) y la prueba mide sólo el matiz de OKLCH

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («los seis se separan entre sí por matiz o luminancia; lo comprueba `design-tokens-contrast.test.ts`»); WCAG 2.2 1.4.1

**Rutas afectadas:** todo gráfico o barra que oponga éxito/vencido (`PAUTA_COLOR` `al_dia` vs `vencida` en el Panel de mantención, `RISK_BAND_FILL`, `StatusShareBar` «Habilitados/No habilitados», `BAR_FILL` ok/danger del Panel), y las pilas con `chart-1` junto a `chart-6` (`sin_pauta`)

**Archivo y líneas:**
components/__tests__/design-tokens-contrast.test.ts:148-158 (`hueGap >= 25 || lumGap >= 0.05`); lib/chart-palette.ts:22-60; app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:28-35

**Evidencia:** [simulación Machado 2009 severidad 1,0 → distancia ΔE en OKLab, `qa/reports/uiux-2026-12-03/data/grf/cvd.mjs`] visión normal: `signal`~`warning` 0,052, `chart-2`~`chart-5` 0,079. Deuteranopía: `signal`~`warning` **0,015**, `chart-1`~`chart-6` **0,044**, `chart-2`~`chart-4` 0,047. Protanopía: `success`(= `chart-1`)~`danger` **0,015**, `chart-1`~`chart-6` 0,066. (Referencia: ΔE ≈ 0,02 es el umbral de diferencia apenas perceptible.) La prueba actual compara el ángulo de matiz de OKLCH, que no sobrevive a la simulación.

**Impacto concreto:** para un 8 % de los hombres, «al día» (verde) y «vencida» (rojo) de un mismo gráfico son del mismo tono; el texto de la leyenda y las cifras compensan, pero la comparación a simple vista —el propósito del gráfico— se pierde.

**Corrección:** en `design-tokens-contrast.test.ts` agregar la distancia bajo deuteranopía/protanopía (ΔE ≥ 0,06 entre vecinas de una pila) y, donde falle, diferenciar por luminancia (aclarar `chart-6`, oscurecer `danger` o dar un patrón/trazo a «vencida»); mientras, los gráficos con estado verde/rojo ponen la cifra o un ícono (`Check`/`X`, como `ComplianceCalendar`) en el segmento.

**Novedad:** Nuevo

**Origen:** GRF-08

---

#### UIUX-156 — `CompositionDonutChart` dibuja una dona de 3 a 8 partes, colorea por orden de tamaño (el mismo estado cambia de color) y recicla los seis colores

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Torta sólo para 2–3 partes de un todo; en cualquier otro caso, barra») y § Paleta («Más de seis categorías: resalta una y el resto en `reference`… No se recicla el color»; «Estado ≠ categoría»)

**Rutas afectadas:** `/dashboard?vista=gobernanza` («Documentos por estado»: hasta 8 estados) y `/dashboard?vista=finanzas` («Gasto por módulo»)

**Archivo y líneas:**
app/(app)/dashboard/charts/composition-charts.tsx:74 (orden por valor), :78,89,107,113,132 (`CHART_SERIES[index % CHART_SERIES.length]`), :96 (`slices.length <= 2` → barra, si no dona); app/(app)/dashboard/sections/governance-section.tsx:104-111; lib/prevention/privacy-inventory.ts:57-66 (8 estados)

**Evidencia:** [sólo estático; la vista Gobernanza no está en las capturas]
```
return [...merged.values()].sort((left, right) => right.value - left.value)               // :74
color: CHART_SERIES[index % CHART_SERIES.length]                                         // :78 — el color sale de la posición, no del estado
```
`SST_DOCUMENT_STATUS_LABELS` tiene 8 estados (borrador, en revisión, observado, aprobado, vigente, vencido, reemplazado, archivado): el 7.º y el 8.º repiten esmeralda y azul, y «Vencido» cambia de color según cuántos documentos haya en cada estado ese día.

**Impacto concreto:** «Vigente» puede salir esmeralda hoy y azul mañana, y «Vencido» ser del mismo verde que «Vigente» cuando haya más de seis estados; un estado se pinta con la serie categórica.

**Corrección:** reemplazar la dona de >3 partes por `BarRankingChart` (un tono) o `ShareBar` con color de estado por clave (`success`/`danger`/`reference`), y si queda una dona, que el color salga de `slice.key` (mapa estable) y que las partes sobre la sexta se agrupen en «Otros» en `reference`.

**Novedad:** Nuevo

**Origen:** GRF-09

---

#### UIUX-157 — `DebtAgingChart` pinta sus tramos con una rampa propia (rojo sobre blanco, en OKLCH) en vez de `agingColor`: los tres tramos más recientes quedan bajo 3:1

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («Secuencial (antigüedad…): de `reference` a `danger` interpolado en OKLab (`agingColor` en `components/charts/aging-bar.tsx`)»); WCAG 2.2 1.4.11; components/AGENTS.md (no crear una variante local de un primitivo)

**Rutas afectadas:** `/dashboard?vista=finanzas` y `/facturacion`

**Archivo y líneas:**
components/charts/debt-aging-chart.tsx:78-81 (`bucketColor`), :171 y :196 (uso en barra y en las marcas de la leyenda); components/charts/aging-bar.tsx:116-120 (`agingColor`)

**Evidencia:** [cálculo sobre los tokens, `qa/reports/uiux-2026-12-03/data/grf/debt.mjs`] `bucketColor` mezcla `--color-danger` con `--color-surface` en OKLCH al 15, 36, 58, 79 y 100 %: contraste con blanco 1,25 / 1,74 / 2,56 / 3,84 / 5,96; la barra no tiene pista ni contorno, así que «No vencida» (1,25:1) casi desaparece sobre el fondo. `agingColor` (referencia → danger en OKLab) da 3,36 / 3,85 / 4,44 / 5,13 / 5,96.

**Impacto concreto:** el primer tramo de la deuda —lo que aún no vence— es la zona casi invisible de la barra y su marca de 10 px en la leyenda; sólo la cifra escrita lo identifica.

**Corrección:** `bucketColor` → `agingColor` (importado de `aging-bar.tsx`) y `ring-1 ring-inset ring-[var(--color-border)]` en la barra como `AgingBar`; o, mejor, reemplazar el gráfico por `AgingBar` con `detail` de monto (ya soporta `href` por tramo).

**Novedad:** Nuevo

**Origen:** GRF-10

---

#### UIUX-158 — `RankedList`: la barra de fondo cruza el valor y el detalle, y el estado `good/warn/bad` sólo se dice a lectores de pantalla

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos («el color nunca carga solo el significado»); WCAG 2.2 1.4.1 y 1.4.3; components/AGENTS.md (arreglar en el primitivo)

**Rutas afectadas:** `/analitica` (Faenas y Vehículos con mayor gasto: verificada en captura), `/bodega/guias` (OPE-27), `/dashboard?vista=prevencion` (modo `threshold`, 2 usos) y los demás usos de `RankedList` (31 en `app/` y `components/`, por importación)

**Archivo y líneas:**
components/ui/ranked-list.tsx:201-217 (barra `absolute` con `border-r-2` desde `fraction ≥ 0.25`, detrás de valor, detalle y %), :64-69 y :153-160 (`TONE_SR`: «bien/atención/crítico» sólo en `sr-only`); app/(app)/dashboard/sections/prevention-section.tsx:248,276

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`, lista «Vehículos con mayor gasto»: en las filas con barra larga la línea vertical del borde atraviesa «1.28|4,56 L · 12 cargas» (SRCJ-42) y toca «11,6 %»/«10,7 %». [estático] en modo `threshold` el tono (verde/ámbar/rojo) sólo cambia el color del texto del valor (`-ink` oscuros: `success-ink` L 0,23, `signal-ink` L 0,40, `danger-ink` L 0,36) y un `<span className="sr-only"> (crítico)</span>`: para un lector de pantalla se dice, para una persona daltónica no.

**Impacto concreto:** la cifra y su base se leen con una raya encima; en el PDTP/Matriz de Inicio, la banda de cumplimiento de cada faena no se distingue sin color.

**Corrección:** dibujar la barra en una pista propia (`h-1.5` bajo el texto, como ya hace la variante `compact`) o quitar el borde y reservar una columna para valor/detalle; en `threshold` mostrar la banda con texto visible («Crítico», `text-2xs`) o un ícono (`Check`/`Warning`/`X`) además del `sr-only`.

**Novedad:** Ya reportado (OPE-27) para el borde (sigue vigente; se suma `/analitica`); Nuevo para el tono sólo por color

**Origen:** GRF-11

---

#### UIUX-159 — `BarRankingChart`: el clic con Ctrl/Cmd o botón central navega en la misma pestaña, y dos rótulos que coinciden tras truncar a 22 caracteres se pisan

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Drill-down («el camino por teclado y por lector de pantalla es siempre un enlace real», que el navegador debe poder abrir en otra pestaña); Prioridad: correcto comportamiento de la UI (errores de lógica aunque compile)

**Rutas afectadas:** todo `BarRankingChart` con `href` (`/flota/indicadores`, `/combustibles`, `/mantencion/panel` Correctivo, equipos y conductores)

**Archivo y líneas:**
components/charts/bar-ranking-chart.tsx:111-116 (`go` siempre hace `preventDefault` y `router.push/replace`), :121-129 (`replaceNarrowLink` sí respeta modificadores), :76-78 (`truncate`), :101-102 (`byShort = new Map(…short…)`), :169

**Evidencia:** [sólo estático] el rótulo es un `<a href>` real (para teclado y lectores) pero su `onClick` ignora `event.metaKey/ctrlKey/shiftKey/button`; la variante angosta (`RankedList`) sí los deja pasar («Los clics con modificador siguen siendo del navegador», :119-120). Y:
```
const data = rows.map((row) => ({ ...row, short: truncate(row.label) }))     // 22 caracteres, «…»
const byShort = new Map(data.map((row) => [row.short, row]))                  // dos filas con el mismo `short` → gana la última
```
[inferencia sobre d3-scale, no reproducida] d3 deduplica el dominio de una escala de banda, así que dos filas con el mismo `short` caerían en la misma franja (una barra tapa a la otra) y el enlace de ambos rótulos apuntaría a la última. No ocurre con los datos de la base de auditoría (27 conductores, 16 con más de 22 caracteres, ningún prefijo de 21 repetido: consulta de sólo lectura en `mant_record_drivers`), pero podría ocurrir con nombres como «Camión Pluma Cholguán 01» y «…02».

**Impacto concreto:** «abrir en una pestaña nueva» —lo que hace quien compara dos equipos— reemplaza el tablero; el defecto de la colisión es latente y silencioso (una barra desaparece).

**Corrección:** en `go`, `if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)) return` (deja pasar al navegador); usar `key` como categoría del eje (`dataKey="key"` con `tickFormatter` que busque el `short`) y `byKey` en vez de `byShort`.

**Novedad:** Nuevo

**Origen:** GRF-12

---

#### UIUX-160 — Sólo los tableros cargan sus gráficos con `lazyChart`: 4 pantallas importan los suyos estáticamente y 9 usan `next/dynamic` crudo sin boundary (otras 5 lo agregan a mano); la guarda no lo verifica

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Excepción de los tableros («`lazyChart` para todo gráfico de Recharts»); components/AGENTS.md («a recharts chart loaded statically → use `lazyChart`»); app/(app)/AGENTS.md (estado de error de gráficos, A4)

**Rutas afectadas:** estáticos: `/mantencion/panel` (Correctivo), `/prevencion/inspecciones`, `/prevencion/ppa`, `/combustibles/cuadratura/sellos`. `dynamic` crudo y sin `ChartErrorBoundary`: `/bodega` (saldo), `/compras/dte`, `/combustibles/cuadratura/estanques`, `/combustibles/revisar` (`CaseWeeksChart`), `/combustibles/pagos` (`invoice-charts`), `/combustibles/consumo/litros` (planilla y, salvo «Evolución mensual», tarjetas), `/ti`, `/prevencion/pdtp`, `/prevencion/indicadores-material-ambiental`

**Archivo y líneas:**
components/mantencion/panel/looker/corrective-panel.tsx:1,161,202 (`BarRankingChart` estático, existiendo `BarRankingChartLazy`); app/(app)/prevencion/inspecciones/inspection-trend-section.tsx:3,90,104 y app/(app)/prevencion/ppa/ppa-charts-section.tsx:3,51 (`MonthlyTrendChart` estático; no existe una versión lazy); app/(app)/combustibles/cuadratura/sellos/page.tsx:35,122,126 (`TaeGroupChart`, cliente con recharts, importado por la página); `dynamic` crudo: app/(app)/ti/ti-charts.tsx:12, app/(app)/prevencion/indicadores-material-ambiental/material-environmental-dashboard.tsx:12, components/combustibles/inbox/case-weeks-chart-lazy.tsx:3,11, app/(app)/combustibles/fuel-charts-lazy.ts:3,16,21, y los módulos `stock-balance-chart-lazy.tsx`, `reconciliation-charts-lazy.tsx`, `tank-level-chart-lazy.tsx`, `pdtp-dashboard-charts-lazy.tsx`, `operations-charts-lazy.tsx`, `consumption-charts-lazy.tsx`

**Evidencia:** [sólo estático] `grep -rl "next/dynamic" app components | xargs grep -l Chart` → 18 archivos, 17 de ellos módulos de gráficos que no usan `lazyChart`; `grep -rln ChartErrorBoundary app components` → sólo `lazy-chart.tsx` y, a mano, `analitica/page.tsx:231`, `facturacion/billing-flow-lazy.tsx`, `cards-analysis.tsx:94` (un solo gráfico), los gráficos de Consumo/Motor en vacío y `flota/[id]/combustible`. Cada sitio decide por su cuenta: el mismo tipo de gráfico tiene boundary en una pantalla y no en la vecina. Los cuatro estáticos arrastran recharts (~168 kB, UIUX-002) al paquete inicial de su página. Donde falta el boundary, un fallo de render reemplaza la página entera (`error.tsx`, que sí reporta a Sentry). `components/__tests__/chart-guard.test.ts` no tiene una regla de importación.

**Impacto concreto:** en esas nueve pantallas un gráfico con datos de forma inesperada deja a la persona con «Algo salió mal» en lugar de un recuadro «No se pudo dibujar» y el resto del tablero; en los cuatro estáticos, además, más JS en pantallas de terreno.

**Corrección:** crear `MonthlyTrendChartLazy` y usar `BarRankingChartLazy` en `corrective-panel.tsx`; migrar los módulos `*-lazy` a `lazyChart(load, nombre, alto)` (mantiene `ssr: false` y suma boundary y esqueleto con alto) y quitar los `ChartErrorBoundary` manuales; agregar a `chart-guard.test.ts` la regla 5: «un `.tsx` que importa un valor de un archivo que importa recharts debe importarlo desde un módulo cuyo export salga de `lazyChart`» (grafo de importación sobre `git ls-files`).

**Novedad:** Nuevo

**Origen:** GRF-13

---

#### UIUX-161 — Información que sólo existe en un tooltip de Radix o en un `title`: no se abre con un toque ni con el teclado en los tableros

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 1.4.13 y 2.1.1; app/(app)/AGENTS.md A6 (siglas con `title`/Tooltip); `components/__tests__/tooltip-por-foco.test.ts` («tooltip funciona con foco/tacto»)

**Rutas afectadas:** `/mantencion/panel`, `/combustibles`, `/flota/indicadores` (tablero compacto, desde 1280 px); tira de cifras de cualquier tablero con `secondary` > 28 caracteres; `/prevencion/miper/[id]` (matriz de riesgo en tableta)

**Archivo y líneas:**
components/charts/chart-description-tip.tsx:14-17 (ⓘ en `xl:board-compact:inline-flex`, `aria-label` igual en todos los gráficos); components/charts/chart-frame.tsx:37,39 (la descripción pasa a `xl:board-compact:sr-only`); components/ui/tooltip.tsx:72 (Radix `TooltipTrigger`, no abre con toque); components/ui/summary-bar-compact-strip.tsx:108 (`longSecondary && "sm:sr-only"` con `title` en el cuerpo); components/dashboard/board-export-button.tsx:28 (`disabled title=…`); components/charts/risk-matrix.tsx:73-81 (`HazardTip` en `TooltipContent`)

**Evidencia:** [sólo estático; PRI-12 ya cubre el ⓘ de `KpiCard`] en un tablero compacto a ≥ 1280 px la descripción de cada gráfico —que lleva avisos como «el mes en curso está incompleto» o «Los 8 equipos con más horas»— deja de verse y queda tras un ⓘ que Radix abre sólo con puntero o foco; una tableta en horizontal (1366 px) o un teléfono con ratón virtual no la alcanza. Lo mismo el texto secundario largo de la tira (`sm:sr-only` + `title`: ni teclado ni toque lo muestran) y el motivo del botón «Exportar Excel» deshabilitado (un `title` en un botón `disabled`, que no recibe foco). El ⓘ de gráfico tiene el mismo nombre («Qué muestra este gráfico») en los ocho gráficos de una pantalla.

**Impacto concreto:** quien opera con tableta no lee la salvedad de cobertura o de truncamiento de un gráfico; el teclado sí, pero con un nombre no único.

**Corrección:** abrir esos avisos con un `Popover` (clic/tap y foco, como pide PRI-12), nombre `aria-label={`Qué muestra «${title}»`}`, y llevar la salvedad de truncamiento («Los 8 con más horas») al pie visible del gráfico; para el botón deshabilitado, texto visible («Cargando gráficos…»).

**Novedad:** Nuevo (PRI-12 sólo el ⓘ de `KpiCard`)

**Origen:** GRF-14

---

#### UIUX-162 — Enlaces de leyenda, celdas y filas de ranking de 32–40 px en el teléfono

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile»); WCAG 2.2 2.5.8 (24 px, cumple) y 2.5.5

**Rutas afectadas:** `/bodega` (cobertura) y `/seguimiento` (estado consolidado) para `ShareBar`; `/combustibles/fuentes` y las pantallas de Prevención que usan `ProgramComplianceSection` para `ComplianceCalendar`; todo `RankedList` con `href` (`/analitica`, `/dashboard`) — rutas por importación

**Archivo y líneas:**
components/charts/share-bar.tsx:97 (`min-h-8` = 32 px en el enlace de leyenda que es el filtro); components/charts/compliance-calendar.tsx:153,158 (`size-8` = 32 px por celda con enlace); components/ui/ranked-list.tsx:201 (`h-10` = 40 px por fila con enlace); components/charts/debt-aging-chart.tsx (enlace «Cobranza» `min-h-8`)

**Evidencia:** [sólo estático; medido con las clases, sin Playwright — verificar en ejecución a 390 px] `ShareBar`: `inline-flex min-h-8`; `ComplianceCalendar`: `flex size-8`; `RankedList`: `relative flex h-10`. Los otros primitivos de este informe sí cumplen (`DashboardSection` links `min-h-11`, `ChartDataTable` summary `min-h-11`, `InteractiveLegend` `min-h-11`, `AgingBar`, `BoardStrip`, `RiskMatrix` celdas 64 px).

**Impacto concreto:** en la faena los toques de la leyenda de estados (que es el filtro de la lista) o de una celda de un calendario de 12 columnas yerran a la vecina.

**Corrección:** `min-h-11 sm:min-h-8` en `ShareBar`; celdas `size-11 sm:size-8` (con el contenedor ya desplazable) en `ComplianceCalendar`; `h-11 sm:h-10` en `RankedList` con `href`.

**Novedad:** Nuevo

**Origen:** GRF-15

---

#### UIUX-163 — «Exportar Excel» del tablero: habilitado con un libro incompleto mientras cargan los gráficos y deshabilitado con un motivo que miente

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Exportar a Excel («Lo que va a Excel es lo que se lee»); AGENTS.md raíz (exportaciones); Checklist: loading feedback

**Rutas afectadas:** `/mantencion/panel`, `/flota/indicadores`, `/combustibles` (cabecera con `BoardExportButton`)

**Archivo y líneas:**
components/dashboard/board-export-button.tsx:24-28 (`tables.length === 0` → botón `disabled` con `title`) y :36 (`ExportButton` con las tablas registradas); components/charts/board-tables.ts:36 (`registerBoardTable`) y components/charts/chart-data-export.tsx:35-37 (se registra en un `useEffect` al montar); components/charts/chart-data-table.tsx:53 (`rows={chartRowsValues(rows)}`, arreglo nuevo por render); components/charts/lazy-chart.tsx:24-34

**Evidencia:** [sólo estático; verificar en ejecución con red lenta] cada gráfico registra su tabla cuando su chunk `ssr:false` se monta; el botón se habilita con la primera. Un clic temprano exporta «una hoja por gráfico» con sólo los montados y sin avisar cuántos faltan (la hoja «Metadatos» no lista las hojas esperadas). Mientras no hay ninguna, el botón dice `title="Ningún gráfico de la pantalla tiene datos que exportar"`, que es falso durante la carga. Además `ChartDataExport` vuelve a registrar su tabla en cada render del gráfico (la identidad de `rows` cambia: `chartRowsValues(rows)` crea un arreglo nuevo), lo que re-renderiza el botón de la TopBar al moverse entre barras.

**Impacto concreto:** un libro que parece completo y no lo es, con la señal intermitente de la faena; un botón deshabilitado cuya explicación no se puede leer.

**Corrección:** que `lazyChart`/`ChartSlot` registren «gráfico pendiente» y el botón se deshabilite con texto visible hasta que no quede ninguno (o la hoja «Metadatos» liste «Gráficos incluidos: N de M»); `useMemo` sobre `rows` en `ChartDataTable`.

**Novedad:** Nuevo

**Origen:** GRF-16

---

#### UIUX-164 — A5 en `/analitica`: el gasto en combustible está en un tile, en «Gasto por tipo», en la frase de resumen y en el Pareto

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md A5 («una cifra no en dos sitios»); DESIGN.md § Gráficos («la respuesta va antes que el dibujo», sin repetir)

**Rutas afectadas:** `/analitica`

**Archivo y líneas:**
app/(app)/analitica/page.tsx:177-183 (tile «Combustible»), :243-252 (`ChartSection` «Gasto por tipo» con `RankedList`)

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`: tile «Combustible $53.685.177», luego «Gasto por tipo (con IVA)» con «Combustible lidera con $53.685.177: 98 % del gasto» y la fila «Combustible $53.685.177 98 %», y el Pareto de proveedores («Copec S.A. concentra el 98 % del gasto») que repite la misma magnitud; el tile «Alertas 1» y «Alertas accionables» (1 alerta) también la repiten, aunque ahí el tile es el atajo (`href="#alertas"`).

**Impacto concreto:** cuatro apariciones de una misma cifra en la primera pantalla de gerencia; la que cambia la decisión (concentración en un proveedor, 98 %) se diluye.

**Corrección:** dejar «Gasto por tipo» sin la fila repetida de combustible (o reemplazar el tile «Combustible» por «Litros cargados», que el gráfico no trae) y una sola frase de concentración.

**Novedad:** Nuevo

**Origen:** GRF-17

---

#### UIUX-165 — `<input type="time">` / `type="date"` nativos sin primitivo de hora; un formulario público con fecha nativa

**Severidad:** Low

**Regla incumplida:** A6 (controles consistentes); DESIGN.md §A6 («`DatePicker` del sistema, no `<input type="date">`»)

**Rutas afectadas:** `/combustibles/vehiculos` (horario de operación), `/prevencion/incidentes/reportar`, `/prevencion/incidentes/[id]` (RE-20 etapa preliminar, hora de turno), `/prevencion/incidentes` (reporte público embebido), y la ruta pública `/reportar-incidente`

**Archivo y líneas:**
`app/(app)/combustibles/vehiculos/vehicle-form.tsx:498`, `:501`; `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:318`, `:325`; `app/(app)/prevencion/incidentes/[id]/re20/stages/preliminar.tsx:189`, `:190` (vía `Re20Text type="time"`, `re20/fields.tsx:46-60`); `app/(app)/prevencion/incidentes/public-report-actions.tsx:85`; `app/(public)/reportar-incidente/report-form.tsx:73` (`type="date"`)

**Evidencia:** [sólo estático]
```
report-form.tsx:73  <Field label="Cuándo ocurrió"><Input name="occurredAt" type="date" required /></Field>
vehicle-form.tsx:498 <Input id="v-operating-start" name="operatingStart" type="time" .../>
```
Total: 7 `type="time"` + 1 `type="date"` fuera del propio `DateTimePicker` (que usa `<input type="time">` en `components/ui/date-time-picker.tsx:99`, aceptado por diseño) y de la PWA del mecánico (exenta).

**Impacto concreto:** no existe un `TimeField`; cada formulario inventa el suyo y el de `/reportar-incidente` (un reporte de seguridad que llena cualquier trabajador desde el celular) usa fecha nativa mientras el equivalente interno usa `DatePicker`.

**Corrección:** crear `TimeField` en `components/ui/` (Input `type=time` con `step`, `Field`-compatible) y usarlo en estos 7 sitios; en `/reportar-incidente` usar `DatePicker` (el teléfono ya muestra el selector del sistema dentro de un `Popover`).

**Novedad:** Nuevo

**Origen:** SCN-02

---

#### UIUX-166 — Relojes de fecha locales: `new Date()` del navegador/servidor como «hoy», año o mes, y reimplementaciones de `todayInChile()`

**Severidad:** Low

**Regla incumplida:** AGENTS.md §Date formatting; TB7 (el «hoy» sale de `todayInChile()`)

**Rutas afectadas:** `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/propuestas`, `/facturacion/sincronizacion`, `/admin/dte` (selectores de período), `/prevencion/cphs/[committeeId]/programa` y `/certificacion`, `/pendientes`, `/compras/dte`, `/prevencion/incidentes/reportar`

**Archivo y líneas:**
`components/ui/period-picker.tsx:31-36` (`recentPeriods`, con `now.getFullYear()/getMonth()`); `app/(app)/prevencion/cphs/[committeeId]/programa/program-panel.tsx:280` y `:349`; `app/(app)/prevencion/cphs/[committeeId]/certificacion/certification-panel.tsx:286`; `app/(app)/pendientes/work-queue-workbench.tsx:44-47` (`chileToday()` con `toLocaleDateString("en-CA", …)`); `app/(app)/compras/dte/page.tsx:102-104` (`Intl.DateTimeFormat` + `slice(0,7)`); `app/(app)/prevencion/incidentes/reportar/page.tsx:17`; `components/ui/period-picker.tsx:46` (`toLocaleDateString("es-CL")` en un `.tsx`)

**Evidencia:** [sólo estático]
```
period-picker.tsx:31  const now = new Date()
period-picker.tsx:33    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - index, 1))
program-panel.tsx:349 const [month, setMonth] = React.useState(String(new Date().getMonth() + 1))
```

**Impacto concreto:** `recentPeriods()` alimenta 5 selectores de período (Facturación y DTE); el «mes actual» sale de la zona horaria de quien renderiza (servidor en Chile, navegador en la del usuario), así que un usuario con otra zona o un render cerca del cambio de mes ve el mes siguiente/anterior y puede disparar el desajuste de hidratación. Los demás son relojes que ya fijan la zona de Chile pero duplican `todayInChile()`/`formatDate`.

**Corrección:** `recentPeriods` debe partir de `todayInChile().slice(0,7)` (como `recentMonths` en `combustibles/pagos/estados/new-statement-dialog.tsx:34-40`), los defaults de año/mes de CPHS de `codeYear()`/`todayInChile()`, y `period-picker.tsx:46` de `formatDate`-equivalente de mes en `lib/utils`.

**Novedad:** Nuevo

**Origen:** SCN-04

---

#### UIUX-167 — Tamaños de texto literales fuera de la escala (`text-[13px]`, `text-[28px]`, `text-[1.375rem]`…)

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Escala tipográfica (`text-sm`=13 px, `text-xs`=12 px, `text-xl`=22 px, `text-2xl`/`text-display`=28 px); app/(app)/AGENTS.md A6

**Rutas afectadas:** `/dashboard`, `/flota/indicadores`, `/prevencion/pdtp`, `/prevencion/documentacion`, `/reportes`, `/bodega`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles` y las piezas compartidas de gráficos/KPI

**Archivo y líneas:**
`components/charts/chart-frame.tsx:53`, `components/charts/debt-aging-chart.tsx:199`, `components/dashboard/board-scope.tsx:44`, `components/layout/command-palette.tsx:195`, `components/ui/kpi-card.tsx:128`, `components/ui/summary-bar-stat-cell.tsx:40`, `components/prevention/document-tile.tsx:116`, `app/(app)/flota/indicadores/gps-charts.tsx:105`, `app/(app)/bodega/bodega-sections.tsx:83`, `:96`, `app/(app)/reportes/reports-scope-controls.tsx:48`, `app/(app)/dashboard/views/resumen-view.tsx:258`, `app/(app)/dashboard/recent-activity.tsx:47`, `app/(app)/dashboard/dashboard-control-center.tsx:239`, `app/(app)/dashboard/today-block.tsx:222`, `:226`, `app/(app)/dashboard/pdtp-compliance-card.tsx:114`, `app/(app)/dashboard/dashboard-scope-controls.tsx:89`, `:113`, `app/(app)/prevencion/pdtp/pdtp-indicators-panel.tsx:99`, `:131`, `:268`, `app/(app)/prevencion/incidentes/[id]/re20/stages/investigacion/causal-diagram.tsx:127`, `:131`

**Evidencia:** [sólo estático] 24 usos en 18 archivos: `text-[13px]`×12, `text-[28px]`×4, `text-[1.375rem]`×4, `text-[12px]`×2, `text-[17px]`, `text-[15px]` (comando: `rg -o 'text-\[[0-9.]+(px|rem)\]' | grep -v 1rem`). Excluidos: `text-[1rem]` (5, a propósito para que iOS no haga zoom, `components/ui/input.tsx:31-34`).

**Impacto concreto:** el piso (11 px) y los tamaños de la escala no se pueden cambiar en un solo lugar; las cifras de KPI se declaran con tres literales distintos (`28px`, `1.375rem`, `17px`) que se desalinean con `KpiCard`/`SummaryBar` si cambia el token.

**Corrección:** `text-[13px]`→`text-sm`, `text-[12px]`→`text-xs`, `text-[15px]`→`text-base`, `text-[17px]`→`text-lg`, `text-[1.375rem]`→`text-xl`, `text-[28px]`→`text-2xl`/`text-display`; las cifras de KPI deben salir de `KpiCard numerals`/`SummaryBarStatCell`, no de un literal local (`gps-charts.tsx:105`, `pdtp-compliance-card.tsx:114`, `pdtp-indicators-panel.tsx:99,131,268`).

**Novedad:** Nuevo

**Origen:** SCN-06

---

#### UIUX-168 — Peso 700, `tracking-*` e itálica fuera del sistema en superficies sueltas

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Reglas de tipografía («Pesos 400–600. El 700 queda para la marca»; «Sin itálica»; `text-eyebrow` sin tracking)

**Rutas afectadas:** `/reportar-incidente` (pública), `/prevencion/capacitacion`, `/prevencion/pdtp` (diálogo de importación)

**Archivo y líneas:**
`app/(public)/reportar-incidente/page.tsx:31` (`font-bold tracking-tight` en el `<h1>`); `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:429` (`font-mono … font-semibold tracking-wide` en un código); `app/(app)/prevencion/pdtp/pdtp-import-excel-dialog.tsx:61` (tres `<em>`)

**Evidencia:** [sólo estático]
```
reportar-incidente/page.tsx:31  <h1 className="text-xl font-bold tracking-tight">Reportar un incidente</h1>
pdtp-import-excel-dialog.tsx:61 (hojas <em>PDTP GENERAL</em>, <em>CPHS</em>, <em>PRF y Adm. de contrato</em>, etc.)
```
(`font-bold` en `components/layout/brand-mark.tsx:54,59` es la marca y está permitido.)

**Impacto concreto:** tres excepciones silenciosas al sistema tipográfico; los `<em>` del diálogo se pintan en cursiva (los nombres de hoja de Excel parecen una cita).

**Corrección:** `<h1 className="text-h1">`; quitar `tracking-wide`; reemplazar los `<em>` por `<code>`/`<strong class="font-semibold">`.

**Novedad:** Nuevo

**Origen:** SCN-07

---

#### UIUX-169 — Paleta Tailwind por defecto, `bg-white` y variantes `dark:` en pantallas de la app

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Navegación («Sin paleta `slate-*` ni colores literales»); regla 8 de app/AGENTS.md; DESIGN.md §Dirección visual («no hay dark mode»)

**Rutas afectadas:** `/admin/inventario-faena`, `/admin/inventario-faena/[id]`, `/admin/contenedores/[id]`, `/modulo-inactivo`, `/combustibles` (diálogo de importación), rutas públicas `/tae` y `/ppa` (pantalla «no disponible»)

**Archivo y líneas:**
`app/(app)/admin/inventario-faena/inventory-list.tsx:96` (incluye `hover:border-slate-300`), `:177`, `:196`; `app/(app)/admin/inventario-faena/[id]/page.tsx:140`, `:193`, `:241`; `app/(app)/admin/contenedores/[id]/page.tsx:48`, `:80`; `app/(app)/modulo-inactivo/page.tsx:18`; `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`); `app/(public)/tae/layout.tsx:18-20`; `app/(public)/ppa/layout.tsx:30-32`

**Evidencia:** [sólo estático] 20 clases de paleta por defecto (`rg '\b(bg|text|border)-(slate|gray|red|amber|blue|emerald|rose…)-\d{2,3}\b'`); `border-slate-200/70 bg-white shadow-xs` aparece en 9 superficies de `(app)`. Origen: `app/AGENTS.md:132` prescribe literalmente «`bg-[#f8fafc]` … `bg-white border border-slate-200/70 rounded-2xl p-6 shadow-xs`», contradiciendo a DESIGN.md y a `components/__tests__/ui-primitives-no-literal-colors.test.ts`.

**Impacto concreto:** esas pantallas no siguen el borde/superficie del resto (`--color-border`, `--color-surface`) y las clases `dark:` no hacen nada (no hay dark mode); la guía interna manda copiar el literal.

**Corrección:** reemplazar por `<Card>` (o `border-[var(--color-border)] bg-[var(--color-surface)]`), quitar las variantes `dark:`, y corregir la frase de `app/AGENTS.md:132` para que cite `Card`/tokens (si no, el próximo agente la repite).

**Novedad:** Nuevo

**Origen:** SCN-10

---

#### UIUX-170 — Superficies tipo tarjeta escritas a mano (137) en vez de `Card`; tres convenciones de borde/sombra

**Severidad:** Low

**Regla incumplida:** Reuse Before Creating; components/AGENTS.md (capa correcta); DESIGN.md §Radios y sombras (radios anidados)

**Rutas afectadas:** transversal, concentrado en `/prevencion/*` (incidentes, cgrd, pdtp, capacitación), `/ti/*`, `/admin/inventario-faena`

**Archivo y líneas:**
lista completa en `qa/reports/uiux-2026-12-03/data/scn/handcards-ast.txt` (comando `node handcard.mjs`); ejemplos: `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:186`, `:217`, `:268`, `:315`, `:364`, `:404` (`rounded-xl border … bg-[var(--color-surface)] p-4`); `app/(app)/ti/accesos/access-matrix.tsx:105`, `…/access-systems-panel.tsx:102`, `…/checklists-panel.tsx:172`, `…/inactive-access-review.tsx:46` (`rounded-2xl … shadow-xs`); `app/(app)/prevencion/pdtp/page.tsx:276`, `:312`, `:333`, `:358`; `components/prevention/pdtp-scheduled-activity-panel.tsx:172`, `:183`

**Evidencia:** [sólo estático] 137 `className` con (`rounded-xl|2xl` + `border` + `bg-surface|white`) fuera de `components/ui/card.tsx`; por etiqueta: `<section>` 63, `<div>` 37, `<details>` 10, `<article>` 8, `<Link>` 5. Conviven `Card` (borde, sin sombra, `rounded-2xl`), `Card variant="feature"` (`rounded-xl` + sombra) y la versión a mano (`rounded-xl|2xl` + `shadow-xs`, con radios 12 y 20 px mezclados).

**Impacto concreto:** el radio y la sombra de una misma «tarjeta» cambian entre módulos (12 vs 20 px, con/sin sombra); cualquier ajuste del sistema exige tocar ~137 sitios.

**Corrección:** `Card` (y `CardHeader/CardContent`) en los 137; si hace falta la sombra de `app/AGENTS.md` regla 7, expresarla como `variant="floating"` de `Card` y no en cada pantalla.

**Novedad:** Nuevo

**Origen:** SCN-12

---

#### UIUX-171 — Spinners propios y no `loading` de `Button`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»)

**Rutas afectadas:** `/compras/[id]` (facturas), `/combustibles/consumo` (filtros), `/bodega` (movimiento), `/tae` (pública), `/combustibles/cargas/registrar`

**Archivo y líneas:**
`app/(app)/compras/[id]/invoices-section.tsx:894` (`animate-spin … border-t-transparent`), `app/(app)/combustibles/consumption-filters.tsx:130` (`SpinnerGap`), `app/(app)/bodega/movement-sheet.tsx:315` (`Spinner`), `app/(public)/tae/tae-form.tsx:161`, `app/(public)/tae/access/[accessToken]/access-activation.tsx:136`, `components/combustibles/field-load/field-load-wizard.tsx:336`

**Evidencia:** [sólo estático] `rg 'animate-spin'` → 17 usos; 3 son hijos de `Button` loading o íconos de refresco (aceptables).

**Impacto concreto:** tres formas de spinner (`CircleNotch`, `SpinnerGap`, `Spinner`) y un `span` con borde; no heredan `aria-busy` ni el tamaño de `Button`.

**Corrección:** `<Button loading={pending}>` en los 3 botones, y un único `Spinner` en `components/ui` para los centrados.

**Novedad:** Nuevo

**Origen:** SCN-22

---

#### UIUX-172 — Formularios `<form action>` con botón de envío sin `loading`/`disabled` (26 formularios, casi todos en Admin)

**Severidad:** Low

**Regla incumplida:** Checklist «loading feedback»; DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»); AGENTS.md §Forms (`useActionState`/`SubmitButton`)

**Rutas afectadas:** `/admin/usuarios`, `/admin/seguridad`, `/admin/taxonomia-sst`, `/admin/pdtp-catalogos`, `/admin/cargos`, `/admin/notificaciones`, `/admin/productos/importar/[batchId]`, `/pendientes`, `/seguimiento`

**Archivo y líneas:**
`app/(app)/admin/usuarios/user-list.tsx:160`, `:237`; `app/(app)/admin/usuarios/user-invitations-panel.tsx:177`, `:190`; `app/(app)/admin/seguridad/rate-limit-list.tsx:76`, `:98`, `:138`; `app/(app)/admin/taxonomia-sst/taxonomy-list.tsx:207`, `:259`, `:343`, `:425`; `app/(app)/admin/pdtp-catalogos/catalog-tabs.tsx:186`, `:236`, `:279`, `:332`, `:388`, `:483`; `app/(app)/admin/cargos/alias-manager.tsx:52`; `app/(app)/admin/notificaciones/notification-admin-list.tsx:64`; `app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294`, `:414`; `app/(app)/prevencion/pdtp/pdtp-override-form.tsx:77`

**Evidencia:** [sólo estático] 344 `<form>`; el AST (`node submit.mjs`) cuenta los que tienen un submit sin `loading`, `disabled`, `pending` ni `SubmitButton`: 26.

**Impacto concreto:** doble clic reenvía la acción (en toggles idempotentes sólo duplica el toast; en «Purgar», «Cancelar importación» o «Revocar invitación» puede dar un segundo resultado confuso); no hay señal de que algo ocurre durante la espera del servidor.

**Corrección:** `<SubmitButton label=…>` (ya lee `useFormStatus`) en todos.

**Novedad:** Nuevo

**Origen:** SCN-27

---

#### UIUX-173 — Botón «Nuevo tipo» como barra de herramientas inline sobre la tabla

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`)

**Rutas afectadas:** `/admin/flota-catalogos/tipos-equipo`

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31` (`<div className="mb-3 flex justify-end"><Button size="sm" onClick={create}>Nuevo tipo`); la página (`…/tipos-equipo/page.tsx:34`) pasa `PageHeader` sin `actions`

**Evidencia:** [sólo estático] Escaneo AST de botones «Nuevo/Crear/Agregar/Importar/Exportar» fuera de `PageHeader actions` y de diálogos: el resto son disparadores de `Sheet/Dialog` ubicados en `*-actions.tsx` que la página inyecta en `actions`.

**Impacto concreto:** la creación de un tipo de equipo se hace desde una fila suelta que se va con el scroll; las otras 3 páginas de `flota-catalogos` sí usan el encabezado.

**Corrección:** mover el botón a `PageHeader actions` (elevando el estado `open` al componente que renderiza `PageHeader`, que aquí ya lo contiene).

**Novedad:** Nuevo

Resultados limpios del escaneo 5 (sin hallazgo): de 291 `page.tsx` de `app/(app)`, 53 son sólo `redirect()/notFound()`; las 238 restantes llegan a `PageHeader` y a `PageContainer` (directo o por un componente importado, profundidad ≤ 3): 0 sin cabecera, 0 sin contenedor. `<main>` anidado: 0. Wrapper con `p-*`/`py-*` alrededor de `PageContainer`: 0. `<h1>` propio: sólo `/forbidden`, `/compras/[id]` (OC eliminada) y `NotFoundPanel` (pantallas de estado, documentado en `forbidden/page.tsx:12-17`). Ancho de `PageContainer`: `workbench` 50, `form` 34, `wide` 19.

**Origen:** SCN-29

---

#### UIUX-174 — Tarjeta clicable sin teclado y botón con `title` como único nombre

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.1.1 y 4.1.2; Checklist «keyboard accessibility»

**Rutas afectadas:** `/mantencion/panel` (tablas preventivas en el teléfono), `/prevencion/pdtp/aplicabilidad`

**Archivo y líneas:**
`components/mantencion/panel/looker/preventive-tables.tsx:136` (`<div onClick={href ? () => open(href) : undefined}>` sin `role`, `tabIndex` ni `onKeyDown`); `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:249-256` (`<Button size="icon" title="Configurar parámetros R1/R2">` sin `aria-label`)

**Evidencia:** [sólo estático] Escaneos AST: 104 botones de sólo ícono (todos con `aria-label` salvo ése, que tiene sólo `title`); `<img>` sin `alt`: 0; `tabIndex` positivo: 0; `<a href="#">`: 0; `target="_blank"` sin `rel`: 1 (`re20-workspace-shell.tsx:66`, un `Link` de Next); `<select>` nativos: 0; `window.confirm/alert/prompt`: 0.

**Impacto concreto:** quien navega con teclado no puede abrir la tarjeta del equipo; el lector de pantalla anuncia el botón de configuración sin nombre fiable.

**Corrección:** la tarjeta como enlace (`<Link>` con el `href`) y `aria-label="Configurar parámetros R1/R2 de <actividad>"`.

**Novedad:** Nuevo

**Origen:** SCN-31

---

#### UIUX-175 — Tabla enmarcada dentro de un `<details>` con borde (marco doble)

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Table («`framed={false}`»); DESIGN.md §Radios anidados

**Rutas afectadas:** `/flota/monitoreo` (dispositivos GPS sin vincular)

**Archivo y líneas:**
`app/(app)/flota/monitoreo/gps-device-links.tsx:178` (TableRoot sin `framed={false}` dentro del `<details … rounded-[var(--radius)] border … px-3 py-2>`)

**Evidencia:** [sólo estático] Escaneo AST de `DataTable|TableRoot` dentro de `Card|Section|details|DashboardPanel`: 1 caso real (los otros 7 candidatos usan un `Section` sin marco, falsos positivos). `className="rounded-none border-0"` sobre tablas: 0 en el repo.

**Impacto concreto:** dos bordes concéntricos con radios 8 y 20 px.

**Corrección:** `framed={false}` en esa `TableRoot`.

**Novedad:** Nuevo

**Origen:** SCN-33

---

#### UIUX-176 — Regularización documental muestra el código interno de cada hallazgo (`ACK_WITHOUT_DISTRIBUTION`) bajo el título del documento

**Severidad:** Low

**Regla incumplida:** A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»); DESIGN.md §Tipografía («mono sólo para datos, nunca rótulos»)

**Rutas afectadas:** `/prevencion/documentacion/regularizacion`

**Archivo y líneas:**
`app/(app)/prevencion/documentacion/regularizacion/document-integrity-workbench.tsx:201` (`<p className="mt-1 font-mono text-2xs …">{finding.code}</p>`); catálogo de códigos en `lib/services/prevention-documents/integrity.ts:22-30` (`ACK_WITHOUT_DISTRIBUTION`, `SENSITIVE_AUDIENCE_INCOMPATIBLE`, `LINK_TARGET_SCOPE_MISMATCH`…)

**Evidencia:** [ejecución] `crawl.ndjson`, admin escritorio, `rawEnums` de `/prevencion/documentacion/regularizacion`: 7 celdas `p.mt-1.font-mono` con el texto `ACK_WITHOUT_DISTRIBUTION`; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/prevencion__documentacion__regularizacion.jpg`.
```
integrity.ts:317  findings.push(finding(doc, "ACK_WITHOUT_DISTRIBUTION", "critico", current.id,
                    "El documento exige acuse, pero la versión vigente no tiene destinatarios nominados.", …
workbench.tsx:201 <p className="mt-1 font-mono text-2xs …">{finding.code}</p>
```

**Impacto concreto:** la columna del documento mezcla el título con un identificador en inglés y mayúsculas que el prevencionista no puede interpretar; la frase en español ya está en la columna «Detalle», de modo que el código sólo agrega ruido. Es la única pantalla de Prevención que muestra el código de una regla de integridad.

**Corrección:** quitar el `<p>` del código de la celda (dejarlo en el `title` de la fila o en el detalle expandido para soporte) o mapearlo a una etiqueta corta en español en `integrity.ts` (`{ code, label }`).

**Novedad:** Nuevo

**Origen:** PRC-01

---

#### UIUX-177 — Ajustes de Combustibles: en el teléfono la pestaña activa queda fuera de la pantalla en 7 de las 10 franjas medidas (la franja abre siempre en 0 y cada pestaña mide ~200 px)

**Severidad:** Low

**Regla incumplida:** visibilidad del estado del sistema (Nielsen 1) y «¿dónde estoy?» (Krug); `components/ui/tabs.tsx:21-26` ya resuelve este caso con `scrollIntoView` y `AjustesNav` no lo usa

**Rutas afectadas:** `/combustibles/ajustes/familias`, `/combustibles/ajustes/integraciones`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/umbrales`, `/combustibles/anomalias/reglas`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/settings-nav.tsx:23-24` (`<nav className="-mx-4 overflow-x-auto …"><ul className="flex min-w-max gap-1 …">`), `:26-31` (calcula `active` y pone `aria-current`, pero nada desplaza la franja), `:40` y `:45` (la etiqueta y la pista de cada pestaña van en `whitespace-nowrap`, así que cada una mide unos 200 px)

**Evidencia:** [ejecución] 390×844, administrador, cada URL abierta directamente: la franja tiene 8 pestañas, `scrollWidth` 1492–1496 sobre `clientWidth` 390 y `scrollLeft = 0`. Borde izquierdo de la pestaña activa: «Puntos de carga y QR» 1004 px, «Integraciones» 1175 px, «Reglas de detección» 867 px, «Umbrales de revisión» 664 px, «Familias de equipos» 446 px y «Medios de suministro» 247–442 px (cortada); sólo «Mandantes y tolerancias» (16–243 px) se ve. Medido en dos pasadas independientes (la segunda, sobre 64 rutas de módulos con franja): 7 de 10 franjas «Secciones de ajustes» con la activa oculta; las 10 franjas de «Vistas de cuadratura» (`SectionNav`) tienen la activa a la vista. La franja no cambia de posición al navegar dentro de Ajustes, así que el defecto aparece al entrar por una URL directa, al recargar o al volver desde otra sección.

**Impacto concreto:** la persona que llega a «Integraciones» o «Puntos de carga» desde un enlace ve una franja de pestañas donde ninguna aparece marcada y no sabe que hay otras siete ni cuál es la suya; el título de la página la orienta en parte, por eso la severidad es baja.

**Corrección:** en `settings-nav.tsx` revelar el enlace activo con el mismo patrón de `components/ui/tabs.tsx:21-26` (efecto con `ref` y `scrollIntoView({ block: "nearest", inline: "center" })`, con la guarda para jsdom), extraído a un hook compartido para que `SectionNav` lo reutilice si algún día se desborda; y ocultar la pista en móvil (`hidden md:block`) para que la franja baje de ~1490 a ~700 px.

**Novedad:** Nuevo

**Origen:** PRC-02

---

#### UIUX-178 — Factura: el bloque de montos pone `<dt>/<dd>` dentro de un `<div>` (axe `dlitem`, serious, 8 nodos)

**Severidad:** Low

**Regla incumplida:** WCAG 1.3.1 Información y relaciones (A); checklist de accesibilidad de `app/(app)/AGENTS.md`

**Rutas afectadas:** `/facturacion/facturas/[id]`

**Archivo y líneas:**
`app/(app)/facturacion/facturas/[id]/page.tsx:143` (`<div className="mt-4 grid … sm:grid-cols-4">` que contiene los `<Amount>`); `:508-520` (`Amount` devuelve `<div><dt/><dd/></div>`); el bloque de detalle de la línea 127 sí es un `<dl>`

**Evidencia:** [ejecución] axe en escritorio y móvil sobre `/facturacion/facturas/[id]`: `dlitem` (serious), 8 nodos, objetivos `.sm\:grid-cols-4 > div:nth-child(1) > dt` y `… > .tabular-nums`.

**Impacto concreto:** el lector de pantalla no anuncia una lista de definiciones ni asocia cada etiqueta con su monto: justo las cifras de la factura son lo que el contador necesita oír completas.

**Corrección:** cambiar el `<div>` de la línea 143 por `<dl>` (los `<div>` hijos con `dt`/`dd` son válidos dentro de `dl`) y cubrir la ruta con una prueba axe que incluya `dlitem`.

**Novedad:** Nuevo

**Origen:** PRC-06

---

#### UIUX-179 — Correo: la pantalla dice a la vez «Entrega confirmada» y «Configurado; requiere prueba», y afirma un «Dominio verificado» que nadie verifica

**Severidad:** Low

**Regla incumplida:** A5 (una dimensión, una representación); Checklist: terminology consistency; `components/AGENTS.md` (reutilizar `Button`)

**Rutas afectadas:** /admin/correo-smtp

**Archivo y líneas:**
app/(app)/admin/correo-smtp/smtp-form.tsx:69 («Entrega confirmada»), 210 (`Configurado; requiere prueba` en la fila «Estado»), 226-228 (`Row label="Dominio verificado"` → texto fijo «portalchome.cl»), 241-249 (`<button>` crudo «Enviar correo de prueba»); lib/services/smtp-settings.ts:16 (`RESEND_FROM` constante, sin verificación de dominio)

**Evidencia:** [sólo estático] Con `lastTest.ok`, la tarjeta superior dice «Entrega confirmada» y la fila de abajo sigue diciendo «requiere prueba»; «Dominio verificado» es una cadena literal, no el resultado de consultar a Resend.

**Impacto concreto:** dos lecturas contradictorias del estado del correo y una afirmación de verificación que puede ser falsa si cambia el remitente.

**Corrección:** derivar la fila «Estado» del mismo estado que la tarjeta (o eliminarla), mostrar el dominio del `RESEND_FROM` real como «Dominio del remitente» (sin «verificado») y usar `Button variant="secondary"`.

**Novedad:** Nuevo

**Origen:** ADM-27

---

#### UIUX-180 — Configuración del sistema: «Vista en OC» no cambia mientras se escribe y los placeholders parecen datos reales

**Severidad:** Low

**Regla incumplida:** Checklist: 5-second comprehension (un dato que no se corresponde con la acción); A4

**Rutas afectadas:** /admin/configuracion

**Archivo y líneas:**
app/(app)/admin/configuracion/config-form.tsx:185 (`<OcHeaderPreview profile={initialCompanyProfile} />`, los campos son no controlados desde 53), 232 («Vista en OC»), 85 (`placeholder="252086"`), 131 (`placeholder="Pedro Aguirre Cerda 1156 Block 4to, Concepción"`)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-configuracion-reset-tras-rechazo-desktop.png`: «N° de adherente» muestra «252086» en gris de placeholder (se confunde con un valor guardado) y la tarjeta «Vista en OC» refleja los datos guardados aunque se esté editando.

**Impacto concreto:** el administrador cree comprobar el encabezado de la OC al teclear y el cuadro no se mueve hasta guardar; un placeholder con un número de mutualidad creíble puede tomarse por el valor vigente.

**Corrección:** controlar los campos de la empresa y alimentar la vista previa con el borrador; placeholders genéricos («Ej: 123456»).

**Novedad:** Nuevo

**Origen:** ADM-28

---

#### UIUX-181 — Soporte: prioridad sin etiqueta («Critica» sin tilde) y tres nombres para la misma prioridad; el límite de adjunto es fijo

**Severidad:** Low

**Regla incumplida:** A6 (enums crudos; vocabulario); Checklist: terminology consistency

**Rutas afectadas:** /soporte, /soporte/[id], /soporte/nuevo

**Archivo y líneas:**
app/(app)/soporte/report-list.tsx:87 (`<TableCell className="capitalize">{r.priority}</TableCell>`); app/(app)/soporte/[id]/page.tsx:186 (`<p className="capitalize">{report.priority}</p>`); app/(app)/soporte/feedback-filters.tsx:20-25 («Crítica»); app/(app)/soporte/nuevo/report-form.tsx:30 («Crítico»), 180 (`Máx. 20 MB.` literal); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:213-228 (el máximo de adjunto es configurable de 1 a 20 MB)

**Evidencia:** [ejecución] Fila leída de la tabla de /soporte: `Sugerencia | Reporte de demostración 2 | Test User | Critica | Abierto …`. El filtro dice «Crítica», el formulario «Crítico» y la lista/ficha «Critica».

**Impacto concreto:** palabra mal escrita en la columna que el gestor usa para priorizar, y el formulario promete 20 MB aunque el administrador haya bajado el tope.

**Corrección:** `FEEDBACK_PRIORITY_LABELS` compartido (junto a `FEEDBACK_TIPO_LABELS`) usado en lista, ficha, filtros y formulario; pasar `feedbackAttachmentMaxMb` del servidor a `ReportForm`.

**Novedad:** Nuevo

**Origen:** ADM-29

---

#### UIUX-182 — Formateadores reimplementados en lugar de `todayInChile`, `formatDate` y `formatCLP`

**Severidad:** Low

**Regla incumplida:** `AGENTS.md` «Date Formatting» (usar `formatDate`/`todayInChile`, nunca `toLocaleDateString` en `.tsx`); TB7

**Rutas afectadas:** /pendientes, /admin/backups, /admin/inventario-faena/[id]

**Archivo y líneas:**
app/(app)/pendientes/work-queue-workbench.tsx:44-47 (`chileToday()` con `new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })`); app/(app)/admin/backups/backup-list.tsx:78-80 (`{b.date}` ISO crudo + `formatDateTime(b.startedAt).slice(11,16)`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${…toLocaleString("es-CL")}`)

**Evidencia:** [ejecución] /admin/backups muestra «2026-11-02 00:00» mientras el resto de la plataforma muestra «28-11-2026 16:55» (capturas `ADM-backups-config-desktop.png` y `ADM-auditoria-enums-desktop.png`); el `slice(11,16)` depende del largo exacto del formato y, con una fecha sin hora, imprime un «00:00» inventado.

**Impacto concreto:** formatos de fecha distintos entre pantallas y un helper local que duplica `todayInChile()`.

**Corrección:** `todayInChile()` en `/pendientes`; `formatDateTime(b.startedAt)` completo en respaldos; `formatCLP` en inventario.

**Novedad:** Nuevo

**Origen:** ADM-30

---

#### UIUX-183 — Migas de pan inconsistentes entre pantallas de administración

**Severidad:** Low

**Regla incumplida:** DESIGN.md «TopBar» (breadcrumb por `PageHeader.breadcrumb`); Checklist: terminology consistency

**Rutas afectadas:** /admin/suplencias (sin migas), /admin/contenedores/[id] («Inicio / Contenedores», sin «Administración»), /admin/flota-catalogos/estanques-combustible («Administración / Flota y catálogos / Estanques», sin «Inicio»), /admin/flota-catalogos/* (resto: «Catálogos de flota»)

**Archivo y líneas:**
app/(app)/admin/suplencias/suplencias-client.tsx:136-146 (sin `breadcrumb`); app/(app)/admin/contenedores/[id]/page.tsx:41-43; app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:38

**Evidencia:** [sólo estático] Las otras 40 pantallas de `/admin` usan «Inicio / Administración / <pantalla>» y «Catálogos de flota».

**Impacto concreto:** pérdida del camino de vuelta a `/admin` y dos nombres para el mismo catálogo («Flota y catálogos» / «Catálogos de flota»).

**Corrección:** helper `adminBreadcrumb(label, parent?)` en `components/ui/page-header` y usarlo en todas.

**Novedad:** Nuevo

**Origen:** ADM-34

---

#### UIUX-184 — Seguridad y bloqueos: «Liberar» aparece en filas que no están bloqueadas, la lista se corta en 500 y las claves son ilegibles

**Severidad:** Low

**Regla incumplida:** TB3 (la acción sólo si corresponde a la fila); A4; Checklist: terminology consistency

**Rutas afectadas:** /admin/seguridad

**Archivo y líneas:**
app/(app)/admin/seguridad/rate-limit-list.tsx:98-103,138-143 (botón «Liberar» en todas las filas, también «Activo»/«Expirado»), 38-42 (`lockStatus`: «Activo» en verde para una clave con fallos pero sin bloqueo), 70-75 («Mostrando N de M registros» con la búsqueda sólo sobre las N), 127 (`r.key` en mono sin traducción); app/(app)/admin/seguridad/page.tsx:19 (`listRateLimitRecords(500)`)

**Evidencia:** [ejecución] Filas leídas del DOM (todas con «Activo», sin bloqueo y botón «Liberar»): `mant-device-issue:uiux-mecanico | 1 | 0 | Activo | Liberar`, `pwa-aviso-dev:ppa:6433fc2b-… | 2 | 0 | Activo | Liberar`, `pwa-aviso-ip:unresolved | 2 | 0 | Activo | Liberar`. Captura `qa/reports/uiux-2026-12-03/ADM-seguridad-liberar-desktop.png`. El estado «Activo» (verde) para una clave no bloqueada se confunde con «cuenta activa».

**Impacto concreto:** se «libera» una clave que no estaba bloqueada; si hay más de 500 claves, buscar un bloqueo reciente por correo no lo encuentra porque la búsqueda es sólo sobre las 500 cargadas.

**Corrección:** mostrar «Liberar» sólo si `lockUntil > now`; renombrar estados («Bloqueada», «Con fallos», «Libre»); explicar la clave («Inicio de sesión · correo/IP») y mover la búsqueda al servidor (`ROUTES_WITH_OWN_SEARCH`) o ordenar por bloqueo vigente primero.

**Novedad:** Nuevo

**Origen:** ADM-35

---

#### UIUX-185 — Usuarios: «Nuevo usuario» e «Invitar» son dos puertas de alta casi iguales en la cabecera

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 («prefer one entry point button with a dialog to disambiguate over multiple similarly-named buttons»); A3 (varios flujos de alta → un solo botón que pregunta qué)

**Rutas afectadas:** /admin/usuarios

**Archivo y líneas:**
app/(app)/admin/usuarios/user-actions.tsx:24-29 (`<Button variant="secondary">Nuevo usuario</Button>` y `<Button>Invitar</Button>`), 30-47 (dos formularios: `UserForm` y `UserInviteForm`, ambos con roles, faenas y trabajador)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`: dos botones contiguos en la barra. «Nuevo usuario» dice «Crea el acceso; el usuario definirá su contraseña» (también termina en invitación por correo, con «Vigencia de invitación») e «Invitar» envía una invitación.

**Impacto concreto:** el administrador no sabe cuál elegir ni en qué se diferencian (¿uno crea la cuenta ya y el otro espera aceptación?), y debe mantener dos formularios casi idénticos.

**Corrección:** un botón «Agregar usuario» que abra un diálogo de elección («Crear la cuenta y enviar enlace» / «Sólo enviar invitación», con la diferencia en una línea) o unificar los formularios.

**Novedad:** Nuevo

**Origen:** ADM-36

---

#### UIUX-186 — Autenticación: sin estado de envío en el registro, sin salida si falla el auto-login, política de contraseña sólo en el `placeholder` y enlace «¿La olvidaste?» de 16 px

**Severidad:** Low

**Regla incumplida:** Checklist: «loading feedback», «mutation success/error feedback» · DESIGN.md Estados de UI (Loading button) · WCAG 3.3.2 (instrucciones), 2.5.8 (objetivo mínimo)

**Rutas afectadas:** `/registro`, `/recuperar/[token]`, `/login`

**Archivo y líneas:**
`app/(auth)/registro/register-form.tsx:27,147` (`useActionState` descarta `isPending`; el `Button` no tiene `loading`), `:36-45` (si `signIn` devuelve `!ok` no hay mensaje: la pantalla queda en «Iniciando sesión automáticamente…»), `:117` y `app/(auth)/recuperar/[token]/reset-form.tsx:51` (`placeholder="Mínimo 8 caracteres"` es la única mención de la regla), `app/(auth)/login/login-form.tsx:103` (`<Link … className="text-xs …">¿La olvidaste?</Link>`).

**Evidencia:** [sólo estático] `forgot-form.tsx` y `reset-form.tsx` sí pasan `loading={isPending}`; el registro no. El enlace de recuperación mide ~16 px de alto en una fila con `text-xs` (el resto de los controles del formulario miden 48 px).

**Impacto concreto:** en conexión lenta (faena) un doble clic en «Crear cuenta» envía dos veces y la segunda respuesta («invitación ya utilizada») se lee como falla de la primera; si el auto-login falla la persona se queda esperando sin saber que debe iniciar sesión a mano (sólo el enlace pequeño de abajo); la regla de 8 caracteres desaparece al escribir.

**Corrección:** `const [state, formAction, isPending]` + `loading={isPending}`; `Callout` de error cuando `signIn` no entra con un botón «Ir a iniciar sesión»; `helper="Mínimo 8 caracteres"` en `Field` (en registro y restablecimiento); `min-h-11 inline-flex items-center` en «¿La olvidaste?».

**Novedad:** Nuevo

**Origen:** ADQ-16

---

#### UIUX-187 — Facturación: token inexistente `--color-warning-border`, descripciones de cabecera de hasta 253 caracteres que el TopBar recorta y `recentPeriods` medido con el reloj del equipo

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Color («tokens, no hardcodes») · DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres») · AGENTS.md «Date Formatting» (`todayInChile()`/`codeYear()` y no el reloj local)

**Rutas afectadas:** `/facturacion`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/duplicados`, `/facturacion/sincronizacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`

**Archivo y líneas:**
`app/(app)/facturacion/page.tsx:339` (`border-[var(--color-warning-border,var(--color-border))]`: `--color-warning-border` no existe en `app/globals.css`; el borde de la alerta «Facturas sin relación con la operación» cae al gris neutro); descripciones: `pendientes/page.tsx:78` (253 car.), `sincronizacion/page.tsx:102` (199), `facturacion/page.tsx:113` (187), `propuestas/page.tsx:86` (183), `duplicados/page.tsx:36` (160), `clientes/page.tsx:52` (156); `components/ui/period-picker.tsx:30-36` (`recentPeriods` usa `new Date()` con `getFullYear()/getMonth()` locales; su propio comentario de `:23-25` lo reconoce) llamado desde `facturas/invoice-filters.tsx:29`, `propuestas/proposal-dialog.tsx:199`, `sincronizacion/sync-controls.tsx:193`, `facturas/[id]/internal-panel.tsx:186`.

**Evidencia:** [sólo estático] `grep "color-warning-border" app/globals.css` → sin definición (otra ocurrencia fuera de esta área: `admin/suplencias/suplencias-client.tsx:154`, sin fallback). El TopBar aplica `lg:line-clamp-2` con ~72 car./línea: las descripciones de más de ~144 caracteres se cortan en «…» (la advertencia «esta lista no reemplaza el control de terreno» de Pendientes es justo la parte cortada). `recentPeriods` se evalúa en el servidor y en el navegador: la última tarde del mes (hora de Chile) el servidor en UTC ya ofrece el mes siguiente y el navegador no, lo que puede producir desajuste de hidratación (React #418, igual que el Kardex corregido en `56c7fde00`).

**Impacto concreto:** bajo; el borde advertencia sale gris, el texto clave de la cabecera se pierde en escritorio (en móvil sí se lee completo) y el selector de períodos puede ofrecer un mes que todavía no existe.

**Corrección:** usar `--color-warning-line`; acortar las descripciones a ≤ 90 caracteres y mover la advertencia a un aviso en el cuerpo; `recentPeriods` a partir de `todayInChile()`.

**Novedad:** Nuevo

**Origen:** ADQ-19

---

#### UIUX-188 — Seguimiento: tabla con blanco de 23 px, `title` que dice otra cosa que el texto, iconos de «enlace externo» en navegación interna y `<a><button>` anidado

**Severidad:** Low

**Regla incumplida:** WCAG 2.5.8 / 4.1.2 (no anidar interactivos) · A6 (abreviaturas con `title`) · TB1/TB3 · HTML (`<a>` no puede contener `<button>`)

**Rutas afectadas:** `/seguimiento`, `/seguimiento/[itemId]`

**Archivo y líneas:**
`app/(app)/seguimiento/_components/consolidated-table.tsx:176-180` (`<Link className="inline-flex p-1 …"><ArrowSquareOut size={15}/></Link>`: 15 + 8 = 23 px, sin texto visible, `title` como único nombre), `:135` (`<div … title={request.requesterName}>{request.worksiteName}</div>`: el tooltip del texto «faena» muestra el solicitante), `:131-133` y `:179` (`ArrowSquareOut` para enlaces internos; «Buscar el expediente documental» y «Ver solicitud original» llevan el mismo icono); `app/(app)/seguimiento/_components/consolidated-requests-summary.tsx:76` («Rec. faena» sin `title`); `app/(app)/seguimiento/[itemId]/page.tsx:74-80` (`<Link href=…><Button variant="secondary" size="sm">…</Button></Link>`: `<a>` con `<button>` dentro, en vez de `Button asChild`).

**Evidencia:** [sólo estático] El enlace de expediente mide 23×23 px (por debajo del mínimo 24 de WCAG 2.5.8, el mismo defecto que `oc-list-rows.tsx:126-131` corrigió con `size-6` tras `zoom-200.spec.ts`); su nombre accesible depende de `title`. El `title` equivocado de la columna «Solicitud» sale al pasar el puntero sobre el nombre de la faena.

**Impacto concreto:** bajo; un enlace principal de la fila no se acierta con el dedo y hay un tooltip que induce a error sobre quién solicitó.

**Corrección:** `Button asChild` con `aria-label` «Ver expediente de REP-…» y 24–44 px; `title={request.worksiteName}`; icono `ArrowRight`/sin icono para enlaces internos; `title` o texto completo en «Rec. faena».

**Novedad:** Nuevo

**Origen:** ADQ-24

---

#### UIUX-189 — Analítica: la barra de filtros rotula con «eyebrows» sobre los controles, las tablas de ranking cortan en 8 sin aviso y vacían sin acción, y «Alertas accionables» no enlaza a nada

**Severidad:** Low

**Regla incumplida:** DESIGN.md A2 («Los controles de la barra llevan el rótulo adentro o un texto vacío que se explica solo, nunca un eyebrow encima, y miden lo mismo (34 px)») · A4 (vacío con CTA real) · TB3 · AGENTS.md «ALWAYS use Field»

**Rutas afectadas:** `/analitica`

**Archivo y líneas:**
`app/(app)/analitica/analytics-filters.tsx:51,61,142` (`<span class="text-xs …">Período</span>` y `<label>` propios sobre cada `Select`; tarjeta con sombra propia para los filtros); `app/(app)/analitica/analytics-ranking-table.tsx:36` (`rows.slice(0, 8)` sin «mostrando 8 de N» ni enlace a la lista completa) y `:49` (`EmptyText` sólo texto: «Sin egresos de bodega para el período.»); `app/(app)/analitica/page.tsx:315-335` («Alertas accionables»: `alert.action` es texto plano y `entityLabel` no enlaza).

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`: los cuatro filtros llevan el rótulo encima; «Rotación de bodega» y «EPP entregados» son dos cajas con una frase («Sin egresos de bodega para el período.») y ningún camino a Bodega/Entregas; «Alertas accionables» muestra «Copec S.A. · Concentra 98 % del gasto · Validar dependencia operativa…» sin un enlace a los proveedores ni a Compras.

**Impacto concreto:** la misma pantalla de filtros se ve distinta a Facturación/Combustible; quien ve 8 filas no sabe si hay más; la alerta dice qué hacer pero no lleva a hacerlo.

**Corrección:** pasar la barra a `FilterToolbar`/controles con rótulo interno (como `/facturacion/facturas`); `RankingTable` con `total` y `href` «Ver todos» + `ChartEmpty` con `ctaHref` hacia Bodega/Entregas; un `href` por alerta (proveedor → `/analitica?proveedor=…`, vehículo → ficha).

**Novedad:** Nuevo

**Origen:** ADQ-25

---

#### UIUX-190 — Reportes: dos de las tres distribuciones por estado no enlazan a su subconjunto, el menú de exportación usa otros rótulos de estado y omite «Completada», y la bajada habla de «datos persistidos»

**Severidad:** Low

**Regla incumplida:** A1/DESIGN.md «Drill-down» (cada parte del gráfico lleva a su subconjunto) · A6 (un estado = un rótulo, `OC_STATE_META`) · test de los 5 segundos (lenguaje de usuario)

**Rutas afectadas:** `/reportes`

**Archivo y líneas:**
`app/(app)/reportes/page.tsx:205-206` (`itemItems`/`orderItems` = `statusItems(…)` sin tercer argumento `href`, a diferencia de `requestItems` en `:204`), `:217` (`description="Resumen operativo desde datos persistidos."`); `app/(app)/reportes/reports-export-menu.tsx:29-38,48-58` (estados de «Gasto por faena» y «OC por estado»: «Recibida», «Cancelada», «Recibida oficina», sin `closed`, `partially_*`) frente a `components/states/state-badge.tsx:161-170` («Recibido en faena», «Anulada», «Recibido en oficina», «Completada»).

**Evidencia:** [sólo estático] En la base de auditoría 111 de las 141 OC están `closed` («Completada»): ese estado no existe en el selector del diálogo de exportación, así que no se puede exportar «sólo completadas»; los tres rótulos que sí existen difieren de los de la pantalla. «Solicitudes por estado» enlaza cada fila a `/solicitudes?estado=…`; «Ítems por estado» y «OC por estado» son listas sin enlace.

**Impacto concreto:** se ve «OC por estado: Completada 111» y no se puede hacer clic para ver cuáles; el archivo exportado «Recibida» corresponde a «Recibido en faena» en la plataforma.

**Corrección:** pasar `href` a `statusItems` para ítems (`/seguimiento?estado=`) y OC (`/recepcion?estado=` para las recibidas); construir las opciones del diálogo desde `OC_STATE_META` (incluir `closed`, `partially_*`); una bajada como «Cuántas solicitudes, órdenes y recepciones hay y cuánto falta por abastecer».

**Novedad:** Nuevo

**Origen:** ADQ-26

---

#### UIUX-191 — Solicitudes: el atajo `n` y el CTA vacío no respetan el permiso, y «Columnas» aparece en móvil sin efecto sobre las tarjetas

**Severidad:** Low

**Regla incumplida:** TB3 («si la acción no corresponde al usuario, se muestra el estado sin botón») · app/AGENTS.md regla 5 · A6 (consistencia de controles)

**Rutas afectadas:** `/solicitudes` (y `/compras` para «Columnas»)

**Archivo y líneas:**
`app/(app)/solicitudes/page.tsx:204` (`newShortcutHref="/solicitudes/nueva"` sólo en la rama «lista vacía»; la rama con filas, `:285-296`, no lo pasa, así que `n` deja de funcionar en cuanto hay una solicitud) y `app/(app)/solicitudes/request-list.tsx:168-185` (el CTA «Nueva solicitud» del estado vacío no mira `requests:create`: `RequestList` no recibe `canCreate`, a diferencia de `SolicitudesActions`); `app/(app)/solicitudes/nueva/page.tsx:47-50` (quien no puede crear termina en `/forbidden`); `components/ui/data-table.tsx:300,340-346` (`enableColumnToggle` pinta «Columnas» también en móvil, donde `renderMobileCard` ignora las columnas visibles) usado en `request-list.tsx:157` y `compras/oc-list.tsx:70`.

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/ADQ-02-solicitudes-mobile.png` muestra «Columnas» sobre la lista de tarjetas (el menú sólo alterna columnas de una tabla que a 390 px no se dibuja). [sólo estático] el atajo y el CTA según el código citado.

**Impacto concreto:** quien sólo puede ver solicitudes (Compras, Aprobador) y filtra a cero resultados recibe un botón que lo manda a «acceso denegado»; el atajo `n` funciona en la lista vacía y no en la llena; en teléfono hay un control que no hace nada.

**Corrección:** `canCreate` a `RequestList` (CTA sólo con permiso y faena) y `newShortcutHref` también en la rama con filas y sólo si `can(session, "requests:create")`; en `DataTable`, ocultar «Columnas» bajo `md` cuando hay `renderMobileCard` (`max-md:hidden`).

**Novedad:** Nuevo

**Origen:** ADQ-28

---

#### UIUX-192 — Ficha de OC eliminada: `<h1>` propio sin `PageHeader`, de modo que la TopBar queda sin título

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2 («Do NOT add a visible `<h1>` outside `PageHeader`… Do NOT skip `PageHeader` — the TopBar will appear empty on desktop») · TB3 (sin salida clara)

**Rutas afectadas:** `/compras/[id]` (OC con `deletedAt`)

**Archivo y líneas:**
`app/(app)/compras/[id]/page.tsx:93-116` (rama «Orden eliminada»: `<p className="text-eyebrow">`, `<h1 className="mt-1 text-h1 …">{originalCode}</h1>` y un `Button` «Volver a Compras/Recepción»; no renderiza `PageHeader`).

**Evidencia:** [sólo estático] Con `PageHeader`, el shell publica título y miga en la TopBar (`components/layout/top-bar.tsx:222-250`); en esta rama la cabecera de escritorio queda vacía y el `<h1>` visible va en el cuerpo en un contenedor `form` de 896 px. El resto de la ficha (`:595-611`) sí usa `PageHeader`.

**Impacto concreto:** bajo; quien abre un enlace antiguo ve una pantalla distinta al resto de la plataforma (sin miga ni título arriba) y sin `breadcrumb` para volver.

**Corrección:** `PageHeader title={originalCode} description="Orden eliminada"` con `breadcrumb` y dejar sólo el aviso y el botón en el cuerpo.

**Novedad:** Nuevo

**Origen:** ADQ-30

---

#### UIUX-193 — Entradas con clases y alto propios en lugar de `Input`/`Field`: editor de ítems de la OC (28 px) y buscador por código de Seguimiento

**Severidad:** Low

**Regla incumplida:** AGENTS.md «ALWAYS use `Field`» · DESIGN.md Input/Select (alto `h-11` en móvil, `sm:34px`) · A6 («Desc. %» y similares con nombre completo)

**Rutas afectadas:** `/compras/nueva`, `/seguimiento?tab=documento`

**Archivo y líneas:**
`app/(app)/compras/oc-form-items.tsx:255-263,267-271,282-294,305-313` (`<label className="text-2xs …">` + `Input`/`SelectTrigger` con `className="h-7 …"`: cantidad, proveedor, precio unitario y «Desc. %»); `app/(app)/seguimiento/_components/document-chain-search.tsx:37-45` (`<input>` HTML con la cadena de clases de `Input` copiada, `h-11 … sm:h-10`).

**Evidencia:** [sólo estático] `h-7` anula el `h-11` móvil y el `sm:34px` del `Input`/`SelectTrigger` en los cuatro campos que Compras edita por línea (precio y cantidad son los datos críticos de la OC); las etiquetas son `text-2xs` (11 px) sin `Field`, sin `error` ni `hint` vinculados. El buscador de Seguimiento es un `<input>` suelto: cualquier ajuste del `Input` (foco, `aria-invalid`, altura) no lo alcanza, y su `placeholder` lista cuatro códigos de ejemplo que en 390 px se corta.

**Impacto concreto:** bajo en escritorio; en tableta o teléfono la edición de precios y cantidades de una OC se hace con campos de 28 px y rótulos de 11 px.

**Corrección:** `Field` + `Input` del sistema (el grid de línea puede conservar `sm:h-8`, pero no `h-7` en móvil); reemplazar el `<input>` por `Input`.

**Novedad:** Nuevo

**Origen:** ADQ-31

---

#### UIUX-194 — A5 en el tablero: «Pendiente de recepción», «Por aprobar» e «Incidentes abiertos» están en el Resumen y otra vez en la vista de su dominio

**Severidad:** Low

**Regla incumplida:** A5 + app/(app)/AGENTS.md A1 (excepción del tablero): «**A5 sigue rigiendo**: una cifra no puede estar en dos vistas del tablero, ni dos veces en la misma»

**Rutas afectadas:** `/dashboard` (vistas Resumen, Adquisiciones, Prevención)

**Archivo y líneas:**
`app/(app)/dashboard/views/resumen-view.tsx:515-518` («Pendiente de recepción» = `orders_pending_receipt`), `:580` (alerta «N ítems esperan aprobación» = `pending_approvals`), `:524-527` («Incidentes abiertos») frente a `app/(app)/dashboard/sections/acquisitions-section.tsx:82-84` (tile «Pendiente de recepción», misma métrica) y `:88` (tile «Por aprobar», misma cifra: el comentario de `:37-43` dice «la misma cifra que la alerta del Resumen») y `app/(app)/dashboard/sections/prevention-section.tsx:178-180` (tile «Incidentes abiertos», mismo destino `/prevencion/incidentes?status=open`).

**Evidencia:** [ejecución] `shots/admin-desktop/dashboard.jpg` (Resumen): «Pendiente de recepción 22», «Incidentes abiertos 24» e «Ítems esperan aprobación 19» a la vista; las tres métricas se leen de las mismas consultas (`getDashboardData`) en las vistas Adquisiciones y Prevención. [sólo estático] el código citado.

**Impacto concreto:** bajo: el Resumen es por definición un resumen de los dominios; pero la regla declarada para el tablero prohíbe repetir la cifra entre vistas, y dos tiles con el mismo número y distinto nombre («Por aprobar» vs «Ítems esperan aprobación») hacen dudar si miden lo mismo.

**Corrección:** dejar en el Resumen sólo la alerta («Hoy») y quitar el tile del Resumen, o en la vista de dominio sustituir el tile repetido por la cifra que el Resumen no trae (p. ej. antigüedad de las aprobaciones, `ApprovalAgeChart`); unificar el rótulo («Ítems por aprobar»).

**Novedad:** Nuevo

**Origen:** ADQ-32

---

#### UIUX-195 — Posibles duplicados: la acción de página «Buscar posibles duplicados» vive dentro del cuerpo como `<button>` casero

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 («Page-level action buttons… go in `PageHeader`'s `actions` — never as a separate inline toolbar») · components/AGENTS.md (`Button`)

**Rutas afectadas:** `/facturacion/duplicados`

**Archivo y líneas:**
`app/(app)/facturacion/duplicados/duplicate-review.tsx:84-100` (`<div className="flex justify-end"><button … className="rounded-[var(--radius-md)] border …">Buscar posibles duplicados</button></div>` encima de la lista) y `app/(app)/facturacion/duplicados/page.tsx:31-44` (`PageHeader` sin `actions`).

**Evidencia:** [sólo estático] La acción opera sobre toda la lista (`detectDuplicatesAction`), no sobre una fila; se pinta con clases manuales (sin `loading`/`aria-busy` de `Button`; sólo cambia el texto a «Revisando…»), mientras las demás pantallas de Facturación (Propuestas, Pendientes, Clientes) dejan su acción de página en `PageHeader.actions`.

**Impacto concreto:** bajo; en escritorio la acción no está donde el resto de la plataforma la pone (TopBar) y en teléfono compite con la primera tarjeta.

**Corrección:** elevar el disparador a `PageHeader.actions` (componente cliente `DetectDuplicatesButton` con `Button loading variant="secondary"`) y dejar `DuplicateReview` sólo con la lista.

**Novedad:** Nuevo

**Origen:** ADQ-33

---

#### UIUX-196 — Kardex y Documentos muestran las cantidades sin formato es-CL: «-0.06» y «201.94» junto a «201,94» de Stock

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Tipografía» (cifras formateadas es-CL con `formatQty`); consistencia entre vistas de una misma pantalla

**Rutas afectadas:** `/bodega?vista=kardex`, `/bodega/documentos`

**Archivo y líneas:**
`app/(app)/bodega/kardex-table.tsx:171,176-179` (`{m.quantity > 0 ? "+" : ""}{m.quantity}`, `{m.stockBefore} →`, `{m.stockAfter}`) y 220,230 (tarjeta móvil); `app/(app)/bodega/documentos/documents-table.tsx:108,145,187` (`${doc.quantity}`, `{item.difference}`)

**Evidencia:** [BD+estático] hay movimientos con decimales reales (`inventory_movements`: cantidad -0.06, saldo 201.94, tipo `egreso_entrega`); `stock-table.tsx:630` y `guias/[id]/page.tsx:277` usan `formatQty` (coma decimal, separador de miles). Captura `OPE-kardex-desktop.png` (si se generó; ver cobertura).

**Impacto concreto:** la misma cifra se lee «201,94» en Stock y «201.94» en Movimientos; sin miles (`1234.5`) y con ruido de coma flotante posible (`0.30000000000000004`) porque el valor se imprime tal cual.

**Corrección:** pasar cantidad, saldo y diferencia por `formatQty` (con signo explícito) en las cuatro celdas/tarjetas.

**Novedad:** Nuevo

**Origen:** OPE-09

---

#### UIUX-197 — `/flota`: tres avisos apilados antes del filtro, filtro «Vencimiento» duplicado por los avisos, «Responsable» vacío y «Buscar» con rótulo encima

**Severidad:** Low

**Regla incumplida:** A5 (una dimensión = una representación), A2 / DESIGN.md «Reglas de densidad» (controles de la barra sin eyebrow encima; no ofrecer filtros vacíos), test de los 5 segundos

**Rutas afectadas:** `/flota`

**Archivo y líneas:**
`app/(app)/flota/page.tsx:138-164` (SummaryBar + `CoverageNotice` + dos `Callout`); `app/(app)/flota/fleet-filters.tsx:58-66` (`<Field label="Buscar">` con el rótulo visible sobre el input; los otros cinco controles no lo llevan), `:146-157` («Responsable»), `:172-181` («Ubicación» como select de una sola opción útil)

**Evidencia:** [ejecución] captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la primera fila de la tabla empieza a y≈485 de 900 px (KPI 3 celdas + aviso de cobertura + callout rojo «22 vehículos con documentos vencidos» + callout ámbar «12 por vencer» + filtros); «Buscar» aparece como etiqueta suelta y desalinea el input respecto de los cinco selects. [BD] `fuel_vehicles.responsible_user_id` es nulo en 161/161 equipos: el select «Responsable» sólo ofrece «Todos los responsables». Las tres cifras de `SummaryBar` no son enlaces (A1: cada cifra accionable).

**Impacto concreto:** lo primero que se ve es una pared de avisos; los callouts son un segundo control del mismo filtro «Vencimiento» (A5), y un select vacío invita a probar algo que no existe.

**Corrección:** fundir los dos callouts en una sola línea de `SummaryBar` con enlaces («22 vencidos · 12 por vencer»), mover «Ubicación» a «Más filtros (N)», ocultar «Responsable» cuando no hay opciones (como ya se hace con la columna) y quitar el rótulo visible de «Buscar» (usar `aria-label`, como el resto de la barra).

**Novedad:** Nuevo

**Origen:** OPE-12

---

#### UIUX-198 — Cabecera de la ficha del equipo: 3–4 botones para editar la misma entidad y «Dar de baja» en una franja aparte (sólo en Resumen)

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca barra intermedia); test de los 5 segundos

**Rutas afectadas:** `/flota/[id]` (Resumen), `/flota/[id]/flota`, `/flota/[id]/mantencion`, `/flota/[id]/combustible`

**Archivo y líneas:**
`app/(app)/flota/[id]/_estado/vehicle-estado-control.tsx:35-46` (franja `<div className="mb-3 flex …">` con «Dar de baja»/«Reactivar equipo» fuera del `PageHeader`); `app/(app)/flota/[id]/page.tsx:78-80` (la franja sólo se monta aquí); `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx:73-75` («Propietario y ubicación» + «Editar vehículo»); `app/(app)/flota/[id]/flota/page.tsx:98` (+ «Cambiar faena» + insignia)

**Evidencia:** [estático] (no se pudo ver en ejecución: la BD de auditoría no tiene las filas `flota:decommission` ni `flota:reactivate` en `permissions`, y en `OPE-ficha-resumen-desktop.png` el administrador ve sólo «Propietario y ubicación» y «Editar vehículo»). `grep VehicleFichaEstado` → una sola página lo renderiza (`flota/[id]/page.tsx`); `openVehicleFicha` redirige a la pestaña única cuando `ctx.areas.length === 1` (`page.tsx:62`), así que un usuario con `flota:decommission` y una sola área nunca ve «Dar de baja»; en las otras tres pestañas tampoco está aunque «Historial de estado operacional» (`flota/page.tsx:243`) vive en la pestaña Flota.

**Impacto concreto:** acciones de la misma entidad repartidas entre tres diálogos y una franja; la baja (la más grave) es la menos descubrible y depende de la pestaña por la que se entró.

**Corrección:** llevar «Dar de baja»/«Reactivar» al menú de acciones del `PageHeader` de todas las pestañas (un solo `RowActions`-like «Más acciones» con Propietario, Editar, Cambiar faena, Dar de baja) y dejar la línea de estado sólo como texto.

**Novedad:** Nuevo

**Origen:** OPE-13

---

#### UIUX-199 — «Exportar Excel» de Stock y Movimientos vive en la cabecera de la tabla, no en `PageHeader.actions`

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca en una toolbar dentro del componente de lista); A6 «Exportar»

**Rutas afectadas:** `/bodega`, `/bodega?vista=kardex`

**Archivo y líneas:**
`app/(app)/bodega/stock-table.tsx:411-414` (`StockExportButton` en la cabecera de la sección); `app/(app)/bodega/kardex-table.tsx:122` (`KardexExportButton`); `app/(app)/bodega/page.tsx:500-514` (`PageHeader.actions` sólo trae «Registrar movimiento»)

**Evidencia:** [estático] En `/flota`, `/flota/traslados` y `/ti/activos` el botón sí está en `PageHeader.actions` (`flota/page.tsx:124`, `traslados/page.tsx:63`, `activos/page.tsx:138-140`).

**Impacto concreto:** la acción se desplaza con la tabla y cambia de sitio según la pestaña; en móvil queda dentro de la tarjeta de la tabla.

**Corrección:** levantar el `ExportDialog` al `PageHeader.actions` de `BodegaPage` (una sola entrada que exporta la vista activa: stock o movimientos).

**Novedad:** Nuevo

**Origen:** OPE-16

---

#### UIUX-200 — Resumen de TI: el tile «Tickets abiertos» lleva a la lista sin filtrar y Mesa de ayuda no ofrece «Requiere tu atención»

**Severidad:** Low

**Regla incumplida:** A1 (cada tile enlaza a su subconjunto, no al total); TB5

**Rutas afectadas:** `/ti`, `/ti/tickets`

**Archivo y líneas:**
`app/(app)/ti/page.tsx:119-127` (`href="/ti/tickets"` con la cifra `counts.openTickets`); `app/(app)/ti/tickets/page.tsx:69,76-79` (`status = single(sp.estado) || undefined`: sin `estado` lista todos, incluidos cerrados)

**Evidencia:** [BD] `it_tickets`: abiertos (nuevo 3, asignado 2, en_diagnóstico 2, en_progreso 2, esperando_usuario 1, esperando_proveedor 2) = 12; cerrados 106; resueltos 2. El tile dice 12 y el enlace abre la lista con «Todos (120)» activo (106 «Cerrado»); el orden «Más urgentes primero» sube los abiertos, pero la cifra y la lista no cuentan lo mismo (captura `qa/reports/uiux-2026-12-03/OPE-tickets-desktop.png`).

**Impacto concreto:** quien hace clic en «12 tickets abiertos» llega a «Todos (120)», una lista donde 106 filas están cerradas, y no hay un filtro de un clic para «lo que me toca»; al paginar (25 por página) los cerrados aparecen mezclados.

**Corrección:** enlazar el tile a `/ti/tickets?estado=abiertos` (grupo de estados abiertos) y añadir `Todos · Requiere tu atención (N)` (`SegmentedControl`, TB5) como primer filtro, con la cuenta calculada en servidor.

**Novedad:** Nuevo

**Origen:** OPE-18

---

#### UIUX-201 — Guías por confirmar: la fila dice «Despachada hace N días» pero no ofrece la acción, y la fecha relativa no lleva la absoluta en `title`

**Severidad:** Low

**Regla incumplida:** TB3 (la alerta es la acción que la resuelve: «Confirmar recepción»), TB7 (relativa con `title` absoluto), TB6 (blanco ≥ 44 px, la tarjeta es la unidad principal en faena)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/guides-table.tsx:35-43,63-94`

**Evidencia:** [ejecución] crawl propio `/bodega/guias` (admin): la celda «Estado» de 5 de 7 filas es «DespachadaDespachada hace 43 días» (insignia «Despachada» + el mismo texto debajo; captura `shots/admin-desktop/bodega__guias.jpg`). [estático] `WaitingSince` pinta `Despachada {formatDateRelative(since)}` en `text-[var(--color-signal-ink)]` sin `title`; la tarjeta móvil y la fila no tienen botón de acción: confirmar exige abrir la guía (tarjeta → detalle → «Confirmar recepción» → diálogo).

**Impacto concreto:** el supervisor en faena, cuya tarea principal es confirmar lo que llegó, necesita tres pasos desde la lista y no ve la fecha real de salida sin entrar.

**Corrección:** en las guías `dispatched`/`partially_received`, mostrar el verbo «Confirmar recepción» como acción de la fila (enlace al detalle con el diálogo abierto) y poner `title={formatDateTime(since)}` al texto relativo.

**Novedad:** Nuevo

**Origen:** OPE-19

---

#### UIUX-202 — Código y nombre en dos columnas contiguas que enlazan a lo mismo (TB1): Inventario TI y Mesa de ayuda

**Severidad:** Low

**Regla incumplida:** TB1 (columnas que se leen juntas van en una celda)

**Rutas afectadas:** `/ti/activos`, `/ti/tickets`

**Archivo y líneas:**
`app/(app)/ti/activos/asset-table.tsx:20-23,63-71` (columnas «Código» y «Activo» —marca/modelo y serie—); `app/(app)/ti/tickets/tickets-table.tsx:43-45,100-108` (columnas «Código» y «Asunto», ambas con `<Link href=/ti/tickets/{id}>`)

**Evidencia:** [estático] La tabla de Bajas hace lo correcto: código, marca y modelo en una celda (`ti/bajas/retirement-table.tsx:97-105`).

**Impacto concreto:** dos celdas, dos enlaces al mismo destino y una columna de ancho fijo (`w-32`) que sólo sostiene un código; el ojo tiene que unir el código con su descripción.

**Corrección:** una sola celda de identidad (código en mono arriba, marca/modelo o asunto debajo en `text-xs text-subtle`), con el otro dato en `searchKeys`.

**Novedad:** Nuevo

**Origen:** OPE-22

---

#### UIUX-203 — Filtros con `Select` crudo en `/flota`: antes de hidratar son cuadrados vacíos con una flecha, y después se apilan con anchos desiguales (el `w-full` del trigger no se aplica)

**Severidad:** Low

**Regla incumplida:** A2 / UI Audit Checklist «discoverability of active filters»; `components/AGENTS.md` (arreglar en el primitivo)

**Rutas afectadas:** `/flota` (verificado); mismo patrón sin verificar en `/flota/conductores`, `/ti/bajas`, `/ti/mantenciones`, `/ti/garantias`, `/ti/asignaciones`, `/ti/accesos`, `/ti/activos` y `/bodega?vista=kardex` (hijos directos de `FilterToolbar`)

**Archivo y líneas:**
`components/ui/filter-toolbar.tsx:79` (`[&>button]:w-auto [&>button]:max-w-full`); `components/ui/select.tsx:109-116` (trigger `w-full` con el texto en un `span` que sólo se llena al montar); `app/(app)/flota/fleet-filters.tsx:123,136,150,163,176` (`className="w-full text-xs sm:w-56"`)

**Evidencia:** [ejecución] (1) `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png` (jefe de mantención, 390 px, captura a los 2,5 s del `DOMContentLoaded`, con el servidor de desarrollo cargado) y `OPE-kardex-desktop.png` (1440 px, `/bodega?vista=kardex`): los selects son cuadrados de ~52×44 px con sólo el chevrón, sin «Todas las faenas»; (2) ya hidratada (`OPE-flota-filtros-mobile.png`, sonda propia): los cinco triggers miden 136, 144, 172, 178 y 163 px —no ancho completo— y quedan en tres filas desiguales (2+2+1) bajo el buscador; en escritorio también miden 137–184 px, no los 224/192 px de `sm:w-56`/`sm:w-48`.

**Impacto concreto:** con la señal débil de una faena (JS tardío) el supervisor ve cinco botones mudos y sin valor visible durante varios segundos; ya cargado, el `w-full` y el `sm:w-56` de cada trigger son inertes (los pisa la barra), lo que explica los anchos irregulares.

**Corrección:** en el primitivo, que `SelectValue` pinte el rótulo de la opción elegida en el servidor (pasar `label` o renderizar `<SelectItemText>` del valor actual) para que el HTML inicial ya diga «Todas las faenas»; y que `FilterToolbar` use una grilla `grid-cols-2 sm:flex` en móvil en vez de `[&>button]:w-auto`. Quitar de `FleetFilters` las clases de ancho que no se aplican.

**Novedad:** Nuevo

**Origen:** OPE-23

---

#### UIUX-204 — «Costo por contrato»: una tabla por faena con la cabecera repetida y columnas que no se alinean entre tablas

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Table / DataTable» y el precedente del propio repo (`stock-table.tsx:529-531`: «Una sola `<table>` para todas las faenas: con una por faena, cada una calculaba sus anchos `auto` por separado y las cantidades quedaban desalineadas entre grupos»)

**Rutas afectadas:** `/control-operacional`

**Archivo y líneas:**
`app/(app)/control-operacional/contract-cost-section.tsx:94-121` (un `<TableRoot><Table>` con `<TableHeader>` por cada faena)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-co-desktop.png`: «Mandante» arranca en x=533 en la primera tabla y en x=591 en la segunda; «Equipos», «Combustible» y «Compras» también se corren ~35 px. El crawl cuenta 10 tablas con la misma cabecera (`Contrato|Mandante|Equipos|Combustible|Compras|Total`) antes de «Vehículos y estado operacional», que es la lista de la página.

**Impacto concreto:** dos tablas seguidas con el mismo encabezado cuyas cifras no caen bajo la misma columna impiden comparar contratos entre faenas; la lista de vehículos queda más de dos pantallas abajo.

**Corrección:** una sola `<table>` con fila de agrupación por faena (como `StockTable`) y `colgroup` con anchos fijos; plegar por faena.

**Novedad:** Nuevo

**Origen:** OPE-25

---

#### UIUX-205 — «Cuánto tardan los destinos en confirmar»: el marcador P90 de `RankedList` cruza el texto del detalle

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Gráficos» (la respuesta se lee sin obstáculos; tokens/legibilidad); `components/AGENTS.md` (primitivo compartido)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/guide-charts.tsx:88-105` (`RankedList mode="share"` con `detail`); `components/ui/ranked-list.tsx:205-217,221-226` (la barra `absolute` con `border-r-2` cuando `fraction ≥ 0.25` se dibuja detrás de toda la fila, también detrás de valor y `detail`, alineados a la derecha)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (recorte a 2×): en la fila «Cholguan - Arauco» el borde derecho de la barra (`border-r-2`, visible desde `fraction ≥ 0.25`) atraviesa «n = 7 · P9|0 desde 10 guías»; en «Biodiversa» la barra mínima toca la «B» del rótulo.

**Impacto concreto:** el detalle (la base «n = 7») es justo la salvedad estadística que el diseño exige leer; con la línea encima se lee «P9 0».

**Corrección:** en `RankedList`, dibujar la barra en una pista propia bajo el texto (o limitar el ancho de la barra al ancho de la columna de rótulo) y reservar una columna aparte para `detail`.

**Novedad:** Nuevo

**Origen:** OPE-27

---

#### UIUX-206 — «Descargar PDF» (guía de despacho y acta de TI) muestra «Error 500» o «Failed to fetch» entre paréntesis

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Estados de UI» (error = causa + reintentar, en lenguaje de usuario); punto 8 del encargo (lenguaje claro)

**Rutas afectadas:** `/bodega/guias/[id]/print`, `/ti/actas/[assignmentId]/print`

**Archivo y líneas:**
`app/(print)/bodega/guias/[id]/print/print-trigger.tsx:33,50`; `app/(print)/ti/actas/[assignmentId]/print/print-trigger.tsx:41,56`

**Evidencia:** [sólo estático]
```
throw new Error(`Error ${response.status}`)  …  setError(cause instanceof Error ? cause.message : "No se pudo generar el PDF")
… No se pudo generar el PDF ({error}). Intenta nuevamente.
```
Sin red el `fetch` lanza `TypeError: Failed to fetch` y la barra dice «No se pudo generar el PDF (Failed to fetch)».

**Impacto concreto:** quien imprime el acta de entrega o la guía en faena ve un texto técnico en inglés y ningún botón de reintento (debe volver a pulsar «Descargar PDF», que sí sigue activo).

**Corrección:** mapear a «Sin conexión: no se pudo generar el PDF. Revisa la señal y vuelve a intentarlo» / «El servidor no pudo generar el PDF (código 500)» y dejar el botón con rótulo «Reintentar»; compartir el detector `isOfflineFailure` de `use-operation.ts`.

**Novedad:** Nuevo

**Origen:** OPE-28

---

#### UIUX-207 — Tablas y pastillas armadas a mano en lugar de `TableRoot`/`Badge`: hoja de vida EPP del trabajador, corridas de integraciones, «Más filtros» del kárdex

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Reuse Before Creating»; DESIGN.md «Table / DataTable» (`TableRoot` trae marco `rounded-2xl`); «Field» para rótulos de campo

**Rutas afectadas:** `/bodega/trazabilidad/trabajador/[workerId]`, `/ti/integraciones`, `/bodega?vista=kardex` (hoja «Más filtros»)

**Archivo y líneas:**
`app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:198` (`<div className="… rounded-lg border …"><Table>` en vez de `TableRoot`: marco de 8 px entre tarjetas de 20 px) y `:228-230,278-281` (`<span className="rounded-[var(--radius-full)] bg-[var(--color-surface-2)] px-2 py-0.5 text-2xs …">Anulada</span>` en vez de `Badge`/`MetaBadge`); `app/(app)/ti/integraciones/page.tsx:127-147` (`<table className="w-full text-sm">` con `<thead>/<tbody>` y clases propias, dentro de un `<details>`); `app/(app)/bodega/bodega-filters.tsx:127-139` (`<span className="text-xs font-medium …">Movimientos desde</span>` sobre un `DatePicker`, sin `Field`)

**Evidencia:** [estático] los tres sitios tienen el primitivo equivalente ya importado en archivos hermanos (`documents-table.tsx` usa `TableRoot framed={false}`; `MetaBadge` se usa 10 líneas más arriba en la misma página del trabajador).

**Impacto concreto:** radios, bordes y estados que no cambian cuando cambia el primitivo (el «Anulada» no usa el tono `neutral`/`danger` del resto de la plataforma); rótulo de fechas no asociado al control para lectores de pantalla.

**Corrección:** `TableRoot` (con `framed={false}` dentro de la `<details>`), `MetaBadge meta={{label:"Anulada", variant:"neutral"}}` y `Field label="Movimientos desde"` con el `DatePicker`.

**Novedad:** Nuevo

**Origen:** OPE-29

---

#### UIUX-208 — «Turnos y ralentí» en el teléfono: el selector de día se apila en tres filas porque el `DatePicker` ocupa todo el ancho

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2/5 (acciones de página compactas en `PageHeader.actions`); test de los 5 segundos en móvil

**Rutas afectadas:** `/flota/turnos` (vista Día)

**Archivo y líneas:**
`app/(app)/flota/turnos/day-control.tsx:33-40` (`<DatePicker … className="min-w-40" />` entre dos `Button size="icon"` de `h-11 w-11`); `components/ui/page-header.tsx:96-103` (`[&>div]:flex-wrap` en el contenedor móvil de `actions`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png`: «‹», «03-12-2026» (256 px) y «›» ocupan tres líneas (~140 px de alto) antes de las pestañas; en escritorio (`OPE-turnos-desktop.png`) van en una fila.

**Impacto concreto:** en el teléfono, antes de ver el primer equipo hay que pasar el título, la descripción y 140 px de selector de fecha; navegar día a día exige tres toques en tres filas distintas.

**Corrección:** `className="w-40 flex-none"` (o `w-auto`) en el `DatePicker` de `DayControl`, de modo que ‹ fecha › quepan en una fila bajo `[&>div]:flex-wrap`; o un `PeriodControl` en modo día.

**Novedad:** Nuevo

**Origen:** OPE-31

---

#### UIUX-209 — Resumen previo a importar tarjeta/planilla: 8 tiles (A1), `Stat` con una clase que no existe, período en ISO crudo y cifra final sin formato

**Severidad:** Low

**Regla incumplida:** A1 (máx. 4 tiles; secundarias en tira de texto), A6 (fechas con `formatDate`; cifras es-CL), DESIGN.md § Tipografía/Tokens («Nunca hardcodear», sólo tokens del tema), Exportar (`ExportButton`/`downloadBase64Xlsx`, «No se arman enlaces de descarga a mano»)

**Rutas afectadas:** `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`

**Archivo y líneas:**
`app/(app)/combustibles/importar/import-wizard.tsx:167-176` y `operations-import-wizard.tsx:151-160` (dos filas de 4 `Stat`); `lib/combustibles/wizard-helpers.tsx:44` (`text-muted-foreground`: no hay `--color-muted-foreground` en `app/globals.css`, la clase no genera nada y el rótulo hereda el color del cuerpo); `operations-import-wizard.tsx:154` (`` `${preview.totales.periodoDesde} a ${preview.totales.periodoHasta}` `` = `2026-10-01 a 2026-10-31`, texto `text-lg` dentro de una celda de 2 columnas); `import-wizard.tsx:143` y `operations-import-wizard.tsx:119` (`{result.imported}` sin `formatQty`: 2246 en vez de 2.246); `import-wizard-primitives.tsx:30` y `lib/combustibles/wizard-helpers.tsx:3-32` (la descarga de errores arma el `Blob` y el `<a>` a mano en vez de `downloadBase64Xlsx`)

**Evidencia:** [sólo estático] `grep -rn "muted-foreground"` en `app/`, `components/` y `lib/` devuelve sólo `wizard-helpers.tsx:44`; `periodoDesde` es `YYYY-MM-DD` (`lib/combustibles/operations-import-shared.ts:66-77`). El resumen que sí es correcto está en `control/importar/import-preview.tsx` (3 cifras, `formatDate`, qué pasará con cada fila).

**Impacto concreto:** la pantalla donde se decide importar un archivo con miles de filas muestra ocho cajas del mismo peso (cuatro secundarias), una fecha en formato técnico y rótulos sin el gris del sistema; la descarga de errores es la única exportación que no pasa por `ExportButton`.

**Corrección:** reducir a una tira de 4 cifras (válidas, rechazadas, litros, monto) con las demás en texto; `Stat` → `text-[var(--color-text-muted)]` o reemplazar por `SummaryBar`/`MetricBar`; `formatDate(periodoDesde)`; `formatQty(result.imported)`; que `ImportErrorList` use `downloadBase64Xlsx` (o `ExportButton` con una acción de servidor).

**Novedad:** Nuevo, salvo la descarga manual del Excel de errores: Ya reportado (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, `lib/combustibles/wizard-helpers.tsx`) — sigue vigente

**Origen:** CMB1-13

---

#### UIUX-210 — Integraciones: la tarjeta afirma «Se actualiza cada mañana» mientras su propio dato dice «Actualización diaria: Desactivada»

**Severidad:** Low

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (texto que no corresponde al estado); A4/terminología consistente

**Rutas afectadas:** `/combustibles/ajustes/integraciones`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/integraciones/page.tsx:87,98` (`summary` fijo), `:56` (`config.syncEnabled ? "Activada" : "Desactivada"`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__integraciones.jpg`: tarjeta VisionLink con «Se actualiza cada mañana hacia las 06:00 con la telemetría de los equipos…» y, tres líneas debajo, «Credenciales: Sin configurar · Actualización diaria: Desactivada»; la de Copec dice «Activada» con credenciales «Sin configurar» y la insignia «Sin corridas».

**Impacto concreto:** la jefatura lee que la telemetría llega sola cuando la integración está apagada o sin credenciales; es el mismo síntoma que hace buscar «¿por qué no hay datos de motor en vacío?».

**Corrección:** construir el `summary` desde el estado: activa y con credenciales → texto actual; sin credenciales → «Sin credenciales: no se actualiza»; desactivada → «Desactivada: cuando la actives se actualizará cada mañana hacia las 06:00».

**Novedad:** Nuevo

**Origen:** CMB1-18

---

#### UIUX-211 — Puntos de carga: sólo se pueden crear; no hay cómo renombrar ni desactivar uno, y «Nuevo punto de carga» deshabilitado se explica sólo con `title`

**Severidad:** Low

**Regla incumplida:** A3/A4 (acciones de la lista; CTA real); TB4 (editar/desactivar en el menú de la fila); WCAG 2.2 3.3.2 (el motivo de un botón deshabilitado debe estar a la vista, no en un tooltip)

**Rutas afectadas:** `/combustibles/ajustes/puntos-de-carga`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/puntos-de-carga/loading-points-panel.tsx:96-139` (columna «Acciones» sólo con «Generar QR»; `Badge` «Inactivo» en la línea 116 sin ninguna forma de llegar a ese estado), `ajustes/puntos-de-carga/new-loading-point-button.tsx:27` (`disabled={worksites.length === 0} title={…}`), `app/(app)/combustibles/tae/actions.ts` (sólo `createTaeLoadingPointAction`, `setTaeLoadingPointStorageAction`, `createTaePublicLinkAction`, `revokeTaePublicLinkAction`)

**Evidencia:** [sólo estático] la tabla pinta «Inactivo» pero ninguna acción cambia `isActive` ni el nombre; un punto creado con un error de tipeo queda para siempre (y «Generar QR» sólo se deshabilita en los inactivos).

**Impacto concreto:** la jefatura que crea «Surtidor principa» en vez de «principal» no puede corregirlo ni retirarlo del formulario de terreno; en móvil el `title` del botón deshabilitado no se ve.

**Corrección:** añadir «Renombrar» y «Desactivar» (con `ConfirmDialog`, revocando sus QR vigentes) en un `RowActions`, y dejar el motivo del botón deshabilitado como texto visible bajo el encabezado.

**Novedad:** Nuevo

**Origen:** CMB1-19

---

#### UIUX-212 — PWA de terreno: lenguaje y detalles de la interfaz que no están pensados para quien carga con guantes y poca alfabetización digital

**Severidad:** Low

**Regla incumplida:** Interfaces de terreno (lenguaje claro; blancos ≥ 44 px; `inputmode`/teclados correctos); DESIGN.md § Accesibilidad; app/AGENTS.md regla 8 (tokens, nada de `slate-*`)

**Rutas afectadas:** `/tae`, `/tae/resultado/[token]`, `/tae/acceso/[accessToken]`

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:196` («1 pendiente(s)», «1 rechazada(s)» con paréntesis para el plural; título «Carga TAE»), `components/combustibles/field-load/step-seals.tsx:32` (número de sello `BigInput` sin `inputMode` ni `enterKeyHint`, abre el teclado de letras), `components/combustibles/field-load/step-vehicle.tsx:59-61` (`role="listbox"`/`role="option"` con `aria-selected={false}` fijo sobre botones, sin navegación por flechas), `components/combustibles/field-load/step-header.tsx:26` (el `h2` «Equipo» repite lo que dice el `h3` de abajo «¿A qué equipo le cargaste?»), `app/(public)/tae/resultado/[token]/tae-result-actions.tsx:86,103,109,110` (botones `size="lg"` de 44 px y avisos clave —por qué «Finalizar» está bloqueado— en `text-xs`, mientras el formulario usa botones de 56 px y texto de 16–20 px), `app/(public)/tae/layout.tsx:18-20` (`border-slate-200 bg-white text-slate-950 text-slate-600`, colores literales)

**Evidencia:** [ejecución] captura `CMB1-tae-offline-encolada-t6-mobile.png` («Sin conexión · 1 pendiente(s)»); medición en 390 px: todos los controles del formulario miden 56 px de alto (`BigButton`, `BigInput`, opciones), sin blancos < 44 px en los pasos 1–2 (`CMB1-tae-paso1-mobile.png`, `CMB1-tae-paso2-mobile.png`); [sólo estático] el resto.

**Impacto concreto:** «TAE» y «pendiente(s)» se leen como jerga a quien no sabe qué es una carga TAE; el aviso que explica por qué no se puede finalizar es del tamaño más chico de la pantalla; un lector de pantalla anuncia «opción, no seleccionada» en todos los equipos y no hay flechas.

**Corrección:** «1 carga sin enviar» / «2 cargas sin enviar» con `countOf` (ya existe en `lib/utils`), «Carga de combustible» como título (TAE sólo en el detalle); `inputMode="numeric"`/`enterKeyHint="next"` en los sellos; quitar `role="listbox"/"option"` (son botones: `aria-pressed` o simplemente lista de botones); unificar `BigButton` y `text-base` en `TaeResultActions`; tokens (`--color-border`, `--color-surface`) en el `layout`.

**Novedad:** Nuevo

**Origen:** CMB1-20

---

#### UIUX-213 — Importador de histórico de sellos: cajas de resumen y zona de carga propias, selectores de 36 px en móvil y mensajes de error genéricos

**Severidad:** Low

**Regla incumplida:** AGENTS.md raíz («Reuse Before Creating»: `FileDropzone`, `KpiCard`/`SummaryBar`); interfaces de terreno/móvil (blancos ≥ 44 px, DESIGN.md `Button`/`Select` móvil `h-11`); A6 (cifras en es-CL con `formatQty`)

**Rutas afectadas:** `/combustibles/fuentes/agregar/sellos` (y su puente `/combustibles/tae/importar`)

**Archivo y líneas:**
`app/(app)/combustibles/fuentes/agregar/sellos/tae-import-report-form.tsx:109-124` (`<label>` + `<input className="sr-only">`, tercera copia local de zona de carga; ésta sí pinta el foco), `:124-127,132,185-186` (`PreviewMetric` local con `toLocaleString("es-CL")`), `:148` (`SelectTrigger className="h-9 min-w-64"` pisa el alto móvil `h-11`), `:65,89` (`catch { toast.error("No se pudo generar el reporte") }` / «No se pudo importar el histórico» sin distinguir red de rechazo)

**Evidencia:** [sólo estático] el `h-9` (36 px) se aplica también bajo `sm`; `PreviewMetric` repite el `Stat` de `lib/combustibles/wizard-helpers.tsx` con otra caja. Lo que sí está bien: exige decidir cada identidad dudosa y una casilla de confirmación antes del botón «Importar histórico definitivamente» y muestra después la comparación «previsto → importado».

**Impacto concreto:** en un teléfono, cada una de las identidades pendientes (puede ser decenas) se resuelve con un selector de 36 px; si cae la red al importar, el aviso no dice si el archivo llegó.

**Corrección:** `className="h-11 sm:h-9 min-w-64"` o la altura por defecto del `SelectTrigger`; `FileDropzone` compartido (CMB1-11); `formatQty` y el `Stat`/`SummaryBar` común; distinguir el fallo de red («Sin conexión: el archivo no se envió») como hace `useOperation`.

**Novedad:** Nuevo

**Origen:** CMB1-23

---

#### UIUX-214 — Pagos: botón «Ver» en cada fila y tarjetas móviles con 5–6 datos (TB4/TB6)

**Severidad:** Low

**Regla incumplida:** TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), TB6 (tarjeta = identidad + señal + a lo más dos datos)

**Rutas afectadas:** `/combustibles/pagos`, `/combustibles/pagos/estados`, `/combustibles/cargas` (móvil)

**Archivo y líneas:**
`app/(app)/combustibles/pagos/invoices-table.tsx:70-87` (6 campos + botón primario «Ver factura» por tarjeta), `:142-148` (botón «Ver» por fila); `app/(app)/combustibles/pagos/estados/statements-table.tsx:168-173` (botón «Ver»), `:196-205` (5 datos en la tarjeta); `app/(app)/combustibles/cargas/bitacora-table.tsx:294-297` (4 campos + «Abrir»)

**Evidencia:** [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-pagos-estados-mobile.png`: cada estado de cuenta es una tarjeta con 5 datos (Litros, Total, Pagado, Por pagar, Vence) y un botón primario «Ver estado de cuenta» ancho; en Facturas (`CMB2-pagos-mobile.png`) son 6 datos. La identidad de la factura (`VehicleIdentity`) no lleva `href` y el número de factura tampoco es enlace: la única entrada al detalle es el botón. En móvil cada tarjeta de Facturas es un botón primario ancho «Ver factura N°…» repetido 25 veces en la página.

**Impacto concreto:** en una lista de 25-50 filas el botón «Ver» (ghost) repetido compite con la señal real (estado, anulada); en el teléfono la tarjeta pasa de una pantalla.

**Corrección:** pasar `href` a `VehicleIdentity` / hacer el N.º de factura el enlace y quitar los «Ver»; en `renderMobileCard` dejar identidad, estado y Total + N.º de factura; el desglose Neto/IEC/IVA/litros queda en el detalle.

**Novedad:** Nuevo

**Origen:** CMB2-06

---

#### UIUX-215 — Cargas: la columna «Pendiente» dice el estado, no la acción, y la lista no ofrece «Requiere tu atención (N)» (TB3/TB5)

**Severidad:** Low

**Regla incumplida:** TB3 (verbo en infinitivo), TB5 (`SegmentedControl` `Todos · Requiere tu atención (N)` como primer filtro)

**Rutas afectadas:** `/combustibles/cargas`

**Archivo y líneas:**
`lib/combustibles/fuel-log-shared.ts:122-127` («Por decidir», «Con observación», «Revisión pedida», «Caso abierto»); `app/(app)/combustibles/cargas/bitacora-table.tsx:61-72`, `:127`; `app/(app)/combustibles/cargas/cargas-filters.tsx:36-40`, `:308-318` (el filtro vive como opción del `Select` de estado)

**Evidencia:** [sólo estático] las insignias de «Pendiente» son estados (`MetaBadge … variant: "signal"`) con motivos cortos («Lectura menor», «Valor de relleno»); el atajo «con algo pendiente» es una opción dentro del `Select` «Cualquier estado» y su cifra (`pendingTotal`) sólo aparece en la línea «Nada por validar… ; N cargas con algo pendiente» cuando las cuatro señales están en cero (`attention-strip.tsx:15-20`).

**Impacto concreto:** quien revisa no ve «qué hacer» (Decidir / Corregir / Revisar) sino un estado; no hay un conmutador visible con el contador de lo que le toca.

**Corrección:** la insignia de acción lleva el verbo («Decidir», «Corregir», «Revisar el caso») y el motivo va en `title`; agregar el `SegmentedControl` `Todos · Requiere tu atención (N)` calculado en servidor con la misma condición que dispara la acción.

**Novedad:** Nuevo

**Origen:** CMB2-07

---

#### UIUX-216 — `ExportButton`: el nombre accesible no contiene el rótulo visible «Exportar Excel» (WCAG 2.5.3)

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.5.3 Label in Name; contrato del propio primitivo (`components/ui/export-button.tsx`: «debe contener el rótulo»)

**Rutas afectadas:** `/combustibles/pagos`, `/combustibles/consumo/litros` (2 botones), `/combustibles/consumo/rendimiento/[familia]`, `/combustibles/consumo/motor-en-vacio`

**Archivo y líneas:**
`app/(app)/combustibles/pagos/page.tsx:84`; `app/(app)/combustibles/consumo/litros/page.tsx:192`; `app/(app)/combustibles/consumo/litros/worksite-medium.tsx:43`; `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117`; `app/(app)/combustibles/consumo/motor-en-vacio/idle-export-button.tsx:7`

**Evidencia:** `label="Exportar Excel" ariaLabel="Exportar a Excel los litros del período y la serie mensual"` (litros/page.tsx:192) y `ariaLabel="Exportar las facturas con montos a Excel"` (pagos/page.tsx:84): «Exportar Excel» no es subcadena de ninguno de los dos. En cambio Cargas (`"Exportar (N seleccionadas) a Excel"`), el tablero (`"Exportar Excel: …"`) y Tarjeta y terreno sí lo contienen.

**Impacto concreto:** quien usa control por voz dice «clic Exportar Excel» y no encuentra el botón; los lectores de pantalla anuncian otro nombre que el visible.

**Corrección:** prefijar «Exportar Excel» (p. ej. «Exportar Excel: litros del período y serie mensual») en los 5 usos y, en el primitivo, avisar en desarrollo si `ariaLabel` no incluye `label`.

**Novedad:** Nuevo

**Origen:** CMB2-08

---

#### UIUX-217 — Ficha de factura registrada: los mismos datos dos veces y un formulario entero deshabilitado como si fuera lectura

**Severidad:** Low

**Regla incumplida:** A5 (una cifra no se repite en dos controles) y A3 (la ficha no es un formulario permanente)

**Rutas afectadas:** `/combustibles/cargas/factura/[id]` (las 210 facturas del entorno están `registered`)

**Archivo y líneas:**
`components/combustibles/load-detail/factura-load-detail.tsx:61-63`, `:74-76`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:100`, `:203-336` (`disabled={!isEditable}` en cada control)

**Evidencia:** [ejecución parcial] la ficha abre con «Datos de la carga» (equipo, faena, fecha, litros, lectura, cómo llegó, estado, proveedor, N.º boleta) y debajo la sección «Factura» repite fecha, tipo de tarjeta, equipo, proveedor, faena, producto, boleta, kilómetro, horómetro, litros y montos en ≈ 15 controles `disabled` (3 tarjetas), más una insignia de estado (edit-fuel-load-form.tsx:129). `isEditable` exige `status==="draft"` y todas las del entorno están `registered` (consulta a `fuel_loads`), así que ese bloque es siempre de sólo lectura.
Captura `qa/reports/uiux-2026-12-03/CMB2-factura-desktop.png` (factura DEV-00019): bajo «Datos de la carga» (Estado «Registrada») viene la sección «Factura» con la insignia «Registrado» (otro género para el mismo estado; la lista de Facturas también dice «Registrado»), y su descripción sigue diciendo «Registrarla la cierra para edición» aunque ya está registrada; antes del formulario principal se abre «Corregir lectura del medidor» (Kilometraje vacío, Horómetro 12044) como formulario siempre abierto, y luego «Editar la carga» con la fecha, el servicio y el vehículo en gris.

**Impacto concreto:** quien sólo quiere ver el neto/IEC/IVA recorre dos pantallas de datos duplicados; los controles deshabilitados tienen contraste reducido (opacidad) y no se pueden seleccionar para copiar un monto.

**Corrección:** en estado no editable mostrar «Montos» como lista de hechos (`LoadFacts`: Neto, IEC fijo/variable, IVA, Total) y sólo montar el formulario cuando `isEditable`; unificar la insignia de estado con la de «Datos de la carga».

**Novedad:** Nuevo

**Origen:** CMB2-12

---

#### UIUX-218 — Registrar movimiento de estanque: error sin `role="alert"`, hora por defecto del navegador y ornamento sobre el título

**Severidad:** Low

**Regla incumplida:** Checklist «mutation success/error feedback», AGENTS.md «Date Formatting» (hora de Chile), DESIGN.md (sin rótulos decorativos)

**Rutas afectadas:** `/combustibles/cuadratura/estanques`

**Archivo y líneas:**
`app/(app)/combustibles/cuadratura/estanques/cycle-workbench.tsx:60`, `:75`, `:54`

**Evidencia:** `{state.message && !state.ok && <p className="flex gap-2 text-sm text-[var(--color-danger)]"><WarningCircle size={18} />{state.message}</p>}` (sin `role="alert"`, ícono sin `aria-hidden`; los demás diálogos del módulo usan `role="alert"`). `defaultValue={toLocalInputValue(new Date())}` formatea con la zona del navegador (`lib/utils.ts:724-727`) y la acción interpreta ese texto como hora de Chile (`cuadratura/estanques/actions.ts:23-26`). `<p className="text-eyebrow">Estanques</p>` sobre el título del diálogo.

**Impacto concreto:** quien usa lector de pantalla no oye el rechazo («Selecciona un estanque…»); una persona con el equipo en otra zona horaria registra el movimiento con la hora corrida; el rótulo repite el contexto.

**Corrección:** `role="alert"` (o `Callout tone="danger"`) con ícono decorativo; la hora actual de Chile desde un helper de `lib/utils` (hay `todayInChile`) en vez de `new Date()` local; quitar el eyebrow.

**Novedad:** Nuevo

**Origen:** CMB2-14

---

#### UIUX-219 — Vocabulario inconsistente en «Por revisar»: «Pedidas por una persona», «anomalías/severidad» frente a «casos/gravedad»

**Severidad:** Low

**Regla incumplida:** A6 (consistencia de vocabulario); Checklist «terminology consistency»

**Rutas afectadas:** `/combustibles/revisar`

**Archivo y líneas:**
`lib/combustibles/inbox/types.ts:45` (`pedido: "Pedidas por una persona"`); `app/(app)/combustibles/anomalias/anomaly-empty-state.tsx:20`, `:28` («estado o severidad», «Aún no hay anomalías de combustible»); `components/combustibles/inbox/inbox-empty-state.tsx:21` («No hay pedidos de revisión»); `components/combustibles/inbox/inbox-filter-bar.tsx:81` («Filtrar por gravedad»)

**Evidencia:** [ejecución] `CMB2-revisar-desktop.png`: el segmentado dice «Cargas por decidir · 123 / Patentes sin vincular · 0 / Pedidas por una persona · 0» (femenino plural sin sustantivo: ¿pedidas qué?) y, vacío, «No hay pedidos de revisión». La pestaña dice «En seguimiento» y los casos «casos», pero el vacío sin filtros dice «anomalías» y el filtrado «severidad», mientras la barra dice «gravedad».

**Impacto concreto:** la misma cosa tiene tres nombres en una pantalla; «Pedidas por una persona» es ininteligible para quien no conoce el modelo.

**Corrección:** `pedido: "Pedidos de revisión"`; unificar «caso» y «gravedad» (y cambiar «anomalías» por «casos» en `AnomalyEmptyState`).

**Novedad:** Nuevo

**Origen:** CMB2-17

---

#### UIUX-220 — Decidir cargas en lote no dice qué significa «Cuentan / No cuentan»

**Severidad:** Low

**Regla incumplida:** Checklist (acción con consecuencia dicha en palabras); coherencia con la decisión individual

**Rutas afectadas:** `/combustibles/revisar` (Por decidir con cargas seleccionadas)

**Archivo y líneas:**
`components/combustibles/inbox/bulk-decide-bar.tsx:53-57`; comparar con `components/combustibles/inbox/decide-load-buttons.tsx:74-75` (cada opción trae `copy.yesEffect`/`copy.noEffect`) y `inbox-detail-sheet.tsx:28-30` (`EFFECT`: «Mientras nadie decide, sus litros cuentan, pero no entra a los promedios del equipo»)

**Evidencia:** [sólo estático] la barra ofrece «Cuentan» / «No cuentan» y una nota única; sólo el pie aclara el caso «duplicada». La hoja individual sí explica el efecto de cada botón y la consecuencia de no decidir. No se pide confirmación a propósito (decisión de producto: decidir es rutina y se deshace desde «Decididas»).

**Impacto concreto:** quien decide 20 cargas de una vez con una sola nota no ve que «No cuentan» las saca de los promedios de rendimiento de sus equipos.

**Corrección:** una línea fija bajo los botones con el efecto («Cuentan: entran a los promedios del equipo · No cuentan: quedan fuera. Se puede deshacer en Decididas»), reutilizando `decisionCopyFor`. Sin diálogo adicional.

**Novedad:** Nuevo

**Origen:** CMB2-18

---

#### UIUX-221 — Panel: «Sin datos del proveedor» se dice en la tira de cifras y en el aviso de cobertura a la vez (CoverageNotice debe ser la única representación)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Aviso de cobertura de datos («es el único lugar de una pantalla que dice “sin datos del proveedor”: no se repite… en el detalle de un tile ni en una nota al pie»), A5

**Rutas afectadas:** `/combustibles` (sección «Consumo»)

**Archivo y líneas:**
`app/(app)/combustibles/_indicadores/consumo-section.tsx:199-201` (celda «Costo del libro de Copec» con `value: "Sin datos del proveedor en este período"`) y `:236` (`<CoverageNotice …/>` de la misma sección); `app/(app)/combustibles/_indicadores/indicators-charts.tsx:92`, `:123` (titular y pie del tooltip repiten «sin datos del proveedor»)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png`: la tira dice «Costo del libro de Copec · Sin datos del proveedor en este período» y la línea inmediata inferior del aviso de cobertura dice «Sin datos del proveedor en dic-2026: los litros y el costo del libro de Copec no incluyen ese mes. Ver cobertura de las fuentes». El gráfico de costo marca además el mes vacío en su titular al apuntarlo.

**Impacto concreto:** la misma salvedad tres veces en 60 px de alto; el aviso pierde su función de «una sola frase, una sola redacción» y la tira queda ocupada por un mensaje en vez de una cifra.

**Corrección:** cuando `cost.amount === null` por hueco de proveedor, omitir la celda de costo de la tira (el aviso ya lo nombra) y dejar el texto del titular/tooltip como marca del hueco («—»), como indica DESIGN.md («el gráfico marca el hueco; el aviso lo nombra»).

**Novedad:** Nuevo

**Origen:** CMB2-19

---

#### UIUX-222 — «Exportar Excel» queda activo con la lista vacía en Cargas, Facturas y Tarjeta y terreno, pero Litros y Rendimiento lo condicionan a tener datos

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Exportar / consistencia de `ExportButton` (mismo criterio en todo el módulo)

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/pagos`, `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/sellos` (ver CMB2-16)

**Archivo y líneas:**
`app/(app)/combustibles/cargas/export-button.tsx:32`; `app/(app)/combustibles/pagos/page.tsx:83-85`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/page.tsx:76`; contraste: `app/(app)/combustibles/consumo/litros/page.tsx:192` (`loads.loadCount > 0`) y `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117` (`anyLoads.data !== false`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png` (diciembre sin cargas): «Exportar Excel» habilitado junto a «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: ídem con «No hay facturas diciembre». El tablero (`BoardExportButton`) en cambio se deshabilita con `title="Ningún gráfico de la pantalla tiene datos que exportar"`.

**Impacto concreto:** el primer día de cada mes se puede bajar un libro vacío; el comportamiento cambia de una pantalla a otra del mismo módulo.

**Corrección:** un criterio único en el primitivo (`ExportButton disabled` + `title` cuando `rows === 0`), igual que `BoardExportButton`.

**Novedad:** Nuevo

**Origen:** CMB2-22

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

---

#### UIUX-224 — Panel: la nota de la cifra del paso 3 («mandantes fuera de tolerancia») se parte en dos líneas y desalinea la tira de cinco pasos

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Reglas de tablero (la tira es una sola fila legible); test de los 5 segundos. La excepción de los 5 pasos NO se discute: aquí se mide la alineación dentro de ella.

**Rutas afectadas:** `/combustibles?periodo=2026-10` (jefatura, 1440 px)

**Archivo y líneas:**
`components/combustibles/panel/panel-steps.tsx:76-94` (`StepFigure`: la nota va en un `<span>` dentro del `<p>` de la cifra, sin `whitespace-nowrap` ni tope); `lib/combustibles/panel/steps.ts:292` (`figureNote: "mandantes fuera de tolerancia"`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-oct-desktop.png`: el paso 3 dice «3 mandantes fuera de» y baja «tolerancia» a una segunda línea; su encabezado «¿Cuadra lo entregado?» queda a ~34 px más abajo que los de los pasos 1, 2, 4 y 5 (que están en la misma línea), y sus cuatro celdas vecinas mantienen la cifra a una línea. Además el paso 1 dice «Copec: El mes de octubre no está completo en Copec.» (el sujeto «Copec» dos veces).

**Impacto concreto:** la tira que debe leerse como secuencia de cinco pasos iguales pierde el ritmo justo en el paso rojo («No cuadra»); la nota larga compite con la cifra.

**Corrección:** nota corta al lado de la cifra («3 fuera de tolerancia» → `figureNote: "fuera"` con el nombre completo en `title`/`sr-only`), o dejar la nota en una línea propia en todas las celdas (alto fijo), y quitar el prefijo repetido de la frase de la fuente.

**Novedad:** Nuevo

**Origen:** CMB2-24

---

#### UIUX-225 — En la app del mecánico, un aviso de seguridad de la pauta y el rótulo de producto van a 12 y 11 px, por debajo del piso de 14 px que la propia PWA declara

**Severidad:** Low

**Regla incumplida:** DESIGN.md § «Tipografía de la PWA del mecánico (UI-TRV-12)» («Piso de 14 px en `.dtag`, `.pill` y `.cap`»); WCAG 2.2 1.4.4/1.4.12 (lectura a pleno sol)

**Rutas afectadas:** `/m/mantencion` (inicio, pantalla de arranque, paso «Pauta» de la preventiva)

**Archivo y líneas:**
`app/(mecanico)/mant-app.css:158`; `components/mantencion/app/step-pauta.tsx:89`; `components/mantencion/app/home-screen.tsx:149`; `components/mantencion/app/boot-screens.tsx:9`

**Evidencia:** [ejecución parcial] `/m/mantencion` (mecánico, 390 px): `metrics.tiny` devuelve `11px Mantención` en el inicio (captura `qa/reports/uiux-2026-12-03/MAN-pwa-inicio-mobile.png`) y en la pantalla de arranque (`MAN-pwa-necesita-senal-mobile.png`); `.warn` (12 px) sólo por código: la cuenta de prueba no tiene una preventiva con `manufacturerWarning`.
```
.warn { ... font-size: 12px; font-weight: 600; ... }                                   // mant-app.css:158
<span className="warn">Confirmar con pauta del fabricante</span>                         // step-pauta.tsx:89
<span className="cap" style={{ fontSize: 11 }}>Mantención</span>                         // home-screen.tsx:149, boot-screens.tsx:9
```
La guarda `components/__tests__/design-tokens-contrast.test.ts` sólo mide `.dtag`, `.pill` y `.cap` en la hoja de estilos, no `.warn` ni el `style` en línea que baja `.cap` a 11 px.

**Impacto concreto:** «Confirmar con pauta del fabricante» es la única señal de que un punto de la pauta no está validado por Chome; el mecánico la lee a 12 px, en una etiqueta ámbar pegada al nombre del punto, justo en el texto que el resto de la PWA lleva a 14–17 px. El rótulo «Mantención» (qué app es) queda a 11 px.

**Corrección:** `.warn` a `font-size: 14px` y en su propia línea bajo el nombre del punto (`display:block; margin:4px 0 0; margin-left:0`); quitar el `style={{ fontSize: 11 }}` y dejar el `.cap` de 15 px (o una clase `.brand .cap` en el CSS, cubierta por la guarda).

**Novedad:** Nuevo

**Origen:** MAN-04

---

#### UIUX-226 — Tras exigir una OT para toda nota de pedido, la bandeja y el formulario siguen ofreciendo pedir repuestos «para la faena»

**Severidad:** Low

**Regla incumplida:** punto 10 del encargo («textos que no corresponden a la acción») · A4 (vacíos en lenguaje de usuario que dicen qué hacer)

**Rutas afectadas:** `/mantencion/notas-pedido` (cabecera y estado vacío de «Pendientes»), `/mantencion/notas-pedido/nueva`

**Archivo y líneas:**
`app/(app)/mantencion/notas-pedido/page.tsx:39,125`; `app/(app)/mantencion/notas-pedido/nueva/page.tsx:46`; contraste con `components/mantencion/jefatura/notas-pedido/new-note-form.tsx:37,202`

**Evidencia:** [sólo estático] (la base mock no tiene notas; el vacío «No hay notas pendientes» es el estado real de la pantalla)
```
description="Repuestos que se piden para las órdenes de trabajo y para las faenas."                                   // page.tsx:125
description="Pide repuestos para una orden de trabajo o para la faena. Quien resuelve las notas decide ..."          // nueva/page.tsx:46
helper="... : "Una nota de pedido nace de la OT del equipo que la necesita."                                          // new-note-form.tsx:202
```
Desde `776c8df80` (2026-12-02, «toda nota nace de una OT», `CHECK mant_parts_notes_work_order_required`) una nota sin OT sólo existe como legado.

**Impacto concreto:** quien entra a «Nueva nota» por la descripción («o para la faena») ve en el mismo formulario que la OT es obligatoria y, si la faena no tiene OT abiertas, un callejón («abre una OT para pedir repuestos»). El estado vacío de la bandeja repite la promesa vieja.

**Corrección:** reescribir las tres descripciones («Repuestos que se piden para una orden de trabajo» / «Pide repuestos para una orden de trabajo abierta…») y, cuando la faena no tenga OT abiertas, que el `helper` del campo lleve un enlace a «Nueva orden» (el formulario ya conoce `orderOptions.length === 0`).

**Novedad:** Nuevo

**Origen:** MAN-05

---

#### UIUX-227 — «¿Olvidaste tu contraseña?» de la app del mecánico lleva a la pantalla de escritorio de la plataforma, fuera del alcance de la PWA, y termina en el login de escritorio

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (interfaces de faena: pocos pasos) · coherencia con `app-login.tsx` («la app instalada nunca salta al login de escritorio») y con el `scope` de `public/mant-manifest.json:7`

**Rutas afectadas:** `/m/mantencion/entrar` → `/recuperar` → `/login`

**Archivo y líneas:**
`components/mantencion/app/app-login.tsx:77`; `app/(auth)/recuperar/forgot-form.tsx:24`; `public/mant-manifest.json:6-7`; `proxy.ts:74-75`

**Evidencia:** [sólo estático]
```
<Link href="/recuperar" className="lnk" ...>¿Olvidaste tu contraseña?</Link>      // app-login.tsx:77
"start_url": "/m/mantencion", "scope": "/m/mantencion"                              // mant-manifest.json
<Link href="/login" ...>Volver al inicio de sesión</Link>                           // recuperar/forgot-form.tsx:24
```

**Impacto concreto:** un mecánico que olvidó su clave en la PWA instalada sale del alcance declarado en el manifiesto (la página se abre fuera de la ventana de la app, en el navegador del sistema según la plataforma), ve el layout de escritorio de `(auth)` y, al terminar, el único camino de vuelta es «Volver al inicio de sesión» → `/login` (login de escritorio, que sin `callbackUrl` lleva a `/dashboard` y no a la app): debe volver a abrir la app a mano. Es justo el salto que `proxy.ts:74` evita para la sesión vencida.

**Corrección:** dar a la PWA su propia ruta de recuperación bajo `/m/mantencion/` (o llevar `callbackUrl=/m/mantencion/entrar` a `/recuperar` y que `Volver al inicio de sesión` lo respete cuando venga de la app). Mientras no exista, el enlace debe decir que se abre fuera de la app («Recuperarla en el navegador»).

**Novedad:** Nuevo

**Origen:** MAN-08

---

#### UIUX-228 — Los contadores de las pestañas por etapa se escriben sin separador de miles (`2356`, no `2.356`)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Tipografía («Una cifra se pasa como número… en es-CL (`2.246`, nunca `2246`)»)

**Rutas afectadas:** `/mantencion/registros` (pestañas «Por revisar», «Observados», «Revisados»), `/mantencion/ot`, `/mantencion/notas-pedido`, `/mantencion/repuestos`, `/mantencion/catalogos` (todas usan `StageTabs`); además Solicitudes, Compras, Recepción y Prevención (capa, incidentes, capacitación)

**Archivo y líneas:**
`components/ui/stage-tabs.tsx:96-105`

**Evidencia:** [sólo estático]
```
{tab.count !== undefined && (<span ...>{" "}{tab.count}</span>)}      // stage-tabs.tsx:96-105: número crudo, sin `formatNumber`
```
Datos: `mant_records` = 843 en la base de auditoría (100 por revisar); producción tiene más. En Registros la pestaña «Revisados» (`buildReviewTabs`, `registros/page.tsx:66-72`; «Todos» no lleva contador) es la que primero cruza los mil.

**Impacto concreto:** al pasar de 999 registros revisados la pestaña dirá «Revisados 1234» mientras el resto de la plataforma escribe `1.234`; dos formatos de cifra en la misma pantalla (hoy no se ve con la base mock: ninguna pestaña llega a 1.000).

**Corrección:** `StageTabs` formatea con `formatNumber` (es-CL) en el contador y deja el número crudo sólo en el nombre accesible si hace falta. Un solo cambio en el primitivo cubre todas las pantallas que lo usan (13 archivos).

**Novedad:** Nuevo

**Origen:** MAN-09

---

#### UIUX-229 — Equipos tiene acciones por fila («Crear OT», «Ver OT-…») pero ningún filtro «Requiere tu atención (N)»

**Severidad:** Low

**Regla incumplida:** TB5 · A2 (4–6 filtros primarios: el filtro estructurado debe ser el primero)

**Rutas afectadas:** `/mantencion/equipos`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-filters.tsx:78-138`; `app/(app)/mantencion/equipos/page.tsx:84-140`; `components/mantencion/jefatura/equipos/equipment-table.tsx:95-116`

**Evidencia:** [sólo estático] `grep -rn "Requiere tu atención" components app lib` no devuelve ningún archivo del repositorio; la barra de Equipos ofrece búsqueda, faena, tipo, pauta y «Estado de mantención» (un `Select` con 7 estados: Vencida, Próxima, Sin información de preventiva, Al día, Sin lecturas, Sin pauta, Dado de baja) y deja «vencida/próxima» como un valor más de la lista.

**Impacto concreto:** quien entra a Equipos para saber qué atender hoy debe abrir el desplegable y elegir «Vencida», luego «Próxima» por separado; la cifra de «Falta completar» arriba cuenta otras cosas (sin pauta, sin lecturas, sin incorporar). El contador de la acción visible («Crear OT») no existe como filtro, así que lo accionable y lo filtrable no cuadran (TB5).

**Corrección:** `SegmentedControl` `Todos · Requiere tu atención (N)` como primer control de `EquipmentFilters`, con la misma condición que `offersWorkOrderAction` (vencida o próxima y activo), calculada en la página con el alcance de quien mira (como `dueVehicleIds`). El resto de las listas de Mantención cumplen la intención de TB5 con sus pestañas por etapa (A5).

**Novedad:** Nuevo

**Origen:** MAN-10

---

#### UIUX-230 — La tarjeta «Telemetría Cat» muestra las descripciones de falla en inglés en una plataforma en español

**Severidad:** Low

**Regla incumplida:** puntos 8 y 10 del encargo (lenguaje claro para quien lee) · app/AGENTS.md (terminología consistente)

**Rutas afectadas:** `/flota/[id]/mantencion` (hoja de vida del equipo; el componente vive en `components/mantencion/jefatura/equipos/`; fuera de la lista MAN pero verificado aquí por ser de Mantención); celda «Equipos Cat» del Panel → `/mantencion/equipos?telemetria=alerta`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-telematics-card.tsx:34`

**Evidencia:** [sólo estático] + datos: `select description,count(*) from visionlink_faults group by 1` → «Low Intake Manifold Pressure» (1251), «Injector Actuation Pressure: Other Failure Mode» (263), «Water In Fuel System Switch: Voltage Above Normal» (236), «Warning Lamp short to ground» (133)…
```
<span className="min-w-0 text-sm font-medium ...">{group.description || group.code}</span>      // :34 (el comentario de :33 lo reconoce: «Cat describe en inglés»)
```

**Impacto concreto:** la gravedad y el tipo ya salen en español (`severityLabel`, `faultTypeLabel`), pero lo que dice QUÉ falla va en inglés técnico; jefatura y supervisión de faena no pueden leer «Water In Fuel System Switch: Voltage Above Normal» sin traducirlo, y la tarjeta es justo la que debería decidir si abrir una OT.

**Corrección:** un diccionario `visionlink_fault_labels` (código → texto en español) mantenido en `lib/services/mantencion/equipment-telematics.ts`, con el texto de Cat como respaldo entre paréntesis o en `title`; los 12–20 códigos con más registros cubren la mayor parte.

**Novedad:** Nuevo

**Origen:** MAN-12

---

#### UIUX-231 — Las alertas de la lista de Registros y del Historial dicen el estado («Salto de lectura», «Equipo sin identificar»), no la acción que las resuelve

**Severidad:** Low

**Regla incumplida:** TB3 («una alerta dice qué hacer, no sólo qué pasa»; el estado queda en el `title`/`aria-label`)

**Rutas afectadas:** `/mantencion/registros` (columna «Alerta» y tarjeta móvil), `/mantencion/registros/historicos`

**Archivo y líneas:**
`lib/services/mantencion/records-filters.ts:26-33`; `components/mantencion/jefatura/registros/records-table.tsx:46-57`; `components/mantencion/historial/history-table.tsx:25-34`

**Evidencia:** [sólo estático]
```
salto: "Salto de lectura", fuera: "Fuera de faena", hito: "Hito por confirmar", duplicado: "Preventiva duplicada", sin_ot: "Registro sin OT"   // records-filters.ts:26-33
{labels.map((label) => <span key={label}>{label}</span>)}                                                                                    // records-table.tsx:53
<span ...>Equipo sin identificar</span> / <span ...>Faena sin identificar</span>                                                              // history-table.tsx:28-29
```
Cada alerta de registro ya tiene su acción en el detalle (`recordAlertTags` trae `action`: «Compárala con el uso real…; pide una corrección con “Observar”», «Confirma que el equipo trabajó ahí…», el botón «Confirmar hito»; `record-alerts.ts:69-206`) y el detalle del Historial tiene el formulario «Identificar» (`historical-link-form.tsx:50`), pero la fila de la lista sólo muestra el sustantivo.

**Impacto concreto:** quien revisa 25 filas por página lee 25 estados y debe abrir cada registro para saber qué hacer; con el verbo en la fila («Confirmar hito», «Identificar equipo», «Revisar lectura») la cola se puede ordenar mentalmente por tarea.

**Corrección:** añadir `actionLabel` al mapa único (`RECORD_ALERT_LABEL` → `{ state, action }`), mostrar la acción en `RecordAlertCell` y dejar el estado en `title`/`aria-label`; en Historial, «Identificar equipo» / «Identificar faena» enlazando al detalle donde está el formulario. La acción de servidor ya valida alcance y permiso: sólo se mostraría a quien puede (TB3).

**Novedad:** Nuevo

**Origen:** MAN-16

---

#### UIUX-232 — «Le toca mantención»: cada fila es un botón con flecha que, sin OT asignada, sólo responde con un aviso

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (interfaces de faena: pocos pasos, sin callejones) · A4 (qué hacer para dejar el estado) · TB3 (la señal de una fila es la acción que la resuelve)

**Rutas afectadas:** `/m/mantencion` (inicio)

**Archivo y líneas:**
`components/mantencion/app/home-screen.tsx:130-134`; `components/mantencion/app/home-lists.tsx:13-31`

**Evidencia:** [ejecución] mecánico sin OT asignada (el caso de la cuenta de prueba): 5 filas «Vencida» con ícono de flecha; al tocar la primera aparece el aviso «Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.» y no se abre nada (captura `qa/reports/uiux-2026-12-03/MAN-pwa-vencida-toque-mobile.png`). Esa misma frase ya está arriba, bajo «Nuevo registro».
```
const pickDue = (row) => { const view = otViews.mine.find(...); if (view) setOpenOt(view.ot.id); else toast(MANT_SIN_OT_MESSAGE) }   // home-screen.tsx:130-134
<button key={row.eq.id} type="button" className="duerow" onClick={() => onPick(row)}> ... <IconChevronRight /></button>        // home-lists.tsx:19
```

**Impacto concreto:** la lista pide tocar cinco veces para descubrir lo que la pantalla ya dijo; la flecha promete un destino. Al mecánico que sí tiene OT para ese equipo la fila lo lleva a la OT (bien); al que no, le da un toast de 7 s y ningún siguiente paso («Pídela a tu jefatura» no ofrece cómo).

**Corrección:** cuando el equipo no tiene OT del mecánico, la fila no es botón ni lleva flecha (es información: «Vencida · sin OT asignada»); cuando sí la tiene, el texto de la fila dice la acción («Abrir la OT-0003»). El aviso sale de `pickDue`.

**Novedad:** Nuevo

**Origen:** MAN-20

---

#### UIUX-233 — La franja «Hoy» del Panel pasa de 4 a 5 cifras cuando hay alerta Cat, una excepción a A1 que no está declarada

**Severidad:** Low

**Regla incumplida:** A1 (máximo 4 tiles; `SummaryBar board` máximo 4 por sección, cada una accionable) · «Excepciones declaradas»: sólo tableros y el Panel de combustible con 5 pasos; «Equipos Cat» no figura

**Rutas afectadas:** `/mantencion/panel` (pestaña «Hoy»)

**Archivo y líneas:**
`components/mantencion/jefatura/panel/panel-today.tsx:185-198,210,283-284` (el comentario de :210 dice «Cuatro cifras (regla A1), más “Equipos Cat”»)

**Evidencia:** [ejecución] admin, 1440: la franja muestra cinco celdas: «Órdenes por asignar 4», «Equipos en taller 6», «Registros por revisar Ninguno», «Mantenciones vencidas 14», «Equipos Cat 1 con fallas». Captura: `qa/reports/uiux-2026-12-03/MAN-panel-desktop.png`.
```
const cat = catAlertsStat(catAlerts, worksiteId)
if (cat) stats.push(cat)                                  // panel-today.tsx:283-284 (quinta celda)
```

**Impacto concreto:** A1 existe para que lo accionable entre en una mirada; el quinto elemento es un aviso que aparece y desaparece, de modo que la franja cambia de ancho de celda según el día. La propia regla A5 pide «una cifra = una representación» y las fallas Cat ya tienen su tarjeta en la hoja de vida y en Equipos (`?telemetria=alerta`).

**Corrección:** declarar la excepción en `app/(app)/AGENTS.md` (A1, tableros) con su motivo, o llevar «Equipos Cat» como `Callout`/línea de aviso bajo la franja («1 equipo Cat con fallas · Ver»), que ya es el patrón de los avisos del Panel (`DegradedDataBanner`). Con celda propia, mantener el tope en 4 cifras fijas.

**Novedad:** Nuevo (introducido por `669e1af0e`/`840fe51d2`, 2026-12-03)

**Origen:** MAN-21

---

#### UIUX-234 — Para el rol mecánico, «Órdenes de trabajo» y «Registros firmados» hablan a la jefatura: filtro «Todos los mecánicos», vacíos y descripciones que no le corresponden

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (lenguaje claro para quien usa la pantalla) · A4 (vacíos en lenguaje de usuario: qué significa y qué hacer) · A5/A2 (un filtro que no puede filtrar nada no se ofrece)

**Rutas afectadas:** `/mantencion/ot`, `/mantencion/registros` (rol `mecanico`, escritorio; entra por «Control operacional › Mantención»)

**Archivo y líneas:**
`app/(app)/mantencion/ot/page.tsx:47-64,84-86`; `components/mantencion/jefatura/ot/ot-list-filters.tsx:111`; `app/(app)/mantencion/registros/page.tsx:188`

**Evidencia:** [ejecución] sesión `mecanico` (Cholguán, 1440): `/mantencion/ot?estado=asignada` muestra «No hay órdenes asignadas · Quedan las órdenes con mecánico que aún no ingresan el equipo al taller.» con el filtro «Todos los mecánicos» activo y el botón «Ver todas las abiertas»; `/mantencion/registros` muestra «Revisa, observa o anula lo que firmaron los mecánicos.» sobre pestañas «Por revisar 0 · Observados 0 · Revisados 0 · Todos» y el filtro «Todos los mecánicos y talleres». Capturas: `qa/reports/uiux-2026-12-03/MAN-mec-ot-desktop.png`, `MAN-mec-registros-desktop.png`.
```
case "asignada": return { title: "No hay órdenes asignadas", description: "Quedan las órdenes con mecánico que aún no ingresan el equipo al taller." }   // ot/page.tsx:56
description="Revisa, observa o anula lo que firmaron los mecánicos."                                                  // registros/page.tsx:188
<OptionSelect aria-label="Filtrar por mecánico" ... emptyLabel="Todos los mecánicos" ...>                           // ot-list-filters.tsx:111 (sin condición)
```
El mecánico sólo ve las OT y los registros propios (`onlyExecutes`, `view_own`): no revisa, no observa, no anula, y el filtro por mecánico no puede mostrar a nadie más.

**Impacto concreto:** la primera pantalla web que ve quien sólo ejecuta le explica la pestaña vacía en tercera persona y con vocabulario de la jefatura («las órdenes con mecánico»), le ofrece revisar/anular lo que no puede, y un filtro sin efecto; el vacío no le dice qué hacer («Tu jefatura te asigna las órdenes; llegan a la app»).

**Corrección:** `emptyCopy` y las descripciones reciben `onlyExecutes`/`canReview` y dicen «No tienes órdenes asignadas · Tu jefatura te las asigna y aparecen aquí y en la app» / «Lo que firmaste en la app»; ocultar «Todos los mecánicos» y las pestañas de revisión cuando quien mira no revisa (la regla ya existe para `solicitada`).

**Novedad:** Nuevo

**Origen:** MAN-22

---

#### UIUX-235 — En el teléfono, controles de Mantención con alto fijo de 32–36 px: los selectores de «Incorporar desde la flota» (`h-9`) y el buscador de repuesto de «Nueva nota» (`h-8`)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Input/Select (móvil `h-11`, escritorio `sm:`) · punto 9 del encargo (blancos ≥ 44 px); `text-sm` (13 px) en un campo de texto dispara el zoom de iOS

**Rutas afectadas:** `/mantencion/equipos/incorporar`, `/mantencion/notas-pedido/nueva`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:349,359,364`; `app/(app)/solicitudes/product-picker.tsx:172` (primitivo compartido que usa `components/mantencion/jefatura/notas-pedido/new-note-part-picker.tsx:134-146`); contraste correcto: `components/ui/combobox.tsx:143` (`h-11 sm:h-8 … text-[1rem] sm:text-sm`)

**Evidencia:** [ejecución] admin, 390 px: `Filtrar por faena` mide 358×36 en `/mantencion/equipos/incorporar`; el campo «Describe el repuesto…» mide 290×32 en `/mantencion/notas-pedido/nueva`. El resto de las listas de Mantención usan `h-11 … sm:h-8` (`ot-list-filters.tsx:14`, `equipment-filters.tsx:16`).
```
<OptionSelect aria-label="Filtrar por faena" className="h-9 w-full sm:w-52" ...>      // fleet-incorporation-panel.tsx:349 (también :359 y :364)
"h-8 w-full rounded-[var(--radius-sm)] border ... pl-7 pr-3 text-sm"                  // product-picker.tsx:172
```

**Impacto concreto:** tres selectores de 36 px (medido el de faena; los otros dos usan la misma clase) y un buscador de 32 px en la pantalla que se usa para incorporar vehículos en bloque y para pedir repuestos; se aciertan peor con el pulgar y el campo de 13 px hace saltar el zoom en iPhone.

**Corrección:** `h-11 sm:h-9` en los tres `OptionSelect`; en `ProductPicker`, `h-11 sm:h-8 text-[1rem] sm:text-sm` (como `Combobox`).

**Novedad:** Nuevo

**Origen:** MAN-23

---

#### UIUX-236 — El enlace de `VehicleIdentity` y los enlaces de acción de los avisos miden 13–19 px de alto en el teléfono (el código del equipo, «Ver equipos sin pauta», los folios de la OT)

**Severidad:** Low

**Regla incumplida:** punto 9 del encargo (blancos ≥ 44 px en móvil; regla de la casa: WCAG 2.2 2.5.8 exime al enlace dentro de una oración, pero no al enlace de un renglón propio) · `components/AGENTS.md` (arreglar en el primitivo, no por pantalla)

**Rutas afectadas:** `/mantencion/repuestos/[id]` (17 enlaces «Ver ficha de KA-80»), `/mantencion/ot/[id]` («Ver ficha de GR-10», folios de «Registros firmados»), `/mantencion/registros/historicos?vista=formularios` y `/mantencion/registros/historicos/[id]` (código/patente del equipo), `/mantencion/equipos` y `/mantencion/pautas` (enlaces de los avisos)

**Archivo y líneas:**
`components/fleet/vehicle-identity.tsx:41,45-50` (primitivo); `app/(app)/mantencion/equipos/page.tsx:128-148` y `app/(app)/mantencion/pautas/page.tsx:46` (enlaces de `Callout`); `components/mantencion/jefatura/ot/ot-aside.tsx:147-152` (folios); la compensación local que ya existe en `components/mantencion/historial/history-table.tsx:139` (`[&_a]:inline-flex [&_a]:min-h-11`)

**Evidencia:** [ejecución] admin, 390 px: en `/mantencion/repuestos/[id]` 17 de 17 enlaces del equipo miden 44–56 × 19 px; `Ver ficha de GR-10` 110×19 y folios `MC-STF-0071` 88×17–19 en la OT; avisos de Equipos: «Ver equipos sin lecturas» 134×13, «Incorporar desde la flota» 140×13, «Ver cuáles» 58×13; Pautas: «Ver equipos sin pauta» 123×13. A 1440 px, `Ver ficha de DLFZ-34` mide 56×19.
```
<Link href={href} aria-label=... className={cn("font-mono text-sm font-medium tabular-nums whitespace-nowrap", "text-[var(--color-primary-ink)] ...")}>{primary}</Link>   // vehicle-identity.tsx:41,45-50 (sin min-h)
title={<span className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center"><EquipmentName .../></span>}                                              // history-table.tsx:139 (parche local del mismo defecto)
```

**Impacto concreto:** el código del equipo es el enlace principal de casi todas las filas y fichas; a 19 px de alto se acierta mal con el pulgar y sin guantes, y los 17 enlaces de la ficha del repuesto están pegados uno bajo otro. Los avisos de «Falta completar» (exentos por 2.5.8 como enlaces en línea) son además la llamada a la acción de la pantalla.

**Corrección:** en `VehicleIdentity`, el enlace con `inline-flex min-h-11 items-center sm:min-h-0` (y retirar el parche de `history-table.tsx`); en `Callout`, un estilo de enlace de acción con el mismo alto táctil; en `ot-aside.tsx` y `record-aside.tsx`, `min-h-11 sm:min-h-0` en los folios.

**Novedad:** Nuevo (el parche local del Historial muestra que el defecto es conocido, pero no está corregido en el primitivo)

**Origen:** MAN-24

---

#### UIUX-237 — «Respuestas de formularios»: la columna «Contrato» dice «—» en todas las filas y «Faena» repite «Cholguan» en el 96 %

**Severidad:** Low

**Regla incumplida:** TB2 (valor repetido ≥ 80 % no es columna)

**Rutas afectadas:** `/mantencion/registros/historicos?vista=formularios`

**Archivo y líneas:**
`app/(app)/mantencion/registros/historicos/forms-responses-view.tsx:93,124-129`

**Evidencia:** [ejecución] admin, 1440: 25 de 25 filas con «Contrato» = «—» y 24 de 25 con «Faena» = «Cholguan» (la base de auditoría es un clon de producción). Captura: `qa/reports/uiux-2026-12-03/MAN-historico-formularios-desktop.png`.
```
<TableHead>Faena</TableHead> ... <TableHead>Contrato</TableHead> <TableHead>Orden</TableHead>      // forms-responses-view.tsx:124-129
<ResponsiveDataListField label="Contrato">{row.contractText || "—"}</ResponsiveDataListField>      // :93 (móvil: un campo vacío por tarjeta)
```

**Impacto concreto:** dos de las ocho columnas de una tabla de trabajo (la que más se usa para conciliar equipo y faena) no informan nada; la identidad que sí cambia («Equipo sin identificar», «Faena sin identificar») queda como nota bajo el trabajo.

**Corrección:** mostrar «Contrato» sólo en las filas que lo traen y «Faena» sólo cuando difiere de la faena filtrada (o bajo el equipo, como en la lista del Historial, `history-table.tsx:107-110`); en la tarjeta móvil, omitir los campos vacíos (la tarjeta de OT ya lo hace).

**Novedad:** Nuevo

**Origen:** MAN-26

---

#### UIUX-238 — Diálogo «AST / JSA»: formulario propio con `max-h-[75vh] overflow-y-auto`; cabecera y botón Guardar se van con el scroll

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Modales multivista» / Dialog (el cuerpo scrollea, el pie queda), UX-I-34 (pie persistente en móvil), components/AGENTS.md (no resolver con `max-h` local)

**Rutas afectadas:** /prevencion/permisos/[permitId]

**Archivo y líneas:**
app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:612 (`<form … className="max-h-[75vh] space-y-4 overflow-y-auto">` que contiene `DialogHeader`, campos y `DialogFooter` en :658)

**Evidencia:** [sólo estático]. Cada paso agrega Descripción + Peligros + Controles + Riesgo residual; con 4–5 pasos el botón «Guardar AST/JSA» queda bajo el pliegue y el título sube.

**Impacto concreto:** en el teléfono del supervisor de faena (paso previo a habilitar el permiso) el botón de guardar no se ve; sin guardado parcial, cerrar el diálogo pierde lo tecleado.

**Corrección:** dejar el scroll al `DialogContent` (pie fijo) y sacar `max-h` local; confirmar el cierre si hay pasos sin guardar.

**Novedad:** Nuevo

**Origen:** PV1-14

---

#### UIUX-239 — Capacitación: cada tarjeta repite las mismas tres líneas («0 evidencias activas», «Requiere registro del prevencionista de faena», «Dirigido a todo el personal») y las páginas miden ~3.600 px

**Severidad:** Low

**Regla incumplida:** TB2 (lo que se repite en casi todas las filas no es columna), TB6 (tarjeta = identidad + señal + dos datos), A2/DESIGN (controles sin eyebrow encima)

**Rutas afectadas:** /prevencion/capacitacion

**Archivo y líneas:**
app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:126-133 (texto de evidencias), :513 (`<span>Requiere registro del prevencionista de faena</span>`), :232 (`<Field label="Faena">` con rótulo encima del Select)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__capacitacion.jpg: 12 de 12 tarjetas visibles con el mismo pie «0 evidencias activas / Requiere registro del prevencionista de faena»; los títulos largos de «charlas 1 a 5 de 5» son idénticos entre faenas; tarjetas de ~180 px cada una (en 3.200 px de captura caben 12). Las pestañas con contador (Pendientes 3328 · Hechas 597 · No hechas 0 · No aplican 0 · Todas 3925) cumplen A5.

**Impacto concreto:** lo que distingue una tarjeta de otra (faena, mes/semana, N° de charla) queda en una línea gris entre bloques idénticos; el prevencionista recorre 3.300 pendientes sin filtro por mes ni por actividad (sólo faena y texto).

**Corrección:** mostrar el pie sólo cuando el usuario NO puede registrar (o una vez por lista) y el contador de evidencias sólo cuando > 0; agrupar por actividad y semana; filtro «Requiere tu atención» (TB5) con el alcance del usuario.

**Novedad:** Nuevo

**Origen:** PV1-17

---

#### UIUX-240 — EPP: la brecha muestra la fecha de última entrega cruda y «—» donde el Excel dice «Nunca»; tabla sin tarjeta móvil

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Date Formatting» / TB7 (`formatDate`), TB6, Método 6 (`TableRoot`)

**Rutas afectadas:** /prevencion/epp-preventivo

**Archivo y líneas:**
app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:165-176 (`{gap.lastDeliveredAt ?? "—"}`), :146-148 (`<div className="overflow-x-auto rounded-lg border …"><Table>` en vez de `TableRoot`/`DataTable`); lib/services/epp-coverage-export.ts:48 (`g.lastDeliveredAt ? formatDate(g.lastDeliveredAt) : "Nunca"`)

**Evidencia:** [sólo estático] (la BD de auditoría no tiene requisitos de EPP: `prevention_epp_requirements` = 0 filas). `lastDeliveredAt` es `string | null` (lib/prevention/epp.ts:88): se imprime ISO `AAAA-MM-DD`, y una brecha «sin entrega» muestra «—» en pantalla pero «Nunca» en el Excel.

**Impacto concreto:** en una brecha de EPP lo importante es «nunca se entregó»; la pantalla lo esconde en un guion y la fecha no sigue el formato del resto.

**Corrección:** `formatDate` y «Nunca entregado» en la celda; pasar la lista a `DataTable` con `renderMobileCard`.

**Novedad:** Nuevo

**Origen:** PV1-20

---

#### UIUX-241 — Revisión de un PPA: la decisión se pide al final, después de cinco campos que no aplican si se rechaza

**Severidad:** Low

**Regla incumplida:** Método 8 / 5-second test; DESIGN.md Field

**Rutas afectadas:** /prevencion/ppa/[id]

**Archivo y líneas:**
app/(app)/prevencion/ppa/[id]/review-panel.tsx:107-156 (Acción correctiva, Responsable, Rol, Plazo, Prioridad, Nota), :158-190 (Decisión al final; «Definir corrección» deshabilitada hasta completar), :149-156

**Evidencia:** [sólo estático]. Para rechazar el inicio el usuario recorre acción/responsable/rol/plazo/prioridad (irrelevantes) hasta llegar a «Decisión» y escribir el motivo; la opción «Definir corrección» queda bloqueada con el texto «Completa los datos de la acción para habilitar».

**Impacto concreto:** más pasos y confusión en una revisión que detiene un trabajo en terreno; el campo «Responsable» es texto libre aunque exista «Rol responsable».

**Corrección:** decisión primero (SegmentedControl/ChoiceCardGroup), campos de CAPA sólo para «Definir corrección», motivo sólo para «Rechazar».

**Novedad:** Nuevo

**Origen:** PV1-22

---

#### UIUX-242 — Nombres distintos para lo mismo: «Matriz IPER» (menú), «Matriz de riesgos»/«MIPER RE-04» (páginas) y «Medidas»/«Acciones pendientes»/«Hallazgo»/«Acciones correctivas» en PDTP

**Severidad:** Low

**Regla incumplida:** Checklist: terminology consistency

**Rutas afectadas:** /prevencion/miper, /prevencion/miper/[id], /prevencion/pdtp, /prevencion/pdtp/acciones

**Archivo y líneas:**
app/(app)/prevencion/miper/miper-home.tsx:238 («Matriz de riesgos», «MIPER · RE-04»); app/(app)/prevencion/miper/[id]/miper-workspace.tsx:161-166; app/(app)/prevencion/pdtp/acciones/page.tsx:91-98 (título «Medidas del programa», migas «Medidas»); app/(app)/prevencion/pdtp/acciones/acciones-table.tsx:106 («Acciones correctivas PDTP»), :113 («Sin acciones»); app/(app)/prevencion/pdtp/page.tsx:411 (tile «Acciones pendientes»); breadcrumb de acciones omite «Prevención» (acciones/page.tsx:94-98) a diferencia de /pdtp

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-miper-ws.jpg: menú «Matriz IPER» activo, título «Matriz de riesgos · Biodiversa 2026», miga «MIPER»; qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg: menú «Medidas», título «Medidas del programa», migas «Inicio / Programa de trabajo / Medidas» (sin «Prevención»).

**Impacto concreto:** quien busca «acciones correctivas» en PDTP no sabe que son «Medidas»; «IPER» y «MIPER» parecen dos documentos.

**Corrección:** un solo término por concepto en menú, título, miga y tile (p. ej. «Matriz de riesgos (MIPER)», «Acciones correctivas»).

**Novedad:** Nuevo

**Origen:** PV1-23

---

#### UIUX-243 — PPA: la tira de cifras no dice su ventana («Total 211», «9,5 %») mientras los gráficos son «últimos 12 meses»

**Severidad:** Low

**Regla incumplida:** DESIGN.md Gráficos («una base de fecha por magnitud, dicha en pantalla»; «una tasa nunca va sin su n»)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-metric-bar.tsx:34-47; app/(app)/prevencion/ppa/page.tsx:50-60

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: tira «Total PPA 211 · Tasa de detención 9,5 % (20 de 211)» vs. gráfico «14 de 181 PPA detenidos entre enero y noviembre: 7,7 %» y ranking «últimos 12 meses». Las tres cifras de «tasa» difieren (9,5 / 7,7 / 10 %) sin que la pantalla diga que miden períodos distintos.

**Impacto concreto:** la jefatura compara 9,5 % y 7,7 % y concluye que el sistema se contradice.

**Corrección:** rotular la ventana en cada cifra («Histórico», «Últimos 12 meses») o usar la misma ventana en toda la pantalla.

**Novedad:** Nuevo

**Origen:** PV1-24

---

#### UIUX-244 — El espacio de trabajo MIPER cae al error genérico «Algo salió mal» con una ronda de revisión malformada, sin migas ni salida al módulo

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Estados de UI» (Error → ErrorState con causa + reintentar), Método 10; «verificar con datos»

**Rutas afectadas:** /prevencion/miper/[id]

**Archivo y líneas:**
lib/services/miper/queries.ts:128-131 (`diffSnapshots(baseline, round.snapshot as MiperSnapshot)`), lib/prevention/miper/snapshot.ts:93-100 (`for (const current of after.entries)`)

**Evidencia:** [ejecución] 2 de las 3 matrices de la BD de auditoría (`riskmatrix-XgYPFRBJpFZ9MhBC9jzMW`, `riskmatrix-yPjYVrnN_9x6phcfu39QR`) abren «Algo salió mal»; consola: `TypeError: after.entries is not iterable at diffSnapshots`. Causa: sus `prevention_risk_review_rounds.snapshot` son `{"matriz": …, "origen": "dev-seed"}` (datos sembrados, sin `entries`). La tercera matriz (sin ronda) abre bien. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__miper__riskmatrix-XgYPFRBJpFZ9MhBC9jzMW.jpg: sin título, sin migas, botones «Intentar de nuevo / Reportar error / Volver al inicio».

**Impacto concreto:** en datos reales los snapshots salen de la aplicación, así que el riesgo es bajo, pero un solo registro dañado deja inutilizable todo el espacio de trabajo (matriz, plan, historial) y la salida es el Inicio de la plataforma, no MIPER.

**Corrección:** validar la forma del snapshot antes de diferenciar (y degradar sólo el panel de revisión); en el `error.tsx` de `prevencion/miper/[id]` conservar el `PageHeader` con miga y un «Volver a MIPER».

**Novedad:** Nuevo

**Origen:** PV1-28

---

#### UIUX-245 — Plantillas PDTP: la descripción expone un hash SHA-256 completo, el nombre de un .xlsx y jerga («planificación P»)

**Severidad:** Low

**Regla incumplida:** A4 («qué significa… sin jerga de modelo de datos»), DESIGN.md (lenguaje de usuario)

**Rutas afectadas:** /prevencion/pdtp/plantillas

**Archivo y líneas:**
app/(app)/prevencion/pdtp/plantillas/page.tsx (tarjeta «Base preventiva 2026»; descripción de la plantilla viene de la fila de catálogo)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__plantillas.jpg: «Revisión inmutable normalizada desde PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx. SHA-256: 8ad52fe16ba12a1514d6af2bb6601bb44627f4020bb95907b93e6a162ad46fd2. Contiene solo planificación P y cero ejecuciones.»; la fila «Versión 1» repite «Huella 978c50295758…» en mono; debajo «0 programas fijados a esta versión» aunque existe el programa 2026 (en borrador) y la cabecera ofrece «Crear programa».

**Impacto concreto:** el texto no dice qué es la plantilla ni qué hacer con ella; el hash completo y el nombre de archivo son ruido para un prevencionista.

**Corrección:** título/descripción en lenguaje de usuario («Base oficial 2026, publicada el 30-07-2026, 87 actividades»); el hash en un `title`/detalle «Ver huella».

**Novedad:** Nuevo

**Origen:** PV1-29

---

#### UIUX-246 — Descripciones de página que pasan de 100 caracteres y se cortan con «…» en el TopBar

**Severidad:** Low

**Regla incumplida:** DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres», `line-clamp-2`)

**Rutas afectadas:** /prevencion/pdtp/[programId]/cierres (206 caracteres), /prevencion/constancias (140), /prevencion/epp-preventivo (140), /prevencion/permisos (111), /prevencion/pdtp/obligaciones (106)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:75 (`description="Cada cierre guarda una copia del programa tal como estaba al terminar el mes: el documento RE-36, los indicadores, los desvíos y el avance por objetivo. Esa copia no cambia aunque después cambien los datos."`); app/(app)/prevencion/constancias/constancias-workbench.tsx:58; app/(app)/prevencion/epp-preventivo/page.tsx:52; app/(app)/prevencion/permisos/page.tsx:65; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:90

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__cierres.jpg: la descripción termina en «…Esa copia…» (la frase que explica la garantía del cierre queda cortada). Longitudes medidas sobre las cadenas del código.

**Impacto concreto:** la línea que responde «qué es esto» se trunca justo en lo importante; en móvil la descripción ocupa el bloque de cabecera completo.

**Corrección:** ≤ ~90 caracteres en la descripción y el resto en un `EmptyState`/texto de ayuda de la propia pantalla.

**Novedad:** Nuevo

**Origen:** PV1-30

---

#### UIUX-247 — Tarjeta de evaluación SST del trabajador: píldora de estado semanal hecha a mano, «Desb.» sin título y miga que apunta al Inicio de Prevención

**Severidad:** Low

**Regla incumplida:** A6 (estados con `Badge`; abreviaturas con `title`), Método 6

**Rutas afectadas:** /prevencion/trabajador/[workerId]

**Archivo y líneas:**
app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:103-118 (`<span className="inline-block px-1.5 py-0.5 rounded-full text-2xs … ${statusColor}">` con `text-[var(--color-success)]` y `bg-[var(--color-border)]`), :119-121 («Desb. {fecha}»); app/(app)/prevencion/trabajador/[workerId]/page.tsx:113 (`{ label: "Evaluaciones SST", href: "/prevencion" }`), :59-61 (`redirect("/prevencion")` sin aviso cuando el trabajador no existe)

**Evidencia:** [sólo estático] (captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__trabajador__wrk-20-928-485-5.jpg). Las tres semanas de acompañamiento usan tres combinaciones de color propias en lugar de `MetaBadge`; «Evaluaciones SST» enlaza a `/prevencion` mientras el ítem de menú homónimo va a `/prevencion/evaluaciones`.

**Impacto concreto:** inconsistencia visual y de navegación menor; un enlace roto de un trabajador borrado devuelve a otra pantalla sin explicación.

**Corrección:** `MetaBadge`; «Desbloqueo» completo; migas hacia `/prevencion/evaluaciones`; `notFound()` o aviso en vez de `redirect` silencioso.

**Novedad:** Nuevo

**Origen:** PV1-31

---

#### UIUX-248 — Reporte de gestión PDTP: cada fila trae el mismo botón «Ver registros» al mismo destino, sin filtrar por la actividad

**Severidad:** Low

**Regla incumplida:** TB4 (el detalle se abre con clic en la fila o la identidad, no con «Ver»), WCAG 2.2 2.4.4/2.4.9 (enlaces con el mismo nombre y mismo destino), TB6

**Rutas afectadas:** /prevencion/pdtp/[programId]/reporte

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/reporte/page.tsx:176-180 (`<Link href={\`/prevencion/pdtp/${programId}?faena=${selectedWorksiteId}#registros-pdtp\`}>Ver registros</Link>`), :141-185 (`TableRoot` de 9 columnas sin tarjeta móvil)

**Evidencia:** [sólo estático] el `href` no incluye N° de actividad, así que las N filas (87 actividades) llevan al mismo bloque «registros» de la ficha, que lista todas las ejecuciones de la faena (`[programId]/page.tsx:449`). No se pudo cargar la ruta en el navegador (la primera visita tardó 2,7 min por compilación y venció mi tiempo de espera).

**Impacto concreto:** quien ve una actividad «En desviación» pulsa «Ver registros» esperando los de esa actividad y aterriza en la lista general de la faena; en lector de pantalla son 87 enlaces idénticos.

**Corrección:** el enlace de la identidad (N° + actividad) hacia la lista de actividades filtrada por esa actividad (`/prevencion/pdtp/actividades?...&actividad=N`), sin botón «Ver» por fila; tarjeta móvil con identidad + estado + avance.

**Novedad:** Nuevo

**Origen:** PV1-34

---

#### UIUX-249 — Biblioteca documental: tarjeta `role="button"` con controles anidados, acciones sólo al pasar el puntero y Papelera sin fecha ni autor

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 4.1.2 (axe `nested-interactive`); DESIGN.md § Accesibilidad; A4/TB1 (identidad + fecha)

**Rutas afectadas:** /prevencion/documentacion (vista cuadrícula), /prevencion/documentacion/papelera

**Archivo y líneas:**
components/prevention/document-tile.tsx:47 (`role="button"` con `onClick={onOpen}`), :83-91 (`Checkbox` interno), :93-107 (`<button aria-label="Acciones de …">` sólo si `hovered || selected`); app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:129-150 y :164-185 (la vista lista muestra nombre y faena, no `archivedAt`, aunque la carpeta lo trae en :19/:97)

**Evidencia:** [código] un `role="button"` no puede contener otro control interactivo (los hijos pasan a presentacionales para el lector de pantalla); el botón «⋯» y la casilla sólo se renderizan con `hovered`/`selected`, de modo que el puntero táctil depende de emular `mouseenter`. En la Papelera la vista cuadrícula pasa `onOpen={() => undefined}` y `canManage={false}`: restaurar sólo ocurre por «⋯» (hover) o por menú contextual.

**Impacto concreto:** usuarios de lector de pantalla no alcanzan «Acciones de …» ni «Seleccionar …»; en la Papelera nadie puede saber cuándo ni quién archivó lo que va a restaurar, y en táctil el restaurar de la cuadrícula es poco descubrible.

**Corrección:** tarjeta como `<article>` con enlace/botón principal y los controles hermanos (siempre visibles en táctil, `opacity-0 group-hover:opacity-100` en puntero); Papelera: columna/subtítulo «Archivado el 12-11-2026 por …» con `formatDate`.

**Novedad:** Nuevo

**Origen:** PV2-20

---

#### UIUX-250 — Esqueletos de carga con otro título (hasta «Evaluaciones SST») y migas incoherentes en Prevención

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2 (PageHeader/breadcrumb) y DESIGN.md § TopBar; Checklist «loading feedback»

**Rutas afectadas:** /prevencion, /prevencion/coordinacion (+ [id]), /prevencion/faenas (+ [worksiteId]), /prevencion/privacidad, /prevencion/cgrd/mapa (sin `loading.tsx` propio), /prevencion/documentacion, /prevencion/emergencias, /prevencion/indicadores-material-ambiental, /prevencion/privacidad/auditoria, /prevencion/documentacion/regularizacion (título del esqueleto distinto del de la página); migas: /prevencion/capa, /prevencion/incidentes, /prevencion/higiene, /prevencion/cphs, /prevencion/faenas, /prevencion/privacidad/solicitudes/[id]

**Archivo y líneas:**
app/(app)/prevencion/documentacion/loading.tsx:5-13 (y [id]/loading.tsx, papelera/loading.tsx: sin `PageContainer`); app/(app)/prevencion/loading.tsx:9 (`title="Evaluaciones SST"` mientras la página es «Inicio de prevención», prevention-home.tsx:112); breadcrumb «Prevención» sin enlace en capa/page.tsx:63, incidentes/page.tsx:81, higiene/page.tsx:81, cphs/page.tsx:98, faenas/page.tsx:30 pero con `href: "/prevencion"` en cgrd/cgrd-workbench.tsx:153, coordinacion/page.tsx:46, requisitos-legales/page.tsx:24, indicadores y privacidad; app/(app)/prevencion/privacidad/solicitudes/[id]/page.tsx:37 (`Datos personales` → `/prevencion/privacidad/auditoria`, mientras privacidad/solicitudes/page.tsx lo manda a `/prevencion/privacidad`) y :39 (último crumb = id crudo `dev-privacy-request-00001`)

**Evidencia:** [ejecución + código] Al visitar `/prevencion/cphs` con el servidor ocupado, el `h1` capturado fue «Evaluaciones SST» (el esqueleto del padre), no «CPHS y gobernanza». Rutas sin `loading.tsx` propio: cgrd/mapa, coordinacion, coordinacion/[id], faenas, faenas/[worksiteId], privacidad (+ programa y certificacion de CPHS, que heredan «Comité paritario»); esas heredan `app/(app)/prevencion/loading.tsx:9` («Evaluaciones SST», migas Inicio › Evaluaciones SST). Otros esqueletos difieren de la página: documentacion/loading.tsx «Documentación» vs «Registro documental», emergencias «Planes de emergencia» vs «Emergencias y simulacros», indicadores-material-ambiental «Indicadores material y ambiental» vs «Daño material y ambiental», privacidad/auditoria «Auditoría sensible de prevención» vs «Auditoría de accesos sensibles».
[ejecución] Además, `documentacion/loading.tsx`, `documentacion/[id]/loading.tsx` y `documentacion/papelera/loading.tsx` no envuelven el esqueleto en `PageContainer`: a 390 px el título «Documentación» y las filas del esqueleto nacen pegados al borde izquierdo (x = 0) mientras que el esqueleto de CPHS sí tiene 16 px de margen (`qa/reports/uiux-2026-12-03/PV2-documentacion-mobile.png` frente a `PV2-cphs-mobile.png`), de modo que la página salta al cargar.

**Impacto concreto:** al abrir `/prevencion` el título parpadea «Evaluaciones SST» → «Inicio de prevención»; el crumb «Prevención» es un enlace en unas pantallas y texto muerto en otras, y en el detalle de una solicitud la miga «Datos personales» lleva a otra pantalla.

**Corrección:** `loading.tsx` propio en las rutas que faltan y con el mismo título que la página (idealmente exportando una constante de título compartida entre `page.tsx` y `loading.tsx`); un helper de migas de módulo (`preventionCrumbs(...)`) que siempre enlace `/prevencion`.

**Novedad:** Nuevo

**Origen:** PV2-22

---

#### UIUX-251 — Jerga interna en avisos de Indicadores e Incidentes («Motor canónico», «Drill-down canónico») y dos acciones por fila en el cálculo mensual

**Severidad:** Low

**Regla incumplida:** A4/A6 (lenguaje de usuario); TB4

**Rutas afectadas:** /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/incidentes (con `?indicator=`)

**Archivo y líneas:**
app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:90 («Motor canónico · {faena}. DS 44 art. 73 · fórmula {versión}») y :147 (botón ghost «Cargar/Editar denominador» + «Cerrar período» por fila); app/(app)/prevencion/indicadores-material-ambiental/material-environmental-dashboard.tsx:66 («Conteo canónico de eventos»); app/(app)/prevencion/incidentes/incident-list.tsx:108 («<strong>Drill-down canónico:</strong> …»)

**Evidencia:** [código]

**Impacto concreto:** «canónico», «drill-down» y «fórmula v…» no son vocabulario del prevencionista; el aviso de Indicadores usa `role="status"` fijo en pantalla.

**Corrección:** «Cálculo según DS 44, art. 73» / «Viene de Indicadores · accidentabilidad, enero–marzo 2026» + «Quitar filtro»; dejar una acción TB3 por fila y el resto en `RowActions`.

**Novedad:** Nuevo

**Origen:** PV2-25

---

#### UIUX-252 — 93 campos `required` sin marca de obligatorio en diálogos de Prevención

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Form standards» (`Field` con `required`); WCAG 2.2 3.3.2

**Rutas afectadas:** /prevencion/requisitos-legales (18), /prevencion/higiene (13+), /prevencion/emergencias/[planId] (11), /prevencion/coordinacion (6), /prevencion/cphs y …/[committeeId] (6+6+5+4+3), /prevencion/capa (4), /prevencion/incidentes (buzón, 3), /reportar-incidente (3)

**Archivo y líneas:**
requisitos-legales/legal-requirements-workbench.tsx (18 `<Field label=…><Input required/>`), higiene/hygiene-dialogs.tsx (13), emergencias/[planId]/plan-detail.tsx (11), coordinacion/engagements-workbench.tsx (6), cphs/cphs-dialogs.tsx (6), cphs/[committeeId]/committee-detail.tsx (6), …/certificacion/certification-panel.tsx (5), capa/manual-capa-dialog.tsx (4), incidentes/public-report-actions.tsx (3); app/(public)/reportar-incidente/report-form.tsx:73-75,93

**Evidencia:** [código, recuento por script] `<Field>` sin prop `required` cuyo hijo lleva el atributo `required` (93 casos). [ejecución] `/reportar-incidente`: `required=["occurredAt","location","narrative"]` y no hay ningún `*` en la pantalla.

**Impacto concreto:** nadie ve qué campos son obligatorios hasta que el navegador lo avisa campo a campo; en el diálogo de «Nuevo requisito» (14 campos) es una carrera de ensayo y error.

**Corrección:** pasar `required` a `Field` (muestra `*` y `aria-required`), y devolver `fieldErrors` del servidor a `Field error` en vez de un `<p role="status">` (ver PV2-08).

**Novedad:** Nuevo

**Origen:** PV2-26

---

#### UIUX-253 — Acuse de AST sin token (público): una caída de red reemplaza la página por el error global y el error del servidor no se anuncia

**Severidad:** Low

**Regla incumplida:** interfaces de faena (mala conectividad y reintento); WCAG 2.2 4.1.3 (mensajes de estado)

**Rutas afectadas:** /acuse/[kind]/[targetId]/[token] (estática: requiere token firmado; no se pudo abrir)

**Archivo y líneas:**
app/(public)/acuse/[kind]/[targetId]/[token]/ack-form.tsx:29 (`useActionState(submitPublicAcknowledgement, …)`) y :53-55 (`<p className="text-sm text-[var(--color-danger)]">` sin `role="alert"`); app/(public)/ no tiene `error.tsx` (sólo `app/global-error.tsx`: «Ocurrió un error crítico. Por favor recarga la página.»)

**Evidencia:** [sólo estático] la acción `submitPublicAcknowledgement` (acuse/actions.ts:23-55) captura los errores de negocio pero no una caída de transporte; una excepción lanzada desde una acción de `useActionState` se vuelve a lanzar en el render y llega al límite de error más cercano, que hoy es el global (reemplaza el `<html>`). Los mensajes de «Demasiados intentos» y de token inválido aparecen sin `role="alert"`.

**Impacto concreto:** el trabajador que acusa recibo del AST sin señal ve «Error inesperado» a pantalla completa y debe recargar sin saber si el acuse quedó registrado; el lector de pantalla no anuncia los rechazos.

**Corrección:** `app/(public)/error.tsx` con «Sin conexión: tu acuse no se registró. Vuelve a intentarlo» y botón «Reintentar»; envolver el `action` en `try/catch` devolviendo `{ ok:false, message }`; `role="alert"` en el mensaje.

**Novedad:** Nuevo

**Origen:** PV2-29

---

#### UIUX-254 — /reportar-incidente: el folio (única referencia anónima) no se destaca ni se puede copiar; trato mixto tú/usted y fecha nativa sin tope

**Severidad:** Low

**Regla incumplida:** interfaces de faena (lenguaje claro, pocos pasos); A6 (`DatePicker`); DESIGN.md § Tipografía (códigos en mono)

**Rutas afectadas:** /reportar-incidente

**Archivo y líneas:**
app/(public)/reportar-incidente/actions.ts:43 («Reporte recibido. Su folio es ${code}.») y report-form.tsx:48-56 («Guarda el folio…», `text-sm font-medium`, sin `role="status"` ni acción); report-form.tsx:73 (`<Input name="occurredAt" type="date" required />` sin `max`)

**Evidencia:** [código + ejecución] la pantalla de éxito mezcla «Su folio» (usted) y «Guarda el folio» / «tu nombre» (tú); el folio va dentro de una frase de 14 px, no en mono ni con botón «Copiar»; no hay «Reportar otro». El selector de fecha nativo permite fechas futuras (y su formato depende del navegador).

**Impacto concreto:** quien reportó de forma anónima y necesita referirse luego al caso depende de memorizar una frase; en un teléfono compartido de faena se pierde al cerrar la pestaña.

**Corrección:** destacar el folio en una caja (`font-mono text-lg`) con «Copiar» y «Reportar otro»; usar un solo trato (tú, como el resto del formulario); `DatePicker` con `max={todayInChile()}` (o la restricción `max` en el input).

**Novedad:** Nuevo

**Origen:** PV2-30

---

#### UIUX-255 — «Revisar accesos sensibles» se muestra a quien no puede abrirlo

**Severidad:** Low

**Regla incumplida:** Prioridad: autorización / paridad ruta–navegación (AGENTS.md «Authorization and Navigation Parity»: lo que se muestra debe corresponder a lo permitido; la UI no es frontera pero no debe ofrecer callejones sin salida)

**Rutas afectadas:** /prevencion/documentacion/regularizacion → /prevencion/privacidad/auditoria

**Archivo y líneas:**
app/(app)/prevencion/documentacion/regularizacion/page.tsx:39-41 (`<Link href="/prevencion/privacidad/auditoria">` incondicional; la página sólo exige `prevention:docs:publish`, :19); app/(app)/prevencion/privacidad/auditoria/page.tsx:20 (`can(session, "prevention:privacy:audit")` o `/forbidden`); modules/prevention/manifest.ts:911-913 (`prevention:privacy:audit` sólo para `jefa_chome` y `administrador`) frente a `docs:publish` = administrador, jefa_chome y prevencionista (lib/__tests__/prevention-rbac.test.ts:280)

**Evidencia:** [código + semillas RBAC] un `prevencionista` ve el botón «Revisar accesos sensibles» en Regularización y aterriza en `/forbidden`. El servidor sí protege la ruta (no hay fuga), el defecto es el enlace.

**Impacto concreto:** callejón sin salida en una pantalla de trabajo diario del prevencionista; además enseña que existe una auditoría a la que no tiene acceso.

**Corrección:** `{can(session, "prevention:privacy:audit") && <Button asChild …>}` en la cabecera de Regularización.

**Novedad:** Nuevo

**Origen:** PV2-33

---

#### UIUX-256 — CAPA: el código y el plazo se parten en dos líneas y el hallazgo trae el tipo de trabajo como identificador interno

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Tipografía («un código, una cifra con su unidad y una fecha no se parten en dos líneas: `TableCell nowrap`»); A6 (enum crudo)

**Rutas afectadas:** /prevencion/capa

**Archivo y líneas:**
app/(app)/prevencion/capa/capa-list.tsx:221-226 (celda del código sin `nowrap`), :236-239 (celda de plazo sin `nowrap`); el texto del hallazgo («… · conductor_batea») lo compone el servicio al derivar una CAPA desde un PPA (se ve en :230, `item.finding`)

**Evidencia:** [ejecución] 1440×900 (`qa/reports/uiux-2026-12-03/PV2-capa-desktop.png`): «CAPA-2026-» / «0127» en dos líneas, «2026-11-» / «01» en dos líneas; hallazgos «Carlos Saez Ferreira · conductor_batea» y «Jose Ernesto Chavarria Monares · conductor_ampliroll».

**Impacto concreto:** el folio (que se cita por teléfono y correo) y la fecha límite quedan ilegibles de un vistazo, y el texto del hallazgo muestra claves internas de la taxonomía de trabajos.

**Corrección:** `<TableCell nowrap>` en código y plazo (el primitivo ya lo resuelve); en el servicio que genera el hallazgo usar `tipoTrabajoLabel(…)`.

**Novedad:** Nuevo

**Origen:** PV2-35

---

### Informational (4)

#### UIUX-257 — Una página protegida responde 200 con un `<meta refresh>` a `/forbidden`, no 307/403

**Severidad:** Informational

**Regla incumplida:** Prioridad: autorización (observabilidad de la evidencia); app/AGENTS.md (páginas con `loading.tsx`).

**Rutas afectadas:** toda ruta con `loading.tsx` y guarda `redirect("/forbidden")` (p. ej. `/admin/backups`, `/admin/cargos`).

**Archivo y líneas:**
`app/(app)/admin/backups/page.tsx` (guarda por `requirePermission`) con su `loading.tsx`; patrón general de `app/(app)/**/page.tsx`.

**Evidencia:** [ejecución] `solicitante` → `GET /admin/backups` sin seguir redirecciones: `status 200`, cuerpo de 105 kB con `<meta http-equiv="refresh" content="1;url=/forbidden"/>` y `<template data-dgst="NEXT_REDIRECT;replace;/forbidden;307;">`. No hay datos de la página, sólo la carcasa (sidebar del rol + esqueleto).

**Impacto concreto:** la autorización se cumple, pero la señal HTTP es 200: cualquier verificación por código de estado (el rastreo de la fase D, un monitor, un test de humo) marca «accesible» una ruta que no lo es. El rol ve además un instante la carcasa con su menú antes del salto.

**Corrección:** no cambia el código; al interpretar `crawl.ndjson` de la matriz de roles usar `finalUrl`/`redirected` tras la navegación real, nunca `status`, y en pruebas de integración buscar `NEXT_REDIRECT;…;/forbidden` en el cuerpo.

**Novedad:** Nuevo.

**Origen:** AUT-09

---

#### UIUX-258 — Código sin usar o copiado en la capa de gráficos: `HeroKpiCard`, `ComplianceRow.labelText` y una copia local de `ChartDataTable`

**Severidad:** Informational

**Regla incumplida:** AGENTS.md raíz («Reuse Before Creating»); components/AGENTS.md («Fix Shared UI Problems at the Correct Layer»)

**Rutas afectadas:** no aplica (código); `/combustibles/fuentes` (`labelText`), `/ti` (copia)

**Archivo y líneas:**
components/ui/hero-kpi-card.tsx:18 (sin importadores; sólo un comentario en `operational-metrics-strip.tsx:46`); components/charts/compliance-calendar.tsx:38 (prop `labelText` declarada, pasada por `app/(app)/combustibles/fuentes/coverage-map.tsx:33` y nunca leída; el `<th scope="row">` de :131 es `truncate max-w-56` sin `title`); app/(app)/ti/ti-charts-inner.tsx:49-60 (función local `DataTable` con «Ver datos»: reimplementa `ChartDataTable` sin Excel y con otro foco/estilo)

**Evidencia:** [sólo estático] `grep -rn "HeroKpiCard" app components lib` → sólo su archivo y el comentario; `grep -rn labelText components/charts/compliance-calendar.tsx` → sólo la declaración.

**Impacto concreto:** la fila del calendario trunca nombres largos (faena, equipo) sin forma de leerlos completos, y el «Ver datos» de TI no hereda las correcciones de `ChartDataTable` (nombre, exportación, tablero compacto).

**Corrección:** borrar `HeroKpiCard`; en `ComplianceCalendar` usar `title={row.labelText}` en el `<th>`; reemplazar la `DataTable` local de `ti-charts-inner.tsx` por `ChartDataTable`.

**Novedad:** Nuevo

**Origen:** GRF-18

---

#### UIUX-259 — Huecos de las guardas ESLint de fecha y tipografía (inventario de `eslint-disable`)

**Severidad:** Informational

**Regla incumplida:** AGENTS.md §Date formatting; app/(app)/AGENTS.md A6 (Tipografía)

**Rutas afectadas:** transversal

**Archivo y líneas:**
`eslint.config.mjs:199` (`TYPE_SCALE_TOKEN`), `:286-305` (`UTC_TODAY_RESTRICTIONS`), `:394-408` (`files: ["**/*.tsx"]`)

**Evidencia:** [sólo estático] Inventario de `eslint-disable` en código de producto (excluye `react-hooks/exhaustive-deps` y `@next/next/*`): 25 líneas; `no-restricted-syntax`: 0; `local/no-string-kpi-value`: 0; `local/ui-type-scale`: 3, las tres con justificación escrita («normaliza el dato, no es un rótulo»): `app/(app)/dashboard/today-block.tsx:217`, `app/(app)/admin/cargos/position-form.tsx:103`, `app/(app)/combustibles/consumption-filters.tsx:116`.

**Impacto concreto:** ninguna regla está apagada con excusa, pero tres clases escapan por diseño: (1) la guarda UTC no ve la fecha en variable (SCN-03); (2) `ui-type-scale` sólo mira `.tsx`, un `className` armado en `.ts` pasa; (3) sólo prohíbe `uppercase` y `text-[9|10px]`, no `text-[13px]`/`text-[1.375rem]` (SCN-06).

**Corrección:** ampliar `TYPE_SCALE_TOKEN` a `text-\[\d+(\.\d+)?(px|rem)\]` salvo `1rem` (zoom de iOS, `components/ui/input.tsx:31`); aplicar la regla también a `**/*.ts` bajo `components/` y `lib/`; ver SCN-03 para la de fechas. El `first-letter:uppercase` de `today-block.tsx:218` se resuelve en origen (el título llega en minúscula) y no con una excepción.

**Novedad:** Nuevo

**Origen:** SCN-05

---

#### UIUX-260 — Estado, contra el código de HEAD, de los diferidos y parciales que dejó el cierre de la auditoría del 2026-11-28 (3 diferidos, 17 parciales)

**Severidad:** Informational

**Regla incumplida:** Cierre de `AUDITORIA_UI_MANTENCION_2026-11-28.md` («249 hechos, 17 parciales, 3 diferidos») y `PLAN_UI_MANTENCION_2026-11-29.md` §1

**Rutas afectadas:** las del Panel, OT, Notas, Equipos y la app del mecánico (ver cada fila)

**Archivo y líneas:**
ver tabla

**Evidencia:** [sólo estático salvo donde se indica]; verificado con `grep`/lectura en HEAD `51aa0747c`:
```
Diferidos
UI-NP-27  Antigüedad de la nota desde el servidor, no desde el pedido ......... SIGUE VIGENTE   mant_parts_notes no tiene `requested_at` (columnas: id, code, …, created_at, updated_at, …, legacy_without_work_order)
UI-OT-36  Diálogo único de jefatura (registrar trabajo y salida) ............... SIGUE VIGENTE   `components/mantencion/jefatura/ot/record/*` es el mismo asistente de 4 pasos de la PWA
UI-PAN-6  Hitos fijos y pendiente trazada ...................................... RESUELTO        `lib/mantencion/milestones*.ts`, `confirm-milestone.tsx`, commits 31cbd74a2/9ad93cfa9/b7879ae07
Parciales
UI-PAN-9  Cifras sin enlace en Correctivo y Preventivo ......................... SIGUE VIGENTE   corrective-panel.tsx:28-31 («Ninguna cifra enlaza todavía … pendiente»); preventive-panel.tsx:25-35 (8 cifras sin `href`)
UI-OT-13  Sin filtro por «Tipo de acción» en la lista de OT .................... SIGUE VIGENTE   ot-list-filters.tsx (búsqueda, faena, mecánico, período)
UI-NP-19  Casilla (Checkbox) bajo 44 px ......................................... SIGUE VIGENTE   → MAN-13
UI-APP-24 Pies «Cerrar» duplicados en tres hojas de sólo lectura ................ SIGUE VIGENTE   record-detail-sheet.tsx:156, equipment-history-sheet.tsx:76,113, history-search-sheet.tsx:14 (= SIM-APP-9)
UI-APP-31 Miniaturas de la correctiva se quitan al instante ..................... SIGUE VIGENTE   → MAN-03
UI-OT-35  Tarjeta de OT del PC: sólo el folio es enlace ......................... SIGUE VIGENTE   ot-table.tsx:158 (se resuelve con la corrección de MAN-06: el título pasa a ser el enlace de toda la tarjeta)
UI-TRV-7  Ternario de unidad en corrective-table.tsx ............................ SIGUE VIGENTE   corrective-table.tsx:117,160 (`unit === "km" ? "Odómetro" : "Horómetro"`)
UI-PAN-42 Cumplimiento de Preventivo en CrossFilterBars ......................... SIGUE VIGENTE   preventive-panel.tsx:176
UI-OT-2   Falta el botón «Cerrar y ver los cambios» ............................. SUSTANCIA RESUELTA  use-ot-action.ts:21-46 congela la versión y dice «La orden cambió mientras la tenías abierta…»; sólo falta el botón
No verificados en esta pasada: UI-NP-7 (2), UI-NP-9, UI-EQ-6, UI-FIC-6, UI-APP-13, UI-PAN-22, UI-APP-36, UI-TRV-13
```
Además, de la auditoría de simplificación del 30-11 siguen vigentes en HEAD: SIM-HIS-4 (dos botones por tarjeta del Historial en el teléfono: `history-table.tsx:144-154`, → MAN-06) y SIM-APP-9 (arriba).

**Impacto concreto:** ninguno nuevo; sirve para no volver a abrir lo ya resuelto y para priorizar los que siguen. UI-PAN-9 es el único que incumple una regla que las excepciones de tablero no relajan (la accionabilidad de las cifras).

**Corrección:** ver cada ID; para UI-PAN-9, que `correctiveStatBar`/`preventiveStatBar` acepten `href` por cifra (`SummaryStat.href`, ya soportado por `SummaryBar`) hacia el subconjunto del Historial/Registros que cuenta lo mismo.

**Novedad:** Ya reportado (los IDs de la tabla) — sigue vigente donde se indica

**Origen:** MAN-25

---

## 3. Plan de corrección

Orden de ataque: **(0)** autorización e integridad de datos, porque la prioridad de reglas de AGENTS.md las pone primero y no tienen que esperar al rediseño; **(1)** la capa compartida, porque cada arreglo ahí cierra decenas de rutas y evita que el mismo defecto reaparezca; **(2)** las interfaces de faena y los errores de lógica visibles, que son lo que más daña a quien opera; **(3)** el resto por área, al tocar cada pantalla. Cada paso indica su capa (`components/ui`, `components/layout`, `lib/`, `eslint.config.mjs`, o la pantalla). Los IDs entre paréntesis son hallazgos de la sección 2.

### 3.0 Antes de tocar la UI: autorización e integridad (servidor + pruebas PGlite)

1. **Techo de permisos en Usuarios** — UIUX-04 (quien tiene `admin:users` no puede darse roles ni permisos que no posee; rechazar la edición de la propia ficha) y UIUX-39 (mismo predicado de «usuario protegido» en la página y en las tres acciones). Capa: `app/(app)/admin/usuarios/actions.helpers.ts`, `lib/auth/admin-user-scope.ts`; la página sólo refleja.
2. **Rastro de auditoría** — UIUX-06 (suplencias: crear, extender y revocar con `recordAudit`) y UIUX-43 (punto de carga TAE, campañas de Prevención). Capa: `lib/services/*`, dentro de la transacción.
3. **Permisos de exportación** — UIUX-40 (el menú de Reportes se deriva del mismo mapa `TYPE_PERMISSIONS` que el servidor) y UIUX-41 (`warehouse:export` exigido también por la puerta genérica).
4. **Acciones exportadas** — UIUX-42 y UIUX-143 (sacar `persistDraft` de un archivo `"use server"`, borrar las acciones sin llamadores) y UIUX-38 (la meta de ralentí necesita alcance global o un permiso propio).
5. **Cabeceras de la vista previa de documentos** — UIUX-64: `frame-ancestors 'self'` y `X-Frame-Options: SAMEORIGIN` sólo para `/api/prevencion/documentacion/:id`, con prueba de cabeceras; hoy ninguna previsualización se pinta. Es configuración de seguridad (`proxy.ts`, `next.config.ts`), por eso va antes de la UI.

### 3.1 Capa compartida, en este orden

**A. Guardas que impiden la reincidencia (horas, no días).**
- UIUX-03: un test que falle si una `var(--color-*)` o `--shadow-*` usada no está definida, y corregir los 12 tokens. Es el defecto con más rutas por unidad de esfuerzo.
- UIUX-30, UIUX-35 y UIUX-259: ampliar `eslint.config.mjs` (fecha UTC en variable, `type="datetime-local|date|time"` fuera de `components/ui/date-*`, `text-[13px]`-style fuera de la escala, `function Field` fuera de `components/ui/field.tsx`, `bg-*-tint` + `text-*-ink` en `span`).
- UIUX-36, UIUX-142: extender `ui-primitives-no-literal-colors.test.ts` a `text-warning|signal|accent` sin `-ink` y a los literales de `lib/prevention/file-icon.ts`.
- UIUX-18: que la advertencia de `DataTable` por columna ordenable sin campo sea un error de prueba.

**B. Formularios y diálogos (`components/ui/`, `lib/hooks/`).** Es la causa de la mayor pérdida de trabajo del usuario en faena.
- UIUX-01 y UIUX-02: un único envoltorio de `<form action>` que (a) atrape el rechazo de red y lo muestre en el formulario, y (b) conserve los valores de los campos no controlados tras un rechazo del servidor (reponer `defaultValue` desde el estado devuelto). Migrar los ~45 formularios listados.
- UIUX-21: guarda de «cambios sin guardar» en `Dialog`/`Sheet` (opt-out explícito para los que no tienen entradas). Cierra los casos de Mantención, CPHS, TI y Administración.
- UIUX-26, UIUX-25 y UIUX-47: el error de operación en un componente de formulario con `role="alert"`; un solo `Field`; el textarea de `ConfirmDialog` con el borde de `Input`.
- UIUX-53: errores persistentes (hasta cerrarse) en vez de toasts de 5 s para operaciones de faena y de pago.

**C. Shell y navegación (`components/layout/`).**
- UIUX-45: un buscador de página en el teléfono (el filtro de la TopBar hoy es `hidden sm:flex`).
- UIUX-05: cajón de navegación como diálogo modal (`role`, foco dentro, Esc, `inert` detrás). UIUX-52: paleta de comandos con `combobox`/`listbox`.
- UIUX-16: una sola fuente de verdad para «qué ruta tiene qué buscador» (`ROUTES_WITH_OWN_SEARCH` + patrones + `FORM_ROUTE` derivados de un mapa por ruta) y un test que lo cruce con las páginas. Cierra los buscadores inertes, los dobles y los ausentes de Administración, Prevención, PDTP, Permisos, Combustibles y Flota.
- UIUX-151, UIUX-152, UIUX-145: alturas, doble «×» y atajos.
- UIUX-177: extraer a un hook compartido el `scrollIntoView` de `components/ui/tabs.tsx:21-26` y usarlo en `AjustesNav` (y en `SectionNav` por prevención); ocultar la pista en móvil.

**D. Listas y tablas (`components/ui/data-table*`, `components/ui/row-actions.tsx` nuevo).**
- UIUX-15: crear `RowActions` (menú «⋯», `aria-label="Acciones de <identidad>"`, «Eliminar» al final con `ConfirmDialog`) y migrar los ≥ 17 listados; con él se cierran UIUX-17 (acciones destructivas sin confirmación), UIUX-17 y buena parte de TB4. `CatalogRowActions` pasa a envolver el mismo menú. Corregir `DESIGN.md`/`AGENTS.md` donde citan `RowActions` y `ErrorState` que no existían (UIUX-149).
- UIUX-20: reemplazar las tablas montadas a mano por `TableRoot`/`DataTable` + `renderMobileCard` (TB6), empezando por Prevención y Combustibles, que se usan en faena. UIUX-32: tarjeta móvil = identidad + señal + dos datos.
- UIUX-19: sacar las columnas constantes de los contratos compartidos (`catalog-contract.ts`) y marcar sólo la fila anómala.
- UIUX-23: `VehicleIdentity` en todas las celdas de equipo.
- UIUX-44, UIUX-144, UIUX-153: «Columnas» operable con teclado y sin efecto vacío en móvil.
- UIUX-62: una prueba que falle cuando un `<Table>` no descienda de `TableRoot`/`DataTable` (el estado de cuenta de combustible desborda la página 29 px por eso). UIUX-63: `SectionCard` con `break-words [overflow-wrap:anywhere]` en la descripción (hoy un nombre de archivo largo desborda 55 px).

**E. Controles y blancos táctiles (`components/ui/`, `app/globals.css`).**
- UIUX-65: un primitivo `Disclosure` (`min-h-11`, marcador propio, foco) y una regla ESLint contra `<summary` suelto; hoy hay 103 hechos a mano y 25 rutas móviles con el cabezal bajo 44 px.
- UIUX-22 (`Checkbox`), UIUX-96 (`Switch`: 36×20 px y sin foco), UIUX-49 (opciones de `Select`, calendario, cajón), UIUX-50 (`@media (pointer: coarse)` en lugar de `sm:` para los tamaños), UIUX-46, UIUX-48, UIUX-54, UIUX-51.

**F. Estados (`components/ui/empty-state.tsx`, rutas).**
- UIUX-27 (estados vacíos a mano con CTA real), UIUX-31 (`loading.tsx` de Facturación y Bodega), UIUX-150, UIUX-146, UIUX-148, UIUX-03.

**G. Gráficos y tableros (`components/charts`, `components/dashboard`, `components/ui/summary-bar*`).**
- UIUX-55: sacar el `role="application"` con `tabindex` de recharts (`accessibilityLayer={false}` en el envoltorio de gráficos, ya hecho en 6 archivos) y extender `chart-guard.test.ts` para que lo detecte.
- UIUX-56 y UIUX-37: `ChartErrorBoundary` que reporte a Sentry (`reportBoundaryError`), ofrezca reintento y no prometa una tabla inexistente; `ChartFrame` con prop `data` para que todo gráfico del tablero tenga «Ver datos».
- UIUX-57 y UIUX-58: que `layoutPresentSlots` use la misma condición que el `return null` de cada gráfico (una sola función por gráfico), y que los mensuales marquen el mes en curso y distingan «sin dato» de 0 (relacionado con UIUX-09).
- UIUX-154: `SummaryBar` no debe deducir el tono del texto con `parseFloat` (un monto con `$` sale como cero): pasar el número y formatear dentro.
- UIUX-59, UIUX-155, UIUX-157: contraste de relleno de series `signal`/`warning` y de `DebtAgingChart`, y medirlos en `design-tokens-contrast.test.ts`.
- UIUX-160: `lazyChart` para toda pantalla con gráficos, no sólo los tableros.

### 3.2 Por área, lo que más daña primero

1. **Interfaces de faena y mala conectividad.** UIUX-10 (TAE sin tiempo límite de red), UIUX-13 (`/reportar-incidente` bloqueado sin red), UIUX-14 (PPA con la respuesta elegida ilegible), UIUX-124, UIUX-125, UIUX-88 (carga pendiente sin reintento), UIUX-95 (conductor «Verificado» heredado de la carga anterior), UIUX-106 (la app del mecánico dice «necesitas señal» cuando sólo hay lentitud), UIUX-131 y UIUX-253, UIUX-60 (descartar datos sin enviar), UIUX-83, UIUX-85, UIUX-86.
2. **Cifras y estados que dicen algo falso.** UIUX-08 (enlaces «OC emitidas» a una bandeja que no las lista), UIUX-07 (resueltos «vencidos»), UIUX-09 (mes en curso como caída a 0), UIUX-12 (PDTP sin salida con programa en borrador), UIUX-116, UIUX-118, UIUX-72 (folio GDI «Año 0»), UIUX-11 (registrar pago sin decir el efecto), UIUX-97, UIUX-80 (contraseña con espacios).
3. **Administración y Adquisiciones/Facturación**, 4. **Bodega, TI, Flota**, 5. **Combustibles**, 6. **Mantención**, 7. **Prevención**: ver 3.3 para lo que queda por módulo; el orden dentro de cada uno es el de severidad.


### 3.3 Resto de hallazgos por área (los que el plan de arriba no nombra)

Se atacan al tocar su pantalla, en el orden de severidad; los de una misma causa raíz ya quedaron agrupados arriba.

- **Autorización visible:** Informational: UIUX-257
- **Primitivos compartidos:** Low: UIUX-147
- **Gráficos y tableros compartidos:** Low: UIUX-156, UIUX-158, UIUX-159, UIUX-161, UIUX-162, UIUX-163, UIUX-164 · Informational: UIUX-258
- **Escaneos transversales del repo:** Medium: UIUX-28, UIUX-61 · Low: UIUX-137, UIUX-139, UIUX-140, UIUX-141, UIUX-165, UIUX-166, UIUX-167, UIUX-168, UIUX-169, UIUX-170, UIUX-171, UIUX-172, UIUX-173, UIUX-174, UIUX-175
- **Medición de ejecución del agente principal:** Low: UIUX-176, UIUX-178
- **Administración y shell:** Medium: UIUX-33, UIUX-34, UIUX-66, UIUX-67, UIUX-68, UIUX-69, UIUX-70, UIUX-71 · Low: UIUX-179, UIUX-180, UIUX-181, UIUX-182, UIUX-183, UIUX-184, UIUX-185
- **Adquisiciones, Facturación, tableros y autenticación:** Medium: UIUX-73, UIUX-74, UIUX-75, UIUX-76, UIUX-77, UIUX-78, UIUX-79, UIUX-81, UIUX-82 · Low: UIUX-138, UIUX-186, UIUX-187, UIUX-188, UIUX-189, UIUX-190, UIUX-191, UIUX-192, UIUX-193, UIUX-194, UIUX-195
- **Bodega, TI, Flota y Control operacional:** Medium: UIUX-84, UIUX-87 · Low: UIUX-196, UIUX-197, UIUX-198, UIUX-199, UIUX-200, UIUX-201, UIUX-202, UIUX-203, UIUX-204, UIUX-205, UIUX-206, UIUX-207, UIUX-208
- **Combustibles (ajustes, fuentes, TAE):** Medium: UIUX-89, UIUX-90, UIUX-91, UIUX-92, UIUX-93, UIUX-94 · Low: UIUX-209, UIUX-210, UIUX-211, UIUX-212, UIUX-213
- **Combustibles (resto):** Medium: UIUX-98, UIUX-99, UIUX-100, UIUX-101, UIUX-102, UIUX-103, UIUX-104 · Low: UIUX-214, UIUX-215, UIUX-216, UIUX-217, UIUX-218, UIUX-219, UIUX-220, UIUX-221, UIUX-222, UIUX-223, UIUX-224
- **Mantención y PWA del mecánico:** Medium: UIUX-105, UIUX-107, UIUX-108, UIUX-109, UIUX-110 · Low: UIUX-225, UIUX-226, UIUX-227, UIUX-228, UIUX-229, UIUX-230, UIUX-231, UIUX-232, UIUX-233, UIUX-234, UIUX-235, UIUX-236, UIUX-237 · Informational: UIUX-260
- **Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos):** Medium: UIUX-111, UIUX-112, UIUX-113, UIUX-114, UIUX-115, UIUX-117, UIUX-119, UIUX-120, UIUX-121, UIUX-122, UIUX-123 · Low: UIUX-238, UIUX-239, UIUX-240, UIUX-241, UIUX-242, UIUX-243, UIUX-244, UIUX-245, UIUX-246, UIUX-247, UIUX-248
- **Prevención 2 (resto, formularios públicos):** Medium: UIUX-24, UIUX-29, UIUX-126, UIUX-127, UIUX-128, UIUX-129, UIUX-130, UIUX-132, UIUX-133, UIUX-134, UIUX-135, UIUX-136 · Low: UIUX-249, UIUX-250, UIUX-251, UIUX-252, UIUX-254, UIUX-255, UIUX-256

## Apéndice A — Correspondencia con los IDs de los agentes

| ID | Origen (agente · ID) | Área |
|---|---|---|
| UIUX-01 | OPE-01, ADQ-27 | Bodega, TI, Flota y Control operacional |
| UIUX-02 | OPE-02, ADM-02, CMB2-09 | Bodega, TI, Flota y Control operacional |
| UIUX-03 | SCN-08, PV1-03, PV2-05, ADM-25, PRI-20 | Escaneos transversales del repo |
| UIUX-04 | AUT-01 | Autorización visible |
| UIUX-05 | PRI-02 | Primitivos compartidos |
| UIUX-06 | ADM-01 | Administración y shell |
| UIUX-07 | ADM-16 | Administración y shell |
| UIUX-08 | ADQ-01 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-09 | ADQ-21 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-10 | CMB1-01 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-11 | CMB2-13 | Combustibles (resto) |
| UIUX-12 | PV1-02 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-13 | PV2-01 | Prevención 2 (resto, formularios públicos) |
| UIUX-14 | PV2-02 | Prevención 2 (resto, formularios públicos) |
| UIUX-15 | PRI-07, SCN-13, SCN-37, ADM-11, ADQ-04, ADQ-05, CMB1-06, CMB2-03, OPE-07, PV1-07, PV2-28 | Primitivos compartidos |
| UIUX-16 | PRI-16, ADM-13, ADQ-07, PV1-01, PV2-06, SCN-28, OPE-06, CMB1-10, CMB2-02 | Primitivos compartidos |
| UIUX-17 | SCN-24, ADM-10, CMB1-04, CMB1-07, PV2-19, ADM-09, ADM-19, ADM-20, OPE-03 | Escaneos transversales del repo |
| UIUX-18 | PRI-06, SCN-35, ADM-18 | Primitivos compartidos |
| UIUX-19 | SCN-36, ADM-12, OPE-05, OPE-26, ADQ-22, CMB1-15, CMB2-04, MAN-11, MAN-18, MAN-14 | Escaneos transversales del repo |
| UIUX-20 | SCN-17, SCN-15, SCN-16, ADM-24, ADM-14, ADQ-12, OPE-11, PV2-07 | Escaneos transversales del repo |
| UIUX-21 | PRI-13, MAN-07, PV2-27, OPE-14 | Primitivos compartidos |
| UIUX-22 | CMB2-25, MAN-13 | Combustibles (resto) |
| UIUX-23 | CMB2-05, CMB1-08, OPE-10, ADM-23, CMB2-29 | Combustibles (resto) |
| UIUX-24 | PV2-09, ADQ-13 | Prevención 2 (resto, formularios públicos) |
| UIUX-25 | ADQ-17, SCN-14, CMB2-11, CMB1-12, SCN-38, ADM-21, ADM-22 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-26 | PV2-08, ADM-31 | Prevención 2 (resto, formularios públicos) |
| UIUX-27 | SCN-21, PV1-06, PV2-36, PV1-26 | Escaneos transversales del repo |
| UIUX-28 | SCN-18, OPE-15, PV2-12, PV1-05 | Escaneos transversales del repo |
| UIUX-29 | PV2-13, PV1-16 | Prevención 2 (resto, formularios públicos) |
| UIUX-30 | SCN-03, OPE-20 | Escaneos transversales del repo |
| UIUX-31 | SCN-32, ADM-33, OPE-17 | Escaneos transversales del repo |
| UIUX-32 | OPE-24, ADQ-06, MAN-06 | Bodega, TI, Flota y Control operacional |
| UIUX-33 | ADM-26, SCN-39, ADM-05, ADM-37 | Administración y shell |
| UIUX-34 | ADM-07, SCN-23 | Administración y shell |
| UIUX-35 | SCN-01, PV1-12 | Escaneos transversales del repo |
| UIUX-36 | SCN-09, ADM-32 | Escaneos transversales del repo |
| UIUX-37 | GRF-03, CMB2-28 | Gráficos y tableros compartidos |
| UIUX-38 | AUT-02 | Autorización visible |
| UIUX-39 | AUT-03 | Autorización visible |
| UIUX-40 | AUT-04 | Autorización visible |
| UIUX-41 | AUT-05 | Autorización visible |
| UIUX-42 | AUT-06 | Autorización visible |
| UIUX-43 | AUT-08 | Autorización visible |
| UIUX-44 | PRI-01 | Primitivos compartidos |
| UIUX-45 | PRI-03 | Primitivos compartidos |
| UIUX-46 | PRI-04 | Primitivos compartidos |
| UIUX-47 | PRI-05 | Primitivos compartidos |
| UIUX-48 | PRI-08 | Primitivos compartidos |
| UIUX-49 | PRI-10 | Primitivos compartidos |
| UIUX-50 | PRI-11 | Primitivos compartidos |
| UIUX-51 | PRI-12 | Primitivos compartidos |
| UIUX-52 | PRI-14 | Primitivos compartidos |
| UIUX-53 | PRI-15 | Primitivos compartidos |
| UIUX-54 | PRI-18 | Primitivos compartidos |
| UIUX-55 | GRF-01 | Gráficos y tableros compartidos |
| UIUX-56 | GRF-02 | Gráficos y tableros compartidos |
| UIUX-57 | GRF-04 | Gráficos y tableros compartidos |
| UIUX-58 | GRF-05 | Gráficos y tableros compartidos |
| UIUX-59 | GRF-07 | Gráficos y tableros compartidos |
| UIUX-60 | SCN-25 | Escaneos transversales del repo |
| UIUX-61 | SCN-26 | Escaneos transversales del repo |
| UIUX-62 | PRC-03 | Medición de ejecución del agente principal |
| UIUX-63 | PRC-04 | Medición de ejecución del agente principal |
| UIUX-64 | PRC-05 | Medición de ejecución del agente principal |
| UIUX-65 | PRC-07 | Medición de ejecución del agente principal |
| UIUX-66 | ADM-03 | Administración y shell |
| UIUX-67 | ADM-04 | Administración y shell |
| UIUX-68 | ADM-06 | Administración y shell |
| UIUX-69 | ADM-08 | Administración y shell |
| UIUX-70 | ADM-15 | Administración y shell |
| UIUX-71 | ADM-17 | Administración y shell |
| UIUX-72 | ADM-38 | Administración y shell |
| UIUX-73 | ADQ-02 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-74 | ADQ-03 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-75 | ADQ-08 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-76 | ADQ-09 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-77 | ADQ-10 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-78 | ADQ-11 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-79 | ADQ-14 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-80 | ADQ-15 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-81 | ADQ-18 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-82 | ADQ-23 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-83 | OPE-04 | Bodega, TI, Flota y Control operacional |
| UIUX-84 | OPE-08 | Bodega, TI, Flota y Control operacional |
| UIUX-85 | OPE-21 | Bodega, TI, Flota y Control operacional |
| UIUX-86 | OPE-30 | Bodega, TI, Flota y Control operacional |
| UIUX-87 | OPE-32 | Bodega, TI, Flota y Control operacional |
| UIUX-88 | CMB1-02 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-89 | CMB1-03 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-90 | CMB1-05 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-91 | CMB1-09 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-92 | CMB1-11 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-93 | CMB1-14 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-94 | CMB1-16 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-95 | CMB1-17 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-96 | CMB1-22 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-97 | CMB2-01 | Combustibles (resto) |
| UIUX-98 | CMB2-10 | Combustibles (resto) |
| UIUX-99 | CMB2-15 | Combustibles (resto) |
| UIUX-100 | CMB2-16 | Combustibles (resto) |
| UIUX-101 | CMB2-20 | Combustibles (resto) |
| UIUX-102 | CMB2-21 | Combustibles (resto) |
| UIUX-103 | CMB2-26 | Combustibles (resto) |
| UIUX-104 | CMB2-27 | Combustibles (resto) |
| UIUX-105 | MAN-01 | Mantención y PWA del mecánico |
| UIUX-106 | MAN-02 | Mantención y PWA del mecánico |
| UIUX-107 | MAN-03 | Mantención y PWA del mecánico |
| UIUX-108 | MAN-15 | Mantención y PWA del mecánico |
| UIUX-109 | MAN-17 | Mantención y PWA del mecánico |
| UIUX-110 | MAN-19 | Mantención y PWA del mecánico |
| UIUX-111 | PV1-04 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-112 | PV1-08 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-113 | PV1-09 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-114 | PV1-11 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-115 | PV1-13 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-116 | PV1-15 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-117 | PV1-18 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-118 | PV1-19 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-119 | PV1-21 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-120 | PV1-25 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-121 | PV1-27 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-122 | PV1-32 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-123 | PV1-33 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-124 | PV2-03 | Prevención 2 (resto, formularios públicos) |
| UIUX-125 | PV2-04 | Prevención 2 (resto, formularios públicos) |
| UIUX-126 | PV2-10 | Prevención 2 (resto, formularios públicos) |
| UIUX-127 | PV2-11 | Prevención 2 (resto, formularios públicos) |
| UIUX-128 | PV2-14 | Prevención 2 (resto, formularios públicos) |
| UIUX-129 | PV2-15 | Prevención 2 (resto, formularios públicos) |
| UIUX-130 | PV2-16 | Prevención 2 (resto, formularios públicos) |
| UIUX-131 | PV2-18 | Prevención 2 (resto, formularios públicos) |
| UIUX-132 | PV2-23 | Prevención 2 (resto, formularios públicos) |
| UIUX-133 | PV2-24 | Prevención 2 (resto, formularios públicos) |
| UIUX-134 | PV2-31 | Prevención 2 (resto, formularios públicos) |
| UIUX-135 | PV2-32 | Prevención 2 (resto, formularios públicos) |
| UIUX-136 | PV2-34 | Prevención 2 (resto, formularios públicos) |
| UIUX-137 | SCN-19, ADQ-20 | Escaneos transversales del repo |
| UIUX-138 | ADQ-29, PV1-35 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-139 | SCN-20, PV2-17 | Escaneos transversales del repo |
| UIUX-140 | SCN-34, CMB1-21 | Escaneos transversales del repo |
| UIUX-141 | SCN-30, PV1-10 | Escaneos transversales del repo |
| UIUX-142 | SCN-11, PV2-21 | Escaneos transversales del repo |
| UIUX-143 | AUT-07 | Autorización visible |
| UIUX-144 | PRI-09 | Primitivos compartidos |
| UIUX-145 | PRI-17 | Primitivos compartidos |
| UIUX-146 | PRI-19 | Primitivos compartidos |
| UIUX-147 | PRI-21 | Primitivos compartidos |
| UIUX-148 | PRI-22 | Primitivos compartidos |
| UIUX-149 | PRI-23 | Primitivos compartidos |
| UIUX-150 | PRI-24 | Primitivos compartidos |
| UIUX-151 | PRI-25 | Primitivos compartidos |
| UIUX-152 | PRI-26 | Primitivos compartidos |
| UIUX-153 | PRI-27 | Primitivos compartidos |
| UIUX-154 | GRF-06 | Gráficos y tableros compartidos |
| UIUX-155 | GRF-08 | Gráficos y tableros compartidos |
| UIUX-156 | GRF-09 | Gráficos y tableros compartidos |
| UIUX-157 | GRF-10 | Gráficos y tableros compartidos |
| UIUX-158 | GRF-11 | Gráficos y tableros compartidos |
| UIUX-159 | GRF-12 | Gráficos y tableros compartidos |
| UIUX-160 | GRF-13 | Gráficos y tableros compartidos |
| UIUX-161 | GRF-14 | Gráficos y tableros compartidos |
| UIUX-162 | GRF-15 | Gráficos y tableros compartidos |
| UIUX-163 | GRF-16 | Gráficos y tableros compartidos |
| UIUX-164 | GRF-17 | Gráficos y tableros compartidos |
| UIUX-165 | SCN-02 | Escaneos transversales del repo |
| UIUX-166 | SCN-04 | Escaneos transversales del repo |
| UIUX-167 | SCN-06 | Escaneos transversales del repo |
| UIUX-168 | SCN-07 | Escaneos transversales del repo |
| UIUX-169 | SCN-10 | Escaneos transversales del repo |
| UIUX-170 | SCN-12 | Escaneos transversales del repo |
| UIUX-171 | SCN-22 | Escaneos transversales del repo |
| UIUX-172 | SCN-27 | Escaneos transversales del repo |
| UIUX-173 | SCN-29 | Escaneos transversales del repo |
| UIUX-174 | SCN-31 | Escaneos transversales del repo |
| UIUX-175 | SCN-33 | Escaneos transversales del repo |
| UIUX-176 | PRC-01 | Medición de ejecución del agente principal |
| UIUX-177 | PRC-02 | Medición de ejecución del agente principal |
| UIUX-178 | PRC-06 | Medición de ejecución del agente principal |
| UIUX-179 | ADM-27 | Administración y shell |
| UIUX-180 | ADM-28 | Administración y shell |
| UIUX-181 | ADM-29 | Administración y shell |
| UIUX-182 | ADM-30 | Administración y shell |
| UIUX-183 | ADM-34 | Administración y shell |
| UIUX-184 | ADM-35 | Administración y shell |
| UIUX-185 | ADM-36 | Administración y shell |
| UIUX-186 | ADQ-16 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-187 | ADQ-19 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-188 | ADQ-24 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-189 | ADQ-25 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-190 | ADQ-26 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-191 | ADQ-28 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-192 | ADQ-30 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-193 | ADQ-31 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-194 | ADQ-32 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-195 | ADQ-33 | Adquisiciones, Facturación, tableros y autenticación |
| UIUX-196 | OPE-09 | Bodega, TI, Flota y Control operacional |
| UIUX-197 | OPE-12 | Bodega, TI, Flota y Control operacional |
| UIUX-198 | OPE-13 | Bodega, TI, Flota y Control operacional |
| UIUX-199 | OPE-16 | Bodega, TI, Flota y Control operacional |
| UIUX-200 | OPE-18 | Bodega, TI, Flota y Control operacional |
| UIUX-201 | OPE-19 | Bodega, TI, Flota y Control operacional |
| UIUX-202 | OPE-22 | Bodega, TI, Flota y Control operacional |
| UIUX-203 | OPE-23 | Bodega, TI, Flota y Control operacional |
| UIUX-204 | OPE-25 | Bodega, TI, Flota y Control operacional |
| UIUX-205 | OPE-27 | Bodega, TI, Flota y Control operacional |
| UIUX-206 | OPE-28 | Bodega, TI, Flota y Control operacional |
| UIUX-207 | OPE-29 | Bodega, TI, Flota y Control operacional |
| UIUX-208 | OPE-31 | Bodega, TI, Flota y Control operacional |
| UIUX-209 | CMB1-13 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-210 | CMB1-18 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-211 | CMB1-19 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-212 | CMB1-20 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-213 | CMB1-23 | Combustibles (ajustes, fuentes, TAE) |
| UIUX-214 | CMB2-06 | Combustibles (resto) |
| UIUX-215 | CMB2-07 | Combustibles (resto) |
| UIUX-216 | CMB2-08 | Combustibles (resto) |
| UIUX-217 | CMB2-12 | Combustibles (resto) |
| UIUX-218 | CMB2-14 | Combustibles (resto) |
| UIUX-219 | CMB2-17 | Combustibles (resto) |
| UIUX-220 | CMB2-18 | Combustibles (resto) |
| UIUX-221 | CMB2-19 | Combustibles (resto) |
| UIUX-222 | CMB2-22 | Combustibles (resto) |
| UIUX-223 | CMB2-23 | Combustibles (resto) |
| UIUX-224 | CMB2-24 | Combustibles (resto) |
| UIUX-225 | MAN-04 | Mantención y PWA del mecánico |
| UIUX-226 | MAN-05 | Mantención y PWA del mecánico |
| UIUX-227 | MAN-08 | Mantención y PWA del mecánico |
| UIUX-228 | MAN-09 | Mantención y PWA del mecánico |
| UIUX-229 | MAN-10 | Mantención y PWA del mecánico |
| UIUX-230 | MAN-12 | Mantención y PWA del mecánico |
| UIUX-231 | MAN-16 | Mantención y PWA del mecánico |
| UIUX-232 | MAN-20 | Mantención y PWA del mecánico |
| UIUX-233 | MAN-21 | Mantención y PWA del mecánico |
| UIUX-234 | MAN-22 | Mantención y PWA del mecánico |
| UIUX-235 | MAN-23 | Mantención y PWA del mecánico |
| UIUX-236 | MAN-24 | Mantención y PWA del mecánico |
| UIUX-237 | MAN-26 | Mantención y PWA del mecánico |
| UIUX-238 | PV1-14 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-239 | PV1-17 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-240 | PV1-20 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-241 | PV1-22 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-242 | PV1-23 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-243 | PV1-24 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-244 | PV1-28 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-245 | PV1-29 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-246 | PV1-30 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-247 | PV1-31 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-248 | PV1-34 | Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos) |
| UIUX-249 | PV2-20 | Prevención 2 (resto, formularios públicos) |
| UIUX-250 | PV2-22 | Prevención 2 (resto, formularios públicos) |
| UIUX-251 | PV2-25 | Prevención 2 (resto, formularios públicos) |
| UIUX-252 | PV2-26 | Prevención 2 (resto, formularios públicos) |
| UIUX-253 | PV2-29 | Prevención 2 (resto, formularios públicos) |
| UIUX-254 | PV2-30 | Prevención 2 (resto, formularios públicos) |
| UIUX-255 | PV2-33 | Prevención 2 (resto, formularios públicos) |
| UIUX-256 | PV2-35 | Prevención 2 (resto, formularios públicos) |
| UIUX-257 | AUT-09 | Autorización visible |
| UIUX-258 | GRF-18 | Gráficos y tableros compartidos |
| UIUX-259 | SCN-05 | Escaneos transversales del repo |
| UIUX-260 | MAN-25 | Mantención y PWA del mecánico |

## Apéndice B — Escaneos sin hallazgo y límites declarados por los agentes

Material que los agentes dejaron junto a sus hallazgos y que no es un hallazgo: resultados de escaneos sin incumplimientos, cierres de cobertura y límites de cada pasada. Se conserva porque delimita lo que se verificó; los IDs de agente se traducen con el Apéndice A.

### Administración y shell

#### Límites de esta pasada
- El servidor de auditoría (:3180) llegó a carga ~52 por el rastreo en paralelo: las rutas dinámicas (`/admin/equipos/[id]`, `/admin/faenas/[id]`, `/admin/productos/[id]`, `/admin/productos/importar/[batchId]`, `/admin/inventario-faena/[id]`, `/admin/contenedores/[id]`), `/soporte/[id]`, `/soporte/nuevo`, `/perfil`, `/pendientes` y `/forbidden` se auditaron sólo por código (ver `ADM-cobertura.tsv`). `/admin/contenedores/[id]` además no tiene datos (`prevention_containers` vacío).
- `crawl.ndjson` sólo traía filas de administrador/escritorio de rutas estáticas: no hubo datos de móvil, de otros roles ni de rutas dinámicas; las mediciones móviles (3 rutas) son propias.
- Único envío de formulario: «Guardar configuración» en `/admin/configuracion` con la razón social en blanco; el servidor lo rechazó por validación antes de escribir (sin cambios en la base). Un primer intento con correo inválido lo detuvo la validación nativa del navegador (mensaje en inglés del propio navegador) y no llegó al servidor.
- Todo lo demás se abrió sin confirmar (diálogos de roles, folios y suplencias sólo para verlos).

### Escaneos transversales del repo

#### Escaneo 2 — Tipografía (A6 / DESIGN.md §Tipografía)

Resultados limpios (sin hallazgo): `uppercase` en clases: 3 (todas con `eslint-disable` justificado, ver SCN-05); `text-[9px]`/`text-[10px]`: 0; `tracking-wider|widest`: 0; `italic`: 0; `font-extrabold|black|[700+]`: 0; `font-mono` sobre rótulos o insignias de palabra: 0 de 975 usos (los pills con mono llevan cifras: `nav-rows.tsx:19`, `saved-views.tsx:45`); `value={String(n)}` en `KpiCard|SummaryBar|HeroKpiCard`: 0 (los 14 valores no numéricos que reciben formatean con `formatCLP/formatQty/formatPercent`); `text-transform`/`letter-spacing`/`font-weight: 700` en `app/globals.css`: 0.

### Escaneos transversales del repo

#### Escaneos sin hallazgo (verificados)

| Escaneo | Resultado |
|---|---|
| `uppercase` / `text-[9|10px]` / `tracking-wider|widest` / `italic` / peso ≥ 700 (excepto marca) | 0 incumplimientos (3 `uppercase` justificados) |
| `value={String(n)}` en `KpiCard`/`SummaryBar`/`HeroKpiCard` | 0 |
| `shadow-*` sobre bloques de tablero (`/dashboard`, Indicadores, Paneles) | 0 (1 comentario) |
| `className="rounded-none border-0"` sobre tablas | 0 |
| `window.confirm/alert/prompt`; `<select>` nativo; `form-kit` | 0 |
| Exportaciones CSV | 0 |
| `<img>` sin `alt`; `tabIndex` positivo; `<a href="#">` | 0 |
| `<main>` anidado; wrappers con padding alrededor de `PageContainer` | 0 |
| Páginas sin `PageHeader`/`PageContainer` (238 con UI) | 0 |
| Botones de sólo ícono sin nombre accesible (104) | 0 (1 sólo con `title`, SCN-31) |
| `Suspense` sin `fallback` | 0 |
| Celdas de vehículo armadas a mano (código + patente) | 2 archivos con columnas separadas (`fuentes/archivos/[tipo]/[id]/planilla-detail.tsx:160`, `tarjeta-detail.tsx:113`), tablas de archivo de proveedor; no se reportan |

---

#### Escaneo 10 — Agregados de ejecución sobre `crawl.ndjson` (superado)

El agente leyó una instantánea del rastreo a medio camino (118 filas, sólo administrador en escritorio) y concluyó con cero en varias heurísticas. **Esa conclusión no vale con los datos completos:** el rastreo terminó con 269 de 269 rutas resolubles por rol y viewport, y `axe`, el desborde, los blancos táctiles y la consola sí tienen resultados; se reportan en la sección 2 (por ejemplo UIUX-178 por `dlitem`, UIUX-65 por los `<summary>` bajo 44 px, UIUX-62 y UIUX-63 por los desbordes de página en móvil, UIUX-64 por la vista previa de documentos bloqueada) y los agregados están en `qa/reports/uiux-2026-12-03/data/aggregate.json`.

Se mantiene lo que sí es válido, los falsos positivos del rastreador que el agente verificó en código: `unlabeledInputs` = 12 `select` ocultos de Radix (`aria-hidden`, no son controles); `unnamedControls` en `/analitica` (enlaces dentro de tablas «Ver datos» cerradas con texto) y los `combobox#copec-empty-channel/product` (tienen `<label for>` en `copec-sync-status.tsx:371,378`); consola `[storage/cloudreve] no se pudo descifrar…` (dato del entorno mock, no de la UI).

### Escaneos transversales del repo

#### Cierre de cobertura

- Rastreo: sólo `admin/desktop` disponible (118/317 rutas) al cerrar; ningún agregado por rol ni móvil. Los escaneos 1–9 son estáticos sobre todo el repo y no dependen del rastreo.
- Verificaciones en ejecución propias: contraste del chip activo de `HeaderSignals` y celdas transparentes de las fichas de Prevención (SCN-08); `datetime-local` nativo en el alta de permisos (SCN-01); doble buscador de `/admin/contenedores` (SCN-28, vía crawl); SCN-34 a SCN-39 salen del rastreo.
- Sin verificar en ejecución (sólo estático): SCN-17 (requiere las filas móviles del rastreo), SCN-23 (visor de evidencia; el de folios lo ve ADM en captura), SCN-24, SCN-25, SCN-26 y SCN-31. El servidor de desarrollo estuvo saturado por el rastreo (varias cargas agotaron 120–150 s), así que no se intentaron más recorridos con diálogos.
