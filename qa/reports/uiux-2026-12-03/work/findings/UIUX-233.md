# UIUX-233 — La franja «Hoy» del Panel pasa de 4 a 5 cifras cuando hay alerta Cat, una excepción a A1 que no está declarada

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7547-7572._

---

#### UIUX-233 — La franja «Hoy» del Panel pasa de 4 a 5 cifras cuando hay alerta Cat, una excepción a A1 que no está declarada

**Severidad:** Low

**Regla incumplida:** A1 (máximo 4 tiles; `SummaryBar board` máximo 4 por sección, cada una accionable) · «Excepciones declaradas»: sólo tableros y el Panel de combustible con 5 pasos; «Equipos Cat» no figura

**Rutas afectadas:** `/mantencion/panel` (pestaña «Hoy»)

**Archivo y líneas:**
`components/mantencion/jefatura/panel/panel-today.tsx:185-198,210,283-284` (el comentario de :210 dice «Cuatro cifras (regla A1), más “Equipos Cat”»)

**Evidencia:** [ejecución] admin, 1440: la franja muestra cinco celdas: «Órdenes por asignar 4», «Equipos en taller 6», «Registros por revisar Ninguno», «Mantenciones vencidas 14», «Equipos Cat 1 con fallas». Captura: `qa/reports/uiux-2026-12-03/MAN-panel-desktop.png`.
```
const cat = catAlertsStat(catAlerts, worksiteId)
if (cat) stats.push(cat)                                  // panel-today.tsx:283-284 (quinta celda)
```

**Impacto concreto:** A1 existe para que lo accionable entre en una mirada; el quinto elemento es un aviso que aparece y desaparece, de modo que la franja cambia de ancho de celda según el día. La propia regla A5 pide «una cifra = una representación» y las fallas Cat ya tienen su tarjeta en la hoja de vida y en Equipos (`?telemetria=alerta`).

**Corrección:** declarar la excepción en `app/(app)/AGENTS.md` (A1, tableros) con su motivo, o llevar «Equipos Cat» como `Callout`/línea de aviso bajo la franja («1 equipo Cat con fallas · Ver»), que ya es el patrón de los avisos del Panel (`DegradedDataBanner`). Con celda propia, mantener el tope en 4 cifras fijas.

**Novedad:** Nuevo (introducido por `669e1af0e`/`840fe51d2`, 2026-12-03)

**Origen:** MAN-21
