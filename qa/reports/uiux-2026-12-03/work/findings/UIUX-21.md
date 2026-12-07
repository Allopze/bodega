# UIUX-21 — `Dialog`/`Sheet` sin guarda de cambios sin guardar: un clic en el fondo o Esc cierra el modal y pierde lo escrito (313 de 317 modales)

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1811-1875._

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
