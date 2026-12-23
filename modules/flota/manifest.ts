import type { ModuleManifest } from "@/modules/manifest-types"

export const flotaModule = {
  id: "flota",
  permissions: [
    "flota:view",
    "flota:view_tolls",
    "flota:manage_tolls",
    "flota:manage_documents",
    "flota:manage_gps",
    "flota:view_gps_history",
    "flota:view_gps_driver",
    "flota:manage_licenses",
    "flota:export",
    "flota:transfer",
    // Baja y reactivación de un equipo (2026-12-02): la baja la hace quien administra la flota; la reactivación, sólo el administrador.
    "flota:decommission",
    "flota:reactivate",
    "flota:view_shifts",
    "flota:manage_shifts",
    "flota:personal_use",
  ] as const,

  permissionMeta: {
    "flota:view_tolls": { id: "p-flot-view-tolls", description: "Ver costos de peajes por faena" },
    "flota:manage_tolls": { id: "p-flot-manage-tolls", description: "Administrar tarifas, perfiles y cobros de peajes" },
    // TRV-8: con `flota:view` basta para que Monitoreo GPS dispare, vía `POST /api/flota/monitoreo/refresco`,
    // consultas en vivo a OnWay y Wialon. Es intencional (la pantalla se refresca sola cada 10 s para
    // cualquier lector) y su costo lo acotan las separaciones de cada proveedor, no el número de
    // visitantes; el comentario de la ruta lo declara. Exigir `flota:manage_gps` sería una decisión de
    // producto aparte: dejaría a los lectores con datos de hasta 5 minutos (el cron).
    "flota:view": { id: "p-flot-view", description: "Ver flota de vehículos" },
    "flota:manage_documents": { id: "p-flot-manage-documents", description: "Subir y eliminar documentos de flota" },
    "flota:manage_gps": { id: "p-flot-manage-gps", description: "Configurar y sincronizar monitoreo GPS" },
    "flota:view_gps_history": { id: "p-flot-view-gps-history", description: "Ver recorridos y viajes GPS" },
    "flota:view_gps_driver": { id: "p-flot-view-gps-driver", description: "Ver identidad vinculada del conductor GPS" },
    "flota:manage_licenses": { id: "p-flot-manage-licenses", description: "Ver y actualizar licencias de conducir y recibir sus avisos de vencimiento" },
    // Decisión 2026-11-15: el Excel de Vehículos y de los Indicadores GPS es opt-in, como en el resto de
    // la plataforma. Al estrenarse se copia de `flota:view` (`PERMISSION_MIRRORS` en lib/auth/bootstrap.ts).
    "flota:export": { id: "p-flot-export", description: "Exportar a Excel los vehículos y los indicadores GPS" },
    "flota:transfer": { id: "p-flot-transfer", description: "Trasladar equipos entre faenas y anular traslados" },
    "flota:decommission": { id: "p-flot-decommission", description: "Dar de baja un equipo (con motivo y fecha; sin OT abierta)" },
    "flota:reactivate": { id: "p-flot-reactivate", description: "Reactivar un equipo dado de baja (excepcional, con motivo)" },
    "flota:view_shifts": { id: "p-flot-view-shifts", description: "Ver turnos de operación y ralentí por operador" },
    "flota:manage_shifts": { id: "p-flot-manage-shifts", description: "Registrar, editar y anular turnos de operación" },
    "flota:personal_use": { id: "p-flot-personal-use", description: "Marcar uso personal de equipos" },
  },

  nav: [
    {
      areaId: "control-operacional",
      items: [
        {
          label:    "Panel operacional",
          href:     "/control-operacional",
          iconName: "ChartLineUp",
          // Paridad con el gate de la página: cualquiera de los tres permisos
          // abre el centro, así que la navegación debe ofrecerlo a los tres.
          permissions: ["flota:view", "prevention:inspections:view", "combustibles:view"],
          // Mismo encabezado que abre TI con su resumen: un área agrupa todos
          // sus ítems o ninguno (navigation.test.ts).
          group:    "Seguimiento",
        },
        {
          label:    "Vehículos",
          href:     "/flota",
          iconName: "Truck",
          permissions: ["flota:view"],
          group:    "Flota",
        },
        {
          // El permiso para registrar un traslado es `flota:transfer`; ver la lista basta para abrir la
          // pantalla (historial y Excel). Hasta que un administrador lo habilite, el interruptor del
          // submódulo lo oculta del menú.
          label:    "Traslados",
          href:     "/flota/traslados",
          iconName: "ArrowsLeftRight",
          permissions: ["flota:view"],
          group:    "Flota",
        },
        {
          // Turnos de operación y ralentí por operador. Hasta que un administrador lo habilite,
          // el interruptor del submódulo lo oculta del menú.
          label:    "Turnos y ralentí",
          href:     "/flota/turnos",
          iconName: "ClockCountdown",
          permissions: ["flota:view_shifts"],
          group:    "Flota",
        },
        {
          // Licencias de conducir: la ven jefatura, admin. de contrato y jefe de
          // terreno, que no tienen `flota:view`. Paridad con el gate de la página.
          label:    "Conductores",
          href:     "/flota/conductores",
          iconName: "IdentificationCard",
          permissions: ["flota:manage_licenses"],
          group:    "Flota",
        },
        {
          label:    "Monitoreo GPS",
          href:     "/flota/monitoreo",
          iconName: "MapPin",
          permissions: ["flota:view"],
          group:    "Flota",
        },
        {
          label:    "Peajes",
          href:     "/flota/peajes",
          iconName: "Truck",
          permissions: ["flota:view_tolls"],
          group:    "Flota",
        },
        {
          label:    "Indicadores GPS",
          href:     "/flota/indicadores",
          iconName: "ChartBar",
          permissions: ["flota:view"],
          group:    "Flota",
        },
      ],
    },
  ],

  defaultGrants: [
    { roleSlug: "administrador", permission: "flota:view_tolls" },
    { roleSlug: "administrador", permission: "flota:manage_tolls" },
    { roleSlug: "administrador", permission: "flota:view" },
    { roleSlug: "administrador", permission: "flota:manage_licenses" },
    { roleSlug: "jefa_chome", permission: "flota:manage_licenses" },
    { roleSlug: "admin_contrato", permission: "flota:manage_licenses" },
    { roleSlug: "jefe_terreno", permission: "flota:manage_licenses" },
    { roleSlug: "jefe_mantencion", permission: "flota:view" },
    { roleSlug: "jefa_chome", permission: "flota:view" },
    // La subgerencia de operaciones ve la flota (2026-12-14, D48) y descarga su Excel (decisión del 2026-12-14, que
    // cierra la diferencia entre una BD nueva y producción). Sin gestión: sólo lectura y descarga.
    { roleSlug: "subgerente_operaciones", permission: "flota:view" },
    { roleSlug: "subgerente_operaciones", permission: "flota:export" },
    { roleSlug: "administrador", permission: "flota:manage_documents" },
    { roleSlug: "jefe_mantencion", permission: "flota:manage_documents" },
    { roleSlug: "jefa_chome", permission: "flota:manage_documents" },
    { roleSlug: "administrador", permission: "flota:manage_gps" },
    { roleSlug: "jefe_mantencion", permission: "flota:manage_gps" },
    { roleSlug: "jefa_chome", permission: "flota:manage_gps" },
    { roleSlug: "administrador", permission: "flota:view_gps_history" },
    { roleSlug: "jefe_mantencion", permission: "flota:view_gps_history" },
    { roleSlug: "jefa_chome", permission: "flota:view_gps_history" },
    { roleSlug: "administrador", permission: "flota:view_gps_driver" },
    { roleSlug: "jefe_mantencion", permission: "flota:view_gps_driver" },
    { roleSlug: "jefa_chome", permission: "flota:view_gps_driver" },
    // Los mismos roles que ven la flota: con el permiso nuevo nadie gana ni pierde una descarga.
    { roleSlug: "administrador", permission: "flota:export" },
    { roleSlug: "jefe_mantencion", permission: "flota:export" },
    { roleSlug: "jefa_chome", permission: "flota:export" },
    { roleSlug: "administrador", permission: "flota:transfer" },
    { roleSlug: "jefe_mantencion", permission: "flota:transfer" },
    { roleSlug: "jefa_chome", permission: "flota:transfer" },
    { roleSlug: "administrador", permission: "flota:decommission" },
    { roleSlug: "jefe_mantencion", permission: "flota:decommission" },
    { roleSlug: "administrador", permission: "flota:reactivate" },
    { roleSlug: "administrador", permission: "flota:view_shifts" },
    { roleSlug: "jefa_chome", permission: "flota:view_shifts" },
    { roleSlug: "jefe_mantencion", permission: "flota:view_shifts" },
    { roleSlug: "admin_contrato", permission: "flota:view_shifts" },
    { roleSlug: "administrador", permission: "flota:manage_shifts" },
    { roleSlug: "admin_contrato", permission: "flota:manage_shifts" },
    // Los mismos roles que trasladan equipos (decisión del usuario 2026-11-20).
    { roleSlug: "administrador", permission: "flota:personal_use" },
    { roleSlug: "jefe_mantencion", permission: "flota:personal_use" },
    // Jefatura de mantención en sus faenas (decisión del 2026-12-23): todo lo del jefe de mantención salvo `flota:manage_gps`,
    // que guarda las credenciales de los proveedores GPS de toda la empresa. Réplica en `GRANT_ADDITIONS`.
    { roleSlug: "admin_contrato", permission: "flota:view" },
    { roleSlug: "admin_contrato", permission: "flota:manage_documents" },
    { roleSlug: "admin_contrato", permission: "flota:view_gps_history" },
    { roleSlug: "admin_contrato", permission: "flota:view_gps_driver" },
    { roleSlug: "admin_contrato", permission: "flota:export" },
    { roleSlug: "admin_contrato", permission: "flota:transfer" },
    { roleSlug: "admin_contrato", permission: "flota:decommission" },
    { roleSlug: "admin_contrato", permission: "flota:personal_use" },
    { roleSlug: "jefa_chome", permission: "flota:personal_use" },
  ],
} as const satisfies ModuleManifest
