# UIUX-02 — Un envío `<form action>` rechazado por el servidor vacía los campos no controlados: motivo, notas y observaciones tecleadas vuelven a su valor inicial (Bodega, Administración, Combustibles)

Severidad: High · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 671-716._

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
