# UIUX-65 — Los desplegables `<summary>` hechos a mano miden 16–32 px de alto: 25 rutas móviles con el cabezal de «Avanzado» o «Ver más» bajo 44 px, 17 de ellas bajo 24 px

Severidad: Medium · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3433-3454._

---

#### UIUX-65 — Los desplegables `<summary>` hechos a mano miden 16–32 px de alto: 25 rutas móviles con el cabezal de «Avanzado» o «Ver más» bajo 44 px, 17 de ellas bajo 24 px

**Severidad:** Medium

**Regla incumplida:** blanco táctil ≥ 44 px en móvil (criterio de la auditoría; PRI-10 y PRI-11 lo tratan para otros controles); WCAG 2.2 · 2.5.8 Tamaño del objetivo, mínimo (AA, 24 px) en las 17 rutas con alto < 24 px; AGENTS.md «Reuse Before Creating» (no existe un primitivo de desplegable en `components/ui/`)

**Rutas afectadas:** `/admin/productos/nuevo`, `/admin/productos/[id]`, `/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/anomalias`, `/combustibles/anomalias/reglas`, `/combustibles/ajustes/reglas`, `/combustibles/consumo/motor-en-vacio`, `/combustibles/control/ralenti`, `/combustibles/cuadratura/sellos`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/mantencion/pautas/[id]`, `/mantencion/registros/historicos/[id]`, `/prevencion/capa/[id]`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/configuracion`, `/prevencion/miper`, `/prevencion/pdtp/[programId]`, `/prevencion/pdtp/[programId]/editar`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/pdtp/actividades`, `/prevencion/ppa/[id]`, `/ti/integraciones`

**Archivo y líneas:**
`app/(app)/admin/productos/product-form.tsx:731` (`<summary className="cursor-pointer text-sm font-medium …">Atributos avanzados`); `app/(app)/combustibles/revisar/page.tsx:323` (`<summary className="cursor-pointer text-sm font-medium …">Casos por semana y por regla</summary>`); `components/ui/onboarding-hint.tsx:54` (el único con relleno propio, `py-2`). `grep -rn "<summary" app components` da 103 usos en 81 archivos y sólo 28 declaran `min-h-11`, `min-h-12` o `h-11` en la línea del elemento; `components/ui/` no tiene un primitivo de desplegable.

**Evidencia:** [ejecución] 390×844, administrador y supervisor de faena: 48 nodos `summary` por debajo de 44 px en 25 rutas (se excluyó el control de atribución de MapLibre, que es de un tercero). Alto medido: 292×19 «Atributos avanzados» (`/admin/productos/nuevo`, `/admin/productos/[id]`); 324×19 «Casos por semana y por regla» (`/combustibles/anomalias`, `/prevencion/pdtp/[programId]/reporte`, `/prevencion/capa/[id]`); 358×16 «Ejecución por faena (6)» (`/prevencion/pdtp/actividades`); 324×16 «Agregar vínculo» (`/facturacion/facturas/[id]`); 356×32 y 356×43 «Revisión y aprobación» y «Por equipo y mes» (`/aprobaciones`, `/compras`, `/solicitudes`, `/combustibles/consumo/motor-en-vacio`). Sondeo de 25 rutas, no muestreo: es el recuento del rastreo.

**Impacto concreto:** en el teléfono el encabezado de un desplegable es una franja de texto de 16–19 px de alto: el pulgar la falla, y en PDTP, Incidentes y PPA son pantallas que se usan en terreno. Cada pantalla además dibuja su propio triángulo, o ninguno, así que no se reconoce como botón.

**Corrección:** crear `Disclosure` en `components/ui/` (envuelve `<details>`/`<summary>`, `min-h-11` en móvil, marcador/chevron propio como el de `onboarding-hint.tsx:54`, anillo de foco) y migrar los 103 usos; una regla `no-restricted-syntax` de ESLint contra `<summary` fuera de ese componente evita que vuelva a pasar.

**Novedad:** Nuevo

**Origen:** PRC-07
