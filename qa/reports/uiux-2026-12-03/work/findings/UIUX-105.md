# UIUX-105 — La tecla «R» marca el registro como revisado desde cualquier parte de la página, sin confirmar, sin deshacer y sin forma de apagarla

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4363-4391._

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
