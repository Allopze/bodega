# UIUX-121 — Aplicabilidad por faena: texto «&lt;» literal en la insignia, botones de ícono sin etiqueta y columna «Estado faena» repetida

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4767-4788._

---

#### UIUX-121 — Aplicabilidad por faena: texto «&lt;» literal en la insignia, botones de ícono sin etiqueta y columna «Estado faena» repetida

**Severidad:** Medium

**Regla incumplida:** Método 10 (errores de sintaxis de la UI), TB2, TB4, WCAG 2.2 2.5.3 / 4.1.2

**Rutas afectadas:** /prevencion/pdtp/aplicabilidad

**Archivo y líneas:**
app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:213 (`label: "No aplica (&lt;25 trab.)"`), :251-268 (dos `Button size="icon"`/`size="sm"` con sólo `title`), :209-219 y :238-247 (columnas «Estado faena» = «Aplica» y «Asignada a» = «Todo el cargo responsable» en casi todas las filas), :198 (`--color-surface-muted`, ver PV1-03), :131 (`<label className="text-eyebrow">`)

**Evidencia:** [sólo estático] (con el programa en borrador la tabla no se dibuja, ver PV1-02). `pdtp-aplicabilidad-client.tsx:213: <MetaBadge meta={{ label: "No aplica (&lt;25 trab.)", variant: "warning" }} title="Auto-excluida por CPHS < 25 trabajadores (R4)" />`: en una cadena JS la entidad no se decodifica, así que la insignia mostrará «&lt;» tal cual.

**Impacto concreto:** en las faenas de menos de 25 trabajadores (6 de las 8 con dotación: Teno 3, Horcones 5, Oficina Central 8, Masisa 19, Biodiversa 20, Santa Fe 21) la insignia sale con el texto «No aplica (&lt;25 trab.)»; los íconos ⚙ y ✕/✓ no tienen nombre visible (sólo `title`, inaccesible al tacto) y ✕ excluye una actividad de la faena; «Aplica» ocupa una columna para decir lo normal.

**Corrección:** `label: "No aplica (menos de 25 trabajadores)"`; `RowActions` («Configurar parámetros», «Excluir de esta faena») con `aria-label="Acciones de N°{n}"`; la columna de estado sólo marca excepciones (TB2); «R1/R2» con tooltip o renombrar.

**Novedad:** Nuevo

**Origen:** PV1-27
