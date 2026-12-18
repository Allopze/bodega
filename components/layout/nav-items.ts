/**
 * nav-items.ts — Árbol de navegación derivado del registry + catálogo de áreas
 *
 * Las entradas las declara cada módulo en su manifest (`{ areaId, items }`).
 * Aquí se agrupan por área (components/layout/areas.ts), se ordenan y se exponen
 * helpers para filtrar por permiso, detectar el área activa y alimentar ⌘K.
 */

import type { Session } from "next-auth"
import { registry } from "@/modules/registry"
import { AREAS, NAV_GROUP_ORDER } from "./areas"
import { MODULE_TOGGLE_RECOVERY_PATH } from "@/lib/module-toggle-path"
import { countOf } from "@/lib/utils"

export interface NavChild {
  label:        string
  href:         string
  permissions?: string[]
  roles?:       string[]
}

export interface NavItem {
  label:        string
  href:         string
  iconName:     string
  permissions?: string[]
  roles?:       string[]
  badge?:       "count"
  children?:    NavChild[]
  /** Con hijos: se pinta desplegado sin que la pantalla actual sea suya (ver `modules/manifest-types.ts`). */
  defaultOpen?: boolean
  group?:       string
  /** Prefijos de otro árbol que también son este ítem; un segmento `*` vale por cualquiera (ver `modules/manifest-types.ts`). */
  aliases?:     string[]
}

export interface AreaNode {
  id:       string
  label:    string
  iconName: string
  order:    number
  items:    NavItem[]
}

/** Inicio — entrada fija del rail (icono home, sin panel). */
export const DASHBOARD_ITEM = {
  label:    "Inicio",
  href:     "/dashboard",
  iconName: "SquaresFour",
} as const

/**
 * Ítems que el menú pone junto a un hermano aunque los declare otro módulo. Sólo cambia el lugar: el ítem
 * sigue siendo del módulo que lo declara, así que su interruptor (`HREF_TO_MODULE`) no cambia. «Catálogo de
 * repuestos» es del módulo `repuestos` y va junto a Notas de pedido (UI-NAV-1).
 */
const PLACED_NEXT_TO: ReadonlyMap<string, string> = new Map([
  ["/mantencion/repuestos", "/mantencion/notas-pedido"],
  ["/mantencion/reportes-turno", "/mantencion/registros"],
])

/** Mueve cada ítem de `PLACED_NEXT_TO` justo detrás de su hermano, si ambos están en el área y en el mismo grupo. */
function placeNextToSiblings(items: NavItem[]): NavItem[] {
  const ordered = [...items]
  for (const [href, anchor] of PLACED_NEXT_TO) {
    const from = ordered.findIndex((item) => item.href === href)
    const to = ordered.findIndex((item) => item.href === anchor)
    // `noUncheckedIndexedAccess`: el acceso por índice puede ser `undefined`, así que se comprueba antes de usarlo.
    const moved = from === -1 ? undefined : ordered[from]
    const anchorItem = to === -1 ? undefined : ordered[to]
    if (!moved || !anchorItem || moved.group !== anchorItem.group) continue
    ordered.splice(from, 1)
    ordered.splice(ordered.findIndex((item) => item.href === anchor) + 1, 0, moved)
  }
  return ordered
}

/** Árbol completo de áreas (sin filtrar), derivado del registry una sola vez. */
function buildAreaTree(): AreaNode[] {
  const itemsByArea = new Map<string, NavItem[]>()
  for (const mod of registry) {
    if (!mod.nav) continue
    for (const entry of mod.nav) {
      const list = itemsByArea.get(entry.areaId) ?? []
      list.push(...(entry.items as NavItem[]))
      itemsByArea.set(entry.areaId, list)
    }
  }
  const areas: AreaNode[] = []
  for (const area of [...AREAS].sort((left, right) => left.order - right.order)) {
    const items = itemsByArea.get(area.id) ?? []
    if (items.length > 0) areas.push({ ...area, items: placeNextToSiblings(sortByGroup(items)) })
  }
  return areas
}

/**
 * Agrupa por NAV_GROUP_ORDER dejando contiguos los ítems del mismo grupo —
 * `nav-rows.tsx` pinta el encabezado cuando el grupo cambia, así que un grupo
 * partido en dos bloques se dibuja dos veces. El sort de V8 es estable, de modo
 * que dentro del grupo manda el orden de declaración del manifest.
 */
function sortByGroup(items: NavItem[]): NavItem[] {
  return [...items].sort(
    (left, right) => NAV_GROUP_ORDER.indexOf(left.group ?? "") - NAV_GROUP_ORDER.indexOf(right.group ?? ""),
  )
}

export const AREA_TREE: AreaNode[] = buildAreaTree()

/**
 * Prefijos que el sidebar puede seleccionar, cada uno con el `href` del ítem al
 * que pertenece: el propio ítem, sus ramas y sus alias. Cuando dos prefijos
 * coinciden, la ruta pertenece al más específico. Así `/combustibles/importar`
 * no deja activo también `/combustibles`, y `/combustibles/control/revision`
 * (alias de «Revisión») no marca «Consumo y rendimiento».
 */
const NAV_PREFIX_OWNERS = new Map<string, string>(
  AREA_TREE.flatMap((area) => area.items.flatMap((item) => [
    [item.href, item.href] as const,
    ...(item.children?.map((child) => [child.href, child.href] as const) ?? []),
    ...(item.aliases?.map((alias) => [alias, item.href] as const) ?? []),
  ])),
)

// Comodín de un segmento dentro de un alias: el de «Equipos» cubre la ficha de mantención de cualquier equipo.
const SEGMENT_WILDCARD = "*"

/**
 * `pathname` está bajo `href`: es el propio `href` o cuelga de él. Un segmento `*` del `href` vale por
 * cualquier segmento no vacío de la ruta (y, como todo prefijo, lo que venga después también cuenta).
 */
function pathBelongsToHref(pathname: string, href: string): boolean {
  if (!href.includes(SEGMENT_WILDCARD)) return pathname === href || pathname.startsWith(`${href}/`)
  const pathSegments = pathname.split("/")
  const hrefSegments = href.split("/")
  if (pathSegments.length < hrefSegments.length) return false
  return hrefSegments.every((segment, index) =>
    segment === SEGMENT_WILDCARD ? pathSegments[index] !== "" : segment === pathSegments[index])
}

function withoutSearchOrHash(pathname: string): string {
  return pathname.split(/[?#]/, 1)[0] || "/"
}

/**
 * `href` del ítem dueño del prefijo registrado más específico, o null.
 *
 * `visibleHrefs`: lo que la persona ve en el menú. Un alias con comodín sólo vale para quien ve a su
 * dueño: sin esto, la ficha de mantención de un equipo (`/flota/<id>/mantencion`) dejaba SIN ítem marcado
 * a quien no ve «Equipos». Con el comodín descartado manda el siguiente prefijo («Vehículos»). Los
 * prefijos sin comodín se resuelven como siempre: ocultar un ítem no cambia a quién pertenece su ruta.
 */
function findMostSpecificRegisteredNavHref(pathname: string, visibleHrefs?: ReadonlySet<string>): string | null {
  let matchPrefix: string | null = null
  for (const [prefix, owner] of NAV_PREFIX_OWNERS) {
    if (!pathBelongsToHref(pathname, prefix)) continue
    if (visibleHrefs && prefix.includes(SEGMENT_WILDCARD) && !visibleHrefs.has(owner)) continue
    if (matchPrefix === null || prefix.length > matchPrefix.length) matchPrefix = prefix
  }
  return matchPrefix === null ? null : NAV_PREFIX_OWNERS.get(matchPrefix) ?? null
}

// ── Module toggle support ──────────────────────────────────────────────────

/**
 * Build a reverse map: NavItem href → module id.
 * Used to filter out nav items whose module is disabled via feature toggles.
 */
const HREF_TO_MODULE = new Map<string, string>(
  (registry as readonly { id: string; nav?: { areaId: string; items: { href: string; label: string }[] }[] }[])
    .flatMap((mod) => {
      if (!mod.nav) return []
      return mod.nav.flatMap((section) => section.items.map((item) => [item.href, mod.id] as [string, string]))
    }),
)

/** ANY-of permisos/roles concede visibilidad; sin restricción = visible. */
export function canSeeNav(entry: { permissions?: string[]; roles?: string[] }, session: Session): boolean {
  if (!entry.permissions && !entry.roles) return true
  const permissions = new Set(session.user.permissions ?? [])
  const roles = new Set(session.user.roles ?? [])
  if (entry.roles?.some((role) => roles.has(role))) return true
  if (entry.permissions?.some((permission) => permissions.has(permission))) return true
  return false
}

/**
 * Áreas visibles para la sesión, con ítems y submenús filtrados por permiso
 * y —opcionalmente— por módulos habilitados (feature toggles).
 *
 * @param enabledModuleIds Si se provee, oculta ítems de módulos deshabilitados.
 */
export function getVisibleAreas(
  session: Session,
  enabledModuleIds?: Set<string>,
  disabledSubmoduleHrefs?: Set<string>,
): AreaNode[] {
  const areas: AreaNode[] = []
  for (const area of AREA_TREE) {
    const items: NavItem[] = []
    for (const item of area.items) {
      const moduleId = HREF_TO_MODULE.get(item.href)
      // La puerta de recuperación nunca se oculta: si Administración se apaga
      // por error, es el único camino para volver a encenderlo y el menú es
      // donde el administrador lo busca.
      const isRecoveryDoor = item.href === MODULE_TOGGLE_RECOVERY_PATH
      if (!isRecoveryDoor && enabledModuleIds && moduleId && !enabledModuleIds.has(moduleId)) continue

      const children = item.children?.filter((child) =>
        canSeeNav(child, session) && !disabledSubmoduleHrefs?.has(child.href))
      const selfVisible = canSeeNav(item, session) && (isRecoveryDoor || !disabledSubmoduleHrefs?.has(item.href))
      // Un padre sin permisos propios (`permissions: []`, p. ej. «Configuración» en
      // Control operacional) nunca es visible por sí mismo: existe sólo si algún
      // hijo lo es, y su `href` pasa siempre al primer hijo visible.
      // Mismo criterio que `getAdminAreas`: el padre se conserva por sus hijos
      // visibles, porque su permiso y el de ellos no siempre coinciden. "Plan de
      // emergencia" cuelga de GRD y lo necesita quien tiene `emergency:view` sin
      // `cgrd:view` (jefe_mantencion). Su `href` pasa al primer hijo visible
      // para no mandar a /forbidden a quien no puede abrir la pantalla del padre.
      if (!selfVisible && !children?.length) continue
      const href = selfVisible ? item.href : (children?.[0]?.href ?? item.href)
      items.push({ ...item, href, children })
    }

    if (items.length === 0) continue
    areas.push({
      ...area,
      items,
    })
  }
  return areas
}

/** Los `href` (ítems e hijos) que estas áreas muestran: la entrada de `isHrefActive` para los alias con comodín. */
export function visibleHrefsOf(areas: readonly AreaNode[]): Set<string> {
  return new Set(areas.flatMap((area) => area.items.flatMap((item) => [item.href, ...(item.children ?? []).map((child) => child.href)])))
}

/**
 * Lo que dice el número de un ítem con `badge: "count"`, como `title` y `aria-label` (UI-NAV-3). La cifra es de lo
 * que le toca a esta persona, no la de la pestaña a la que lleva: el rótulo lo dice. Null si el ítem no tiene uno.
 */
export function badgeLabelOf(href: string, count: number): string | null {
  const uno = count === 1
  switch (href) {
    case "/mantencion/notas-pedido":
      return uno ? "1 nota por resolver que te toca a ti" : `${count} notas por resolver que te tocan a ti`
    case "/mantencion/registros":
      return uno ? "1 registro por revisar que te toca a ti" : `${count} registros por revisar que te tocan a ti`
    // Son las filas de OT de la cola personal (asignar, recibir, dar conformidad, ingresar o trabajar), no ninguna pestaña (SIM-NAV-1).
    case "/mantencion/ot":
      return `${countOf(count, "orden", "órdenes")} que ${uno ? "te toca" : "te tocan"}: asignar, recibir, dar conformidad o trabajar`
    case "/pendientes":
      return `${countOf(count, "pendiente")} de todos los módulos`
    default:
      return null
  }
}

/**
 * ¿`href` es el ítem activo para esta ruta? `visibleHrefs` (opcional) son los ítems que la persona ve:
 * ver `findMostSpecificRegisteredNavHref`. Sin él se responde por el árbol completo.
 */
export function isHrefActive(href: string, pathname: string, visibleHrefs?: ReadonlySet<string>): boolean {
  const currentPathname = withoutSearchOrHash(pathname)
  if (href === "/dashboard") return currentPathname === "/dashboard"
  const mostSpecificNavHref = findMostSpecificRegisteredNavHref(currentPathname, visibleHrefs)

  if (href === "/prevencion/evaluaciones") {
    if (currentPathname === href) return true
    if (currentPathname === "/prevencion/nueva" || currentPathname.startsWith("/prevencion/trabajador/")) return true
    if (currentPathname.startsWith("/prevencion/")) {
      return mostSpecificNavHref === null || mostSpecificNavHref === href
    }
  }

  // Un alias deja activo a su dueño aunque la ruta no cuelgue de su `href`.
  if (mostSpecificNavHref !== null) return mostSpecificNavHref === href
  return pathBelongsToHref(currentPathname, href)
}
const matchesHref = isHrefActive

/** id del área que contiene el route activo (o null si ninguna). */
export function findActiveArea(areas: AreaNode[], pathname: string): string | null {
  const visibleHrefs = visibleHrefsOf(areas)
  for (const area of areas) {
    for (const item of area.items) {
      if (matchesHref(item.href, pathname, visibleHrefs)) return area.id
      if (item.children?.some((child) => matchesHref(child.href, pathname, visibleHrefs))) return area.id
    }
  }
  return null
}

/** Breadcrumb {área, ítem} del route activo, para la top bar. */
export function findActiveBreadcrumb(pathname: string): { areaLabel: string; itemLabel: string } | null {
  for (const area of AREA_TREE) {
    for (const item of area.items) {
      if (matchesHref(item.href, pathname)) return { areaLabel: area.label, itemLabel: item.label }
      const child = item.children?.find((c) => matchesHref(c.href, pathname))
      if (child) return { areaLabel: area.label, itemLabel: child.label }
    }
  }
  return null
}

export interface NavTarget {
  label:     string
  href:      string
  areaLabel: string
  /** Grupo del menú dentro del área («Combustible», «Mantención»): distingue rótulos repetidos como «Panel». */
  groupLabel?: string
  iconName:  string
}

/** «Control operacional · Combustible», o sólo el área cuando el ítem no tiene grupo. */
export function navTargetContext(target: Pick<NavTarget, "areaLabel" | "groupLabel">): string {
  return target.groupLabel ? `${target.areaLabel} · ${target.groupLabel}` : target.areaLabel
}

/** Lista plana de destinos navegables para la paleta ⌘K (filtrada por permiso y toggles). */
export function flattenNavTargets(
  session: Session,
  enabledModuleIds?: Set<string>,
  disabledSubmoduleHrefs?: Set<string>,
): NavTarget[] {
  const targets: NavTarget[] = [
    { label: DASHBOARD_ITEM.label, href: DASHBOARD_ITEM.href, areaLabel: "Principal", iconName: DASHBOARD_ITEM.iconName },
  ]
  for (const area of getVisibleAreas(session, enabledModuleIds, disabledSubmoduleHrefs)) {
    for (const item of area.items) {
      // Un padre con `permissions: []` es sólo un contenedor (su `href` ya es el
      // de su primer hijo visible): listarlo repetiría ese destino en ⌘K.
      const isContainer = item.permissions?.length === 0 && (item.children?.length ?? 0) > 0
      if (!isContainer) {
        targets.push({ label: item.label, href: item.href, areaLabel: area.label, groupLabel: item.group, iconName: item.iconName })
      }
      for (const child of item.children ?? []) {
        targets.push({ label: child.label, href: child.href, areaLabel: area.label, groupLabel: item.group, iconName: item.iconName })
      }
    }
  }
  return targets
}
