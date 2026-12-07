# UIUX-159 — `BarRankingChart`: el clic con Ctrl/Cmd o botón central navega en la misma pestaña, y dos rótulos que coinciden tras truncar a 22 caracteres se pisan

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5778-5804._

---

#### UIUX-159 — `BarRankingChart`: el clic con Ctrl/Cmd o botón central navega en la misma pestaña, y dos rótulos que coinciden tras truncar a 22 caracteres se pisan

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Drill-down («el camino por teclado y por lector de pantalla es siempre un enlace real», que el navegador debe poder abrir en otra pestaña); Prioridad: correcto comportamiento de la UI (errores de lógica aunque compile)

**Rutas afectadas:** todo `BarRankingChart` con `href` (`/flota/indicadores`, `/combustibles`, `/mantencion/panel` Correctivo, equipos y conductores)

**Archivo y líneas:**
components/charts/bar-ranking-chart.tsx:111-116 (`go` siempre hace `preventDefault` y `router.push/replace`), :121-129 (`replaceNarrowLink` sí respeta modificadores), :76-78 (`truncate`), :101-102 (`byShort = new Map(…short…)`), :169

**Evidencia:** [sólo estático] el rótulo es un `<a href>` real (para teclado y lectores) pero su `onClick` ignora `event.metaKey/ctrlKey/shiftKey/button`; la variante angosta (`RankedList`) sí los deja pasar («Los clics con modificador siguen siendo del navegador», :119-120). Y:
```
const data = rows.map((row) => ({ ...row, short: truncate(row.label) }))     // 22 caracteres, «…»
const byShort = new Map(data.map((row) => [row.short, row]))                  // dos filas con el mismo `short` → gana la última
```
[inferencia sobre d3-scale, no reproducida] d3 deduplica el dominio de una escala de banda, así que dos filas con el mismo `short` caerían en la misma franja (una barra tapa a la otra) y el enlace de ambos rótulos apuntaría a la última. No ocurre con los datos de la base de auditoría (27 conductores, 16 con más de 22 caracteres, ningún prefijo de 21 repetido: consulta de sólo lectura en `mant_record_drivers`), pero podría ocurrir con nombres como «Camión Pluma Cholguán 01» y «…02».

**Impacto concreto:** «abrir en una pestaña nueva» —lo que hace quien compara dos equipos— reemplaza el tablero; el defecto de la colisión es latente y silencioso (una barra desaparece).

**Corrección:** en `go`, `if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)) return` (deja pasar al navegador); usar `key` como categoría del eje (`dataKey="key"` con `tickFormatter` que busque el `short`) y `byKey` en vez de `byShort`.

**Novedad:** Nuevo

**Origen:** GRF-12
