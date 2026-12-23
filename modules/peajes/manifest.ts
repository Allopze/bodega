import type { ModuleManifest } from "@/modules/manifest-types"

/**
 * Peajes de la flota: lo que cobran las autopistas, la consulta a los portales de las concesionarias y la
 * conciliación con el GPS. Salió de Flota el 2026-12-23 (decisión del usuario): es un tema de costos y de
 * concesionarias, no de la ficha de los vehículos.
 *
 * `peajes:view` y `peajes:manage` conservan los ids de `flota:view_tolls` y `flota:manage_tolls`: el bootstrap
 * reconoce un permiso por su id y sólo le cambia el nombre, así que quien ya los tenía los sigue teniendo.
 */
export const peajesModule = {
  id: "peajes",
  permissions: [
    "peajes:view",
    "peajes:manage",
    "peajes:export",
  ] as const,

  permissionMeta: {
    "peajes:view":   { id: "p-flot-view-tolls", description: "Ver lo que cobran los peajes por faena, vehículo y concesionaria" },
    "peajes:manage": { id: "p-flot-manage-tolls", description: "Consultar los portales de las concesionarias, cargar cobros y registrar los perfiles de los vehículos" },
    "peajes:export": { id: "p-peaj-export", description: "Exportar a Excel los peajes" },
  },

  nav: [
    {
      areaId: "control-operacional",
      items: [
        {
          label: "Panel de peajes",
          href: "/peajes",
          iconName: "RoadHorizon",
          permissions: ["peajes:view"],
          group: "Peajes",
        },
        {
          label: "Conciliación",
          href: "/peajes/conciliacion",
          iconName: "ListMagnifyingGlass",
          permissions: ["peajes:view"],
          group: "Peajes",
        },
        {
          // Con `peajes:view` se ve el estado de las consultas; ejecutarlas exige `peajes:manage` y alcance global.
          label: "Portales",
          href: "/peajes/portales",
          iconName: "PlugsConnected",
          permissions: ["peajes:view"],
          group: "Peajes",
        },
        {
          // Claves, buzón, consulta mensual y tarifas se configuran en Administración (`admin:toll_settings`).
          label: "Perfiles",
          href: "/peajes/perfiles",
          iconName: "Car",
          permissions: ["peajes:manage"],
          group: "Peajes",
        },
      ],
    },
  ],

  defaultGrants: [
    { roleSlug: "administrador", permission: "peajes:view" },
    { roleSlug: "administrador", permission: "peajes:manage" },
    { roleSlug: "administrador", permission: "peajes:export" },
  ],
} satisfies ModuleManifest
