# UIUX-92 — Los importadores de Combustible traen tres zonas de carga propias, duplicando `FileDropzone`, y las dos primeras no muestran el foco del teclado

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4064-4085._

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
