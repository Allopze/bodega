# UIUX-52 — La paleta de comandos (Ctrl K) mueve un resaltado que ningún lector de pantalla percibe: sin `combobox`, `listbox` ni `aria-activedescendant`

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3097-3124._

---

#### UIUX-52 — La paleta de comandos (Ctrl K) mueve un resaltado que ningún lector de pantalla percibe: sin `combobox`, `listbox` ni `aria-activedescendant`

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 4.1.2 Nombre, función, valor; 1.3.1; 4.1.3 Mensajes de estado; DESIGN.md § Accesibilidad

**Rutas afectadas:** todas (la paleta se monta en `AppShell`; `Ctrl K` o el botón «Ir a…» de la TopBar)

**Archivo y líneas:**
components/layout/command-palette.tsx:186-196 (input con sólo `aria-label`), 203-226 (`<ul>` de `<button>` con `data-active`), 200-201 («Sin resultados» como `<p>`), 163-167 (Enter ejecuta `results[active]`)

**Evidencia:** [ejecución] `/admin/usuarios`, Ctrl K: el diálogo abre con 98 `li`; `input` con `role=null`, `aria-expanded=null`, `aria-controls=null`, `aria-activedescendant=null`; `ul` sin `role`; tras ArrowDown ×2 la fila activa (`data-active=true`, «Solicitudes · Adquisiciones») no trae `aria-selected`; al escribir «zzzzqq» el `<p>` «Sin resultados» no tiene `role` ni está en una región viva. Captura `qa/reports/uiux-2026-12-03/PRI-paleta-comandos-desktop.png`. Código:
```
<input autoFocus value={query} onKeyDown={onInputKey} aria-label="Buscar páginas" .../>   // sin role/aria-expanded/aria-controls/aria-activedescendant
<button type="button" data-active={isActive} onMouseMove={() => setActive(i)} ...>      // el resaltado es un data-attribute
<p className="px-4 py-8 text-center ...">Sin resultados para “{query}”.</p>              // sin role="status"
```
El proyecto ya tiene el patrón correcto: `Combobox` usa `useComboboxListbox` con `role="listbox"`/`option` y `aria-activedescendant` (components/ui/combobox.tsx:204-212).

**Impacto concreto:** quien usa lector de pantalla escribe, baja con la flecha y pulsa Enter sin saber qué destino quedó activo; no se anuncia el número de resultados ni «Sin resultados». Es la vía rápida de navegación a folios (`OT-`, `NP-`, `SOL-`).

**Corrección:** en `command-palette.tsx` darle al input `role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={`cmd-${active}`}`, al `<ul>` `role="listbox"` y a cada fila `role="option" id aria-selected` (o reutilizar `useComboboxListbox`), y un `role="status"` con «N resultados» / «Sin resultados».

**Novedad:** Nuevo

**Origen:** PRI-14
