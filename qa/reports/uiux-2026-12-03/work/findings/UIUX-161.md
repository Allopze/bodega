# UIUX-161 — Información que sólo existe en un tooltip de Radix o en un `title`: no se abre con un toque ni con el teclado en los tableros

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5829-5850._

---

#### UIUX-161 — Información que sólo existe en un tooltip de Radix o en un `title`: no se abre con un toque ni con el teclado en los tableros

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 1.4.13 y 2.1.1; app/(app)/AGENTS.md A6 (siglas con `title`/Tooltip); `components/__tests__/tooltip-por-foco.test.ts` («tooltip funciona con foco/tacto»)

**Rutas afectadas:** `/mantencion/panel`, `/combustibles`, `/flota/indicadores` (tablero compacto, desde 1280 px); tira de cifras de cualquier tablero con `secondary` > 28 caracteres; `/prevencion/miper/[id]` (matriz de riesgo en tableta)

**Archivo y líneas:**
components/charts/chart-description-tip.tsx:14-17 (ⓘ en `xl:board-compact:inline-flex`, `aria-label` igual en todos los gráficos); components/charts/chart-frame.tsx:37,39 (la descripción pasa a `xl:board-compact:sr-only`); components/ui/tooltip.tsx:72 (Radix `TooltipTrigger`, no abre con toque); components/ui/summary-bar-compact-strip.tsx:108 (`longSecondary && "sm:sr-only"` con `title` en el cuerpo); components/dashboard/board-export-button.tsx:28 (`disabled title=…`); components/charts/risk-matrix.tsx:73-81 (`HazardTip` en `TooltipContent`)

**Evidencia:** [sólo estático; PRI-12 ya cubre el ⓘ de `KpiCard`] en un tablero compacto a ≥ 1280 px la descripción de cada gráfico —que lleva avisos como «el mes en curso está incompleto» o «Los 8 equipos con más horas»— deja de verse y queda tras un ⓘ que Radix abre sólo con puntero o foco; una tableta en horizontal (1366 px) o un teléfono con ratón virtual no la alcanza. Lo mismo el texto secundario largo de la tira (`sm:sr-only` + `title`: ni teclado ni toque lo muestran) y el motivo del botón «Exportar Excel» deshabilitado (un `title` en un botón `disabled`, que no recibe foco). El ⓘ de gráfico tiene el mismo nombre («Qué muestra este gráfico») en los ocho gráficos de una pantalla.

**Impacto concreto:** quien opera con tableta no lee la salvedad de cobertura o de truncamiento de un gráfico; el teclado sí, pero con un nombre no único.

**Corrección:** abrir esos avisos con un `Popover` (clic/tap y foco, como pide PRI-12), nombre `aria-label={`Qué muestra «${title}»`}`, y llevar la salvedad de truncamiento («Los 8 con más horas») al pie visible del gráfico; para el botón deshabilitado, texto visible («Cargando gráficos…»).

**Novedad:** Nuevo (PRI-12 sólo el ⓘ de `KpiCard`)

**Origen:** GRF-14
