# UIUX-187 — Facturación: token inexistente `--color-warning-border`, descripciones de cabecera de hasta 253 caracteres que el TopBar recorta y `recentPeriods` medido con el reloj del equipo

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6449-6470._

---

#### UIUX-187 — Facturación: token inexistente `--color-warning-border`, descripciones de cabecera de hasta 253 caracteres que el TopBar recorta y `recentPeriods` medido con el reloj del equipo

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Color («tokens, no hardcodes») · DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres») · AGENTS.md «Date Formatting» (`todayInChile()`/`codeYear()` y no el reloj local)

**Rutas afectadas:** `/facturacion`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/duplicados`, `/facturacion/sincronizacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`

**Archivo y líneas:**
`app/(app)/facturacion/page.tsx:339` (`border-[var(--color-warning-border,var(--color-border))]`: `--color-warning-border` no existe en `app/globals.css`; el borde de la alerta «Facturas sin relación con la operación» cae al gris neutro); descripciones: `pendientes/page.tsx:78` (253 car.), `sincronizacion/page.tsx:102` (199), `facturacion/page.tsx:113` (187), `propuestas/page.tsx:86` (183), `duplicados/page.tsx:36` (160), `clientes/page.tsx:52` (156); `components/ui/period-picker.tsx:30-36` (`recentPeriods` usa `new Date()` con `getFullYear()/getMonth()` locales; su propio comentario de `:23-25` lo reconoce) llamado desde `facturas/invoice-filters.tsx:29`, `propuestas/proposal-dialog.tsx:199`, `sincronizacion/sync-controls.tsx:193`, `facturas/[id]/internal-panel.tsx:186`.

**Evidencia:** [sólo estático] `grep "color-warning-border" app/globals.css` → sin definición (otra ocurrencia fuera de esta área: `admin/suplencias/suplencias-client.tsx:154`, sin fallback). El TopBar aplica `lg:line-clamp-2` con ~72 car./línea: las descripciones de más de ~144 caracteres se cortan en «…» (la advertencia «esta lista no reemplaza el control de terreno» de Pendientes es justo la parte cortada). `recentPeriods` se evalúa en el servidor y en el navegador: la última tarde del mes (hora de Chile) el servidor en UTC ya ofrece el mes siguiente y el navegador no, lo que puede producir desajuste de hidratación (React #418, igual que el Kardex corregido en `56c7fde00`).

**Impacto concreto:** bajo; el borde advertencia sale gris, el texto clave de la cabecera se pierde en escritorio (en móvil sí se lee completo) y el selector de períodos puede ofrecer un mes que todavía no existe.

**Corrección:** usar `--color-warning-line`; acortar las descripciones a ≤ 90 caracteres y mover la advertencia a un aviso en el cuerpo; `recentPeriods` a partir de `todayInChile()`.

**Novedad:** Nuevo

**Origen:** ADQ-19
