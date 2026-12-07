# UIUX-46 — `Select` abre siempre con un buscador interno que roba el foco (13 px) aunque la lista tenga 4 opciones

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2928-2955._

---

#### UIUX-46 — `Select` abre siempre con un buscador interno que roba el foco (13 px) aunque la lista tenga 4 opciones

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 3.2.2 (cambio de contexto inesperado)/2.4.3; DESIGN.md § Input/Select («Select (Radix): content con animación…», sin buscador por defecto) vs `searchable` opt-in; iOS: Input.tsx:28-35 (16 px en móvil)

**Rutas afectadas:** toda pantalla con `Select`/`SelectTrigger` (verificada `/solicitudes`: «Filtrar por urgencia» con 4 opciones; el mismo primitivo está en `ExportDialog`, filtros de Compras, Bodega, Flota, etc.)

**Archivo y líneas:**
components/ui/select.tsx:212-228 (buscador dentro de `SelectContent` cuando no hay `searchable`), 183-188 (`handleContentFocus` mueve el foco al buscador), 225 (`text-sm` = 13 px), 264 (`SelectItem` `py-1.5 text-sm`)

**Evidencia:** [ejecución] `/solicitudes`, desktop: tras abrir «Filtrar por urgencia» → `activeElement = INPUT "Buscar en opciones"`, `font-size: 13px`, `nOpts: 4`, alto de opción 31 px; ArrowDown recién entonces pasa el foco a `DIV[role=option]`. A 390×844 (`isMobile`, `hasTouch`) idéntico: `INPUT:Buscar en opciones`, `fs: 13px`, 4 opciones de 31 px. Capturas `qa/reports/uiux-2026-12-03/PRI-select-abierto-desktop.png` y `PRI-select-abierto-mobile.png`.
```
{!searchCtx && (
  <div className="sticky top-0 z-10 flex items-center gap-2 border-b ...">
    <input ref={searchInputRef} ... placeholder="Buscar..." aria-label="Buscar en opciones"
      className="h-5 w-full bg-transparent text-sm ... outline-none" />
```

**Impacto concreto:** un lector de pantalla anuncia un cuadro de texto «Buscar en opciones» en vez de la lista; en el teléfono cada apertura de un `Select` de 3–4 opciones levanta el teclado virtual y, como el campo mide 13 px (< 16 px), iOS hace zoom de la página (el mismo defecto que `Input` evita con `text-[1rem]`). El gesto «abrir y elegir» sufre un paso extra de foco.

**Corrección:** en `select.tsx` mostrar el buscador interno sólo con `searchable` (ya existe la ruta `SelectSearchableContext`) o con más de N opciones (p. ej. > 8), dejar el foco en el ítem seleccionado al abrir (comportamiento nativo de Radix) y, cuando el buscador exista, `text-[1rem] sm:text-sm` y `h-9`.

**Novedad:** Nuevo

**Origen:** PRI-04
