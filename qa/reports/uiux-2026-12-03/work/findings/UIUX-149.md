# UIUX-149 — Primitivos documentados que no existen o no hacen lo que dice la documentación (`ErrorState`, `RowActions`, `icon-mobile`)

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5525-5552._

---

#### UIUX-149 — Primitivos documentados que no existen o no hacen lo que dice la documentación (`ErrorState`, `RowActions`, `icon-mobile`)

**Severidad:** Low

**Regla incumplida:** components/AGENTS.md («Fix Shared UI Problems at the Correct Layer»); DESIGN.md § Componentes, § Estados de UI, § Button

**Rutas afectadas:** no aplica (documentación); consecuencia en las pantallas que debían usar los primitivos (ver PRI-07 para `RowActions`)

**Archivo y líneas:**
DESIGN.md (tabla «Estados de UI»: «Error | `<ErrorState>` (causa + reintentar)»; § Componentes: «EmptyState / ErrorState»; § Button: «`icon-mobile`/`icon-mobile-sm` (fuerzan el tamaño táctil también en desktop)», «6 variantes + 7 tamaños»; «Componentes (`components/ui/`, 50)»); components/ui/button.tsx:20-52 (7 variantes: existe `ghost-danger`) y 60-61; ls components/ui

**Evidencia:** [ejecución de `grep`/`ls`, estático]
- `grep -rn "ErrorState" app components lib` → sin definición ni uso; `ls components/ui | grep -i error` vacío. Un error de carga de una lista o de un panel no tiene componente compartido: la única salida es `error.tsx` de ruta.
- `components/ui/button.tsx:60-61`: `"icon-mobile": "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0"` e `"icon-mobile-sm": "h-11 w-11 sm:h-[30px] sm:w-[30px] p-0"` son idénticos a `icon` e `icon-sm`: no «fuerzan el tamaño táctil también en desktop».
- `components/ui/` tiene 83 `.tsx` sin contar pruebas (DESIGN.md dice 50) y `Pagination` (cliente) convive con `ServerPagination`, mientras DESIGN.md afirma «Pagination: componente compartido único».
```
"icon-mobile":    "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0",   // = "icon"
```

**Impacto concreto:** quien confía en la documentación usa `icon-mobile` creyendo obtener 44 px en escritorio (documentación y cobranza lo usan para `⋯`), busca un `ErrorState` que no existe y termina armando un aviso local; los agentes que siguen AGENTS.md citan `RowActions` y `ErrorState` como si existieran.

**Corrección:** o se crean (`ErrorState` con título, causa y `onRetry`; `RowActions`, ver PRI-07) o se quitan de DESIGN.md/AGENTS.md; en `button.tsx` dar a `icon-mobile`/`icon-mobile-sm` `sm:h-11 sm:w-11` (o eliminarlos y documentar `icon`); actualizar el conteo y la nota de paginación.

**Novedad:** Nuevo

**Origen:** PRI-23
