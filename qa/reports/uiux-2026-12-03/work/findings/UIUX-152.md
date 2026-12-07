# UIUX-152 — El filtro de la TopBar muestra dos «×» (la nativa de Chrome y la propia) y la propia mide 16×16 px

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5600-5625._

---

#### UIUX-152 — El filtro de la TopBar muestra dos «×» (la nativa de Chrome y la propia) y la propia mide 16×16 px

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.5.8 Tamaño del objetivo (mínimo 24 px; la excepción «Equivalente» no aplica: el campo no ofrece otro control de 24 px); Checklist: duplicated text search / terminology consistency

**Rutas afectadas:** todas las que muestran el filtro del shell (≥ 640 px): `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, etc. (medido en `/admin/usuarios`)

**Archivo y líneas:**
components/layout/top-bar.tsx:330-358 (`<input type="search">` más un `<button aria-label="Limpiar filtro" className="… h-4 w-4 …">` propio en 350-357); app/globals.css (sin regla `::-webkit-search-cancel-button`: `grep -n "search-cancel" app/globals.css` vacío)

**Evidencia:** [ejecución] `/admin/usuarios` a 1440 px, tras escribir «ale»: `button[aria-label="Limpiar filtro"]` = 16×16 px y, junto a él, la «×» azul nativa de Chrome para `type=search`. Captura `qa/reports/uiux-2026-12-03/PRI-topbar-search-clear-desktop.png`.
```
<input type="search" ... />          // Chrome dibuja su propio cancelar
{searchQuery && <button ... className="absolute right-1.5 flex h-4 w-4 ..." aria-label="Limpiar filtro"><X size={11} /></button>}
```

**Impacto concreto:** dos controles que hacen lo mismo, uno azul y fuera del sistema de colores, y el propio de 16 px (difícil de acertar con ratón o trackpad); el foco por teclado ya limpia con Esc, pero eso no se anuncia.

**Corrección:** en `top-bar.tsx` ocultar la nativa con `[&::-webkit-search-cancel-button]:appearance-none` (o una regla global en `globals.css`) y llevar el botón propio a ≥ 24 px (`h-6 w-6`, ícono de 12 px).

**Novedad:** Nuevo

**Origen:** PRI-26
