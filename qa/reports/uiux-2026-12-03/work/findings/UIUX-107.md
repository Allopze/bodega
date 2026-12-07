# UIUX-107 — En la correctiva, la «X» de una foto del trabajo la borra al instante (sin deshacer) y la deja sin respaldo

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4422-4449._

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
