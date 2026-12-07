# UIUX-144 — Cada tabla es una parada de Tab y un landmark «Tabla con desplazamiento horizontal» aunque no desborde

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5389-5413._

---

#### UIUX-144 — Cada tabla es una parada de Tab y un landmark «Tabla con desplazamiento horizontal» aunque no desborde

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.4.3/2.4.1 (landmarks únicos, bloques repetidos); Checklist: keyboard accessibility; axe `landmark-unique`

**Rutas afectadas:** toda tabla de `DataTable`/`TableRoot`: `/solicitudes` (1 región, `overflowing: 0`), `/admin/usuarios` (región de 1128×1602 px enfocable), todas las rutas con tablas; las pantallas con varias tablas repiten el mismo nombre

**Archivo y líneas:**
components/ui/table.tsx:88-114 (`tabIndex={0}`, `role="region"`, `aria-label="Tabla con desplazamiento horizontal"` fijos)

**Evidencia:** [ejecución] `/solicitudes` desktop: `{"count":1,"overflowing":0,"visible":1,"visibleOverflowing":0}`; en la secuencia de Tab la región aparece como parada 12 («Tabla con desplazamiento hor…», 1128×1600 px) con anillo de 2 px alrededor de toda la tabla. `/admin/usuarios`: ídem, parada propia antes de los botones de orden.
```
tabIndex={0}  role="region"  aria-label="Tabla con desplazamiento horizontal"
```

**Impacto concreto:** una persona con teclado tabula por una «región» que no desplaza nada; el lector anuncia el mismo nombre en cada tabla (y `caption` de `DataTable`, que ya es el nombre real, no se usa). Con 3–4 tablas por pantalla (Panel, Control operacional) son 3–4 paradas y landmarks idénticos.

**Corrección:** en `table.tsx` activar `tabIndex`/`role="region"` sólo cuando `scrollWidth > clientWidth` (ResizeObserver en el cliente; el primer pintado va sin) y tomar el nombre de una prop (`aria-label` ya se puede sobrescribir) que `DataTable` rellene con `caption`.

**Novedad:** Nuevo

**Origen:** PRI-09
