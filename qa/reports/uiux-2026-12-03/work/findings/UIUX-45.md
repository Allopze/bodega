# UIUX-45 — En el teléfono no existe ningún buscador de página: el filtro del TopBar es `hidden sm:flex`

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2903-2926._

---

#### UIUX-45 — En el teléfono no existe ningún buscador de página: el filtro del TopBar es `hidden sm:flex`

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 1 («el TopBar ya renderiza el input en toda ruta»); DESIGN.md § TopBar (Mobile); Checklist: duplicated text search / responsive

**Rutas afectadas:** toda lista que filtra en cliente con el input del shell, es decir, toda ruta que NO está en `ROUTES_WITH_OWN_SEARCH`/`OWN_SEARCH_PATTERNS` y no es de formulario: verificada `/admin/usuarios` a 390 px (26 usuarios en el clon, 2 páginas de 20); aplica igual a `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, `/flota/monitoreo`, `/bodega/*` sin buscador propio, `/mantencion/equipos/incorporar`, etc.

**Archivo y líneas:**
components/layout/top-bar.tsx:327-360 (`<div className="relative hidden sm:flex items-center">`); components/ui/data-table.tsx:196-201 (`currentSearch` viene sólo del contexto del shell)

**Evidencia:** [ejecución] `/admin/usuarios` a 390×844 (`isMobile`): el único `input[type=search]` ("Filtrar en esta página") tiene `vis:false` (display none); `DataTable` no dibuja búsqueda propia sin la prop `search`. No hay ningún otro campo de texto en la pantalla.

**Impacto concreto:** un usuario en teléfono (supervisor de faena, solicitante) que abre una lista de 100–400 filas no puede encontrar una fila por texto: sólo paginar de a 20. La regla «nunca agregues un buscador propio» deja sin buscador a todo el móvil.

**Corrección:** en `top-bar.tsx` mostrar el campo también bajo `sm` (por ejemplo una segunda fila bajo la cabecera, o un botón de lupa que despliega el campo a ancho completo con `h-11`); o, en `DataTable`, mostrar un `Input` propio sólo bajo `lg` cuando `useSafeShellHeader` tiene contexto y la ruta no oculta el del shell (`hidesShellSearch`). Mantener un solo buscador por viewport (A2/regla 1).

**Novedad:** Nuevo (AUDITORIA_UI_UX_INSPECCIONES.md:442 pide «búsqueda … disponible en móvil» sólo para esa bandeja)

**Verificación del agente principal:** Verificado por el agente principal en `components/layout/top-bar.tsx:327-329`: `<div className="relative hidden sm:flex items-center">` contiene el único input de búsqueda.

**Origen:** PRI-03
