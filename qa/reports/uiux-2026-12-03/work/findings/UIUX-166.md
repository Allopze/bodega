# UIUX-166 — Relojes de fecha locales: `new Date()` del navegador/servidor como «hoy», año o mes, y reimplementaciones de `todayInChile()`

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5949-5975._

---

#### UIUX-166 — Relojes de fecha locales: `new Date()` del navegador/servidor como «hoy», año o mes, y reimplementaciones de `todayInChile()`

**Severidad:** Low

**Regla incumplida:** AGENTS.md §Date formatting; TB7 (el «hoy» sale de `todayInChile()`)

**Rutas afectadas:** `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/propuestas`, `/facturacion/sincronizacion`, `/admin/dte` (selectores de período), `/prevencion/cphs/[committeeId]/programa` y `/certificacion`, `/pendientes`, `/compras/dte`, `/prevencion/incidentes/reportar`

**Archivo y líneas:**
`components/ui/period-picker.tsx:31-36` (`recentPeriods`, con `now.getFullYear()/getMonth()`); `app/(app)/prevencion/cphs/[committeeId]/programa/program-panel.tsx:280` y `:349`; `app/(app)/prevencion/cphs/[committeeId]/certificacion/certification-panel.tsx:286`; `app/(app)/pendientes/work-queue-workbench.tsx:44-47` (`chileToday()` con `toLocaleDateString("en-CA", …)`); `app/(app)/compras/dte/page.tsx:102-104` (`Intl.DateTimeFormat` + `slice(0,7)`); `app/(app)/prevencion/incidentes/reportar/page.tsx:17`; `components/ui/period-picker.tsx:46` (`toLocaleDateString("es-CL")` en un `.tsx`)

**Evidencia:** [sólo estático]
```
period-picker.tsx:31  const now = new Date()
period-picker.tsx:33    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - index, 1))
program-panel.tsx:349 const [month, setMonth] = React.useState(String(new Date().getMonth() + 1))
```

**Impacto concreto:** `recentPeriods()` alimenta 5 selectores de período (Facturación y DTE); el «mes actual» sale de la zona horaria de quien renderiza (servidor en Chile, navegador en la del usuario), así que un usuario con otra zona o un render cerca del cambio de mes ve el mes siguiente/anterior y puede disparar el desajuste de hidratación. Los demás son relojes que ya fijan la zona de Chile pero duplican `todayInChile()`/`formatDate`.

**Corrección:** `recentPeriods` debe partir de `todayInChile().slice(0,7)` (como `recentMonths` en `combustibles/pagos/estados/new-statement-dialog.tsx:34-40`), los defaults de año/mes de CPHS de `codeYear()`/`todayInChile()`, y `period-picker.tsx:46` de `formatDate`-equivalente de mes en `lib/utils`.

**Novedad:** Nuevo

**Origen:** SCN-04
