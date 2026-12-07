# UIUX-80 — Contraseña con espacios al borde: el registro y el restablecimiento la aceptan y el inicio de sesión la recorta, así que la cuenta queda inaccesible

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3778-3801._

---

#### UIUX-80 — Contraseña con espacios al borde: el registro y el restablecimiento la aceptan y el inicio de sesión la recorta, así que la cuenta queda inaccesible

**Severidad:** Medium

**Regla incumplida:** Prioridad: datos/seguridad (integridad de la cuenta) · WCAG 3.3.1 (el sistema debe aceptar lo que el usuario puede volver a escribir)

**Rutas afectadas:** `/login`, `/registro`, `/recuperar/[token]`

**Archivo y líneas:**
`app/(auth)/login/login-form.tsx:47` (`password = String(formData.get("password") ?? "").trim()`), `app/(auth)/registro/register-form.tsx:61-64` (credenciales del auto-login sin `trim`), `lib/validation/masters.ts:64` (`password: z.string().min(8, …)` sin `trim` ni rechazo de espacios), `app/(auth)/registro/actions.ts:92` (`bcrypt.hash(data.password, 12)` sobre el valor crudo).

**Evidencia:** [sólo estático] El registro hashea `"Clave2026 "` tal cual; el login envía `"Clave2026"`. El auto-login posterior al registro usa el valor sin recortar y entra, así que la cuenta parece funcionar hasta la siguiente sesión.

**Impacto concreto:** un usuario cuyo gestor de contraseñas o teclado añade un espacio final queda bloqueado en el segundo ingreso, y el restablecimiento (`/recuperar/[token]`) tiene la misma regla, de modo que puede repetir el bloqueo. Soporte lo ve como «contraseña correcta que no entra».

**Corrección:** una sola regla compartida: o el login no recorta (la contraseña es opaca) o los esquemas (`registerUserSchema` y el de restablecimiento) rechazan/recortan los espacios al borde con un mensaje; añadir una prueba que haga ida y vuelta registro → login con un espacio final.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `login-form.tsx:47` hace `.trim()` de la contraseña; `lib/validation/masters.ts:64` no recorta ni rechaza espacios.

**Origen:** ADQ-15
