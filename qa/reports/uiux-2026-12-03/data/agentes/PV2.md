# PV2 — Prevención (parte 2): UI/UX, interfaces de faena y públicas

Alcance: 41 rutas de `PV2.tsv`. Base de la auditoría funcional previa: `AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md` (marcada «Ya reportado» sólo cuando el MISMO defecto está descrito).
Capturas en `qa/reports/uiux-2026-12-03/PV2-*.png`.

### PV2-01 — /reportar-incidente: si la red falla, el botón queda bloqueado para siempre y no se avisa nada
Severidad: High
Regla: UI Audit Checklist «mutation success/error feedback»; interfaces de faena (mala conectividad y reintento: nada se pierde, el usuario sabe qué pasó)
Rutas: /reportar-incidente (pública, la usa el trabajador de faena desde el teléfono)
Archivo: app/(public)/reportar-incidente/report-form.tsx:30-46 y :99
Evidencia: [ejecución] En móvil 390 px, con el formulario completo y `context.setOffline(true)`, al pulsar «Enviar reporte» la consola da `PAGEERROR Failed to fetch`, el botón queda `disabled=true` indefinidamente, no hay ningún `role="alert"` ni texto de error (el texto tecleado sí se conserva). Captura `qa/reports/uiux-2026-12-03/PV2-publico-reportar-offline-mobile.png`.
```
setPending(true)
const response = await submitPublicIncidentReportAction({...})   // lanza TypeError si no hay red
setPending(false)            // nunca se ejecuta
setResult(response)
```
Impacto: quien reporta un casi-accidente en un patio con mala señal (el caso de uso del canal) ve un botón muerto sin explicación; no hay reintento ni cola (a diferencia de `/prevencion/incidentes/reportar` y `/ppa`, que sí encolan), así que lo más probable es que abandone o recargue y pierda el relato. El canal anónimo es justamente el que no puede apoyarse en un mando que lo repita.
Corrección: envolver el envío en `try/catch/finally`, devolver `setResult({ok:false, message:"Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo."})` y re-habilitar el botón; mejor aún, usar `useOperation` (ya traduce la falla de red a `offline`) y ofrecer guardar el borrador en `localStorage` hasta que vuelva la señal. Exigir un texto de ayuda cuando el botón está deshabilitado por no elegir faena (hoy no dice por qué).
Novedad: Nuevo

### PV2-02 — PPA público: la respuesta elegida («Sí»/«No») se pinta verde oscuro sobre verde oscuro (1,97:1)
Severidad: High
Regla: WCAG 2.2 1.4.3 (contraste de texto 4,5:1); app/AGENTS.md regla 8 (nunca un token inventado como texto sobre `--color-primary`: «el peor bug de contraste de la plataforma»)
Rutas: /ppa (pasos 2 y 3: ¿cambio?, ¿peligro sin controlar?, ¿es seguro comenzar?)
Archivo: app/(public)/ppa/ppa-form-sino.tsx:31
Evidencia: [ejecución] `text-[var(--color-primary-ink,white)]` sobre `bg-[var(--color-primary)]`: `--color-primary-ink` SÍ existe (`oklch(0.230 0.090 166)`, texto oscuro «sobre menta»), así que el fallback `white` nunca se usa. Computado en el botón seleccionado: fondo `lab(33.4 -34.2 8.9)`, texto `lab(11.9 -30.7 8.3)` = 1,97:1 (blanco sobre ese verde mediría 8,09:1). Captura `qa/reports/uiux-2026-12-03/PV2-ppa-paso2-mobile.png` (el «No» elegido casi no se lee).
Impacto: el trabajador responde la pregunta que decide si se detiene el trabajo y no puede leer cuál marcó; con sol o guantes es ilegible. Sólo la rama «peligro» (rojo + blanco) está bien.
Corrección: `text-white` (o `text-[var(--color-on-primary)]` si existe) en la rama no-peligro, igual que `Button variant="primary"`; añadir un ícono de check al elegido para no depender sólo del color.
Novedad: Nuevo

### PV2-03 — PPA público: sin red, «Verificar RUT» falla con un mensaje genérico y nada guía a la identificación manual
Severidad: Medium
Regla: interfaces de faena (mala conectividad: estados de error con salida); UI Audit Checklist «mutation success/error feedback»
Rutas: /ppa (paso 1)
Archivo: app/(public)/ppa/ppa-form-steps.tsx:81-102 y :148-154; lib/hooks/use-rut-identity.ts:77-80; components/pwa/offline-banner.tsx:43
Evidencia: [ejecución] Móvil, `setOffline(true)`, RUT `12345678-5` + «Verificar» → único aviso: toast «Error al buscar el trabajador.». El banner dice «Sin conexión: tu PPA se guardará y enviará automáticamente», pero `nextStep()` exige trabajador verificado o nombre manual, así que el trabajador queda atascado en el paso 1 sin saber que debe pulsar «No estoy en la lista (identificación manual)». Captura `qa/reports/uiux-2026-12-03/PV2-ppa-offline-rut-mobile.png`.
Impacto: la promesa «Funciona sin conexión a internet» del encabezado se rompe en el primer paso justo en el escenario offline; el trabajador sin señal cree que el formulario está roto. Además el RUT pide «sin puntos, con guion» y no formatea por el usuario.
Corrección: en `useRutIdentity`/`PpaIdentityStep`, si `!online` mostrar bajo el campo «Sin conexión: no podemos verificar tu RUT. Usa «Identificación manual»; tu PPA quedará pendiente de validación», o conmutar solo a modo manual; normalizar el RUT al escribir (puntos y guion automáticos, `inputMode="text"`, `autoComplete="off"`).
Novedad: Nuevo

### PV2-04 — Formularios públicos de faena con blancos de 19–24 px en vez de ≥ 44 px
Severidad: Medium
Regla: DESIGN.md § Accesibilidad («targets táctiles de 44×44 px en mobile»); WCAG 2.2 2.5.8; interfaces de faena (guantes)
Rutas: /ppa (paso 1 y 2), /ppa/result/[token] (estática: requiere token), /acuse/... (estática)
Archivo: app/(public)/ppa/ppa-form-steps.tsx:148-154 (botón «No estoy en la lista», sólo texto subrayado) y :247-252 (8 casillas de controles); components/ui/checkbox.tsx:26-35 (`min-h-6`, casilla 16 px); app/(public)/ppa/result/[token]/page.tsx:115-117 (enlace «Realizar otro PPA»)
Evidencia: [ejecución] Móvil 390 px: botón «No estoy en la lista…» 228×19 px; las 8 filas de «¿Tengo todos los controles implementados?» miden 324×24 px, separadas por 8 px; casilla 16×16. Captura `PV2-ppa-paso2-mobile.png`.
Impacto: tocar la casilla equivocada entre filas de 24 px, con guantes, es lo normal; es la lista que decide si el trabajo parte («controles mínimos»). El atajo manual (única salida cuando el trabajador no está en la lista) es el enlace más difícil de acertar.
Corrección: en el primitivo `Checkbox` una variante `touch` (o `min-h-11` bajo `sm`) y usarla en los formularios públicos; el botón manual como `Button variant="ghost"` de ancho completo; el enlace del resultado como `Button asChild variant="secondary"`.
Novedad: Nuevo

### PV2-05 — `--color-surface-1` no existe: 16 usos pintan transparente (franjas grises en las fichas de detalle)
Severidad: Medium
Regla: DESIGN.md § Color («Nunca hardcodear; siempre var(--color-*) del tema»: el token no está en `@theme`); app/AGENTS.md regla 8
Rutas: /prevencion/emergencias/[planId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/cphs/[committeeId], /prevencion/cphs/[committeeId]/certificacion, /prevencion/faenas/[worksiteId], /ppa (SiNo y recuadro de faena), layout de (public) (+ /prevencion/permisos y /prevencion/ppa/[id], fuera de mi lista)
Archivo: app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:117-120 (patrón `gap-px bg-[var(--color-border)]` con celdas `bg-[var(--color-surface-1)]`); higiene/grupos/[groupId]/group-detail.tsx:95; higiene/programas/[programId]/program-detail.tsx:81; cphs/[committeeId]/committee-detail.tsx:143; cphs/[committeeId]/certificacion/certification-panel.tsx:164; faenas/[worksiteId]/worksite-profile.tsx:74; app/(public)/layout.tsx:29; app/(public)/ppa/ppa-form-sino.tsx:32; app/(public)/ppa/ppa-form-steps.tsx:75; components/ui/file-dropzone.tsx:73
Evidencia: [ejecución/código] `grep -rn "surface-1" --include=*.css .` → vacío; `app/globals.css` define sólo `--color-surface`, `-2`, `-3`. El layout público computa `background-color: rgba(0,0,0,0)` en su contenedor (`PV2-publico-reportar-mobile.png`). En las fichas, la grilla de «datos de cabecera» usa el truco `gap-px` sobre fondo `--color-border`: con celdas transparentes toda la franja sale gris `#e5e5e5` en vez de celdas blancas con hairline. Verificado a la vista en `/prevencion/higiene/grupos/expgr-3-…` (`qa/reports/uiux-2026-12-03/PV2-higiene-grupo-desktop.png`: losa gris continua con seis datos); en las demás fichas es el mismo patrón [sólo estático].
Impacto: la cabecera de seis fichas de detalle se ve como una losa gris sin separación de celdas (contradice «pozo blanco»); el error es silencioso porque `var()` inválido no avisa. Cualquier `hover` queda sin base.
Corrección: reemplazar por `--color-surface` (o definir `--color-surface-1` en `@theme` si se quiere un nivel intermedio) y agregar a `components/__tests__/ui-primitives-no-literal-colors.test.ts` una prueba que falle con `var(--color-*)` no definido en `globals.css`.
Novedad: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, sigue vigente; el reporte previo decía «la captura no demuestra un defecto perceptible», aquí sí hay efecto visible en 6 fichas de Prevención y en el PPA público)

### PV2-06 — El buscador «Filtrar en esta página…» del TopBar aparece en ~20 rutas de Prevención que no tienen nada que filtrar
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Search architecture» (el input sólo existe donde hay una lista que lo consume; `hidesShellSearch` / `OWN_SEARCH_PATTERNS` lo ocultan en los demás casos); mismo defecto que se corrigió en TI (comentario TIUX-35 en top-bar.tsx)
Rutas: /prevencion/alcotest, /prevencion/cgrd, /prevencion/cgrd/mapa, /prevencion/coordinacion, /prevencion/coordinacion/[id], /prevencion/cphs/[committeeId], …/programa, …/certificacion, /prevencion/documentacion/[id], …/papelera, …/regularizacion, /prevencion/emergencias/[planId], /prevencion/faenas/[worksiteId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/incidentes/[id], /prevencion/incidentes/reportar, /prevencion/capa/[id], /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/privacidad, …/auditoria, …/solicitudes/[id], /prevencion/requisitos-legales (+ [id])
Archivo: components/layout/top-bar.tsx:58-123 (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`, `hidesShellSearch`); consumidores reales de `useSafeShellHeader` en esta área: capa/capa-list.tsx:70, cphs/committee-list.tsx, faenas/worksite-organization-list.tsx, higiene/hygiene-dashboard.tsx, privacidad/solicitudes/privacy-requests-workbench.tsx, documentacion/documentacion-view.hooks.ts:65, incidentes/configuracion/catalog-panel.tsx
Evidencia: [código + ejecución] `grep -rln "useSafeShellHeader\|searchQuery"` en los directorios de las 41 rutas lista sólo esos 7 consumidores; `hidesShellSearch` sólo excluye `/prevencion` (portada). La visita autenticada (admin, 1440 px) encontró el input «Filtrar en esta página…» presente en `/prevencion/capa`, `/prevencion/incidentes`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/reportar`, `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/documentacion/[id]`, `/prevencion/documentacion/papelera` y `/prevencion/indicadores-material-ambiental` (las demás, sólo por código: el servidor de pruebas se saturó); `hidesShellSearch` no tiene ningún patrón `/prevencion/*` salvo la portada. En `/prevencion/indicadores` (tablas de cálculo mensual) y `/prevencion/requisitos-legales` (registro de requisitos en tarjetas) escribir no filtra nada.
Impacto: el usuario escribe un folio o una faena y no pasa nada; la caja promete un filtrado que no existe. En las listas con paginación de servidor (CAPA, Privacidad) la caja sí actúa pero sólo sobre las 50 filas cargadas (ver PV2-10), y en Emergencias › Planes (`disableInternalSearch` con `searchKeys={[]}`, emergency-list.tsx) no hace nada.
Corrección: añadir a `OWN_SEARCH_PATTERNS` en `components/layout/top-bar.tsx` los patrones de las pantallas sin lista filtrable (`/^\/prevencion\/(indicadores|indicadores-material-ambiental|alcotest|cgrd|privacidad)(\/|$)/`, detalles `.../[id]` y `/papelera|regularizacion|reportar`), o —mejor— invertir el criterio: mostrar el buscador sólo si la página registra un consumidor (`registerSearchConsumer()` desde `DataTable`/`useSafeShellHeader`).
Novedad: Nuevo (el mismo defecto se corrigió en TI —comentario «TIUX-35» en components/layout/top-bar.tsx:80-90— pero ninguna auditoría lo reporta para Prevención)

### PV2-07 — ~30 tablas crudas con envoltorio local: sin tarjeta móvil (TB6), sin región enfocable y con radio y marco propios
Severidad: Medium
Regla: components/AGENTS.md («inconsistencias → inspeccionar el primitivo»); TB6; DESIGN.md § Table/DataTable (`TableRoot`: `rounded-2xl`, `role="region"`, `aria-label`, `tabIndex`, `scrollHint`); WCAG 2.2 2.1.1 (región desplazable operable por teclado)
Rutas: /prevencion/capa, /prevencion/cphs (3 tablas), /prevencion/cphs/[committeeId] (2), …/programa, …/certificacion, /prevencion/documentacion (lista) y …/regularizacion, /prevencion/emergencias/[planId] (5), /prevencion/faenas, /prevencion/higiene (3), /prevencion/higiene/grupos/[groupId] (2), /prevencion/higiene/programas/[programId], /prevencion/indicadores (3), /prevencion/indicadores-material-ambiental (2), /prevencion/privacidad/solicitudes, …/auditoria (2), /prevencion/documentacion/[id] (pestañas Versiones y Distribución)
Archivo: patrón `<div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>` en capa/capa-list.tsx:204; cphs/committee-list.tsx:135,186,234; cphs/[committeeId]/committee-detail.tsx:177,238; …/programa/program-panel.tsx:189; …/certificacion/certification-panel.tsx:189; documentacion/regularizacion/document-integrity-workbench.tsx:175; emergencias/[planId]/plan-detail.tsx:168,199,230,275,322; faenas/worksite-organization-list.tsx:86; higiene/hygiene-dashboard.tsx:181,238,285; higiene/grupos/[groupId]/group-detail.tsx:121,155; higiene/programas/[programId]/program-detail.tsx:102; indicadores/canonical-indicators-dashboard.tsx:141,155,159; indicadores-material-ambiental/material-environmental-dashboard.tsx:122,159; privacidad/solicitudes/privacy-requests-workbench.tsx:164; privacidad/auditoria/page.tsx:46,70. Variantes peores: documentacion/documentacion-view.tsx:158 (`overflow-hidden`: no desplaza), documentacion/[id]/versions-tab.tsx:104 y documentacion/[id]/distribution-tab.tsx:174 (`<Table>` desnuda dentro de `Card`/`CardContent`, sin ningún contenedor de scroll y con el doble marco que DESIGN.md prohíbe). `coordinacion/engagements-workbench.tsx`, `coordinacion/[id]/page.tsx` e `higiene/protocols-panel.tsx` sí usan `TableRoot` (fuera de este hallazgo).
Evidencia: [ejecución] `/prevencion/capa` desktop: `table.region=false`, `wrapper="overflow-x-auto rounded-lg border …"`, 50 filas, sin `renderMobileCard`; `/prevencion/incidentes` (que sí usa `DataTable`) trae `region=true`. El recorte en móvil de las listas es [sólo estático] (los intentos de abrir `/prevencion/documentacion` y `/prevencion/capa` a 390 px agotaron el tiempo con el servidor saturado). En este árbol sólo `incidentes/incident-list.tsx`, `emergencias/emergency-list.tsx` y `incidentes/configuracion/catalog-panel.tsx` usan `DataTable` con tarjeta móvil.
Impacto: en un teléfono las tablas de 5–7 columnas se desplazan de lado (o, en la lista de Documentación, se recortan: `overflow-hidden`); un usuario de teclado no puede enfocar la región para desplazarla; el radio `lg` no coincide con los `2xl` del resto.
Corrección: migrar a `DataTable` con `renderMobileCard` (identidad + señal + 2 datos, TB6) donde la tabla es la superficie, y a `TableRoot framed={false}` cuando está dentro de otra tarjeta; no replicar el contenedor a mano. Una guarda ESLint/test que rechace `overflow-x-auto rounded-` junto a `<Table>` evita la reincidencia.
Novedad: Nuevo

### PV2-08 — 61 diálogos pintan el error de la operación como texto normal (`role="status"`, sin tono)
Severidad: Medium
Regla: UI Audit Checklist «mutation success/error feedback»; DESIGN.md § Estados de UI / Accesibilidad («role=alert en errores de formulario»)
Rutas: /prevencion/cphs/[committeeId] (+ programa, certificacion), /prevencion/emergencias/[planId] (10), /prevencion/higiene (+grupos, programas), /prevencion/faenas/[worksiteId], /prevencion/requisitos-legales, /prevencion/capa (alta manual), /prevencion/coordinacion, /prevencion/cgrd/mapa, /prevencion/documentacion/[id] (RIOHS)
Archivo: patrón `<p role="status" className="text-sm">{operation.message}</p>` — 61 coincidencias: cphs/cphs-dialogs.tsx:76,120,270; cphs/[committeeId]/committee-lifecycle-dialogs.tsx:54,89,157,193; cphs/[committeeId]/programa/program-panel.tsx:282,332,424,509,551; cphs/[committeeId]/certificacion/certification-panel.tsx:289,343,400,428,482,532; emergencias/[planId]/plan-detail.tsx:156,410,463,537,605,651,692,734,777,935,978; higiene/hygiene-dialogs.tsx:79,138,199; requisitos-legales/legal-requirements-workbench.tsx:42,72,82,88,94… El hook ya expone el tono: lib/hooks/use-operation.ts:130 `return { pending, message, messageTone, … }`
Evidencia: [código] `messageTone` («success|error|neutral») sólo lo consumen 4 componentes de Mantención y `integration-settings-dialog.tsx:198` (`role={tone==="error"?"alert":"status"}` + color). En Prevención ninguno.
Impacto: un rechazo del servidor («No tienes permiso…», «El registro cambió, recarga…», «Sin conexión: no se pudo enviar») se ve con el mismo color y tamaño que el cuerpo del diálogo, sin ícono, y como `status` (cortés) en vez de `alert`: el lector de pantalla no lo interrumpe y la persona que mira el botón «Guardar» no nota que falló.
Corrección: componente compartido `OperationMessage({ operation })` (o `Field`-level) que renderice `role="alert"` + `text-danger-ink` para `error`, `role="status"` + `text-success-ink` para `success`; reemplazar los 61 sitios. Un test que rechace `role="status"` junto a `.message}` evita la reincidencia.
Novedad: Nuevo

### PV2-09 — Fechas ISO sin formato en la portada, CAPA, CPHS, CGRD y el buzón del trabajador
Severidad: Medium
Regla: AGENTS.md «Date Formatting» (ALWAYS `formatDate`/`formatDateTime`); TB7 (un vencimiento o fecha con valor legal va absoluta y formateada)
Rutas: /prevencion, /prevencion/capa, /prevencion/cphs, /prevencion/cgrd, /prevencion/incidentes (buzón), /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]
Archivo: app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:137-138,170 (`joinedOn`, `leftOn`, `measuredOn`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:119-120,223 (`enrolledOn`, `dueOn`); app/(app)/prevencion/prevention-home.tsx:75 (`· ${item.dueDate}`); capa/capa-list.tsx:237 (`{item.targetDate}`); cphs/committee-list.tsx:160-161 (`{item.constitutedOn}` / `hasta {item.mandateEndsOn}`); cgrd/cgrd-workbench.tsx:275 (`designado el {…designatedOn}`); incidentes/public-reports-panel.tsx:36 (`{report.occurredAt}`)
Evidencia: [ejecución] `/prevencion` (admin): «Extintor PQS 10 kg EXT-MAS-002 · Portería de acceso · 2026-09-21», «PPA detenido … 2026-09-28», «Mandato del comité vencido … 2026-11-20» (`PV2-portada-desktop.png`). [ejecución] `/prevencion/higiene/grupos/expgr-3-…`: columnas «Incorporado» 2025-11-03, «Fecha» de mediciones 2026-10-14 y el texto «La medición del 2026-10-14 superó el límite permisible»; `/prevencion/higiene/programas/survpr-z1D-…`: «Matriculado 2025-11-20 · Vence 2026-11-20» (`PV2-higiene-grupo-desktop.png`). El resto [código]: los campos llegan como `YYYY-MM-DD` del servicio.
Impacto: el tono de cada fila de «Atención requerida» sólo se comunica por el color del caret (prevention-home.tsx:77), sin texto de vencido/próximo. La fecha de vencimiento de un mandato, de una CAPA o de un extintor sale en formato técnico distinto al del resto de la app (`21-09-2026`), y en la portada no hay manera de distinguir lo vencido de lo próximo.
Corrección: `formatDate(item.dueDate)` en todos; en «Atención requerida» añadir la distinción vencido/por vencer (`Badge` o texto «Venció el 21-09-2026») usando `todayInChile()`.
Novedad: Nuevo

### PV2-10 — CAPA: el buscador filtra sólo las 50 filas de la página y «vencida» se dice sólo con color
Severidad: Medium
Regla: app/AGENTS.md «Search architecture» (listas con paginación de servidor: input propio + `disableInternalSearch`); WCAG 2.2 1.4.1 (uso del color); TB3 (la alerta dice qué hacer)
Rutas: /prevencion/capa
Archivo: app/(app)/prevencion/capa/capa-list.tsx:70,87,97 (filtro local por `searchQuery`) y :237 (`overdue ? "font-semibold text-[var(--color-danger)]" : "tabular-nums"`); app/(app)/prevencion/capa/page.tsx:29-34,47-48 (`pageSize = 50`, `listCapaActionsPage`)
Evidencia: [ejecución] `/prevencion/capa` (mock): `table.rows = 50` con 155 CAPA en base (65 pendientes, 54 cerradas, 14 en curso…) → más de una página (50 por página); el input de la barra superior recorta sólo esas 50 filas. El plazo vencido difiere de uno vigente únicamente en color y peso, sin texto («Vencida hace N días») ni acción.
Impacto: quien busca «CAPA-2026-0127» o una faena que cae en la página 2–4 ve «No hay acciones con estos filtros» y concluye que no existe; quien no distingue el rojo del gris (o imprime) no ve cuáles vencieron.
Corrección: agregar `/prevencion/capa` a `ROUTES_WITH_OWN_SEARCH` y un buscador propio rotulado que viaje por `?q=` al servicio (como `documentacion`), o paginar en cliente; mostrar «Vencida · 12 d» como texto + `Badge` y en móvil usar tarjeta.
Novedad: Nuevo

### PV2-11 — Incidentes: la alerta de plazo vencido no llega a la fila y la tarjeta móvil lleva seis datos más un botón «Ver»
Severidad: Medium
Regla: TB3, TB4 («el detalle se abre con clic en la fila, no con un botón Ver»), TB6 (identidad + señal + máx. dos datos), TB5
Rutas: /prevencion/incidentes
Archivo: app/(app)/prevencion/incidentes/incident-list.tsx:45 (`hasOverdueNotifications` está en el tipo y nunca se lee), :90 (tile «Plazos atrasados»), :146-163 (`renderMobileCard` con Faena, Empresa, Ocurrió, Gravedad, Ubicación + `actions={<Button>Ver incidente`)
Evidencia: [código] `grep hasOverdueNotifications incident-list.tsx` → sólo la declaración del tipo (línea 45). El tile «Plazos atrasados · DIAT/DIEP/autoridad» filtra por `?quick=overdue`, pero las filas resultantes no muestran cuál plazo venció ni ofrecen «Registrar DIAT». La tarjeta móvil repite Faena/Empresa/Ocurrió/Gravedad/Ubicación.
Impacto: el supervisor filtra «Plazos atrasados» y recibe filas idénticas a las demás; el plazo legal (DIAT/DIEP) es la condición que más importa de la lista. En móvil la tarjeta pasa de largo de lo que importa.
Corrección: mostrar en la celda de Estado una insignia/acción TB3 («Registrar DIAT», «Notificar Seremi») cuando `hasOverdueNotifications`; reducir la tarjeta a código + tipo, gravedad/estado y fecha; quitar el botón «Ver incidente» (la identidad ya enlaza); ofrecer `Todos · Requiere tu atención (N)` (TB5).
Novedad: Nuevo (el buzón truncado a 20 de `PublicIncidentReportsPanel` es Ya reportado: AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md INC-09, sigue vigente: `listPublicIncidentReports({ ..., limit: 20 })` en public-reports-panel.tsx:19 y el contador `String(reports.length)` en :26)

### PV2-12 — Pestañas/segmentos hechos a mano en CPHS, Higiene y Emergencias (sin `StageTabs`/`Tabs`)
Severidad: Medium
Regla: components/AGENTS.md («inconsistencias → inspeccionar el primitivo»; no reimplementar); A5; WCAG 2.2 4.1.2 y 2.5.8; DESIGN.md § Accesibilidad (44 px en móvil)
Rutas: /prevencion/cphs, /prevencion/higiene, /prevencion/emergencias
Archivo: app/(app)/prevencion/cphs/committee-list.tsx:106-120 (tres `<button aria-pressed>` dentro de un `div`, sin `role="tablist"`, sin `max-w-full overflow-x-auto`); app/(app)/prevencion/higiene/hygiene-dashboard.tsx:145-151 (`role="tablist"` + `role="tab"` sin `tabpanel`, sin flechas ni `aria-controls`); app/(app)/prevencion/emergencias/emergency-list.tsx:181-188 (igual). Los primitivos existen y los usan CAPA e Incidentes: `components/ui/stage-tabs.tsx`, `components/ui/tabs.tsx`, `components/ui/segmented-control.tsx`.
Evidencia: [código] clases `rounded px-3 py-1 text-sm` ≈ 28 px de alto (< 44 px móvil); el comentario de higiene-dashboard.tsx:143 ya documenta que «las cuatro pestañas no caben en 320 px y se salían 30 px del pozo», pero la tira de CPHS —con «Revisión por la dirección (n)»— no recibió el arreglo. [sólo estático] no se pudo reproducir el desborde en móvil: el servidor de pruebas se saturó (ERR_EMPTY_RESPONSE) al intentar `/prevencion/cphs` a 390 px.
Impacto: un `role="tab"` sin tabpanel/flechas rompe el patrón ARIA para lector de pantalla y teclado (las flechas no mueven entre pestañas); el blanco de 28 px y el desborde en teléfono afectan a quien consulta desde terreno.
Corrección: `StageTabs param="tab"` (o `SegmentedControl`) con contadores sobre la pestaña, igual que `capa-list.tsx`/`incident-list.tsx`.
Novedad: Nuevo

### PV2-13 — Los bloques de tiles de métricas están reimplementados a mano en 11 pantallas y se desvían de A1/DESIGN
Severidad: Medium
Regla: A1 (tile accionable, nunca «0» pelado), A5, DESIGN.md § Tipografía («cifra como número, palabra con valueKind text; cifras en mono tabular; pesos 400–600»), components/AGENTS.md; `KpiCard`/`SummaryBar` son los primitivos
Rutas: /prevencion/capa, /prevencion/cphs, …/programa, …/certificacion, /prevencion/emergencias, /prevencion/faenas, /prevencion/higiene, /prevencion/incidentes, /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/requisitos-legales
Archivo: capa/capa-list.tsx:141; cphs/committee-list.tsx:96-105; cphs/[committeeId]/programa/program-panel.tsx:145; cphs/[committeeId]/certificacion/certification-panel.tsx:117; emergencias/emergency-list.tsx:143; faenas/worksite-organization-list.tsx:49-60; higiene/hygiene-dashboard.tsx:121; incidentes/incident-list.tsx:109; indicadores/canonical-indicators-dashboard.tsx:99; indicadores-material-ambiental/material-environmental-dashboard.tsx:91-116; requisitos-legales/legal-requirements-workbench.tsx:57 (todas `grid grid-cols-2 overflow-hidden border-y …` + `<button>`/`<div>` a mano)
Evidencia: [código] Desvíos concretos: (a) `committee-list.tsx:96-105` y `material-environmental-dashboard.tsx:91-116` son `<div>` sin enlace ni `onClick`: ninguna de las 8 cifras es accionable (A1), y en material-ambiental «Total eventos» es la suma de los otros tres tiles (A5); (b) `worksite-organization-list.tsx:49-56` pasa palabras («Ninguna», «Sin brechas», «Vigentes») en `font-mono text-xl`: la cifra-palabra que DESIGN.md prohíbe («con estilo de cifra se leía como un número roto»); (c) [ejecución] `legal-requirements-workbench.tsx:57`: las cifras son `<strong className="block text-xl">` (computado: Myriad sans, peso 600, sin `font-mono tabular-nums`), los bordes `border-y`/`border-r` no llevan clase de color y computan `lab(5.2 0.5 0.0)` —el color del texto, casi negro— en vez de `--color-border`; y 3 de los 4 tiles son anclas muertas: `href="#aplicabilidad"` (×2) y `href="#brechas"` apuntan a ids que no existen en el DOM mientras su pestaña de Radix está inactiva (`document.getElementById(...)` → `null`), así que pulsarlos no hace nada (A1: cada tile accionable); (d) tiles con «0» pelado: «Sin límite declarado 0» en Higiene (`PV2-higiene-desktop.png`) y «Fatal o grave 0 · Operación suspendida» en Incidentes (`PV2-incidentes-desktop.png`; el subtítulo describe una condición que el 0 contradice). La regla ESLint `local/no-string-kpi-value` sólo vigila `KpiCard`/`SummaryBar`, no estos tiles.
Impacto: cada pantalla de Prevención resuelve distinto la misma tira (peso, fuente, borde, accionabilidad); el usuario no puede predecir si un número se puede pulsar.
Corrección: un único componente (`SummaryBar`/`KpiCard surface="flat"` con `href`/`onClick`, `valueKind="text"` para palabras) y sustituir los 11 bloques; en requisitos legales sustituir las anclas por `?tab=aplicabilidad|brechas` y poner `border-[var(--color-border)]`.
Novedad: Nuevo

### PV2-14 — Emergencias: la paginación recarga la página completa y el inventario de equipos vencidos no lleva a ningún lado
Severidad: Medium
Regla: app/AGENTS.md «Navigation and scroll preservation» (paginación = `router.replace` + `scroll:false`); A1/TB3 (un número que no cambia ninguna decisión, o la cifra sin acción)
Rutas: /prevencion/emergencias
Archivo: app/(app)/prevencion/emergencias/emergency-list.tsx:93-97 (`window.location.search = params.toString()`) y :127-134 + :160-171 (franja «Inventario de emergencia»)
Evidencia: [código] `navigatePlansPage` asigna `window.location.search`: navegación de documento completa (pierde scroll, estado de las pestañas y el estado del TopBar). La franja muestra «Equipos / Vencidos / Inspección atrasada / Fuera de servicio» como `<dl>` de texto; el comentario del archivo admite que «no filtra ninguna de las dos pestañas» y «los vencimientos llegan a la bandeja».
Impacto: el único lugar que cuenta extintores vencidos de la faena no deja abrir cuáles son; el supervisor tiene que adivinar en qué plan está cada equipo. Paginar parpadea la pantalla entera.
Corrección: `router.replace(\`?${params}\`, { scroll: false })` (como `capa-list.tsx`); convertir «Vencidos» e «Inspección atrasada» en enlaces a la lista de recursos por plan con el filtro (o a la fila de «Atención requerida» de la portada).
Novedad: Nuevo

### PV2-15 — Solicitudes de derechos (ARCO): hasta cinco botones por fila y el plazo legal no se señala
Severidad: Medium
Regla: TB4 (una acción contextual a la vista, el resto en `RowActions`), TB3, TB5, TB7
Rutas: /prevencion/privacidad/solicitudes
Archivo: app/(app)/prevencion/privacidad/solicitudes/privacy-requests-workbench.tsx:179 (`Vence {formatDate(row.dueAt)}`) y :181-187 (Gestionar, acción rápida, Retener, Completar, Rechazar, Exportar)
Evidencia: [código] Una solicitud `en_proceso` muestra «Gestionar» + «Retener» + «Completar» + «Rechazar» (+ «Exportar» si procede) en la misma fila; «Completar» (primario) y «Rechazar» (terminal) quedan contiguos. El plazo `Vence …` se pinta igual para vencidas, próximas y para `completada`/`rechazada` (no hay distinción de estado ni de `todayInChile()`); no existe filtro «Requiere tu atención».
Impacto: un clic mal dirigido cierra un derecho del titular; el responsable no ve cuáles solicitudes están fuera de plazo, que es la obligación legal de este módulo.
Corrección: dejar sólo la acción TB3 de la etapa («Confirmar identidad», «Completar») y mover Retener/Rechazar/Exportar a `RowActions`; insignia «Vence en N d» / «Vencida hace N d» sólo si el estado está abierto; segmentado `Todos · Requiere tu atención (N)`.
Novedad: Nuevo (estados y derechos sí están mapeados a etiquetas: `PRIVACY_REQUEST_STATUS_META`, `PRIVACY_RIGHT_LABELS`)

### PV2-16 — Auditoría de accesos sensibles: el «actor» es un ID, la acción y el dominio son códigos y no hay estado vacío
Severidad: Medium
Regla: A6 (nunca el valor crudo de un enum/ID), A4 (estado vacío con significado + CTA), Checklist «empty state»
Rutas: /prevencion/privacidad/auditoria
Archivo: app/(app)/prevencion/privacidad/auditoria/page.tsx:53-59 y :77-87 (`entry.domain`, `entry.action`, `entry.actorUserId ?? "sistema"`, `entry.dataClass · entry.confidentiality`, en `font-mono`); :40 (botón primario armado a mano con `<Link className="inline-flex h-8 … bg-[var(--color-primary)]">` en vez de `Button asChild`)
Evidencia: [código] las dos tablas se pintan con `.map` sin ramas para 0 filas (sólo cabeceras); `actorUserId` es el id de usuario sin resolver a nombre; `domain`/`action` salen como `health`, `view_clinical` etc. [sólo estático para datos: la base mock no trae filas de auditoría sensibles visibles en la visita]. El botón de página mide 32 px y no usa el primitivo.
Impacto: quien revisa «quién abrió datos clínicos» ve identificadores opacos y snake_case; no puede completar la revisión sin consultar la base. Una auditoría vacía parece una tabla rota.
Corrección: resolver `actorUserId` a nombre/rol (como en la bitácora de TI), mapear `domain`/`action`/`dataClass` con catálogos en español + `Badge`, `EmptyState` «Sin accesos sensibles en el período», `Button asChild` para el enlace de cabecera. (La truncación a 500 filas y los duplicados: Ya reportado PRIV-04.)
Novedad: Nuevo

### PV2-17 — Descargas de Excel armadas a mano en Documentación
Severidad: Low
Regla: app/(app)/AGENTS.md A6 «Exportar» (`ExportLink`, rótulo «Exportar Excel», `EXPORT_ICON`, variante `secondary`; «no se arman enlaces de descarga a mano»)
Rutas: /prevencion/documentacion/regularizacion, /prevencion/documentacion/[id]
Archivo: app/(app)/prevencion/documentacion/regularizacion/page.tsx:42-44 (`<Button asChild size="sm"><a href=… download>Exportar hallazgos Excel</a>`, variante primaria); app/(app)/prevencion/documentacion/[id]/page.tsx:142 (`Exportar expediente Excel`, `variant="secondary"` sin ícono)
Evidencia: [código] el resto de Prevención sí usa `ExportLink` (capa/page.tsx:68, incidentes/page.tsx:84, indicadores, requisitos legales).
Impacto: en Regularización el botón primario de la página es una exportación (el primario debe ser «la acción que crea trabajo»), y ambos pierden el ícono/rótulo estándar.
Corrección: `<ExportLink href=… label="Exportar hallazgos" />` / `label="Exportar expediente"`.
Novedad: Nuevo

### PV2-18 — Alcotest y CGRD: un fallo de red en el diálogo se traga el error; fecha-hora nativa en vez de `DateTimePicker`
Severidad: Medium
Regla: Checklist «mutation success/error feedback»; interfaces de faena (reintento sin perder lo tecleado); A6 (`DateTimePicker`/`DatePicker` del sistema)
Rutas: /prevencion/alcotest, /prevencion/cgrd (+ /prevencion/cphs/[committeeId], /prevencion/cphs para la fecha-hora)
Archivo: app/(app)/prevencion/alcotest/alcotest-workbench.tsx:342-364 (`save()`: `try { … uploadAlcotestEvidence(fetch) … recordAlcoholTestAction } finally { setPending(false) }`, sin `catch`) y :397 (`<Input type="datetime-local">`); el mismo patrón en `DispatchDialog` (:444, `save()` en :488); app/(app)/prevencion/cgrd/cgrd-workbench.tsx:472-480, 501-508, 525-532 (+4 más: `try … finally { setPending(false) }` sin `catch`); fecha-hora nativa en cphs/cphs-dialogs.tsx:118, cphs/[committeeId]/committee-detail.tsx:436 y :529. `components/ui/date-time-picker.tsx` existe y lo usan Emergencias, CGRD y RE-20.
Evidencia: [código] `uploadAlcotestEvidence` usa `fetch` (lanza `TypeError` sin red) y no hay `catch`: la promesa rechazada queda sin manejar, `finally` re-habilita «Registrar» y el diálogo no muestra nada. Con red caída el supervisor que registró un control de alcotest (positivo/negativo, con evidencia) no recibe aviso de que no se guardó.
Impacto: control de alcotest tomado en terreno que parece guardado y no lo está; una evidencia ya subida de una casilla previa queda sin registro asociado. En escritorio (CGRD), un error de red desaparece sin mensaje.
Corrección: `useOperation` (traduce la caída de red a «Sin conexión: no se pudo enviar…») o `catch` con `setError`; sustituir los `datetime-local` por `DateTimePicker` dentro de `Field`.
Novedad: Nuevo

### PV2-19 — CGRD: «Quitar» una amenaza de la matriz ejecuta el borrado sin confirmar
Severidad: Low
Regla: Checklist «destructive-action confirmation»; TB4 («Eliminar … pide confirmación»)
Rutas: /prevencion/cgrd
Archivo: app/(app)/prevencion/cgrd/cgrd-workbench.tsx:254 (`onClick={() => void handle(removeGrdThreatAction({ threatId: threat.id }), onDone)}`); contraste: :353 «Quitar integrante» sí pasa por `ConfirmDialog` con motivo
Evidencia: [código]
Impacto: un clic accidental elimina una amenaza (con su plan de trabajo) de la versión borrador de la matriz GRD; el botón de al lado («Publicar») está a la misma altura.
Corrección: `ConfirmDialog` (variante destructiva) antes de llamar a la acción, con el nombre de la amenaza.
Novedad: Nuevo

### PV2-20 — Biblioteca documental: tarjeta `role="button"` con controles anidados, acciones sólo al pasar el puntero y Papelera sin fecha ni autor
Severidad: Low
Regla: WCAG 2.2 4.1.2 (axe `nested-interactive`); DESIGN.md § Accesibilidad; A4/TB1 (identidad + fecha)
Rutas: /prevencion/documentacion (vista cuadrícula), /prevencion/documentacion/papelera
Archivo: components/prevention/document-tile.tsx:47 (`role="button"` con `onClick={onOpen}`), :83-91 (`Checkbox` interno), :93-107 (`<button aria-label="Acciones de …">` sólo si `hovered || selected`); app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:129-150 y :164-185 (la vista lista muestra nombre y faena, no `archivedAt`, aunque la carpeta lo trae en :19/:97)
Evidencia: [código] un `role="button"` no puede contener otro control interactivo (los hijos pasan a presentacionales para el lector de pantalla); el botón «⋯» y la casilla sólo se renderizan con `hovered`/`selected`, de modo que el puntero táctil depende de emular `mouseenter`. En la Papelera la vista cuadrícula pasa `onOpen={() => undefined}` y `canManage={false}`: restaurar sólo ocurre por «⋯» (hover) o por menú contextual.
Impacto: usuarios de lector de pantalla no alcanzan «Acciones de …» ni «Seleccionar …»; en la Papelera nadie puede saber cuándo ni quién archivó lo que va a restaurar, y en táctil el restaurar de la cuadrícula es poco descubrible.
Corrección: tarjeta como `<article>` con enlace/botón principal y los controles hermanos (siempre visibles en táctil, `opacity-0 group-hover:opacity-100` en puntero); Papelera: columna/subtítulo «Archivado el 12-11-2026 por …» con `formatDate`.
Novedad: Nuevo

### PV2-21 — Literales de color y peso 700 en pantallas públicas e íconos de archivo
Severidad: Low
Regla: DESIGN.md § Color («nunca hardcodear oklch()/slate-*») y § Tipografía (pesos 400–600; 700 sólo para la marca)
Rutas: /ppa (módulo apagado), /reportar-incidente, /prevencion/documentacion, …/papelera, …/[id]
Archivo: app/(public)/ppa/layout.tsx:30-32 (`border-slate-200 bg-white text-slate-950 text-slate-600`); app/(public)/reportar-incidente/page.tsx:31 (`font-bold`); lib/prevention/file-icon.ts:38-100 (27 literales `color: "oklch(0.55 0.18 27)"` etc., usados en document-tile.tsx:57 y papelera-view.tsx:254 con `style={{ color: meta.color }}`)
Evidencia: [código] `ppa/layout.tsx` es la pantalla «PPA Digital no disponible»; el h1 de /reportar-incidente mide `font-weight: 700` (ejecución en PV2-publico-reportar-mobile.png).
Impacto: bajo; son los únicos literales de color de Prevención y no se ven afectados por un cambio de tokens.
Corrección: tokens `--color-*` (y `chart-*` para los íconos de tipo de archivo), `font-semibold`.
Novedad: Nuevo

### PV2-22 — Esqueletos de carga con otro título (hasta «Evaluaciones SST») y migas incoherentes en Prevención
Severidad: Low
Regla: app/AGENTS.md regla 2 (PageHeader/breadcrumb) y DESIGN.md § TopBar; Checklist «loading feedback»
Rutas: /prevencion, /prevencion/coordinacion (+ [id]), /prevencion/faenas (+ [worksiteId]), /prevencion/privacidad, /prevencion/cgrd/mapa (sin `loading.tsx` propio), /prevencion/documentacion, /prevencion/emergencias, /prevencion/indicadores-material-ambiental, /prevencion/privacidad/auditoria, /prevencion/documentacion/regularizacion (título del esqueleto distinto del de la página); migas: /prevencion/capa, /prevencion/incidentes, /prevencion/higiene, /prevencion/cphs, /prevencion/faenas, /prevencion/privacidad/solicitudes/[id]
Archivo: app/(app)/prevencion/documentacion/loading.tsx:5-13 (y [id]/loading.tsx, papelera/loading.tsx: sin `PageContainer`); app/(app)/prevencion/loading.tsx:9 (`title="Evaluaciones SST"` mientras la página es «Inicio de prevención», prevention-home.tsx:112); breadcrumb «Prevención» sin enlace en capa/page.tsx:63, incidentes/page.tsx:81, higiene/page.tsx:81, cphs/page.tsx:98, faenas/page.tsx:30 pero con `href: "/prevencion"` en cgrd/cgrd-workbench.tsx:153, coordinacion/page.tsx:46, requisitos-legales/page.tsx:24, indicadores y privacidad; app/(app)/prevencion/privacidad/solicitudes/[id]/page.tsx:37 (`Datos personales` → `/prevencion/privacidad/auditoria`, mientras privacidad/solicitudes/page.tsx lo manda a `/prevencion/privacidad`) y :39 (último crumb = id crudo `dev-privacy-request-00001`)
Evidencia: [ejecución + código] Al visitar `/prevencion/cphs` con el servidor ocupado, el `h1` capturado fue «Evaluaciones SST» (el esqueleto del padre), no «CPHS y gobernanza». Rutas sin `loading.tsx` propio: cgrd/mapa, coordinacion, coordinacion/[id], faenas, faenas/[worksiteId], privacidad (+ programa y certificacion de CPHS, que heredan «Comité paritario»); esas heredan `app/(app)/prevencion/loading.tsx:9` («Evaluaciones SST», migas Inicio › Evaluaciones SST). Otros esqueletos difieren de la página: documentacion/loading.tsx «Documentación» vs «Registro documental», emergencias «Planes de emergencia» vs «Emergencias y simulacros», indicadores-material-ambiental «Indicadores material y ambiental» vs «Daño material y ambiental», privacidad/auditoria «Auditoría sensible de prevención» vs «Auditoría de accesos sensibles».
[ejecución] Además, `documentacion/loading.tsx`, `documentacion/[id]/loading.tsx` y `documentacion/papelera/loading.tsx` no envuelven el esqueleto en `PageContainer`: a 390 px el título «Documentación» y las filas del esqueleto nacen pegados al borde izquierdo (x = 0) mientras que el esqueleto de CPHS sí tiene 16 px de margen (`qa/reports/uiux-2026-12-03/PV2-documentacion-mobile.png` frente a `PV2-cphs-mobile.png`), de modo que la página salta al cargar.
Impacto: al abrir `/prevencion` el título parpadea «Evaluaciones SST» → «Inicio de prevención»; el crumb «Prevención» es un enlace en unas pantallas y texto muerto en otras, y en el detalle de una solicitud la miga «Datos personales» lleva a otra pantalla.
Corrección: `loading.tsx` propio en las rutas que faltan y con el mismo título que la página (idealmente exportando una constante de título compartida entre `page.tsx` y `loading.tsx`); un helper de migas de módulo (`preventionCrumbs(...)`) que siempre enlace `/prevencion`.
Novedad: Nuevo

### PV2-23 — Reportar incidente (autenticado): formulario largo para una «captura rápida», etiquetas sin `Field` y obligatorios sin marca
Severidad: Medium
Regla: AGENTS.md «Form standards» (ALWAYS `Field` con `required`/`error`/`helper`); interfaces de faena (pocos pasos); WCAG 2.2 3.3.2 y 1.3.1
Rutas: /prevencion/incidentes/reportar, /prevencion/incidentes/re20-offline (reutiliza el formulario)
Archivo: app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:297-379 (`<Label>` + `<div className="space-y-2">` a mano; «Ocurrencia» :315, «Conocimiento» :322, «Gravedad real» :340 y «Gravedad potencial» :354 son `<Label>` sin `htmlFor`), :366-370 (`required` condicional de «Medidas inmediatas» y casilla «Operación suspendida» sin sugerir nada para grave/fatal)
Evidencia: [código] al menos 9 controles obligatorios (faena, empresa, tipo, 2 fechas, 2 horas, lugar y relato; más medidas inmediatas y 2 de la persona según el caso) en una sola página para una pantalla que se describe como «Captura rápida móvil» (page.tsx: description); `occurredDate`/`knownDate` usan `DatePicker` sin `ariaLabel` y su `<Label>` no los asocia; ninguno de los `required` muestra `*`; al elegir «Grave» o «Fatal» el campo «Medidas inmediatas» pasa a obligatorio sin aviso y «Operación suspendida» no se marca.
Impacto: quien reporta desde una faena rellena el doble de campos que el canal público (5) y descubre al enviar —por el aviso nativo— que «Medidas inmediatas» era obligatoria; el lector de pantalla anuncia dos controles de fecha sin nombre.
Corrección: usar `Field` (con `required`) en cada campo; fijar «Conocimiento = Ocurrencia» por defecto dentro de un `<details>` «Si lo supiste después»; al elegir grave/fatal mostrar un `Callout` («Suspende la operación y documenta medidas inmediatas») y preseleccionar «Operación suspendida».
Novedad: Nuevo

### PV2-24 — Indicadores de daño material/ambiental: gráficos con colores de estado como categorías (2,5–2,7:1) y sin «Ver datos»
Severidad: Medium
Regla: DESIGN.md § Gráficos (estado ≠ categoría; ≥3:1; «cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`); WCAG 2.2 1.4.11; app/AGENTS.md regla 8
Rutas: /prevencion/indicadores-material-ambiental (pestaña «Gráficos»)
Archivo: app/(app)/prevencion/indicadores-material-ambiental/material-environmental-charts.tsx:9-19 (`ChartCard` local), :54-56, :67-69, :80-82, :93-95 (`fill="var(--color-signal)"`, `var(--color-warning)`, `var(--color-info)`), :60 y :86 (textos «su tabla equivalente está en esa tarjeta»)
Evidencia: [cálculo sobre los tokens de globals.css] `--color-signal` = 2,73:1 y `--color-warning` = 2,53:1 sobre blanco (< 3:1 de WCAG 1.4.11); sólo `--color-info` pasa (5,44:1). El naranja `signal` está reservado a «pendientes», aquí codifica «Inc. peligrosos». Cuatro gráficos usan `ChartCard` local, no `ChartSection`/`ChartDataTable`: la tabla equivalente vive en otra pestaña («Desglose mensual») y el texto remite a «esa tarjeta», que no existe en la pantalla de gráficos.
Impacto: las series naranja y amarilla son casi indistinguibles entre sí y del fondo para personas con baja visión o daltonismo; quien navega con lector de pantalla y llega a «Gráficos» no tiene alternativa de datos a mano (el texto lo manda a una tarjeta inexistente).
Corrección: `CHART_COLORS`/`CHART_SERIES` de `lib/chart-palette.ts` para categorías (tipo de evento); `ChartSection` con `data` («Ver datos»); eliminar las dos frases de remisión.
Novedad: Nuevo

### PV2-25 — Jerga interna en avisos de Indicadores e Incidentes («Motor canónico», «Drill-down canónico») y dos acciones por fila en el cálculo mensual
Severidad: Low
Regla: A4/A6 (lenguaje de usuario); TB4
Rutas: /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/incidentes (con `?indicator=`)
Archivo: app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:90 («Motor canónico · {faena}. DS 44 art. 73 · fórmula {versión}») y :147 (botón ghost «Cargar/Editar denominador» + «Cerrar período» por fila); app/(app)/prevencion/indicadores-material-ambiental/material-environmental-dashboard.tsx:66 («Conteo canónico de eventos»); app/(app)/prevencion/incidentes/incident-list.tsx:108 («<strong>Drill-down canónico:</strong> …»)
Evidencia: [código]
Impacto: «canónico», «drill-down» y «fórmula v…» no son vocabulario del prevencionista; el aviso de Indicadores usa `role="status"` fijo en pantalla.
Corrección: «Cálculo según DS 44, art. 73» / «Viene de Indicadores · accidentabilidad, enero–marzo 2026» + «Quitar filtro»; dejar una acción TB3 por fila y el resto en `RowActions`.
Novedad: Nuevo

### PV2-26 — 93 campos `required` sin marca de obligatorio en diálogos de Prevención
Severidad: Low
Regla: AGENTS.md «Form standards» (`Field` con `required`); WCAG 2.2 3.3.2
Rutas: /prevencion/requisitos-legales (18), /prevencion/higiene (13+), /prevencion/emergencias/[planId] (11), /prevencion/coordinacion (6), /prevencion/cphs y …/[committeeId] (6+6+5+4+3), /prevencion/capa (4), /prevencion/incidentes (buzón, 3), /reportar-incidente (3)
Archivo: requisitos-legales/legal-requirements-workbench.tsx (18 `<Field label=…><Input required/>`), higiene/hygiene-dialogs.tsx (13), emergencias/[planId]/plan-detail.tsx (11), coordinacion/engagements-workbench.tsx (6), cphs/cphs-dialogs.tsx (6), cphs/[committeeId]/committee-detail.tsx (6), …/certificacion/certification-panel.tsx (5), capa/manual-capa-dialog.tsx (4), incidentes/public-report-actions.tsx (3); app/(public)/reportar-incidente/report-form.tsx:73-75,93
Evidencia: [código, recuento por script] `<Field>` sin prop `required` cuyo hijo lleva el atributo `required` (93 casos). [ejecución] `/reportar-incidente`: `required=["occurredAt","location","narrative"]` y no hay ningún `*` en la pantalla.
Impacto: nadie ve qué campos son obligatorios hasta que el navegador lo avisa campo a campo; en el diálogo de «Nuevo requisito» (14 campos) es una carrera de ensayo y error.
Corrección: pasar `required` a `Field` (muestra `*` y `aria-required`), y devolver `fieldErrors` del servidor a `Field error` en vez de un `<p role="status">` (ver PV2-08).
Novedad: Nuevo

### PV2-27 — Diálogos de acta (CPHS) se cierran con clic fuera o Esc y pierden hasta 20.000 caracteres sin avisar
Severidad: Medium
Regla: Checklist «mutation success/error feedback»; interfaces con textos largos (no perder lo tecleado)
Rutas: /prevencion/cphs/[committeeId] («Cerrar acta»), /prevencion/cphs (diálogos de sesión/revisión), /prevencion/cgrd («Registrar acta»)
Archivo: app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:506-510 y :559-561 (`<Textarea name="minutes" maxLength={20_000}>` sin estado controlado); components/ui/dialog.tsx:51-83 (sólo gestiona `onEscapeKeyDown` para el combobox; no hay guarda de cambios sin guardar ni `onInteractOutside`)
Evidencia: [código] el diálogo «Cerrar acta» reúne fecha-hora, asistencia por integrante, acta (20–20.000 caracteres) y N acuerdos con responsable/plazo; Radix cierra por defecto ante clic en el overlay o Esc y el estado local se descarta al cerrar (`setHeldAt(toLocalInputValue(new Date()))` en la reapertura, :507).
Impacto: el secretario que redacta el acta de una sesión y toca fuera del cuadro (o pulsa Esc para cerrar el selector de fecha) pierde todo; no hay borrador. En escritorio con red inestable el mismo diálogo se quedaría sin mensaje claro (PV2-08).
Corrección: `onInteractOutside={(e) => e.preventDefault()}` y confirmación «¿Descartar el acta sin guardar?» cuando hay texto (prop `dirty` en `DialogContent`), o autoguardar un borrador local (`localStorage` por comité); el botón «Cerrar acta» debería quedar fuera del área con scroll (`DialogFooter` fijo).
Novedad: Nuevo

### PV2-28 — Coordinación: dos botones por fila y sin tarjeta móvil
Severidad: Low
Regla: TB4, TB6
Rutas: /prevencion/coordinacion
Archivo: app/(app)/prevencion/coordinacion/engagements-workbench.tsx:129-181 (`TableRoot` + `Table` con 8 columnas; «Agregar medida» y «Cerrar» en cada fila abierta, :180-181)
Evidencia: [código] usa `TableRoot` (correcto) pero no `DataTable`/`renderMobileCard`; la fila trae asunto, contraparte, tipo, faena, medidas y estado, con dos botones secundarios de igual peso.
Impacto: en el teléfono la tabla de 8 columnas se desplaza de lado; «Cerrar» (irreversible: no hay reabrir, COO-02) queda pegado a «Agregar medida».
Corrección: `DataTable` con `renderMobileCard` y una sola acción TB3 («Agregar medida» si falta, «Cerrar» cuando no quedan abiertas) con el resto en `RowActions`.
Novedad: Nuevo (la imposibilidad de reabrir/corregir: Ya reportado COO-02)

### PV2-29 — Acuse de AST sin token (público): una caída de red reemplaza la página por el error global y el error del servidor no se anuncia
Severidad: Low
Regla: interfaces de faena (mala conectividad y reintento); WCAG 2.2 4.1.3 (mensajes de estado)
Rutas: /acuse/[kind]/[targetId]/[token] (estática: requiere token firmado; no se pudo abrir)
Archivo: app/(public)/acuse/[kind]/[targetId]/[token]/ack-form.tsx:29 (`useActionState(submitPublicAcknowledgement, …)`) y :53-55 (`<p className="text-sm text-[var(--color-danger)]">` sin `role="alert"`); app/(public)/ no tiene `error.tsx` (sólo `app/global-error.tsx`: «Ocurrió un error crítico. Por favor recarga la página.»)
Evidencia: [sólo estático] la acción `submitPublicAcknowledgement` (acuse/actions.ts:23-55) captura los errores de negocio pero no una caída de transporte; una excepción lanzada desde una acción de `useActionState` se vuelve a lanzar en el render y llega al límite de error más cercano, que hoy es el global (reemplaza el `<html>`). Los mensajes de «Demasiados intentos» y de token inválido aparecen sin `role="alert"`.
Impacto: el trabajador que acusa recibo del AST sin señal ve «Error inesperado» a pantalla completa y debe recargar sin saber si el acuse quedó registrado; el lector de pantalla no anuncia los rechazos.
Corrección: `app/(public)/error.tsx` con «Sin conexión: tu acuse no se registró. Vuelve a intentarlo» y botón «Reintentar»; envolver el `action` en `try/catch` devolviendo `{ ok:false, message }`; `role="alert"` en el mensaje.
Novedad: Nuevo

### PV2-30 — /reportar-incidente: el folio (única referencia anónima) no se destaca ni se puede copiar; trato mixto tú/usted y fecha nativa sin tope
Severidad: Low
Regla: interfaces de faena (lenguaje claro, pocos pasos); A6 (`DatePicker`); DESIGN.md § Tipografía (códigos en mono)
Rutas: /reportar-incidente
Archivo: app/(public)/reportar-incidente/actions.ts:43 («Reporte recibido. Su folio es ${code}.») y report-form.tsx:48-56 («Guarda el folio…», `text-sm font-medium`, sin `role="status"` ni acción); report-form.tsx:73 (`<Input name="occurredAt" type="date" required />` sin `max`)
Evidencia: [código + ejecución] la pantalla de éxito mezcla «Su folio» (usted) y «Guarda el folio» / «tu nombre» (tú); el folio va dentro de una frase de 14 px, no en mono ni con botón «Copiar»; no hay «Reportar otro». El selector de fecha nativo permite fechas futuras (y su formato depende del navegador).
Impacto: quien reportó de forma anónima y necesita referirse luego al caso depende de memorizar una frase; en un teléfono compartido de faena se pierde al cerrar la pestaña.
Corrección: destacar el folio en una caja (`font-mono text-lg`) con «Copiar» y «Reportar otro»; usar un solo trato (tú, como el resto del formulario); `DatePicker` con `max={todayInChile()}` (o la restricción `max` en el input).
Novedad: Nuevo

### PV2-31 — Higiene: columnas que repiten el mismo valor en todas las filas y un ciclo vencido que la fila llama «Pendiente»
Severidad: Medium
Regla: TB2 (≥ 80 % iguales no es columna), TB3 (la alerta dice qué hacer y el estado vence), TB7
Rutas: /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId]
Archivo: app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:126-127 y :138 (columna «Retirado»: `{member.leftOn ?? "—"}`); app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:63 (`overdue` se calcula con `item.dueOn < todayInChile()`), :108-122 (columnas «Matriculado», «Vence» y «Estado», este último con `SURVEILLANCE_STATUS_LABELS[item.status]`)
Evidencia: [ejecución] GES-CHA-RUI-01: «Retirado» = «—» en las 6 filas (100 %). Programa PV-CHA-PREXOR: la cabecera dice «Vencidos 6», pero las 6 filas muestran «Estado: Pendiente» con «Vence 2026-11-20» (anterior al 2026-12-03); la acción «Registrar resultado» sí aparece. El estado de la fila no refleja el vencimiento que la cabecera cuenta.
Impacto: una columna siempre vacía ocupa ancho y obliga a leer 6 guiones; quien mira sólo la tabla cree que el control está «pendiente» en plazo cuando ya incumplió el ciclo de vigilancia de salud (obligación legal).
Corrección: quitar «Retirado» (mostrar «Retirado el …» sólo en la fila que lo tenga, `Badge`) y «Matriculado» (sube a texto secundario); en «Estado» usar «Vencido hace N días» (`Badge` warning/danger) cuando `dueOn < todayInChile()` y el estado es `pending`/`summoned`, manteniendo «Registrar resultado» como acción TB3.
Novedad: Nuevo

### PV2-32 — Ficha de CAPA: prioridad, conciliación, eficacia y tipo de cambio salen como enum crudo y la fecha en ISO
Severidad: Medium
Regla: A6 (nunca el valor crudo de enum; mapear a etiqueta + `Badge`), TB7
Rutas: /prevencion/capa/[id]
Archivo: app/(app)/prevencion/capa/[id]/page.tsx:80 (`${bundle.action.priority} · ${bundle.action.targetDate}`), :81 (`value={bundle.action.reconciliationStatus}`), :82-84 (`effectivenessStatus`), :121-123 (`item.changeType` cuando no es `status`)
Evidencia: [ejecución] `/prevencion/capa/mock-prev-a-capa-0088` (admin): «Prioridad / plazo: medium · 2026-11-01», «Conciliación: needs_assignment», «Eficacia: effective · Verificado en recorrido…» y filas del «Historial inmutable» tituladas «evidence» y «created». La lista (`capa-list.tsx`) sí traduce prioridad y estado (`PRIORITY_LABEL`, `CAPA_STATUS_LABELS`).
Impacto: la ficha de la acción correctiva —el documento al que llega todo el equipo desde la lista, el PPA o un incidente— mezcla español con identificadores internos y un plazo sin formato; la jefatura no puede leer a primera vista si la CAPA está conciliada o fue eficaz.
Corrección: reutilizar `PRIORITY_LABEL` y mapas `CAPA_RECONCILIATION_LABELS`/`CAPA_EFFECTIVENESS_LABELS`/`CAPA_CHANGE_LABELS` (en `lib/prevention/capa.ts`) con `MetaBadge`, y `formatDate(targetDate)`; el hallazgo generado desde PPA (`Carlos Saez Ferreira · conductor_batea`) debería traducir `tipoTrabajo` con `tipoTrabajoLabel` al componerse en el servicio.
Novedad: Nuevo

### PV2-33 — «Revisar accesos sensibles» se muestra a quien no puede abrirlo
Severidad: Low
Regla: Prioridad: autorización / paridad ruta–navegación (AGENTS.md «Authorization and Navigation Parity»: lo que se muestra debe corresponder a lo permitido; la UI no es frontera pero no debe ofrecer callejones sin salida)
Rutas: /prevencion/documentacion/regularizacion → /prevencion/privacidad/auditoria
Archivo: app/(app)/prevencion/documentacion/regularizacion/page.tsx:39-41 (`<Link href="/prevencion/privacidad/auditoria">` incondicional; la página sólo exige `prevention:docs:publish`, :19); app/(app)/prevencion/privacidad/auditoria/page.tsx:20 (`can(session, "prevention:privacy:audit")` o `/forbidden`); modules/prevention/manifest.ts:911-913 (`prevention:privacy:audit` sólo para `jefa_chome` y `administrador`) frente a `docs:publish` = administrador, jefa_chome y prevencionista (lib/__tests__/prevention-rbac.test.ts:280)
Evidencia: [código + semillas RBAC] un `prevencionista` ve el botón «Revisar accesos sensibles» en Regularización y aterriza en `/forbidden`. El servidor sí protege la ruta (no hay fuga), el defecto es el enlace.
Impacto: callejón sin salida en una pantalla de trabajo diario del prevencionista; además enseña que existe una auditoría a la que no tiene acceso.
Corrección: `{can(session, "prevention:privacy:audit") && <Button asChild …>}` en la cabecera de Regularización.
Novedad: Nuevo

### PV2-34 — Mapa de riesgos: marcadores de 16 px dentro de un `role="button"` y nivel de riesgo sólo por color, sin leyenda
Severidad: Medium
Regla: WCAG 2.2 4.1.2 (axe `nested-interactive`), 2.5.8 (blanco ≥ 24 px; 44 px en móvil según DESIGN.md), 1.4.1 (uso del color); DESIGN.md § Gráficos («Estado ≠ categoría», leyenda)
Rutas: /prevencion/cgrd/mapa
Archivo: app/(app)/prevencion/cgrd/mapa/risk-map-panel.tsx:147-154 (contenedor `role="button"` con `tabIndex` y `onClick` cuando `canEdit`) y :169-177 (cada marcador es un `<button className="absolute size-4 …" style={{ backgroundColor: riskLevelColor(…) }}>`); lib/prevention/risk-levels.ts:61-64
Evidencia: [código] el contenedor es `role="button"` (con `aria-label` que invita a hacer clic para ubicar un marcador) y contiene botones hijos: los hijos de un `role=button` son presentacionales, así que lector de pantalla y teclado no alcanzan los marcadores como controles independientes; cada marcador mide 16×16 px. No hay leyenda visible del color (`riskLevelColor`); el nivel sólo está en `aria-label`/`title` (tooltip al pasar el puntero).
Impacto: en un teléfono (o con baja visión) es imposible tocar un marcador concreto cuando hay varios cercanos; quien ve el plano no sabe qué color es «Importante» o «Intolerable» sin pasar el mouse por cada punto.
Corrección: contenedor `div` con un botón explícito «Agregar marcador» (y el clic sobre el plano como atajo de puntero), marcadores `size-6` (≥ 24 px, 44 px con zona de toque) con forma además de color (círculo/triángulo/cuadrado por nivel) y una leyenda `RiskLevelLegend` bajo el plano.
Novedad: Nuevo

### PV2-35 — CAPA: el código y el plazo se parten en dos líneas y el hallazgo trae el tipo de trabajo como identificador interno
Severidad: Low
Regla: DESIGN.md § Tipografía («un código, una cifra con su unidad y una fecha no se parten en dos líneas: `TableCell nowrap`»); A6 (enum crudo)
Rutas: /prevencion/capa
Archivo: app/(app)/prevencion/capa/capa-list.tsx:221-226 (celda del código sin `nowrap`), :236-239 (celda de plazo sin `nowrap`); el texto del hallazgo («… · conductor_batea») lo compone el servicio al derivar una CAPA desde un PPA (se ve en :230, `item.finding`)
Evidencia: [ejecución] 1440×900 (`qa/reports/uiux-2026-12-03/PV2-capa-desktop.png`): «CAPA-2026-» / «0127» en dos líneas, «2026-11-» / «01» en dos líneas; hallazgos «Carlos Saez Ferreira · conductor_batea» y «Jose Ernesto Chavarria Monares · conductor_ampliroll».
Impacto: el folio (que se cita por teléfono y correo) y la fecha límite quedan ilegibles de un vistazo, y el texto del hallazgo muestra claves internas de la taxonomía de trabajos.
Corrección: `<TableCell nowrap>` en código y plazo (el primitivo ya lo resuelve); en el servicio que genera el hallazgo usar `tipoTrabajoLabel(…)`.
Novedad: Nuevo

### PV2-36 — Estados vacíos sin CTA en Requisitos legales y CAPA, y tiles con «0» pelado
Severidad: Medium
Regla: A4 (qué significa + qué hacer + CTA real), A1 (un tile vacío muestra la acción para dejar de estarlo, nunca «0» pelado), Checklist «empty state + real CTA»
Rutas: /prevencion/requisitos-legales, /prevencion/capa
Archivo: app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:59-61 (tres `EmptyState` sin `action`: «Sin requisitos registrados», «Sin decisiones de aplicabilidad», «Sin brechas…») y :57 (tiles `0`, `0`, `0/0`, `0`); app/(app)/prevencion/capa/capa-list.tsx:194-200 (`action` sólo `hayFiltroActivo ? <Button>Ver todas</Button> : undefined`)
Evidencia: [ejecución] `/prevencion/requisitos-legales` (base mock sin requisitos): cuatro tiles «0 / 0 / 0/0 / 0» y «Sin requisitos registrados · Crea requisitos por artículo o cláusula, no sólo por nombre de norma.» sin botón (`qa/reports/uiux-2026-12-03/PV2-reqlegales-desktop.png`); el único camino es «Nuevo requisito» en la cabecera, que la captura aún no mostraba. [código] CAPA sin datos: «Aún no hay acciones CAPA» sin botón aunque el usuario con `prevention:capa:manage` tiene «Nueva acción» en la cabecera.
Impacto: el registro legal es justo el módulo que parte vacío (LEG-03 de la auditoría funcional): la primera persona que entra lee el texto de ayuda, no encuentra qué pulsar y las cuatro cifras en cero no le dicen qué falta.
Corrección: `EmptyState action={canAssess ? <CreateRequirementDialog …/> : undefined}` en la primera pestaña (y «Importar» si existe); en CAPA, `action={canManage ? <ManualCapaDialog …/> : undefined}`; cuando `requirementsInForce === 0` ocultar la tira de tiles o mostrar «Sin requisitos: crea el primero».
Novedad: Nuevo (que el registro legal arranque vacío: Ya reportado LEG-03 de AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md; aquí el defecto es de la pantalla vacía)
