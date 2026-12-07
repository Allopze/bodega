# UIUX-14 — PPA público: la respuesta elegida («Sí»/«No») se pinta verde oscuro sobre verde oscuro (1,97:1)

Severidad: High · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1076-1099._

---

#### UIUX-14 — PPA público: la respuesta elegida («Sí»/«No») se pinta verde oscuro sobre verde oscuro (1,97:1)

**Severidad:** High

**Regla incumplida:** WCAG 2.2 1.4.3 (contraste de texto 4,5:1); app/AGENTS.md regla 8 (nunca un token inventado como texto sobre `--color-primary`: «el peor bug de contraste de la plataforma»)

**Rutas afectadas:** /ppa (pasos 2 y 3: ¿cambio?, ¿peligro sin controlar?, ¿es seguro comenzar?)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-sino.tsx:31

**Evidencia:** [ejecución] `text-[var(--color-primary-ink,white)]` sobre `bg-[var(--color-primary)]`: `--color-primary-ink` SÍ existe (`oklch(0.230 0.090 166)`, texto oscuro «sobre menta»), así que el fallback `white` nunca se usa. Computado en el botón seleccionado: fondo `lab(33.4 -34.2 8.9)`, texto `lab(11.9 -30.7 8.3)` = 1,97:1 (blanco sobre ese verde mediría 8,09:1). Captura `qa/reports/uiux-2026-12-03/PV2-ppa-paso2-mobile.png` (el «No» elegido casi no se lee).

**Impacto concreto:** el trabajador responde la pregunta que decide si se detiene el trabajo y no puede leer cuál marcó; con sol o guantes es ilegible. Sólo la rama «peligro» (rojo + blanco) está bien.

**Corrección:** `text-white` (o `text-[var(--color-on-primary)]` si existe) en la rama no-peligro, igual que `Button variant="primary"`; añadir un ícono de check al elegido para no depender sólo del color.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `ppa-form-sino.tsx:31` usa `text-[var(--color-primary-ink,white)]` sobre `bg-[var(--color-primary)]`; `--color-primary-ink` = `oklch(0.230 0.090 166)` (`app/globals.css:46`), oscuro sobre verde oscuro.

**Origen:** PV2-02
