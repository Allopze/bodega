# UIUX-158 — `RankedList`: la barra de fondo cruza el valor y el detalle, y el estado `good/warn/bad` sólo se dice a lectores de pantalla

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5755-5776._

---

#### UIUX-158 — `RankedList`: la barra de fondo cruza el valor y el detalle, y el estado `good/warn/bad` sólo se dice a lectores de pantalla

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos («el color nunca carga solo el significado»); WCAG 2.2 1.4.1 y 1.4.3; components/AGENTS.md (arreglar en el primitivo)

**Rutas afectadas:** `/analitica` (Faenas y Vehículos con mayor gasto: verificada en captura), `/bodega/guias` (OPE-27), `/dashboard?vista=prevencion` (modo `threshold`, 2 usos) y los demás usos de `RankedList` (31 en `app/` y `components/`, por importación)

**Archivo y líneas:**
components/ui/ranked-list.tsx:201-217 (barra `absolute` con `border-r-2` desde `fraction ≥ 0.25`, detrás de valor, detalle y %), :64-69 y :153-160 (`TONE_SR`: «bien/atención/crítico» sólo en `sr-only`); app/(app)/dashboard/sections/prevention-section.tsx:248,276

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`, lista «Vehículos con mayor gasto»: en las filas con barra larga la línea vertical del borde atraviesa «1.28|4,56 L · 12 cargas» (SRCJ-42) y toca «11,6 %»/«10,7 %». [estático] en modo `threshold` el tono (verde/ámbar/rojo) sólo cambia el color del texto del valor (`-ink` oscuros: `success-ink` L 0,23, `signal-ink` L 0,40, `danger-ink` L 0,36) y un `<span className="sr-only"> (crítico)</span>`: para un lector de pantalla se dice, para una persona daltónica no.

**Impacto concreto:** la cifra y su base se leen con una raya encima; en el PDTP/Matriz de Inicio, la banda de cumplimiento de cada faena no se distingue sin color.

**Corrección:** dibujar la barra en una pista propia (`h-1.5` bajo el texto, como ya hace la variante `compact`) o quitar el borde y reservar una columna para valor/detalle; en `threshold` mostrar la banda con texto visible («Crítico», `text-2xs`) o un ícono (`Check`/`Warning`/`X`) además del `sr-only`.

**Novedad:** Ya reportado (OPE-27) para el borde (sigue vigente; se suma `/analitica`); Nuevo para el tono sólo por color

**Origen:** GRF-11
