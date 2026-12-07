# UIUX-51 — El ⓘ de glosario de `KpiCard` es un `<span>` sin foco ni nombre dentro de un `Tooltip`: el teclado, el tacto y el lector nunca leen la definición

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3068-3095._

---

#### UIUX-51 — El ⓘ de glosario de `KpiCard` es un `<span>` sin foco ni nombre dentro de un `Tooltip`: el teclado, el tacto y el lector nunca leen la definición

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 1.4.13 Contenido en hover/foco (AA), 2.1.1 Teclado (A), 4.1.2; app/(app)/AGENTS.md A6 (siglas con `title`/Tooltip)

**Rutas afectadas:** `/analitica` (verificada en ejecución), `/dashboard` (vistas Resumen, Adquisiciones, Finanzas, Gobernanza, Prevención: por código) — 13 usos de `glossary=` (`grep -rn "glossary=" app components`)

**Archivo y líneas:**
components/ui/kpi-card-glossary.tsx:20-29; components/ui/tooltip.tsx:48-79 (`TooltipTrigger asChild` sobre el hijo, `delayDuration` 400 ms); components/ui/kpi-card.tsx:111 (monta `KpiCardGlossary`)

**Evidencia:** [ejecución] `/analitica`: los 4 `.cursor-help` de la pantalla son `SPAN` de 14×14 px con `tabindex=null`, `role=null`, `aria-label=null` y `element.tabIndex < 0` (no enfocables). Código:
```
<Tooltip content={content} side="top">
  <span className="inline-flex cursor-help items-center text-[var(--color-text-subtle)] ..." suppressHydrationWarning>
    <Info size={14} />          // sin tabIndex, sin role, sin aria-label
```
Un `span` no recibe foco, así que `Tooltip` (que abre con hover o foco) sólo abre con un puntero fino; Radix no abre tooltips con un toque. La definición («Cantidad de órdenes de compra emitidas en el período, sin borradores…») no existe en el árbol de accesibilidad hasta que se abre, y el ícono no tiene nombre.

**Impacto concreto:** la explicación de qué mide una cifra de gerencia sólo la lee quien usa ratón; en el teléfono y con teclado o lector de pantalla no hay forma de saber, p. ej., que «Gasto» incluye IVA e IEC o excluye borradores (se pierde la salvaguarda A6 y el criterio de «una cifra se lee sola»).

**Corrección:** en `kpi-card-glossary.tsx` hacer el disparador un `<button type="button" aria-label="Qué mide «{label}»">` (como ya hace `ChartDescriptionTip`, que sí es un botón con nombre) y, para el tacto, abrir con `Popover` (clic/tap) en vez de `Tooltip`; opcionalmente exponer el texto con `aria-describedby` en el tile.

**Novedad:** Nuevo

**Origen:** PRI-12
