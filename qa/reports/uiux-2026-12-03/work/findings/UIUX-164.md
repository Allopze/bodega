# UIUX-164 — A5 en `/analitica`: el gasto en combustible está en un tile, en «Gasto por tipo», en la frase de resumen y en el Pareto

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5898-5919._

---

#### UIUX-164 — A5 en `/analitica`: el gasto en combustible está en un tile, en «Gasto por tipo», en la frase de resumen y en el Pareto

**Severidad:** Low

**Regla incumplida:** app/(app)/AGENTS.md A5 («una cifra no en dos sitios»); DESIGN.md § Gráficos («la respuesta va antes que el dibujo», sin repetir)

**Rutas afectadas:** `/analitica`

**Archivo y líneas:**
app/(app)/analitica/page.tsx:177-183 (tile «Combustible»), :243-252 (`ChartSection` «Gasto por tipo» con `RankedList`)

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`: tile «Combustible $53.685.177», luego «Gasto por tipo (con IVA)» con «Combustible lidera con $53.685.177: 98 % del gasto» y la fila «Combustible $53.685.177 98 %», y el Pareto de proveedores («Copec S.A. concentra el 98 % del gasto») que repite la misma magnitud; el tile «Alertas 1» y «Alertas accionables» (1 alerta) también la repiten, aunque ahí el tile es el atajo (`href="#alertas"`).

**Impacto concreto:** cuatro apariciones de una misma cifra en la primera pantalla de gerencia; la que cambia la decisión (concentración en un proveedor, 98 %) se diluye.

**Corrección:** dejar «Gasto por tipo» sin la fila repetida de combustible (o reemplazar el tile «Combustible» por «Litros cargados», que el gráfico no trae) y una sola frase de concentración.

**Novedad:** Nuevo

**Origen:** GRF-17
