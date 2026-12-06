# MAN — Mantención (`/mantencion/*`, `/m/mantencion*`, impresos) — auditoría UI/UX 2026-12-03

Base: HEAD `51aa0747c`, rama `fix/ci-verde`. Verificado contra el código ACTUAL; las auditorías previas
(`AUDITORIA_UI_MANTENCION_2026-11-28.md`, `AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md`, `AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md`,
`qa/reports/mantencion-auditoria-2026-11-16.md`) se cruzaron con `grep` por archivo y componente de cada candidato. Autorización: todas las server actions de `app/(app)/mantencion/**/actions.ts`
(y `ot/[id]`, `notas-pedido`, `pautas/[id]`, `registros`, `dispositivos`, `catalogos`, `equipos`, `repuestos`) pasan por `guardPermission`/`guardAnyPermission`
y las pantallas por `requirePermission`/`requireAnyPermission`; en lo revisado (lista y ficha de OT, asignación en lote, Registros, Notas, Dispositivos, Catálogos, Pautas, Panel) no apareció ninguna acción u opción que el cliente oculte con `can(...)` sin su control equivalente en el servidor. Paridad ruta/menú/servidor comprobada con las sesiones admin, jefemant, mecánico, solicitante y supervisor de faena (redirecciones y `/forbidden` coherentes).

Límites del entorno: durante la auditoría el `next dev` de :3180 estuvo saturado (load average 25–57, reinicio a mitad de camino, respuestas de 15–150 s),
así que la evidencia de ejecución es parcial (ver `MAN-cobertura.tsv`). La base mock no tiene notas de pedido (`mant_parts_notes` = 0), por lo que
lo que depende de datos de notas queda como «verificar con datos».

### MAN-01 — La tecla «R» marca el registro como revisado desde cualquier parte de la página, sin confirmar, sin deshacer y sin forma de apagarla
Severidad: Medium
Regla: WCAG 2.2 2.1.4 (Atajos con teclas de carácter, nivel A) · Checklist: «mutation success/error feedback» y «destructive-action confirmation» (la revisión cierra observaciones y no se revierte)
Rutas: `/mantencion/registros/[id]` (sólo cuando se llegó desde una lista: `?lista=`; verificado el montaje en `registros/[id]/page.tsx` por el prop `queue`)
Archivo: `components/mantencion/jefatura/registros/record-actions.tsx:48,54-61,98,130-141,161-166`; efecto en servidor `lib/services/mantencion/record-lifecycle.ts:236-262`
Evidencia: [sólo estático]
```
const shortcutOn = queue !== null && active && canReview && review !== "revisado" && !reviewOp.pending      // :98
document.addEventListener("keydown", onKeyDown)                                                           // :138 (document, no el botón)
if (event.key !== "r" && event.key !== "R") return false                                                  // :58
const closed = (await closeOpenObservations(tx, [record.id], viewer.userId)).get(record.id) ?? 0         // record-lifecycle.ts:248
```
`aria-keyshortcuts="R"` sólo lo declara; no hay ajuste para desactivarlo ni para reasignarlo, y el filtro `isEditableTarget` no cubre un `role="combobox"` ni un `contenteditable` hijo de un widget de terceros.
Impacto: quien revisa una cola de registros con reconocimiento de voz, con un teclado de un solo dedo o simplemente al teclear una «r» con el foco fuera de un campo dispara «Marcar revisado y siguiente». La acción persiste `review = 'revisado'`, **cierra sin respuesta las observaciones abiertas del registro** (`observationsClosedWithoutResponse`) y salta al siguiente registro; el único aviso es un toast breve del registro anterior, y no existe la acción inversa (sólo «Observar» lo vuelve a «observado»). Una revisión hecha por error pasa al siguiente registro sin que quien revisa lo note.
Corrección: (1) quitar el atajo de letra sola, o exigir un modificador (`Alt+R`/`Shift+R`) y mostrarlo en el `title`; (2) si se conserva, activarlo sólo con el foco dentro de la barra de acciones del registro (patrón «activo sólo con foco», 2.1.4c) y ofrecer «Deshacer» en el toast de éxito (`toast.success(..., {action})` ya existe en `ot-actions.tsx:182`). La capa correcta es `RecordActions` (única consumidora).
Novedad: Nuevo

### MAN-02 — La app del mecánico dice «Necesitas señal para entrar» cuando la plataforma sólo está lenta: la sonda de 5 s decide y no se intenta registrar el teléfono
Severidad: Medium
Regla: Checklist: «loading feedback» / interfaces de faena con mala conectividad (BRIEF §8) · app/AGENTS.md (mensajes que corresponden a la causa)
Rutas: `/m/mantencion` (primer ingreso en un teléfono; también tras vaciar datos del navegador)
Archivo: `lib/mantencion/client/freshness.ts:39-40,86-90`; `lib/mantencion/client/bootstrap.ts:79-81,116`; `components/mantencion/app/boot-screens.tsx:20-23`; `components/mantencion/app/mant-app.tsx:220`
Evidencia: [ejecución, reproducido a propósito] mecánico, 390 px, servidor sano: con `page.route` retrasando 7 s SÓLO la sonda `HEAD /api/mantencion/dispositivo`, la app mostró «Necesitas señal para entrar · La primera vez que entras en este teléfono hace falta señal» con el navegador en línea; el registro de peticiones a `/api/mantencion/*` contiene una sola entrada, el `HEAD` (abortado: `net::ERR_ABORTED`), y ningún `POST /api/mantencion/dispositivo`: la app nunca intentó registrar el teléfono. Captura: `qa/reports/uiux-2026-12-03/MAN-pwa-necesita-senal-mobile.png`. Se observó lo mismo, sin simulación, al cargar la ruta con el `next dev` saturado (dos cargas seguidas; el servidor registró `HEAD … 204 in 3.2s`, `next-dev.log:1276`).
```
const PROBE_TIMEOUT_MS = 5_000                                   // freshness.ts:39
if (last.kind !== "offline" || last.timedOut) break             // :89  (tras un tiempo agotado no reintenta)
const needsCredential = input.fresh && (!sessionAccount || ...) // bootstrap.ts:79 (sin sonda ok → fresh=false → no registra)
if (!target && !blocker) blocker = serverDown ? "server-down" : "needs-signal"   // :116
```
Impacto: en el primer uso (el único momento en que se exige señal) una conexión de 3G/limitada en faena que tarde más de 5 s en contestar una petición `HEAD` deja al mecánico en un callejón: la app declara «sin señal» sin haber intentado registrar el dispositivo (la petición real tiene 45 s de plazo, `api.ts:44`), «Reintentar» recarga toda la página y repite la misma apuesta de 5 s. Es el mismo síntoma que `qa/reports/mantencion-auditoria-2026-11-16.md` APP-1 describió para el reloj del teléfono: el arreglo cambió la causa (ahora un umbral de 5 s) pero no el efecto.
Corrección: en `bootstrapDevice`, cuando NO hay ninguna cuenta guardada y la sonda dio `offline` por tiempo agotado, intentar `register()` igualmente (su plazo es 45 s y distingue 5xx/red) y sólo declarar `needs-signal` si ese intento falla por red; o subir el plazo de la sonda a 15–20 s cuando no hay cuenta. El texto debe distinguir «sin señal» de «la plataforma tarda»: `NeedSignal` hoy sólo sabe decir lo primero.
Novedad: Nuevo (variante residual de APP-1, `qa/reports/mantencion-auditoria-2026-11-16.md`)

### MAN-03 — En la correctiva, la «X» de una foto del trabajo la borra al instante (sin deshacer) y la deja sin respaldo
Severidad: Medium
Regla: Checklist: «destructive-action confirmation»; interfaces de faena: «que no se pierda lo tecleado/capturado» (BRIEF §8); objetivos táctiles
Rutas: `/m/mantencion` → «Registrar correctiva» → paso «Fotos»
Archivo: `components/mantencion/app/photo-slot.tsx:119-126,131-152`; `app/(mecanico)/mant-screens.css:119-120`
Evidencia: [sólo estático]
```
<button type="button" onClick={() => onRemove(photoId)} aria-label={`Quitar foto ${index + 1}`}><IconClose /></button>   // :125
onRemove={(removed) => { onRemove(removed); void releasePhoto(removed) }}                                          // :148
.thumb button { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; ... }                           // mant-screens.css:120
```
La foto de la preventiva (`PhotoSlot`) ya tiene «Deshacer» 5 s (`useUndoRemove`, :27-70); la miniatura de la correctiva no: borra del borrador y suelta el blob en el mismo toque.
Impacto: el botón de 44 px se superpone en la esquina de la foto (4 px del borde); al desplazar la pantalla con el pulgar sobre una foto basta un toque de refilón para perderla. La foto es la evidencia del trabajo (se timbra con fecha y patente) y el equipo puede haber salido del taller: no siempre se puede repetir.
Corrección: el mismo `useUndoRemove` de `PhotoSlot`, aplicado en `Thumb` (el primitivo ya existe en este archivo); mientras corre la ventana, mostrar «Foto quitada · Deshacer» en lugar de la miniatura.
Novedad: Ya reportado (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-APP-31, cierre «Parcial: las miniaturas de la correctiva siguen quitando al instante») — sigue vigente

### MAN-04 — En la app del mecánico, un aviso de seguridad de la pauta y el rótulo de producto van a 12 y 11 px, por debajo del piso de 14 px que la propia PWA declara
Severidad: Low
Regla: DESIGN.md § «Tipografía de la PWA del mecánico (UI-TRV-12)» («Piso de 14 px en `.dtag`, `.pill` y `.cap`»); WCAG 2.2 1.4.4/1.4.12 (lectura a pleno sol)
Rutas: `/m/mantencion` (inicio, pantalla de arranque, paso «Pauta» de la preventiva)
Archivo: `app/(mecanico)/mant-app.css:158`; `components/mantencion/app/step-pauta.tsx:89`; `components/mantencion/app/home-screen.tsx:149`; `components/mantencion/app/boot-screens.tsx:9`
Evidencia: [ejecución parcial] `/m/mantencion` (mecánico, 390 px): `metrics.tiny` devuelve `11px Mantención` en el inicio (captura `qa/reports/uiux-2026-12-03/MAN-pwa-inicio-mobile.png`) y en la pantalla de arranque (`MAN-pwa-necesita-senal-mobile.png`); `.warn` (12 px) sólo por código: la cuenta de prueba no tiene una preventiva con `manufacturerWarning`.
```
.warn { ... font-size: 12px; font-weight: 600; ... }                                   // mant-app.css:158
<span className="warn">Confirmar con pauta del fabricante</span>                         // step-pauta.tsx:89
<span className="cap" style={{ fontSize: 11 }}>Mantención</span>                         // home-screen.tsx:149, boot-screens.tsx:9
```
La guarda `components/__tests__/design-tokens-contrast.test.ts` sólo mide `.dtag`, `.pill` y `.cap` en la hoja de estilos, no `.warn` ni el `style` en línea que baja `.cap` a 11 px.
Impacto: «Confirmar con pauta del fabricante» es la única señal de que un punto de la pauta no está validado por Chome; el mecánico la lee a 12 px, en una etiqueta ámbar pegada al nombre del punto, justo en el texto que el resto de la PWA lleva a 14–17 px. El rótulo «Mantención» (qué app es) queda a 11 px.
Corrección: `.warn` a `font-size: 14px` y en su propia línea bajo el nombre del punto (`display:block; margin:4px 0 0; margin-left:0`); quitar el `style={{ fontSize: 11 }}` y dejar el `.cap` de 15 px (o una clase `.brand .cap` en el CSS, cubierta por la guarda).
Novedad: Nuevo

### MAN-05 — Tras exigir una OT para toda nota de pedido, la bandeja y el formulario siguen ofreciendo pedir repuestos «para la faena»
Severidad: Low
Regla: BRIEF §10 («textos que no corresponden a la acción») · A4 (vacíos en lenguaje de usuario que dicen qué hacer)
Rutas: `/mantencion/notas-pedido` (cabecera y estado vacío de «Pendientes»), `/mantencion/notas-pedido/nueva`
Archivo: `app/(app)/mantencion/notas-pedido/page.tsx:39,125`; `app/(app)/mantencion/notas-pedido/nueva/page.tsx:46`; contraste con `components/mantencion/jefatura/notas-pedido/new-note-form.tsx:37,202`
Evidencia: [sólo estático] (la base mock no tiene notas; el vacío «No hay notas pendientes» es el estado real de la pantalla)
```
description="Repuestos que se piden para las órdenes de trabajo y para las faenas."                                   // page.tsx:125
description="Pide repuestos para una orden de trabajo o para la faena. Quien resuelve las notas decide ..."          // nueva/page.tsx:46
helper="... : "Una nota de pedido nace de la OT del equipo que la necesita."                                          // new-note-form.tsx:202
```
Desde `776c8df80` (2026-12-02, «toda nota nace de una OT», `CHECK mant_parts_notes_work_order_required`) una nota sin OT sólo existe como legado.
Impacto: quien entra a «Nueva nota» por la descripción («o para la faena») ve en el mismo formulario que la OT es obligatoria y, si la faena no tiene OT abiertas, un callejón («abre una OT para pedir repuestos»). El estado vacío de la bandeja repite la promesa vieja.
Corrección: reescribir las tres descripciones («Repuestos que se piden para una orden de trabajo» / «Pide repuestos para una orden de trabajo abierta…») y, cuando la faena no tenga OT abiertas, que el `helper` del campo lleve un enlace a «Nueva orden» (el formulario ya conoce `orderOptions.length === 0`).
Novedad: Nuevo

### MAN-06 — Las tarjetas móviles de Registros, Notas de pedido y Historial llevan botones «Ver …» y de 5 a 8 datos: TB4 y TB6 no se cumplen
Severidad: Low
Regla: TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón “Ver”») · TB6 («identidad + señal o acción + como mucho dos datos más»)
Rutas: `/mantencion/registros` (390 px), `/mantencion/notas-pedido`, `/mantencion/registros/historicos` (también escritorio: «Ver el trabajo» en cada fila); `/mantencion/equipos`, `/mantencion/repuestos` y OT repiten el exceso de datos (sin botón «Ver»)
Archivo: `components/mantencion/jefatura/registros/records-table.tsx:191-224`; `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:136-157`; `components/mantencion/historial/history-table.tsx:139-170`; `components/mantencion/jefatura/equipos/equipment-table.tsx:197-235`
Evidencia: [ejecución] admin, 390 px, recuento de `<dt>` por tarjeta y alto mediano: Registros 6 campos + fecha y faena + botón «Ver el registro», 333 px por tarjeta (`MAN-registros-mobile.png`); Historial 5 campos + «Vista previa» y «Ver el trabajo», 325 px; OT «En taller» 5 campos (máx. 6), 278 px; Catálogo de repuestos 4 campos, 201 px. Notas: 4 campos + «Ver la nota» (sólo por código: la base mock no tiene notas). Historial en escritorio: la columna «Ficha» dice «Ver el trabajo» en 25 de 25 filas (`MAN-historial-desktop.png`).
```
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver el registro</Link></Button>   // records-table.tsx:205-209
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver la nota</Link></Button>        // parts-notes-table.tsx:142-146
<HistoryPreviewButton ...>Vista previa</HistoryPreviewButton> ... <Link ...>Ver el trabajo</Link>            // history-table.tsx:144-154
```
En cambio la tarjeta de OT (`ot-table.tsx:158`) y la de Equipos usan la identidad como enlace: ese es el patrón de TB4.
Impacto: en el teléfono la tarjeta de un registro ocupa ~2 pantallas y su acción primaria es el botón genérico «Ver el registro»; el número de datos hace que la señal (Alerta/Resultado) quede al final. En Historial hay dos controles por tarjeta que abren casi el mismo contenido.
Corrección: en `ResponsiveDataListCard` (primitivo) ofrecer `href` para que el título sea el enlace de la tarjeta (44 px) y retirar `actions` «Ver …» de estas tres listas; recortar los campos a identidad + señal + 2 datos y dejar el resto al detalle.
Novedad: Ya reportado en parte (`AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md` SIM-HIS-4: dos botones por tarjeta del Historial — sigue vigente); el resto (TB4/TB6 en Registros, Notas y Equipos): Nuevo

### MAN-07 — Los diálogos con texto libre de Pautas, Registros y Notas descartan lo escrito con Esc o un clic fuera, sin avisar; la guarda existe sólo en las OT
Severidad: Medium
Regla: Checklist: «destructive-action confirmation» / pérdida de lo tecleado (BRIEF §8, §10) · app/AGENTS.md (capa compartida primero: `components/AGENTS.md` «Fix Shared UI Problems at the Correct Layer»)
Rutas: `/mantencion/pautas/[id]` («Editar detalle y condición», «Notas por marca»), `/mantencion/registros/[id]` («Observar», «Confirmar hito»), `/mantencion/notas-pedido/[id]` (motivo al rechazar/anular/poner en espera)
Archivo: `components/mantencion/jefatura/pautas/schedule-brand-notes-dialog.tsx:53`; `components/mantencion/jefatura/pautas/schedule-item-dialog.tsx:61`; `components/mantencion/jefatura/registros/confirm-milestone.tsx:82-87,109`; `components/mantencion/jefatura/registros/record-actions.tsx:101-105,201`; `components/mantencion/jefatura/notas-pedido/note-reason-dialog.tsx:68`; la guarda que sí existe: `components/mantencion/jefatura/ot/ot-action-dialogs/use-ot-action.ts:62-70` (`useDiscardGuard`, usada sólo por 5 archivos de `ot/`)
Evidencia: [ejecución] admin, 1440: en `/mantencion/registros/mock-mant-rec-00020`, «Observar» + 120 caracteres escritos + clic en el fondo → el diálogo se cierra sin preguntar y al reabrirlo el campo está vacío; en `/mantencion/pautas/oljlJj_WRs9bM0ZHckBjK`, «Notas por marca» + texto + Esc → se cierra sin preguntar (captura con el texto escrito: `qa/reports/uiux-2026-12-03/MAN-pauta-notas-marca-desktop.png`). Por código: `grep -rln useDiscardGuard components app` → `new-ot-sheet`, `edit-ot-sheet`, `ot-action-dialogs`, `reason-dialog`, `finish-dialog`. El `DialogContent` base (`components/ui/dialog.tsx:48-100`) no intercepta `onInteractOutside` ni pregunta al cerrar.
```
<Dialog open onOpenChange={(open) => { if (!open) onClose() }}>                       // schedule-brand-notes-dialog.tsx:53 y schedule-item-dialog.tsx:61
<Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); else close() }}>  // confirm-milestone.tsx:109 → close() hace reset()
function closeObserve() { setObserveOpen(false); setText(""); ... }                    // record-actions.tsx:101 (borra hasta 1000 caracteres)
```
Impacto: `UI-OT-6` ya describió el problema para las OT (se arregló allí). Las pantallas nuevas del 02-12 repiten el defecto: en «Notas por marca» hay un campo de 300 caracteres por cada marca de la pauta (norma de aceite, scanner…) y un clic fuera del cuadro, o un Esc al cerrar el selector del navegador, borra todo el trabajo sin pedir confirmación; lo mismo con la observación de un registro (1000 caracteres) o el motivo de confirmar un hito (que además «no se puede cambiar después»).
Corrección: en la capa compartida: que `DialogContent`/`Dialog` acepten un `dirty` y, con él, sustituyan el cierre por la pregunta «¿Descartar lo que escribiste?» (la misma de `useDiscardGuard`), y que cada uno de estos diálogos pase su `dirty` (texto distinto del guardado). Después retirar `useDiscardGuard` de `ot/`.
Novedad: Ya reportado en parte (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-OT-6, sólo OT; sigue vigente para los diálogos listados, todos posteriores o no cubiertos)

### MAN-08 — «¿Olvidaste tu contraseña?» de la app del mecánico lleva a la pantalla de escritorio de la plataforma, fuera del alcance de la PWA, y termina en el login de escritorio
Severidad: Low
Regla: BRIEF §8 (interfaces de faena: pocos pasos) · coherencia con `app-login.tsx` («la app instalada nunca salta al login de escritorio») y con el `scope` de `public/mant-manifest.json:7`
Rutas: `/m/mantencion/entrar` → `/recuperar` → `/login`
Archivo: `components/mantencion/app/app-login.tsx:77`; `app/(auth)/recuperar/forgot-form.tsx:24`; `public/mant-manifest.json:6-7`; `proxy.ts:74-75`
Evidencia: [sólo estático]
```
<Link href="/recuperar" className="lnk" ...>¿Olvidaste tu contraseña?</Link>      // app-login.tsx:77
"start_url": "/m/mantencion", "scope": "/m/mantencion"                              // mant-manifest.json
<Link href="/login" ...>Volver al inicio de sesión</Link>                           // recuperar/forgot-form.tsx:24
```
Impacto: un mecánico que olvidó su clave en la PWA instalada sale del alcance declarado en el manifiesto (la página se abre fuera de la ventana de la app, en el navegador del sistema según la plataforma), ve el layout de escritorio de `(auth)` y, al terminar, el único camino de vuelta es «Volver al inicio de sesión» → `/login` (login de escritorio, que sin `callbackUrl` lleva a `/dashboard` y no a la app): debe volver a abrir la app a mano. Es justo el salto que `proxy.ts:74` evita para la sesión vencida.
Corrección: dar a la PWA su propia ruta de recuperación bajo `/m/mantencion/` (o llevar `callbackUrl=/m/mantencion/entrar` a `/recuperar` y que `Volver al inicio de sesión` lo respete cuando venga de la app). Mientras no exista, el enlace debe decir que se abre fuera de la app («Recuperarla en el navegador»).
Novedad: Nuevo

### MAN-09 — Los contadores de las pestañas por etapa se escriben sin separador de miles (`2356`, no `2.356`)
Severidad: Low
Regla: DESIGN.md § Tipografía («Una cifra se pasa como número… en es-CL (`2.246`, nunca `2246`)»)
Rutas: `/mantencion/registros` (pestañas «Por revisar», «Observados», «Revisados»), `/mantencion/ot`, `/mantencion/notas-pedido`, `/mantencion/repuestos`, `/mantencion/catalogos` (todas usan `StageTabs`); además Solicitudes, Compras, Recepción y Prevención (capa, incidentes, capacitación)
Archivo: `components/ui/stage-tabs.tsx:96-105`
Evidencia: [sólo estático]
```
{tab.count !== undefined && (<span ...>{" "}{tab.count}</span>)}      // stage-tabs.tsx:96-105: número crudo, sin `formatNumber`
```
Datos: `mant_records` = 843 en la base de auditoría (100 por revisar); producción tiene más. En Registros la pestaña «Revisados» (`buildReviewTabs`, `registros/page.tsx:66-72`; «Todos» no lleva contador) es la que primero cruza los mil.
Impacto: al pasar de 999 registros revisados la pestaña dirá «Revisados 1234» mientras el resto de la plataforma escribe `1.234`; dos formatos de cifra en la misma pantalla (hoy no se ve con la base mock: ninguna pestaña llega a 1.000).
Corrección: `StageTabs` formatea con `formatNumber` (es-CL) en el contador y deja el número crudo sólo en el nombre accesible si hace falta. Un solo cambio en el primitivo cubre todas las pantallas que lo usan (13 archivos).
Novedad: Nuevo

### MAN-10 — Equipos tiene acciones por fila («Crear OT», «Ver OT-…») pero ningún filtro «Requiere tu atención (N)»
Severidad: Low
Regla: TB5 · A2 (4–6 filtros primarios: el filtro estructurado debe ser el primero)
Rutas: `/mantencion/equipos`
Archivo: `components/mantencion/jefatura/equipos/equipment-filters.tsx:78-200`; `app/(app)/mantencion/equipos/page.tsx:84-140`; `components/mantencion/jefatura/equipos/equipment-table.tsx:95-116`
Evidencia: [sólo estático] `grep -rn "Requiere tu atención" components app lib` no devuelve ningún archivo del repositorio; la barra de Equipos ofrece búsqueda, faena, tipo, pauta y «Estado de mantención» (un `Select` con 7 estados: Vencida, Próxima, Sin información de preventiva, Al día, Sin lecturas, Sin pauta, Dado de baja) y deja «vencida/próxima» como un valor más de la lista.
Impacto: quien entra a Equipos para saber qué atender hoy debe abrir el desplegable y elegir «Vencida», luego «Próxima» por separado; la cifra de «Falta completar» arriba cuenta otras cosas (sin pauta, sin lecturas, sin incorporar). El contador de la acción visible («Crear OT») no existe como filtro, así que lo accionable y lo filtrable no cuadran (TB5).
Corrección: `SegmentedControl` `Todos · Requiere tu atención (N)` como primer control de `EquipmentFilters`, con la misma condición que `offersWorkOrderAction` (vencida o próxima y activo), calculada en la página con el alcance de quien mira (como `dueVehicleIds`). El resto de las listas de Mantención cumplen la intención de TB5 con sus pestañas por etapa (A5).
Novedad: Nuevo

### MAN-11 — En seis de las siete pestañas de Órdenes de trabajo la columna «Estado» repite el nombre de la pestaña en todas las filas
Severidad: Low
Regla: TB2 (≥ 80 % de filas iguales ⇒ no es columna) · A5 (una dimensión = una representación)
Rutas: `/mantencion/ot?estado=asignada|en_ejecucion|trabajo_terminado|recepcionada|cerrada|anulada`
Archivo: `components/mantencion/jefatura/ot/ot-table.tsx:133-137,231,268,82-94`
Evidencia: [ejecución parcial] `/mantencion/ot?estado=en_ejecucion` (admin, 1440): 4 filas, cada una con la insignia «En taller»; la pestaña activa dice «En taller 4». Capturas: `qa/reports/uiux-2026-12-03/MAN-ot-taller-desktop.png`. Estructural: cada pestaña filtra por exactamente un estado (`listWorkOrders` por `status`).
```
if (tab === "solicitada") return { showStatus: false, ... }                 // :134 (único caso que oculta «Estado»)
if (tab === "asignada") return { showStatus: true, showAssignee: true, ... } // :135
return { showStatus: true, showAssignee: true, showWorkshop: true, ... }     // :136
```
`UI-OT-13` quitó «Estado» sólo de «Por asignar»; el resto quedó con la columna.
Impacto: ruido en cada fila de la lista más usada de Mantención; lo único que informa la celda son las marcas de excepción («Devuelta 1 vez», «Esperando repuesto»), que el diseño de TB2 pide dejar junto a la identidad.
Corrección: `columnsFor` con `showStatus: tab === "abiertas"`; en las demás pestañas, las marcas de excepción pasan a la celda del equipo (o a una columna «Avisos» sólo cuando alguna fila la tiene).
Novedad: Ya reportado en parte (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-OT-13: sólo «Por asignar»/«Asignadas»); el resto de las pestañas: Nuevo

### MAN-12 — La tarjeta «Telemetría Cat» muestra las descripciones de falla en inglés en una plataforma en español
Severidad: Low
Regla: BRIEF §8/§10 (lenguaje claro para quien lee) · app/AGENTS.md (terminología consistente)
Rutas: `/flota/[id]/mantencion` (hoja de vida del equipo; el componente vive en `components/mantencion/jefatura/equipos/`; fuera de la lista MAN pero verificado aquí por ser de Mantención); celda «Equipos Cat» del Panel → `/mantencion/equipos?telemetria=alerta`
Archivo: `components/mantencion/jefatura/equipos/equipment-telematics-card.tsx:34`
Evidencia: [sólo estático] + datos: `select description,count(*) from visionlink_faults group by 1` → «Low Intake Manifold Pressure» (1251), «Injector Actuation Pressure: Other Failure Mode» (263), «Water In Fuel System Switch: Voltage Above Normal» (236), «Warning Lamp short to ground» (133)…
```
<span className="min-w-0 text-sm font-medium ...">{group.description || group.code}</span>      // :34 (el comentario de :33 lo reconoce: «Cat describe en inglés»)
```
Impacto: la gravedad y el tipo ya salen en español (`severityLabel`, `faultTypeLabel`), pero lo que dice QUÉ falla va en inglés técnico; jefatura y supervisión de faena no pueden leer «Water In Fuel System Switch: Voltage Above Normal» sin traducirlo, y la tarjeta es justo la que debería decidir si abrir una OT.
Corrección: un diccionario `visionlink_fault_labels` (código → texto en español) mantenido en `lib/services/mantencion/equipment-telematics.ts`, con el texto de Cat como respaldo entre paréntesis o en `title`; los 12–20 códigos con más registros cubren la mayor parte.
Novedad: Nuevo

### MAN-13 — La casilla compartida (`Checkbox`) deja un blanco de 24 px en el teléfono; las casillas de selección de tarjetas y filtros de Mantención no llegan a 44 px
Severidad: Low
Regla: DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile») · BRIEF §9 (blancos ≥ 44 px)
Rutas: `/mantencion/equipos/incorporar` (la casilla de cada tarjeta móvil), `/mantencion/notas-pedido` (casilla de la tarjeta móvil y «Elegir todas»), `/mantencion/equipos` («En taller», «Mostrar dados de baja» en «Más filtros»), `/mantencion/pautas/[id]` (características de la condición), `/mantencion/equipos/nuevo` y la ficha `/flota/[id]/mantencion` («Editar plan»)
Archivo: `components/ui/checkbox.tsx:25-45`; consumidores: `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:389,427,455`, `components/mantencion/jefatura/notas-pedido/note-lines-select.tsx:108-125`, `components/mantencion/jefatura/equipos/equipment-filters.tsx:99-117`, `components/mantencion/jefatura/equipos/equipment-features-fields.tsx:39-46`
Evidencia: [ejecución] admin, 390 px, `input.closest('label')`: en `/mantencion/equipos/incorporar` las 23 casillas de selección de las tarjetas miden 16×24 (el `label`); en `/mantencion/equipos` («Más filtros») «En taller» 67×24 y «Mostrar dados de baja» 141×24; en `/mantencion/registros` las 25 casillas miden 44×44 porque ese archivo las agranda a mano. El `<label>` es `flex min-h-6` (24 px) con la casilla de 16 px (`h-4 w-4`); el contenedor `min-h-11` de `equipment-filters.tsx:99` mide 44 px pero la zona pulsable es la del `label`, de 24 px. Las casillas de Registros sí lo resuelven a mano (`records-table.tsx:197`, `[&>label]:size-11`).
Impacto: seleccionar líneas de una nota o activar «En taller» con el pulgar exige acertar un blanco de 24 px; el error de un toque cambia el filtro o marca una línea que luego se resuelve en lote («Reservar de bodega», «Enviar a compra»).
Corrección: `Checkbox` con `min-h-11 sm:min-h-6` (el mismo patrón de `Button` y `StageTabs`); retirar el parche local de Registros.
Novedad: Ya reportado (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-NP-19, cierre «Parcial: la casilla no (primitivo `Checkbox`)») — sigue vigente y es de la capa compartida

### MAN-14 — Catálogos: la columna «Estado» dice «Activa» en 15 de 16 marcas (y en el 100 % del resto) y cada fila repite dos botones («Renombrar», «Desactivar»)
Severidad: Low
Regla: TB2 (valor repetido ≥ 80 % no es columna; sólo se marca lo que se sale) · TB4 (acciones raras en `RowActions`, nunca botones iguales repetidos en cada fila) · TB6 (tarjeta móvil)
Rutas: `/mantencion/catalogos` (las cinco pestañas: Marcas, Talleres, Conductores, Tipos de trabajo, Aceites)
Archivo: `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:28-36,76-86,131,143`
Evidencia: [verificado con datos] `select count(*) filter (where is_active), count(*) from <tabla>` en `bodega_uiux_audit`: `mant_brands` 15/16 (94 %), `mant_workshops` 10/10, `mant_drivers` 27/27, `mant_work_types` 4/4, `mant_oils` 4/4.
```
{ key: "isActive", label: "Estado", sortable: true, ... },                            // :31 columna de estado
<TableCell>{row.isActive ? <Badge variant="success">Activa</Badge> : <Badge variant="neutral">Inactiva</Badge>}</TableCell>   // :131
<Button variant="ghost" size="sm" ...>Renombrar</Button> ... <Button ...>Desactivar</Button>   // :78-82, en cada fila y en cada tarjeta móvil
```
Impacto: 27 filas «Activa · [Renombrar] [Desactivar]» obligan a leer la columna entera para encontrar la única entrada que no está activa; en el teléfono cada tarjeta carga el estado, el uso y dos botones de ancho completo para una acción que se usa pocas veces al año.
Corrección: quitar la columna «Estado» y marcar con `Badge` «Inactiva» junto al nombre sólo la fila que lo esté (el filtro «Activos/Inactivos» como pestañas, A5, ya existe en Repuestos); acciones en `RowActions` (`aria-label="Acciones de <nombre>"`, «Renombrar», «Desactivar/Activar» último y con confirmación, que ya existe).
Novedad: Nuevo

### MAN-15 — En Equipos a 1440 px la columna de acciones («Crear OT» / «Ver OT-…») queda cortada 57 px, y la que la empuja, «Estimación GPS», trae «—» en 48 de 50 filas
Severidad: Medium
Regla: TB2 (valor repetido ≥ 80 % no es columna) · A1/checklist «responsive overflow and clipping» · DESIGN.md § Table («Primero intenta que las columnas quepan»; `scrollHint` apagado por defecto)
Rutas: `/mantencion/equipos` (admin, 1440×900, menú abierto). Misma tabla en el teléfono: la tarjeta (ver MAN-06).
Archivo: `components/mantencion/jefatura/equipos/equipment-table.tsx:156-163,237,242,296-300`; `lib/services/mantencion/equipment-list.ts` (`gpsState`)
Evidencia: [ejecución] `scrollWidth − clientWidth` del contenedor «Equipos de mantención» = 57 px con `clientWidth` 1126 (el pozo mide 1.126 px útiles a 1440). Captura: `qa/reports/uiux-2026-12-03/MAN-equipos-desktop.png`: la última columna muestra «Cre…» y «Ver OT-HOR-…» cortados. Recuento de la columna «Estimación GPS» en las 50 filas visibles: 48 con «—» (96 %).
```
const showGps = canViewGps && visible.some((row) => row.gpsState !== null)       // :156: basta UNA fila con dato para dibujar la columna entera
<TableRoot aria-label="Equipos de mantención" className="hidden md:block">          // :237: sin `scrollHint`
{showActions && <TableHead><span className="sr-only">Acciones</span></TableHead>}    // :242: la acción de la fila es la última columna
```
Impacto: «Crear OT» es la acción de fila que agregó `666ff4ae7` para ir de «Mantenciones vencidas» del Panel a la orden, y a la resolución de referencia queda recortada y sin pista de que hay más a la derecha; para llegar a ella hay que desplazar la tabla de lado. La columna que la empuja casi no informa: 2 de 50 equipos tienen estimación GPS.
Corrección: (1) `showGps` sólo si ≥ 20 % de las filas tienen dato (TB2) y, si no, mostrar la estimación como un aviso junto al estado de las pocas filas que la tienen; (2) `scrollHint` en este `TableRoot` como respaldo; (3) la acción de la fila va junto a la identidad o antes de «Estado de mantención», no al final de ocho columnas.
Novedad: Nuevo (el recorte de tablas a 1440 px lo trató `66b0a8bfd`, antes de que Equipos ganara la columna «Acciones»)

### MAN-16 — Las alertas de la lista de Registros y del Historial dicen el estado («Salto de lectura», «Equipo sin identificar»), no la acción que las resuelve
Severidad: Low
Regla: TB3 («una alerta dice qué hacer, no sólo qué pasa»; el estado queda en el `title`/`aria-label`)
Rutas: `/mantencion/registros` (columna «Alerta» y tarjeta móvil), `/mantencion/registros/historicos`
Archivo: `lib/services/mantencion/records-filters.ts:26-33`; `components/mantencion/jefatura/registros/records-table.tsx:46-57`; `components/mantencion/historial/history-table.tsx:25-34`
Evidencia: [sólo estático]
```
salto: "Salto de lectura", fuera: "Fuera de faena", hito: "Hito por confirmar", duplicado: "Preventiva duplicada", sin_ot: "Registro sin OT"   // records-filters.ts:26-33
{labels.map((label) => <span key={label}>{label}</span>)}                                                                                    // records-table.tsx:53
<span ...>Equipo sin identificar</span> / <span ...>Faena sin identificar</span>                                                              // history-table.tsx:28-29
```
Cada alerta de registro ya tiene su acción en el detalle (`recordAlertTags` trae `action`: «Compárala con el uso real…; pide una corrección con “Observar”», «Confirma que el equipo trabajó ahí…», el botón «Confirmar hito»; `record-alerts.ts:69-206`) y el detalle del Historial tiene el formulario «Identificar» (`historical-link-form.tsx:50`), pero la fila de la lista sólo muestra el sustantivo.
Impacto: quien revisa 25 filas por página lee 25 estados y debe abrir cada registro para saber qué hacer; con el verbo en la fila («Confirmar hito», «Identificar equipo», «Revisar lectura») la cola se puede ordenar mentalmente por tarea.
Corrección: añadir `actionLabel` al mapa único (`RECORD_ALERT_LABEL` → `{ state, action }`), mostrar la acción en `RecordAlertCell` y dejar el estado en `title`/`aria-label`; en Historial, «Identificar equipo» / «Identificar faena» enlazando al detalle donde está el formulario. La acción de servidor ya valida alcance y permiso: sólo se mostraría a quien puede (TB3).
Novedad: Nuevo

### MAN-17 — Una foto de respaldo que no carga se trata mal: sin respaldo en el detalle del registro (texto desbordado y visor roto) y como «Sin foto» en alerta en el Panel, contra la cifra de su propia tira
Severidad: Medium
Regla: DESIGN.md § Estados de UI («Error: causa + reintentar») · Checklist: console errors, failed network requests · primitivo ya resuelto en el Panel (`work-photo.tsx`)
Rutas: `/mantencion/registros/[id]` (galería «Fotos de respaldo» y visor); `/mantencion/panel?pestana=correctivo` (columna «Respaldo»); el mismo `<img>` sin respaldo está en `matrix-photos.tsx:50` y `check-evidence.tsx:56` (Preventivo)
Archivo: `components/mantencion/jefatura/registros/photo-gallery.tsx:36`; `components/mantencion/jefatura/registros/photo-lightbox.tsx:124`; el patrón con respaldo pero con el rótulo equivocado: `components/mantencion/panel/looker/work-photo.tsx:41-60,71,85` (usado por `corrective-table.tsx:31-40`)
Evidencia: [ejecución] `/mantencion/registros/mock-mant-rec-00020` (admin): dos `GET /api/mantencion/fotos/<id>` → 404 (consola: `Failed to load resource … 404` ×2). Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`: dentro de cada miniatura de 4:3 se pinta el `alt` completo («Filtros usados del equipo KCH-92; el sello dibujado en la foto trae la fecha, la hora, el equipo y la patente») cortado y encima de «Ampliar».
```
<img src={`/api/mantencion/fotos/${photo.id}`} alt={photo.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />   // photo-gallery.tsx:36 (sin onError)
onError={() => setFailed(true)} ... <span className="text-2xs ...">Sin foto</span>                                                 // work-photo.tsx:71 (el Panel sí lo resuelve)
```
Y en el Panel: `/mantencion/panel?pestana=correctivo` muestra «Sin foto» en naranja con ícono de aviso en las 6 OT del período (`MAN-panel-correctivo-tabla-desktop.png`) mientras la tira de arriba dice «Sin foto de respaldo 0 · 0 % de las OT y registros» (`loadCorrectiveStats`, `corrective-summary.ts:57-60`, cuenta sólo `photoId`/`photoUrl` nulos): las OT sí tienen foto, el archivo es el que no cargó, y `WorkPhoto` convierte el `onError` en «Sin foto».
Impacto: la revisión de un registro (la tarea de «Marcar revisado») se apoya en esas dos fotos; si el archivo falta o el servidor tarda, quien revisa ve un cuadro con texto cortado en vez de «No se pudo cargar la foto», no sabe si es la foto o su conexión, y «Ampliar» abre una imagen rota sin salida. La base mock tiene las filas de fotos sin archivo, pero el mismo estado ocurre en producción ante un 5xx o un archivo faltante.
Corrección: extraer el estado de error de `WorkPhoto` a un `PhotoThumb` compartido (miniatura + `onError` → caja `bg-surface-2` con «No se pudo cargar la foto» —distinto de «Sin foto», que sólo debe decir la base— y botón «Reintentar» que cambia un `?v=`), y usarlo en `PhotoGallery`, `PhotoLightbox`, `matrix-photos`, `check-evidence` y `WorkPhoto`. Además acortar el `alt` de la galería (`registros/[id]/page.tsx:54`: «…; el sello dibujado en la foto trae la fecha, la hora, el código y la patente» en cada foto) a «Filtros usados · KCH-92»: la explicación del sello va una vez en el pie.
Novedad: Nuevo

### MAN-18 — «Resultado de la pauta» (detalle del registro): la columna «Detalle» dice «Sin novedad» en el 100 % de las filas del caso normal
Severidad: Low
Regla: TB2 (el ejemplo de la regla es literalmente «Sin observaciones») · A5
Rutas: `/mantencion/registros/[id]` (preventivas), y el mismo bloque en `/mantencion/registros/[id]/print`
Archivo: `components/mantencion/jefatura/registros/record-sections.tsx:171-196`
Evidencia: [ejecución] `/mantencion/registros/mock-mant-rec-00020`: 6 sistemas, «Detalle» = «Sin novedad» en 6 de 6. Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`.
```
{missing.length === 0 && skipped.length === 0 && warned.length === 0 && "Sin novedad"}      // :193
```
Impacto: una pauta completa (el caso habitual) llena una columna con la misma frase y obliga a leerla para encontrar la excepción; las excepciones («No realizado: …», «No aplica: …») son lo único que la columna aporta.
Corrección: quitar la columna cuando no hay excepciones (dejar sólo «Sistema» y «Realizados») o mostrar la frase sólo en las filas que la tienen, con la excepción en `Badge` («1 no realizado») junto al sistema; la línea de resumen de la tarjeta («26 realizados · 0 no realizados · 0 no aplica») ya dice que no hubo novedad.
Novedad: Nuevo

### MAN-19 — En el inicio de la app, «Le toca mantención» pinta la etiqueta «Vencida» encima del texto que dice cuánto está vencido
Severidad: Medium
Regla: Checklist: «responsive overflow and clipping» · BRIEF §8 (lenguaje claro: la cifra que decide qué hacer no puede quedar tapada) · UI-FIC-8 (que la cifra y su unidad no se partan: el arreglo creó este desborde)
Rutas: `/m/mantencion` (inicio, con equipos vencidos o próximos)
Archivo: `components/mantencion/app/home-lists.tsx:19-27`; `app/(mecanico)/mant-screens.css:21-24`
Evidencia: [ejecución] mecánico, 5 equipos vencidos de la faena Cholguán. A 360 px: el borde derecho del texto («Toca la de 160.000 km · pasada por 2.831 km») queda en x = 312 y la etiqueta «Vencida» empieza en x = 228: 84 px de la frase quedan debajo de la etiqueta; las cinco filas se solapan (14, 22, 65, 65 y 84 px). A 390 px se solapan tres de las cinco (se lee «pasada por 2.8▮▮ km»). Capturas: `qa/reports/uiux-2026-12-03/MAN-pwa-vencidas-360-mobile.png`, `MAN-pwa-inicio-mobile.png`.
```
<div className="d nw">{dueText(row.status, row.eq.unit)}</div>        // home-lists.tsx:23 (white-space: nowrap)
.duerow .c { ... white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }   // mant-screens.css:22 (el código sí recorta)
.duerow .d { font-size: 15px; color: var(--gr); margin-top: 3px; }                  // :23 (la línea de «cuánto» no recorta ni parte)
```
Impacto: «pasada por 2.831 km» es el dato que le dice al mecánico qué tan urgente es (y es lo que lo diferencia de «Próxima»); en un teléfono de 360 px queda tapado en las cinco filas (de 14 a 84 px) y en la de 160.000 km se lee «Toca la de 160.000 km · pasada por 2.» seguido de la etiqueta.
Corrección: en `DueSection`, la frase puede partir en dos líneas pero sin cortar cifra y unidad: quitar `nw` del contenedor y envolver sólo «pasada por 2.831 km» y «160.000 km» en `<span className="nw">`; o poner la etiqueta «Vencida»/«Próxima» en su propia línea bajo el código (`flex-wrap`). Añadir `overflow-wrap:anywhere` a `.duerow .d` como red. El resto de las filas con `nw` de la PWA (`ot-lists.tsx:29`, `home-lists.tsx:97`) usan `nw` sólo sobre spans cortos y no tienen el problema.
Novedad: Nuevo (introducido al arreglar `UI-FIC-8`)

### MAN-20 — «Le toca mantención»: cada fila es un botón con flecha que, sin OT asignada, sólo responde con un aviso
Severidad: Low
Regla: BRIEF §8 (interfaces de faena: pocos pasos, sin callejones) · A4 (qué hacer para dejar el estado) · TB3 (la señal de una fila es la acción que la resuelve)
Rutas: `/m/mantencion` (inicio)
Archivo: `components/mantencion/app/home-screen.tsx:130-134`; `components/mantencion/app/home-lists.tsx:13-31`
Evidencia: [ejecución] mecánico sin OT asignada (el caso de la cuenta de prueba): 5 filas «Vencida» con ícono de flecha; al tocar la primera aparece el aviso «Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.» y no se abre nada (captura `qa/reports/uiux-2026-12-03/MAN-pwa-vencida-toque-mobile.png`). Esa misma frase ya está arriba, bajo «Nuevo registro».
```
const pickDue = (row) => { const view = otViews.mine.find(...); if (view) setOpenOt(view.ot.id); else toast(MANT_SIN_OT_MESSAGE) }   // home-screen.tsx:130-134
<button key={row.eq.id} type="button" className="duerow" onClick={() => onPick(row)}> ... <IconChevronRight /></button>        // home-lists.tsx:19
```
Impacto: la lista pide tocar cinco veces para descubrir lo que la pantalla ya dijo; la flecha promete un destino. Al mecánico que sí tiene OT para ese equipo la fila lo lleva a la OT (bien); al que no, le da un toast de 7 s y ningún siguiente paso («Pídela a tu jefatura» no ofrece cómo).
Corrección: cuando el equipo no tiene OT del mecánico, la fila no es botón ni lleva flecha (es información: «Vencida · sin OT asignada»); cuando sí la tiene, el texto de la fila dice la acción («Abrir la OT-0003»). El aviso sale de `pickDue`.
Novedad: Nuevo

### MAN-21 — La franja «Hoy» del Panel pasa de 4 a 5 cifras cuando hay alerta Cat, una excepción a A1 que no está declarada
Severidad: Low
Regla: A1 (máximo 4 tiles; `SummaryBar board` máximo 4 por sección, cada una accionable) · «Excepciones declaradas»: sólo tableros y el Panel de combustible con 5 pasos; «Equipos Cat» no figura
Rutas: `/mantencion/panel` (pestaña «Hoy»)
Archivo: `components/mantencion/jefatura/panel/panel-today.tsx:185-198,210,283-284` (el comentario de :210 dice «Cuatro cifras (regla A1), más “Equipos Cat”»)
Evidencia: [ejecución] admin, 1440: la franja muestra cinco celdas: «Órdenes por asignar 4», «Equipos en taller 6», «Registros por revisar Ninguno», «Mantenciones vencidas 14», «Equipos Cat 1 con fallas». Captura: `qa/reports/uiux-2026-12-03/MAN-panel-desktop.png`.
```
const cat = catAlertsStat(catAlerts, worksiteId)
if (cat) stats.push(cat)                                  // panel-today.tsx:283-284 (quinta celda)
```
Impacto: A1 existe para que lo accionable entre en una mirada; el quinto elemento es un aviso que aparece y desaparece, de modo que la franja cambia de ancho de celda según el día. La propia regla A5 pide «una cifra = una representación» y las fallas Cat ya tienen su tarjeta en la hoja de vida y en Equipos (`?telemetria=alerta`).
Corrección: declarar la excepción en `app/(app)/AGENTS.md` (A1, tableros) con su motivo, o llevar «Equipos Cat» como `Callout`/línea de aviso bajo la franja («1 equipo Cat con fallas · Ver»), que ya es el patrón de los avisos del Panel (`DegradedDataBanner`). Con celda propia, mantener el tope en 4 cifras fijas.
Novedad: Nuevo (introducido por `669e1af0e`/`840fe51d2`, 2026-12-03)

### MAN-22 — Para el rol mecánico, «Órdenes de trabajo» y «Registros firmados» hablan a la jefatura: filtro «Todos los mecánicos», vacíos y descripciones que no le corresponden
Severidad: Low
Regla: BRIEF §8 (lenguaje claro para quien usa la pantalla) · A4 (vacíos en lenguaje de usuario: qué significa y qué hacer) · A5/A2 (un filtro que no puede filtrar nada no se ofrece)
Rutas: `/mantencion/ot`, `/mantencion/registros` (rol `mecanico`, escritorio; entra por «Control operacional › Mantención»)
Archivo: `app/(app)/mantencion/ot/page.tsx:47-64,84-86`; `components/mantencion/jefatura/ot/ot-list-filters.tsx:111`; `app/(app)/mantencion/registros/page.tsx:188`
Evidencia: [ejecución] sesión `mecanico` (Cholguán, 1440): `/mantencion/ot?estado=asignada` muestra «No hay órdenes asignadas · Quedan las órdenes con mecánico que aún no ingresan el equipo al taller.» con el filtro «Todos los mecánicos» activo y el botón «Ver todas las abiertas»; `/mantencion/registros` muestra «Revisa, observa o anula lo que firmaron los mecánicos.» sobre pestañas «Por revisar 0 · Observados 0 · Revisados 0 · Todos» y el filtro «Todos los mecánicos y talleres». Capturas: `qa/reports/uiux-2026-12-03/MAN-mec-ot-desktop.png`, `MAN-mec-registros-desktop.png`.
```
case "asignada": return { title: "No hay órdenes asignadas", description: "Quedan las órdenes con mecánico que aún no ingresan el equipo al taller." }   // ot/page.tsx:56
description="Revisa, observa o anula lo que firmaron los mecánicos."                                                  // registros/page.tsx:188
<OptionSelect aria-label="Filtrar por mecánico" ... emptyLabel="Todos los mecánicos" ...>                           // ot-list-filters.tsx:111 (sin condición)
```
El mecánico sólo ve las OT y los registros propios (`onlyExecutes`, `view_own`): no revisa, no observa, no anula, y el filtro por mecánico no puede mostrar a nadie más.
Impacto: la primera pantalla web que ve quien sólo ejecuta le explica la pestaña vacía en tercera persona y con vocabulario de la jefatura («las órdenes con mecánico»), le ofrece revisar/anular lo que no puede, y un filtro sin efecto; el vacío no le dice qué hacer («Tu jefatura te asigna las órdenes; llegan a la app»).
Corrección: `emptyCopy` y las descripciones reciben `onlyExecutes`/`canReview` y dicen «No tienes órdenes asignadas · Tu jefatura te las asigna y aparecen aquí y en la app» / «Lo que firmaste en la app»; ocultar «Todos los mecánicos» y las pestañas de revisión cuando quien mira no revisa (la regla ya existe para `solicitada`).
Novedad: Nuevo

### MAN-23 — En el teléfono, controles de Mantención con alto fijo de 32–36 px: los selectores de «Incorporar desde la flota» (`h-9`) y el buscador de repuesto de «Nueva nota» (`h-8`)
Severidad: Low
Regla: DESIGN.md § Input/Select (móvil `h-11`, escritorio `sm:`) · BRIEF §9 (blancos ≥ 44 px); `text-sm` (13 px) en un campo de texto dispara el zoom de iOS
Rutas: `/mantencion/equipos/incorporar`, `/mantencion/notas-pedido/nueva`
Archivo: `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:349,359,364`; `app/(app)/solicitudes/product-picker.tsx:172` (primitivo compartido que usa `components/mantencion/jefatura/notas-pedido/new-note-part-picker.tsx:134-146`); contraste correcto: `components/ui/combobox.tsx:143` (`h-11 sm:h-8 … text-[1rem] sm:text-sm`)
Evidencia: [ejecución] admin, 390 px: `Filtrar por faena` mide 358×36 en `/mantencion/equipos/incorporar`; el campo «Describe el repuesto…» mide 290×32 en `/mantencion/notas-pedido/nueva`. El resto de las listas de Mantención usan `h-11 … sm:h-8` (`ot-list-filters.tsx:14`, `equipment-filters.tsx:16`).
```
<OptionSelect aria-label="Filtrar por faena" className="h-9 w-full sm:w-52" ...>      // fleet-incorporation-panel.tsx:349 (también :359 y :364)
"h-8 w-full rounded-[var(--radius-sm)] border ... pl-7 pr-3 text-sm"                  // product-picker.tsx:172
```
Impacto: tres selectores de 36 px (medido el de faena; los otros dos usan la misma clase) y un buscador de 32 px en la pantalla que se usa para incorporar vehículos en bloque y para pedir repuestos; se aciertan peor con el pulgar y el campo de 13 px hace saltar el zoom en iPhone.
Corrección: `h-11 sm:h-9` en los tres `OptionSelect`; en `ProductPicker`, `h-11 sm:h-8 text-[1rem] sm:text-sm` (como `Combobox`).
Novedad: Nuevo

### MAN-24 — El enlace de `VehicleIdentity` y los enlaces de acción de los avisos miden 13–19 px de alto en el teléfono (el código del equipo, «Ver equipos sin pauta», los folios de la OT)
Severidad: Low
Regla: BRIEF §9 (blancos ≥ 44 px en móvil; regla de la casa: WCAG 2.2 2.5.8 exime al enlace dentro de una oración, pero no al enlace de un renglón propio) · `components/AGENTS.md` (arreglar en el primitivo, no por pantalla)
Rutas: `/mantencion/repuestos/[id]` (17 enlaces «Ver ficha de KA-80»), `/mantencion/ot/[id]` («Ver ficha de GR-10», folios de «Registros firmados»), `/mantencion/registros/historicos?vista=formularios` y `/mantencion/registros/historicos/[id]` (código/patente del equipo), `/mantencion/equipos` y `/mantencion/pautas` (enlaces de los avisos)
Archivo: `components/fleet/vehicle-identity.tsx:41,45-50` (primitivo); `app/(app)/mantencion/equipos/page.tsx:128-148` y `app/(app)/mantencion/pautas/page.tsx:46` (enlaces de `Callout`); `components/mantencion/jefatura/ot/ot-aside.tsx:147-152` (folios); la compensación local que ya existe en `components/mantencion/historial/history-table.tsx:139` (`[&_a]:inline-flex [&_a]:min-h-11`)
Evidencia: [ejecución] admin, 390 px: en `/mantencion/repuestos/[id]` 17 de 17 enlaces del equipo miden 44–56 × 19 px; `Ver ficha de GR-10` 110×19 y folios `MC-STF-0071` 88×17–19 en la OT; avisos de Equipos: «Ver equipos sin lecturas» 134×13, «Incorporar desde la flota» 140×13, «Ver cuáles» 58×13; Pautas: «Ver equipos sin pauta» 123×13. A 1440 px, `Ver ficha de DLFZ-34` mide 56×19.
```
<Link href={href} aria-label=... className={cn("font-mono text-sm font-medium tabular-nums whitespace-nowrap", "text-[var(--color-primary-ink)] ...")}>{primary}</Link>   // vehicle-identity.tsx:41,45-50 (sin min-h)
title={<span className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center"><EquipmentName .../></span>}                                              // history-table.tsx:139 (parche local del mismo defecto)
```
Impacto: el código del equipo es el enlace principal de casi todas las filas y fichas; a 19 px de alto se acierta mal con el pulgar y sin guantes, y los 17 enlaces de la ficha del repuesto están pegados uno bajo otro. Los avisos de «Falta completar» (exentos por 2.5.8 como enlaces en línea) son además la llamada a la acción de la pantalla.
Corrección: en `VehicleIdentity`, el enlace con `inline-flex min-h-11 items-center sm:min-h-0` (y retirar el parche de `history-table.tsx`); en `Callout`, un estilo de enlace de acción con el mismo alto táctil; en `ot-aside.tsx` y `record-aside.tsx`, `min-h-11 sm:min-h-0` en los folios.
Novedad: Nuevo (el parche local del Historial muestra que el defecto es conocido, pero no está corregido en el primitivo)

### MAN-25 — Estado, contra el código de HEAD, de los diferidos y parciales que dejó el cierre de la auditoría del 2026-11-28 (3 diferidos, 17 parciales)
Severidad: Informational
Regla: Cierre de `AUDITORIA_UI_MANTENCION_2026-11-28.md` («249 hechos, 17 parciales, 3 diferidos») y `PLAN_UI_MANTENCION_2026-11-29.md` §1
Rutas: las del Panel, OT, Notas, Equipos y la app del mecánico (ver cada fila)
Archivo: ver tabla
Evidencia: [sólo estático salvo donde se indica]; verificado con `grep`/lectura en HEAD `51aa0747c`:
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
Impacto: ninguno nuevo; sirve para no volver a abrir lo ya resuelto y para priorizar los que siguen. UI-PAN-9 es el único que incumple una regla que las excepciones de tablero no relajan (la accionabilidad de las cifras).
Corrección: ver cada ID; para UI-PAN-9, que `correctiveStatBar`/`preventiveStatBar` acepten `href` por cifra (`SummaryStat.href`, ya soportado por `SummaryBar`) hacia el subconjunto del Historial/Registros que cuenta lo mismo.
Novedad: Ya reportado (los IDs de la tabla) — sigue vigente donde se indica

### MAN-26 — «Respuestas de formularios»: la columna «Contrato» dice «—» en todas las filas y «Faena» repite «Cholguan» en el 96 %
Severidad: Low
Regla: TB2 (valor repetido ≥ 80 % no es columna)
Rutas: `/mantencion/registros/historicos?vista=formularios`
Archivo: `app/(app)/mantencion/registros/historicos/forms-responses-view.tsx:93,124-129`
Evidencia: [ejecución] admin, 1440: 25 de 25 filas con «Contrato» = «—» y 24 de 25 con «Faena» = «Cholguan» (la base de auditoría es un clon de producción). Captura: `qa/reports/uiux-2026-12-03/MAN-historico-formularios-desktop.png`.
```
<TableHead>Faena</TableHead> ... <TableHead>Contrato</TableHead> <TableHead>Orden</TableHead>      // forms-responses-view.tsx:124-129
<ResponsiveDataListField label="Contrato">{row.contractText || "—"}</ResponsiveDataListField>      // :93 (móvil: un campo vacío por tarjeta)
```
Impacto: dos de las ocho columnas de una tabla de trabajo (la que más se usa para conciliar equipo y faena) no informan nada; la identidad que sí cambia («Equipo sin identificar», «Faena sin identificar») queda como nota bajo el trabajo.
Corrección: mostrar «Contrato» sólo en las filas que lo traen y «Faena» sólo cuando difiere de la faena filtrada (o bajo el equipo, como en la lista del Historial, `history-table.tsx:107-110`); en la tarjeta móvil, omitir los campos vacíos (la tarjeta de OT ya lo hace).
Novedad: Nuevo
