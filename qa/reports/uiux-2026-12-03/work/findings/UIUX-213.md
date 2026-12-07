# UIUX-213 — Importador de histórico de sellos: cajas de resumen y zona de carga propias, selectores de 36 px en móvil y mensajes de error genéricos

Severidad: Low · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7052-7073._

---

#### UIUX-213 — Importador de histórico de sellos: cajas de resumen y zona de carga propias, selectores de 36 px en móvil y mensajes de error genéricos

**Severidad:** Low

**Regla incumplida:** AGENTS.md raíz («Reuse Before Creating»: `FileDropzone`, `KpiCard`/`SummaryBar`); interfaces de terreno/móvil (blancos ≥ 44 px, DESIGN.md `Button`/`Select` móvil `h-11`); A6 (cifras en es-CL con `formatQty`)

**Rutas afectadas:** `/combustibles/fuentes/agregar/sellos` (y su puente `/combustibles/tae/importar`)

**Archivo y líneas:**
`app/(app)/combustibles/fuentes/agregar/sellos/tae-import-report-form.tsx:109-124` (`<label>` + `<input className="sr-only">`, tercera copia local de zona de carga; ésta sí pinta el foco), `:124-127,132,185-186` (`PreviewMetric` local con `toLocaleString("es-CL")`), `:148` (`SelectTrigger className="h-9 min-w-64"` pisa el alto móvil `h-11`), `:65,89` (`catch { toast.error("No se pudo generar el reporte") }` / «No se pudo importar el histórico» sin distinguir red de rechazo)

**Evidencia:** [sólo estático] el `h-9` (36 px) se aplica también bajo `sm`; `PreviewMetric` repite el `Stat` de `lib/combustibles/wizard-helpers.tsx` con otra caja. Lo que sí está bien: exige decidir cada identidad dudosa y una casilla de confirmación antes del botón «Importar histórico definitivamente» y muestra después la comparación «previsto → importado».

**Impacto concreto:** en un teléfono, cada una de las identidades pendientes (puede ser decenas) se resuelve con un selector de 36 px; si cae la red al importar, el aviso no dice si el archivo llegó.

**Corrección:** `className="h-11 sm:h-9 min-w-64"` o la altura por defecto del `SelectTrigger`; `FileDropzone` compartido (CMB1-11); `formatQty` y el `Stat`/`SummaryBar` común; distinguir el fallo de red («Sin conexión: el archivo no se envió») como hace `useOperation`.

**Novedad:** Nuevo

**Origen:** CMB1-23
