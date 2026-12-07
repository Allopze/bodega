# UIUX-177 — Ajustes de Combustibles: en el teléfono la pestaña activa queda fuera de la pantalla en 7 de las 10 franjas medidas (la franja abre siempre en 0 y cada pestaña mide ~200 px)

Severidad: Low · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6219-6240._

---

#### UIUX-177 — Ajustes de Combustibles: en el teléfono la pestaña activa queda fuera de la pantalla en 7 de las 10 franjas medidas (la franja abre siempre en 0 y cada pestaña mide ~200 px)

**Severidad:** Low

**Regla incumplida:** visibilidad del estado del sistema (Nielsen 1) y «¿dónde estoy?» (Krug); `components/ui/tabs.tsx:21-26` ya resuelve este caso con `scrollIntoView` y `AjustesNav` no lo usa

**Rutas afectadas:** `/combustibles/ajustes/familias`, `/combustibles/ajustes/integraciones`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/umbrales`, `/combustibles/anomalias/reglas`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/settings-nav.tsx:23-24` (`<nav className="-mx-4 overflow-x-auto …"><ul className="flex min-w-max gap-1 …">`), `:26-31` (calcula `active` y pone `aria-current`, pero nada desplaza la franja), `:40` y `:45` (la etiqueta y la pista de cada pestaña van en `whitespace-nowrap`, así que cada una mide unos 200 px)

**Evidencia:** [ejecución] 390×844, administrador, cada URL abierta directamente: la franja tiene 8 pestañas, `scrollWidth` 1492–1496 sobre `clientWidth` 390 y `scrollLeft = 0`. Borde izquierdo de la pestaña activa: «Puntos de carga y QR» 1004 px, «Integraciones» 1175 px, «Reglas de detección» 867 px, «Umbrales de revisión» 664 px, «Familias de equipos» 446 px y «Medios de suministro» 247–442 px (cortada); sólo «Mandantes y tolerancias» (16–243 px) se ve. Medido en dos pasadas independientes (la segunda, sobre 64 rutas de módulos con franja): 7 de 10 franjas «Secciones de ajustes» con la activa oculta; las 10 franjas de «Vistas de cuadratura» (`SectionNav`) tienen la activa a la vista. La franja no cambia de posición al navegar dentro de Ajustes, así que el defecto aparece al entrar por una URL directa, al recargar o al volver desde otra sección.

**Impacto concreto:** la persona que llega a «Integraciones» o «Puntos de carga» desde un enlace ve una franja de pestañas donde ninguna aparece marcada y no sabe que hay otras siete ni cuál es la suya; el título de la página la orienta en parte, por eso la severidad es baja.

**Corrección:** en `settings-nav.tsx` revelar el enlace activo con el mismo patrón de `components/ui/tabs.tsx:21-26` (efecto con `ref` y `scrollIntoView({ block: "nearest", inline: "center" })`, con la guarda para jsdom), extraído a un hook compartido para que `SectionNav` lo reutilice si algún día se desborda; y ocultar la pista en móvil (`hidden md:block`) para que la franja baje de ~1490 a ~700 px.

**Novedad:** Nuevo

**Origen:** PRC-02
