# UIUX-77 — Un enlace de recuperación vencido o usado termina en el 404 en inglés de Next, sin salida

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3709-3730._

---

#### UIUX-77 — Un enlace de recuperación vencido o usado termina en el 404 en inglés de Next, sin salida

**Severidad:** Medium

**Regla incumplida:** Checklist: «empty state + real CTA», «mutation success/error feedback» · A4 · WCAG 3.3.1 (identificación del error) · idioma del producto (es-CL)

**Rutas afectadas:** `/recuperar/[token]`

**Archivo y líneas:**
`app/(auth)/recuperar/[token]/page.tsx:20-21` (`if (!result.valid) notFound()`); no existe `app/not-found.tsx` ni `app/(auth)/not-found.tsx` (`find app -name not-found.tsx` → sólo `app/(app)/not-found.tsx`).

**Evidencia:** [ejecución] `GET /recuperar/token-invalido-123` → 404 con `<title>Plataforma Chome</title>` y cuerpo «404 / This page could not be found.» (estilos de sistema, blanco y negro, sin marca, sin enlace).

**Impacto concreto:** el caso normal de este flujo (el enlace del correo dura poco o se abre dos veces) deja a la persona frente a un error en inglés que parece una caída del sitio; no sabe que debe pedir un enlace nuevo ni dónde.

**Corrección:** reemplazar `notFound()` por un estado propio dentro de `AuthShell` («El enlace venció o ya se usó» + botón «Pedir un enlace nuevo» → `/recuperar` y «Volver a iniciar sesión»), como ya hace `/registro` con `inviteError`; y añadir `app/not-found.tsx` en español para el resto de rutas públicas.

**Novedad:** Nuevo

**Origen:** ADQ-10
