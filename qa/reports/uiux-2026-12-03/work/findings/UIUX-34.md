# UIUX-34 — Modales armados a mano (`fixed inset-0`) sin `role="dialog"`, sin Esc, sin foco atrapado y con controles invisibles pero enfocables (Corregir folio, visor de evidencia)

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2525-2563._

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
