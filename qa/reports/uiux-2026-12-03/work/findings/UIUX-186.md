# UIUX-186 — Autenticación: sin estado de envío en el registro, sin salida si falla el auto-login, política de contraseña sólo en el `placeholder` y enlace «¿La olvidaste?» de 16 px

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6426-6447._

---

#### UIUX-186 — Autenticación: sin estado de envío en el registro, sin salida si falla el auto-login, política de contraseña sólo en el `placeholder` y enlace «¿La olvidaste?» de 16 px

**Severidad:** Low

**Regla incumplida:** Checklist: «loading feedback», «mutation success/error feedback» · DESIGN.md Estados de UI (Loading button) · WCAG 3.3.2 (instrucciones), 2.5.8 (objetivo mínimo)

**Rutas afectadas:** `/registro`, `/recuperar/[token]`, `/login`

**Archivo y líneas:**
`app/(auth)/registro/register-form.tsx:27,147` (`useActionState` descarta `isPending`; el `Button` no tiene `loading`), `:36-45` (si `signIn` devuelve `!ok` no hay mensaje: la pantalla queda en «Iniciando sesión automáticamente…»), `:117` y `app/(auth)/recuperar/[token]/reset-form.tsx:51` (`placeholder="Mínimo 8 caracteres"` es la única mención de la regla), `app/(auth)/login/login-form.tsx:103` (`<Link … className="text-xs …">¿La olvidaste?</Link>`).

**Evidencia:** [sólo estático] `forgot-form.tsx` y `reset-form.tsx` sí pasan `loading={isPending}`; el registro no. El enlace de recuperación mide ~16 px de alto en una fila con `text-xs` (el resto de los controles del formulario miden 48 px).

**Impacto concreto:** en conexión lenta (faena) un doble clic en «Crear cuenta» envía dos veces y la segunda respuesta («invitación ya utilizada») se lee como falla de la primera; si el auto-login falla la persona se queda esperando sin saber que debe iniciar sesión a mano (sólo el enlace pequeño de abajo); la regla de 8 caracteres desaparece al escribir.

**Corrección:** `const [state, formAction, isPending]` + `loading={isPending}`; `Callout` de error cuando `signIn` no entra con un botón «Ir a iniciar sesión»; `helper="Mínimo 8 caracteres"` en `Field` (en registro y restablecimiento); `min-h-11 inline-flex items-center` en «¿La olvidaste?».

**Novedad:** Nuevo

**Origen:** ADQ-16
