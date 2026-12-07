# UIUX-227 — «¿Olvidaste tu contraseña?» de la app del mecánico lleva a la pantalla de escritorio de la plataforma, fuera del alcance de la PWA, y termina en el login de escritorio

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7387-7413._

---

#### UIUX-227 — «¿Olvidaste tu contraseña?» de la app del mecánico lleva a la pantalla de escritorio de la plataforma, fuera del alcance de la PWA, y termina en el login de escritorio

**Severidad:** Low

**Regla incumplida:** punto 8 del encargo (interfaces de faena: pocos pasos) · coherencia con `app-login.tsx` («la app instalada nunca salta al login de escritorio») y con el `scope` de `public/mant-manifest.json:7`

**Rutas afectadas:** `/m/mantencion/entrar` → `/recuperar` → `/login`

**Archivo y líneas:**
`components/mantencion/app/app-login.tsx:77`; `app/(auth)/recuperar/forgot-form.tsx:24`; `public/mant-manifest.json:6-7`; `proxy.ts:74-75`

**Evidencia:** [sólo estático]
```
<Link href="/recuperar" className="lnk" ...>¿Olvidaste tu contraseña?</Link>      // app-login.tsx:77
"start_url": "/m/mantencion", "scope": "/m/mantencion"                              // mant-manifest.json
<Link href="/login" ...>Volver al inicio de sesión</Link>                           // recuperar/forgot-form.tsx:24
```

**Impacto concreto:** un mecánico que olvidó su clave en la PWA instalada sale del alcance declarado en el manifiesto (la página se abre fuera de la ventana de la app, en el navegador del sistema según la plataforma), ve el layout de escritorio de `(auth)` y, al terminar, el único camino de vuelta es «Volver al inicio de sesión» → `/login` (login de escritorio, que sin `callbackUrl` lleva a `/dashboard` y no a la app): debe volver a abrir la app a mano. Es justo el salto que `proxy.ts:74` evita para la sesión vencida.

**Corrección:** dar a la PWA su propia ruta de recuperación bajo `/m/mantencion/` (o llevar `callbackUrl=/m/mantencion/entrar` a `/recuperar` y que `Volver al inicio de sesión` lo respete cuando venga de la app). Mientras no exista, el enlace debe decir que se abre fuera de la app («Recuperarla en el navegador»).

**Novedad:** Nuevo

**Origen:** MAN-08
