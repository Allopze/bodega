# UIUX-114 — Permisos de trabajo (lista): tiles por estado y Select de estado representan la misma dimensión; columna LOTO vacía en 95 %

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4604-4625._

---

#### UIUX-114 — Permisos de trabajo (lista): tiles por estado y Select de estado representan la misma dimensión; columna LOTO vacía en 95 %

**Severidad:** Medium

**Regla incumplida:** A5, A1 (tiles accionables con primitivo compartido), TB2, TB5

**Rutas afectadas:** /prevencion/permisos

**Archivo y líneas:**
app/(app)/prevencion/permisos/work-permit-list.tsx:101-143 (4 `<button>` armados a mano), :151-157 (Select «Estado del permiso»), :77-78 (columnas Acuses/LOTO), :175-196 (tarjeta móvil con botón «Ver permiso»)

**Evidencia:** [ejecución] `tables[0]`: columna `LOTO` = «—» en 95 % de 20 filas. Código: tiles «Vigentes en terreno / Esperando aprobación / Suspendidos» (estado) más `<Select aria-label="Estado del permiso">` con los mismos estados; los conteos de los tiles se calculan sobre todos los permisos y no sobre la lista filtrada.

**Impacto concreto:** dos controles para la misma pregunta y cifras que no cuadran con la lista cuando hay filtro de faena; falta «Requiere tu atención» (aprobar, acusar, verificar) que es lo accionable; la columna LOTO ocupa espacio para «—».

**Corrección:** `SummaryBar`/`KpiCard` (con `href`) en lugar de botones propios y quitar el Select de estado, o pestañas por estado con contador (A5); filtro `Todos · Requiere tu atención (N)` calculado en servidor (TB5); la columna LOTO pasa a insignia «LOTO abierto» en la columna Estado sólo cuando aplica; quitar el botón «Ver permiso» de la tarjeta móvil (el código ya enlaza).

**Novedad:** Nuevo

**Origen:** PV1-11
