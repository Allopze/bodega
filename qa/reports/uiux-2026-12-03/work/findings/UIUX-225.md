# UIUX-225 — En la app del mecánico, un aviso de seguridad de la pauta y el rótulo de producto van a 12 y 11 px, por debajo del piso de 14 px que la propia PWA declara

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7329-7356._

---

#### UIUX-225 — En la app del mecánico, un aviso de seguridad de la pauta y el rótulo de producto van a 12 y 11 px, por debajo del piso de 14 px que la propia PWA declara

**Severidad:** Low

**Regla incumplida:** DESIGN.md § «Tipografía de la PWA del mecánico (UI-TRV-12)» («Piso de 14 px en `.dtag`, `.pill` y `.cap`»); WCAG 2.2 1.4.4/1.4.12 (lectura a pleno sol)

**Rutas afectadas:** `/m/mantencion` (inicio, pantalla de arranque, paso «Pauta» de la preventiva)

**Archivo y líneas:**
`app/(mecanico)/mant-app.css:158`; `components/mantencion/app/step-pauta.tsx:89`; `components/mantencion/app/home-screen.tsx:149`; `components/mantencion/app/boot-screens.tsx:9`

**Evidencia:** [ejecución parcial] `/m/mantencion` (mecánico, 390 px): `metrics.tiny` devuelve `11px Mantención` en el inicio (captura `qa/reports/uiux-2026-12-03/MAN-pwa-inicio-mobile.png`) y en la pantalla de arranque (`MAN-pwa-necesita-senal-mobile.png`); `.warn` (12 px) sólo por código: la cuenta de prueba no tiene una preventiva con `manufacturerWarning`.
```
.warn { ... font-size: 12px; font-weight: 600; ... }                                   // mant-app.css:158
<span className="warn">Confirmar con pauta del fabricante</span>                         // step-pauta.tsx:89
<span className="cap" style={{ fontSize: 11 }}>Mantención</span>                         // home-screen.tsx:149, boot-screens.tsx:9
```
La guarda `components/__tests__/design-tokens-contrast.test.ts` sólo mide `.dtag`, `.pill` y `.cap` en la hoja de estilos, no `.warn` ni el `style` en línea que baja `.cap` a 11 px.

**Impacto concreto:** «Confirmar con pauta del fabricante» es la única señal de que un punto de la pauta no está validado por Chome; el mecánico la lee a 12 px, en una etiqueta ámbar pegada al nombre del punto, justo en el texto que el resto de la PWA lleva a 14–17 px. El rótulo «Mantención» (qué app es) queda a 11 px.

**Corrección:** `.warn` a `font-size: 14px` y en su propia línea bajo el nombre del punto (`display:block; margin:4px 0 0; margin-left:0`); quitar el `style={{ fontSize: 11 }}` y dejar el `.cap` de 15 px (o una clase `.brand .cap` en el CSS, cubierta por la guarda).

**Novedad:** Nuevo

**Origen:** MAN-04
