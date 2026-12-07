# UIUX-179 — Correo: la pantalla dice a la vez «Entrega confirmada» y «Configurado; requiere prueba», y afirma un «Dominio verificado» que nadie verifica

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6265-6286._

---

#### UIUX-179 — Correo: la pantalla dice a la vez «Entrega confirmada» y «Configurado; requiere prueba», y afirma un «Dominio verificado» que nadie verifica

**Severidad:** Low

**Regla incumplida:** A5 (una dimensión, una representación); Checklist: terminology consistency; `components/AGENTS.md` (reutilizar `Button`)

**Rutas afectadas:** /admin/correo-smtp

**Archivo y líneas:**
app/(app)/admin/correo-smtp/smtp-form.tsx:69 («Entrega confirmada»), 210 (`Configurado; requiere prueba` en la fila «Estado»), 226-228 (`Row label="Dominio verificado"` → texto fijo «portalchome.cl»), 241-249 (`<button>` crudo «Enviar correo de prueba»); lib/services/smtp-settings.ts:16 (`RESEND_FROM` constante, sin verificación de dominio)

**Evidencia:** [sólo estático] Con `lastTest.ok`, la tarjeta superior dice «Entrega confirmada» y la fila de abajo sigue diciendo «requiere prueba»; «Dominio verificado» es una cadena literal, no el resultado de consultar a Resend.

**Impacto concreto:** dos lecturas contradictorias del estado del correo y una afirmación de verificación que puede ser falsa si cambia el remitente.

**Corrección:** derivar la fila «Estado» del mismo estado que la tarjeta (o eliminarla), mostrar el dominio del `RESEND_FROM` real como «Dominio del remitente» (sin «verificado») y usar `Button variant="secondary"`.

**Novedad:** Nuevo

**Origen:** ADM-27
