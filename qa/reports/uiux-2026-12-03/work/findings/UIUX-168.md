# UIUX-168 — Peso 700, `tracking-*` e itálica fuera del sistema en superficies sueltas

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6000-6026._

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
