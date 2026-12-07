# UIUX-05 — El cajón de navegación móvil no es un modal: sin rol, sin foco dentro, Esc no lo cierra y el Tab recorre la página que queda detrás

Severidad: High · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 848-875._

---

#### UIUX-05 — El cajón de navegación móvil no es un modal: sin rol, sin foco dentro, Esc no lo cierra y el Tab recorre la página que queda detrás

**Severidad:** High

**Regla incumplida:** WCAG 2.2 2.1.1, 2.4.3 Orden del foco, 4.1.2; app/AGENTS.md regla 7 (menú); DESIGN.md § Mobile («drawer»)

**Rutas afectadas:** todas las del shell `(app)` a < 1024 px (verificada `/admin/usuarios` a 390×844; el cajón es el mismo en todas)

**Archivo y líneas:**
components/layout/app-shell.tsx:97-125 (cajón y overlay); components/layout/top-bar.tsx:198-212 (botón hamburguesa); components/layout/mobile-nav.tsx:56

**Evidencia:** [ejecución] Tras pulsar «Abrir menú»: `role=null`, `aria-modal=null`, sin `aria-label`; `activeInDrawer=false` (el foco queda en el botón que ahora se llama «Cerrar menú», detrás del overlay); `main` sin `inert` ni `aria-hidden`. Esc: el cajón sigue abierto (`still open: true`). Orden de Tab con el cajón abierto: `OUT:Ir a… · OUT:Notificaciones · OUT:Nuevo usuario · OUT:Invitar · OUT:Editar usuario…` (todo fuera del cajón: el cajón va antes de la barra en el DOM, así que Tab hacia adelante desde el botón nunca entra en él; sólo Shift+Tab). Captura `qa/reports/uiux-2026-12-03/PRI-drawer-usuarios-mobile.png`.
```
<div className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden bg-(--color-chrome) border-r ...">
  <MobileNav .../>      // sin role="dialog", sin trampa de foco, sin onKeyDown Escape
```

**Impacto concreto:** en el teléfono —el dispositivo de la faena— quien navega con teclado externo, lector de pantalla o conmutador no tiene salida con Esc, y el lector recorre el contenido tapado por el overlay (acciones como «Eliminar usuario» quedan activables mientras el menú «está abierto»).

**Corrección:** en `app-shell.tsx` montar el cajón con `DialogPrimitive` de Radix (da `role=dialog`, `aria-modal`, trampa de foco, Esc y retorno de foco) estilizado como cajón lateral —`SheetContent` hoy sólo tiene la variante centrada/pantalla completa— o, como mínimo, `role="dialog" aria-modal="true" aria-label="Menú de navegación"`, `onKeyDown` Esc → `closeDrawer`, `inert` sobre el resto del shell y devolver el foco a `onMenuToggle`. Ajustar `top-bar.tsx:198` para que `aria-controls` apunte al cajón.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal en `components/layout/app-shell.tsx:97-125`: el cajón es un `div` con `fixed` sin `role`, sin gestión de foco ni manejo de Esc.

**Origen:** PRI-02
