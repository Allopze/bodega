# UIUX-151 — La barra superior mezcla alturas de 28, 30, 32 y 34 px y la miga de pan sólo existe desde 1280 px

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5577-5598._

---

#### UIUX-151 — La barra superior mezcla alturas de 28, 30, 32 y 34 px y la miga de pan sólo existe desde 1280 px

**Severidad:** Low

**Regla incumplida:** DESIGN.md § TopBar («Desktop: el breadcrumb lo pasa cada página…») y A2 («los controles de la barra miden lo mismo, 34 px desde `sm`»); Checklist: terminology/control consistency

**Rutas afectadas:** todas las del shell a ≥ 1024 px (medido `/admin/usuarios` a 1440 px); miga: toda pantalla con `breadcrumb` (detalles: `/compras/[id]`, `/solicitudes/[id]`, `/mantencion/equipos/[id]`…)

**Archivo y líneas:**
components/layout/top-bar.tsx:232-236 (`<div className="hidden min-w-0 xl:block …">` para el `breadcrumb`), 316-326 («Ir a…» `sm:h-[34px]`), 342 (búsqueda `h-[34px]`); components/ui/page-header.tsx:80-108 (el `breadcrumb` sólo va al contexto, el bloque local nunca lo dibuja); components/layout/notification-bell.tsx:29 y app-launcher.tsx:87 (`h-8 w-8`); acciones de página con `Button size="sm"` (30 px)

**Evidencia:** [ejecución] `/admin/usuarios` a 1440 px, medidas por Tab: «Nuevo usuario» 120×30 y «Invitar» 75×30 (`size="sm"`), «Ir a…» 130×34, «Filtrar en esta página» 224×34, «Apps» y «Notificaciones» 32×32; los enlaces de la miga miden 28×16 y 78×16. [estático] la miga se pinta sólo desde `xl` (≥ 1280 px) y nunca bajo `lg`.

**Impacto concreto:** una fila con cuatro alturas distintas parece desalineada; entre 1024 y 1279 px (el ancho de un laptop con el menú abierto) y en el teléfono no hay miga ni «Volver» en las pantallas de detalle, que DESIGN.md dice mostrar «en Desktop».

**Corrección:** `top-bar.tsx`: miga desde `lg` (con `[&_a]:truncate` ya presente) o documentar `xl` en DESIGN.md; llevar las acciones de página a `size="default"` (34 px) dentro de la TopBar o unificar `Apps`/campana a 34 px (`h-[34px] w-[34px]`); en móvil, dibujar el penúltimo nivel como un enlace «‹ {nivel}» en el bloque local de `PageHeader`.

**Novedad:** Nuevo

**Origen:** PRI-25
