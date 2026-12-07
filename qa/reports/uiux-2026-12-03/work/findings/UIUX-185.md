# UIUX-185 — Usuarios: «Nuevo usuario» e «Invitar» son dos puertas de alta casi iguales en la cabecera

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6403-6424._

---

#### UIUX-185 — Usuarios: «Nuevo usuario» e «Invitar» son dos puertas de alta casi iguales en la cabecera

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 («prefer one entry point button with a dialog to disambiguate over multiple similarly-named buttons»); A3 (varios flujos de alta → un solo botón que pregunta qué)

**Rutas afectadas:** /admin/usuarios

**Archivo y líneas:**
app/(app)/admin/usuarios/user-actions.tsx:24-29 (`<Button variant="secondary">Nuevo usuario</Button>` y `<Button>Invitar</Button>`), 30-47 (dos formularios: `UserForm` y `UserInviteForm`, ambos con roles, faenas y trabajador)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`: dos botones contiguos en la barra. «Nuevo usuario» dice «Crea el acceso; el usuario definirá su contraseña» (también termina en invitación por correo, con «Vigencia de invitación») e «Invitar» envía una invitación.

**Impacto concreto:** el administrador no sabe cuál elegir ni en qué se diferencian (¿uno crea la cuenta ya y el otro espera aceptación?), y debe mantener dos formularios casi idénticos.

**Corrección:** un botón «Agregar usuario» que abra un diálogo de elección («Crear la cuenta y enviar enlace» / «Sólo enviar invitación», con la diferencia en una línea) o unificar los formularios.

**Novedad:** Nuevo

**Origen:** ADM-36
