# UIUX-248 — Reporte de gestión PDTP: cada fila trae el mismo botón «Ver registros» al mismo destino, sin filtrar por la actividad

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7914-7935._

---

#### UIUX-248 — Reporte de gestión PDTP: cada fila trae el mismo botón «Ver registros» al mismo destino, sin filtrar por la actividad

**Severidad:** Low

**Regla incumplida:** TB4 (el detalle se abre con clic en la fila o la identidad, no con «Ver»), WCAG 2.2 2.4.4/2.4.9 (enlaces con el mismo nombre y mismo destino), TB6

**Rutas afectadas:** /prevencion/pdtp/[programId]/reporte

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/reporte/page.tsx:176-180 (`<Link href={\`/prevencion/pdtp/${programId}?faena=${selectedWorksiteId}#registros-pdtp\`}>Ver registros</Link>`), :141-185 (`TableRoot` de 9 columnas sin tarjeta móvil)

**Evidencia:** [sólo estático] el `href` no incluye N° de actividad, así que las N filas (87 actividades) llevan al mismo bloque «registros» de la ficha, que lista todas las ejecuciones de la faena (`[programId]/page.tsx:449`). No se pudo cargar la ruta en el navegador (la primera visita tardó 2,7 min por compilación y venció mi tiempo de espera).

**Impacto concreto:** quien ve una actividad «En desviación» pulsa «Ver registros» esperando los de esa actividad y aterriza en la lista general de la faena; en lector de pantalla son 87 enlaces idénticos.

**Corrección:** el enlace de la identidad (N° + actividad) hacia la lista de actividades filtrada por esa actividad (`/prevencion/pdtp/actividades?...&actividad=N`), sin botón «Ver» por fila; tarjeta móvil con identidad + estado + avance.

**Novedad:** Nuevo

**Origen:** PV1-34
