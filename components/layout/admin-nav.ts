/**
 * admin-nav.ts — Árbol de navegación de Administración, para el sidebar
 * contextual que reemplaza el árbol de negocio mientras `pathname` está bajo
 * `/admin`. A diferencia de `nav-items.ts`, esto NO pasa por el registry de
 * módulos: `modules/admin/manifest.ts` declara `nav: []` a propósito, y esta
 * lista hand-authored es la fuente de verdad paralela para ese caso.
 */

import type { Session } from "next-auth"
import { canSeeNav, type AreaNode, type NavItem } from "./nav-items"

/** Árbol completo (sin filtrar por permiso). Un `AreaNode` por categoría. */
export const ADMIN_AREAS: AreaNode[] = [
  {
    id: "personas",
    label: "Personas y accesos",
    iconName: "Users",
    order: 10,
    items: [
      { label: "Usuarios", href: "/admin/usuarios", iconName: "Users", permissions: ["admin:users"], group: "Usuarios y accesos" },
      { label: "Suplencias", href: "/admin/suplencias", iconName: "UserCirclePlus", permissions: ["admin:users"], group: "Usuarios y accesos" },
      { label: "Roles", href: "/admin/roles", iconName: "ShieldCheck", permissions: ["admin:roles"], group: "Usuarios y accesos" },
      { label: "Trabajadores", href: "/admin/trabajadores", iconName: "UserCircle",  permissions: ["admin:workers"] },
      { label: "Cargos y capacidades",  href: "/admin/cargos",              iconName: "Briefcase",         permissions: ["admin:worker_positions"] },
      { label: "Faenas",       href: "/admin/faenas",       iconName: "MapPin",      permissions: ["admin:worksites"] },
    ],
  },
  {
    id: "parametros-negocio",
    label: "Reglas de negocio",
    iconName: "GearSix",
    order: 20,
    items: [
      { label: "Bodega", href: "/admin/parametros/bodega", iconName: "Package", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "Mantención", href: "/admin/parametros/mantencion", iconName: "Wrench", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "Días de aviso", href: "/admin/parametros/alertas", iconName: "EnvelopeSimple", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "Prevención", href: "/admin/parametros/prevencion", iconName: "ShieldCheck", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "TI", href: "/admin/parametros/ti", iconName: "Laptop", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "Analítica", href: "/admin/parametros/analitica", iconName: "ChartBar", permissions: ["admin:ops_settings"], group: "Parámetros de negocio" },
      { label: "Compras y aprobaciones",    href: "/admin/parametros/compras",    iconName: "ShoppingCart",  permissions: ["admin:ops_settings"] },
      { label: "Portal de mandantes",       href: "/admin/portal-mandantes",     iconName: "Handshake",     permissions: ["mandantes:configure"] },
      { label: "Impuestos",                 href: "/admin/parametros/impuestos",  iconName: "Receipt",       permissions: ["admin:config"] },
      {
        // Los ajustes viven dentro del módulo de Combustible (`/combustibles/ajustes`),
        // donde los ve quien los usa; desde Administración se llega al mismo lugar.
        // La página abre en la primera sección que el permiso permite.
        label: "Ajustes de combustible", href: "/combustibles/ajustes", iconName: "GasPump",
        permissions: ["combustibles:manage_control", "combustibles:manage_anomaly_rules", "combustibles:tae_manage_config", "combustibles:manage_integrations"],
      },
    ],
  },
  {
    id: "catalogos",
    label: "Catálogos y activos",
    iconName: "Stack",
    order: 30,
    items: [
      { label: "Productos",             href: "/admin/productos",           iconName: "Cube",              permissions: ["admin:products"] },
      { label: "Proveedores",     href: "/admin/proveedores",   iconName: "Buildings", permissions: ["admin:suppliers"] },
      { label: "Centros de costo", href: "/admin/centros-costo", iconName: "Buildings", permissions: ["admin:cost_centers"] },
      { label: "Inventario de faena", href: "/admin/inventario-faena", iconName: "Package",           permissions: ["admin:worksite_inventory"] },
      { label: "Contenedores",        href: "/admin/contenedores",     iconName: "ShippingContainer", permissions: ["admin:containers"] },
      { label: "Equipos de servicio", href: "/admin/equipos",          iconName: "Cube",              permissions: ["admin:service_equipment"] },
      {
        label: "Catálogos de flota", href: "/admin/flota-catalogos", iconName: "GearSix", permissions: ["admin:fleet_catalog"],
        children: [
          { label: "Estanques de combustible",   href: "/admin/flota-catalogos/estanques-combustible",   permissions: ["admin:fleet_catalog"] },
          { label: "Productos de combustible",   href: "/admin/flota-catalogos/productos-combustible",   permissions: ["admin:fleet_catalog"] },
          { label: "Tipos de equipo",             href: "/admin/flota-catalogos/tipos-equipo",            permissions: ["admin:fleet_catalog"] },
          { label: "Propietarios",                href: "/admin/flota-catalogos/propietarios",            permissions: ["admin:fleet_catalog"] },
          { label: "Vehículos",                   href: "/admin/flota-catalogos/vehiculos",               permissions: ["admin:fleet_vehicles"] },
          { label: "Proveedores de combustible",  href: "/admin/flota-catalogos/proveedores-combustible", permissions: ["combustibles:manage_suppliers"] },
        ],
      },
      { label: "Tipos de activo TI",    href: "/admin/tipos-activo",        iconName: "Laptop",            permissions: ["admin:it_asset_types"] },
      { label: "Desviaciones",          href: "/admin/desviaciones",        iconName: "WarningCircle",     permissions: ["admin:deviation_catalog"] },
      { label: "Catálogos PDTP",        href: "/admin/pdtp-catalogos",      iconName: "FileText",          permissions: ["admin:pdtp_catalog"] },
      { label: "Tipos de documento SST", href: "/admin/taxonomia-sst",      iconName: "FileText",          permissions: ["admin:document_taxonomy"] },
      { label: "Escenarios de emergencia", href: "/admin/escenarios-emergencia", iconName: "WarningCircle", permissions: ["admin:emergency_scenario_catalog"] },
    ],
  },
  {
    id: "comunicaciones",
    label: "Comunicaciones",
    iconName: "ChatCircleText",
    order: 40,
    items: [
      { label: "Correo", href: "/admin/correo-smtp", iconName: "EnvelopeSimple", permissions: ["admin:smtp"], group: "Correo y notificaciones" },
      { label: "Plantillas de correo", href: "/admin/plantillas", iconName: "FileText", permissions: ["admin:email_templates"], group: "Correo y notificaciones" },
      { label: "Notificaciones", href: "/admin/notificaciones", iconName: "EnvelopeSimple", permissions: ["admin:notifications"], group: "Correo y notificaciones" },
      { label: "Informe de flota",          href: "/admin/parametros/flota",      iconName: "Truck",         permissions: ["admin:ops_settings"] },
    ],
  },
  {
    id: "integraciones",
    label: "Integraciones",
    iconName: "ArrowsClockwise",
    order: 50,
    // Cada integración va con su nombre (decisión del usuario 2026-12-23): reunidas en una sola entrada
    // «Integraciones externas», el menú no decía cuáles había ni dónde se configuraba cada una.
    items: [
      { label: "Sincronización DTE", href: "/admin/dte", iconName: "Receipt", permissions: ["admin:dte_sync"] },
      { label: "Sincronización Talana", href: "/admin/talana", iconName: "ArrowsClockwise", permissions: ["admin:workers_hr"] },
      { label: "Lector de letra", href: "/admin/lector-letra", iconName: "ClipboardText", permissions: ["admin:config"] },
      { label: "Portales de peajes", href: "/admin/peajes", iconName: "RoadHorizon", permissions: ["admin:toll_settings"] },
      { label: "Almacenamiento de documentos", href: "/admin/almacenamiento", iconName: "HardDrives", permissions: ["admin:storage"], group: "Almacenamiento y respaldos" },
      { label: "Respaldos", href: "/admin/backups", iconName: "HardDrives", permissions: ["admin:backups"], group: "Almacenamiento y respaldos" },
    ],
  },
  {
    id: "plataforma",
    label: "Sistema y seguridad",
    iconName: "ShieldCheck",
    order: 60,
    items: [
      { label: "Configuración del sistema",  href: "/admin/configuracion",           iconName: "GearSix",     permissions: ["admin:config"] },
      { label: "Ajustes técnicos",      href: "/admin/parametros-operativos",   iconName: "GearSix",     permissions: ["admin:ops_settings"] },
      { label: "Módulos del sistema",        href: "/admin/modulos",                 iconName: "ToggleLeft",  permissions: ["admin:module_management"] },
      { label: "Seguridad y bloqueos", href: "/admin/seguridad", iconName: "ShieldCheck", permissions: ["admin:security"], group: "Seguridad y auditoría" },
      { label: "Log de auditoría", href: "/admin/auditoria", iconName: "ShieldCheck", permissions: ["admin:audit_log"], group: "Seguridad y auditoría" },
      { label: "Folios",                href: "/admin/folios",    iconName: "FileText",    permissions: ["admin:folios"] },
    ],
  },
]

/**
 * Áreas de admin visibles para la sesión, con ítems (y children) filtrados
 * por permiso. Un ítem se conserva si el propio permiso lo permite O si al
 * menos un hijo es visible — el permiso del padre y el de sus hijos no
 * siempre coinciden (p.ej. "Catálogos de flota" pide `admin:fleet_catalog`,
 * pero "Proveedores de combustible" pide `combustibles:manage_suppliers`), y
 * filtrar solo por el permiso del padre escondería hijos a los que la sesión
 * sí tiene acceso.
 */
export function getAdminAreas(session: Session): AreaNode[] {
  const areas: AreaNode[] = []
  for (const area of ADMIN_AREAS) {
    const items: NavItem[] = []
    for (const item of area.items) {
      const children = item.children?.filter((child) => canSeeNav(child, session))
      const selfVisible = canSeeNav(item, session)
      if (!selfVisible && !children?.length) continue
      // El padre se conserva por sus hijos, pero su `href` no: el árbol se
      // pinta con el padre como enlace (`nav-rows.tsx`), así que dejarlo
      // apuntando a su propia pantalla mandaba a /forbidden a quien sólo tiene
      // permiso sobre un hijo — el caso real de "Catálogos de flota", que pide
      // `admin:fleet_catalog`, frente a una sesión que sólo trae
      // `combustibles:manage_suppliers`. Se apunta al primer hijo visible, que
      // es adonde esa sesión quería llegar de todos modos.
      const href = selfVisible ? item.href : (children?.[0]?.href ?? item.href)
      items.push({ ...item, href, children })
    }
    if (items.length === 0) continue
    areas.push({ ...area, items })
  }
  return areas
}


function catalogTask(href: string) {
  const slug = href.split("/")[2] ?? ""
  if (["productos", "proveedores", "centros-costo"].includes(slug)) return "Compras"
  if (["inventario-faena", "contenedores", "equipos", "flota-catalogos", "tipos-activo"].includes(slug)) return "Inventario y equipos"
  if (["desviaciones", "pdtp-catalogos", "taxonomia-sst", "escenarios-emergencia"].includes(slug)) return "Prevención"
}

/** Agrupa sólo después de filtrar permisos. La pestaña activa conserva su enlace incluso en fichas. */
export function compactAdminAreas(areas: AreaNode[], pathname = "/admin"): AreaNode[] {
  return areas.map((area) => {
    const seen = new Set<string>()
    const items: NavItem[] = []
    for (const item of area.items) {
      if (area.id === "catalogos") {
        items.push({ ...item, group: catalogTask(item.href) })
        continue
      }
      if (!item.group) {
        items.push(item)
        continue
      }
      if (seen.has(item.group)) continue
      seen.add(item.group)
      const tabs = area.items.filter((tab) => tab.group === item.group)
      const active = tabs.find((tab) => pathname === tab.href || pathname.startsWith(tab.href + "/"))
      items.push({
        label: tabs.length === 1 ? item.label : item.group,
        href: active?.href ?? item.href,
        iconName: item.iconName,
      })
    }
    return { ...area, items }
  })
}

export function adminTabs(areas: AreaNode[], href: string) {
  const items = areas.flatMap((area) => area.items)
  const group = items.find((item) => item.href === href)?.group
  if (!group) return null
  // Bodega y Mantención comparten formulario y conservan ambos enlaces históricos.
  const operation = "/admin/parametros/bodega"
  const maintenance = "/admin/parametros/mantencion"
  const active = href === maintenance ? operation : href
  const tabs = items.filter((item) => item.group === group && item.href !== maintenance)
    .map((item) => ({
      key: item.href,
      label: item.href === operation ? "Operación" : item.label,
      href: item.href,
      active: item.href === active,
    }))
  return tabs.length > 1 ? { group, tabs } : null
}
