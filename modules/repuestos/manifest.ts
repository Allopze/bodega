import type { ModuleManifest } from "@/modules/manifest-types"

export const repuestosModule = {
  id: "repuestos",
  permissions: [
    "repuestos:create",
    "repuestos:view_own",
    "repuestos:view_all",
    "repuestos:submit",
    "repuestos:approve",
    "repuestos:catalog",
  ] as const,

  permissionMeta: {
    "repuestos:create":    { id: "p-rep-create",  description: "Crear solicitudes de repuestos" },
    "repuestos:view_own":  { id: "p-rep-own",     description: "Ver solicitudes de repuestos propias" },
    "repuestos:view_all":  { id: "p-rep-all",     description: "Ver todas las solicitudes de repuestos" },
    "repuestos:submit":    { id: "p-rep-submit",  description: "Enviar solicitudes de repuestos a aprobación" },
    "repuestos:approve":   { id: "p-rep-approve", description: "Aprobar cotizaciones de repuestos" },
    "repuestos:catalog":   { id: "p-rep-catalog", description: "Gestionar catálogo de repuestos" },
  },
  // Las solicitudes de repuestos se crean y gestionan dentro del flujo unificado
  // de Solicitudes (/solicitudes): el módulo no tiene pantalla de solicitudes
  // propia. Lo único que declara en el menú es el catálogo de repuestos (fase 2,
  // 2026-11-09), que vive bajo Mantención y se muestra sólo con `repuestos:catalog`.
  // Se pone junto a Notas de pedido (`PLACED_NEXT_TO` en components/layout/nav-items.ts)
  // sin cambiar de módulo: su interruptor sigue siendo el de `repuestos`.
  // El menú sólo lo refleja: la página y cada acción vuelven a exigir el permiso.
  nav: [
    {
      areaId: "control-operacional",
      items: [
        {
          label: "Catálogo de repuestos",
          href: "/mantencion/repuestos",
          iconName: "Package",
          permissions: ["repuestos:catalog"],
          group: "Mantención",
        },
      ],
    },
  ],
  defaultGrants: [
    // Administrador: acceso total
    { roleSlug: "administrador", permission: "repuestos:create" },
    { roleSlug: "administrador", permission: "repuestos:view_own" },
    { roleSlug: "administrador", permission: "repuestos:view_all" },
    { roleSlug: "administrador", permission: "repuestos:submit" },
    { roleSlug: "administrador", permission: "repuestos:approve" },
    // Jefatura: aprueba cotizaciones + ve todo
    { roleSlug: "jefa_chome", permission: "repuestos:view_all" },
    { roleSlug: "jefa_chome", permission: "repuestos:approve" },
    // Secretaría: crea, envía y ve todo (genera OC via compras existente)
    { roleSlug: "secretaria", permission: "repuestos:create" },
    { roleSlug: "secretaria", permission: "repuestos:view_own" },
    { roleSlug: "secretaria", permission: "repuestos:view_all" },
    { roleSlug: "secretaria", permission: "repuestos:submit" },
    // Jefa Dpto. Prevención de riesgos: crea y envía para sus faenas
    { roleSlug: "prevencionista", permission: "repuestos:create" },
    { roleSlug: "prevencionista", permission: "repuestos:view_own" },
    { roleSlug: "prevencionista", permission: "repuestos:view_all" },
    { roleSlug: "prevencionista", permission: "repuestos:submit" },
    // Mantención pide repuestos desde la OT (decisión del 2026-11-07). La
    // jefatura ve todas; supervisión y administración de contrato, las propias.
    // El mecánico no solicita y la aprobación sigue sólo en jefa_chome y
    // administrador. Para bases ya pobladas, el espejo está en GRANT_ADDITIONS.
    { roleSlug: "jefe_mantencion", permission: "repuestos:create" },
    { roleSlug: "jefe_mantencion", permission: "repuestos:view_own" },
    { roleSlug: "jefe_mantencion", permission: "repuestos:view_all" },
    { roleSlug: "jefe_mantencion", permission: "repuestos:submit" },
    { roleSlug: "supervisor_mantencion", permission: "repuestos:create" },
    { roleSlug: "supervisor_mantencion", permission: "repuestos:view_own" },
    { roleSlug: "supervisor_mantencion", permission: "repuestos:submit" },
    { roleSlug: "admin_contrato", permission: "repuestos:create" },
    { roleSlug: "admin_contrato", permission: "repuestos:view_own" },
    { roleSlug: "admin_contrato", permission: "repuestos:submit" },
    // Catálogo de repuestos (fase 2, decisión del 2026-11-09): lo gestionan
    // administración, secretaría, jefatura y jefe de mantención. Espejo en
    // GRANT_ADDITIONS para bases ya pobladas.
    { roleSlug: "administrador", permission: "repuestos:catalog" },
    { roleSlug: "secretaria", permission: "repuestos:catalog" },
    { roleSlug: "jefa_chome", permission: "repuestos:catalog" },
    { roleSlug: "jefe_mantencion", permission: "repuestos:catalog" },
    // Jefatura de mantención en sus faenas (2026-12-23): `view_all` llega acotado a sus faenas; el catálogo es común.
    { roleSlug: "admin_contrato", permission: "repuestos:view_all" },
    { roleSlug: "admin_contrato", permission: "repuestos:catalog" },
    // Faena: crea y ve sus propias solicitudes
    { roleSlug: "solicitante_faena", permission: "repuestos:create" },
    { roleSlug: "solicitante_faena", permission: "repuestos:view_own" },
    { roleSlug: "solicitante_faena", permission: "repuestos:submit" },
    // Prevencionista faena: crea y ve sus propias solicitudes
    { roleSlug: "prevencionista_faena", permission: "repuestos:create" },
    { roleSlug: "prevencionista_faena", permission: "repuestos:view_own" },
    { roleSlug: "prevencionista_faena", permission: "repuestos:submit" },
  ],
} as const satisfies ModuleManifest
