# UIUX-113 — PPA: «Resultado» y «Estado» repiten el mismo dato en 90 % de las filas (TB2) y cada fila son seis enlaces idénticos

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4581-4602._

---

#### UIUX-113 — PPA: «Resultado» y «Estado» repiten el mismo dato en 90 % de las filas (TB2) y cada fila son seis enlaces idénticos

**Severidad:** Medium

**Regla incumplida:** TB2, TB4 («el detalle se abre con clic en la fila o en la identidad»), WCAG 2.2 2.4.4 / 1.3.1 (enlaces redundantes)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-list.tsx:272-307 (seis `<Link href={href} className="block">`, una por celda), :296-302 (columna Resultado), :303-307 (columna Estado)

**Evidencia:** [ejecución] `tables[2]`: `Resultado = «Sin detención»` en 90 % de 20 filas y `Estado = «Aprob. auto»` en 90 % (`repeated` del rastreo); `maxActionsPerRow=5` (+ el enlace de la primera celda = 6 destinos por fila, mismo `href`).

**Impacto concreto:** dos columnas casi idénticas (sin detención ⇒ aprobado automático) ocupan ~20 % del ancho y esconden las pocas filas que importan (Detenido); 20 filas × 6 = 120 paradas de Tab en una página para el mismo destino, y el lector de pantalla anuncia seis enlaces por fila.

**Corrección:** una sola columna «Estado» que sólo marca la excepción («Detenido», «Por revisar») y deja en blanco/atenuado lo normal; el enlace único en «Trabajador» (identidad) y la fila clicable por CSS/`onClick` con foco, sin repetir `<Link>`.

**Novedad:** Nuevo

**Origen:** PV1-09
