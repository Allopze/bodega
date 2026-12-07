# UIUX-50 — Los tamaños «de escritorio» se activan por ancho (`sm`, 640 px), no por tipo de puntero: tablets y teléfonos en horizontal reciben controles de 28–34 px

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3041-3066._

---

#### UIUX-50 — Los tamaños «de escritorio» se activan por ancho (`sm`, 640 px), no por tipo de puntero: tablets y teléfonos en horizontal reciben controles de 28–34 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Button («móvil-first `h-11` → `sm:`»); WCAG 2.2 2.5.8; Checklist: responsive overflow and clipping

**Rutas afectadas:** todas las pantallas del shell en un viewport ≥ 640 px con pantalla táctil (tableta de faena, teléfono en horizontal 844×390)

**Archivo y líneas:**
components/ui/button.tsx:55-61 (`sm:h-[30px]`, `sm:h-[34px]`, `sm:h-[38px]`, `sm:w-[34px]`…); components/ui/input.tsx:25 (`sm:h-[34px]`); components/ui/select.tsx:109 (`sm:h-9`); components/ui/pagination.tsx:102 y server-pagination.tsx:85 (`sm:h-7 sm:min-w-7`); components/layout/notification-bell.tsx:26-29 (campana `h-8 w-8` desde `sm`)

**Evidencia:** [ejecución] `/solicitudes` en 844×390 con `hasTouch` e `isMobile` (`matchMedia('(pointer: coarse)').matches === true`): paginación «Ir a página 1/2/3» = 28×28 px, `Select` «Filtrar por urgencia/faena» = 160×32 px, campana = 32×32 px, «Cerrar ayuda» 44×32. En 1440 px se midió además 30×30 («Eliminar solicitud») y 24 px de alto en el orden de cabecera. `grep -rn "pointer: coarse\|any-pointer" app components` → vacío. Captura `qa/reports/uiux-2026-12-03/PRI-landscape-solicitudes.png`.
```
sm:        "h-11 px-2.5 text-xs sm:h-[30px]",     // button.tsx:55
"h-11 min-w-11 sm:h-7 sm:min-w-7 ..."             // pagination.tsx:102
```

**Impacto concreto:** la tableta y el teléfono horizontal son justo los dispositivos con los que se opera en terreno; ahí la paginación (28 px), la campana (32 px) o «Eliminar» (30 px) quedan en tamaño de ratón.

**Corrección:** en `button.tsx`/`input.tsx`/`select.tsx`/paginación sustituir el prefijo `sm:` de los tamaños compactos por una variante propia (`@custom-variant fine (@media (pointer: fine))` en `globals.css`, igual que `board-compact`) y usar `fine:h-[34px]`; mantener `h-11` para `pointer: coarse` en cualquier ancho.

**Novedad:** Nuevo

**Origen:** PRI-11
