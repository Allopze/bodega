# UIUX-36 — Íconos y texto de estado con `--color-warning` base (2,5:1) en vez de `-ink` (regla 8 de app/AGENTS.md)

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2606-2644._

---

#### UIUX-36 — Íconos y texto de estado con `--color-warning` base (2,5:1) en vez de `-ink` (regla 8 de app/AGENTS.md)

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 8 («Color de texto: siempre tokens `-ink`»); WCAG 2.2 1.4.3 / 1.4.11

· app/AGENTS.md regla 8 (íconos que comunican estado usan `-ink`); WCAG 2.2 1.1.1/1.4.1 (información sólo por hover)

**Rutas afectadas:** `/admin/productos` (lista y familias EPP), `/admin/productos/familias`, `/admin/usuarios` (invitaciones), `/prevencion/epp-preventivo`, `/prevencion/[id]` (checklist de evaluación)

Además (ADM-32): /admin/productos

**Archivo y líneas:**
`app/(app)/admin/productos/familias/epp-family-list.tsx:207` (texto) y `:245`; `app/(app)/admin/productos/product-list.tsx:233`, `:236`, `:315`, `:318`; `app/(app)/admin/usuarios/user-invite-form-pending.tsx:48`; `app/(app)/prevencion/epp-preventivo/coverage-data-health.tsx:27`; `app/(app)/prevencion/[id]/checklist-section.tsx:39` (texto «Pendiente de respuesta»)

Además (ADM-32): app/(app)/admin/productos/product-list.tsx:233,236,315,318 (`<Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />`)

**Evidencia:** [sólo estático; contraste calculado] `--color-warning` ≈ #d49824: 2,53:1 sobre blanco y 2,31:1 sobre `--color-warning-tint`.
```
epp-family-list.tsx:207  <li key={warning} className="flex items-start gap-1.5 text-xs text-(--color-warning)">
checklist-section.tsx:39  answered ? "text-text-subtle" : "text-(--color-warning)"
product-list.tsx:233     <Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />
```

Evidencia adicional (ADM-32): [sólo estático] Phosphor traduce `alt` en un `<title>` dentro del SVG (`node_modules/@phosphor-icons/react/dist/lib/IconBase.es.js`): sólo se ve al pasar el puntero, el icono no es enfocable y no tiene `role="img"`; `--color-warning` mide ~2,3:1 sobre blanco.

**Impacto concreto:** las advertencias de un producto/familia EPP y el «Pendiente de respuesta» de cada ítem del checklist son texto de 12 px que no alcanza contraste; los íconos de advertencia comunican estado y quedan bajo 3:1.

También (ADM-32): en teléfono o con teclado nadie sabe por qué el producto trae una advertencia («sin precio», «sin familia»…), y el icono casi no se distingue.

**Corrección:** `text-(--color-warning-ink)` en los dos textos y en los íconos (`text-warning-ink`); añadir al test `ui-primitives-no-literal-colors` una búsqueda de `text-(warning|signal|accent)` sin `-ink` (hoy 9 coincidencias, el barrido de 2026-08-05 debía dejarlo en 0).

Variante (ADM-32): reemplazar por una insignia `Badge variant="warning"` con la primera advertencia en texto («Falta precio») y el resto en `title`; `text-[var(--color-warning-ink)]`.

**Novedad:** Nuevo

**Origen:** SCN-09, ADM-32
