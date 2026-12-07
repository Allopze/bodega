# UIUX-17 — Acciones destructivas, irreversibles o de alto impacto se ejecutan con un clic, sin `ConfirmDialog` ni consecuencia dicha en palabras

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1374-1501._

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
