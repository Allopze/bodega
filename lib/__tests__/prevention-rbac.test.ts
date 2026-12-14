import { describe, expect, it } from "vitest"
import { ALL_MODULE_PERMISSIONS } from "@/modules/permissions"
import { preventionModule } from "@/modules/prevention/manifest"

describe("prevention module RBAC", () => {
  it("registers current pdtp and docs permissions", () => {
    const expected = [
      "prevention:pdtp:view",
      "prevention:pdtp:execute",
      "prevention:pdtp:program:manage",
      "prevention:pdtp:override:manage",
      "prevention:pdtp:submit_review",
      "prevention:pdtp:approve",
      "prevention:pdtp:sign_legal",
      "prevention:pdtp:activate",
      "prevention:pdtp:lifecycle:manage",
      "prevention:docs:view",
      "prevention:docs:manage",
      "prevention:docs:submit_review",
      "prevention:docs:review",
      "prevention:docs:approve",
      "prevention:docs:publish",
      "prevention:docs:distribute",
      "prevention:docs:ack",
      "prevention:docs:link",
      "prevention:docs:archive",
      "prevention:docs:manage_sensitive",
      "prevention:docs:manage_restricted",
      "prevention:health:view_restrictions",
      "prevention:health:view_clinical",
      "prevention:health:manage_surveillance",
      "prevention:health:upload_clinical",
      "prevention:reserved_case:view",
      "prevention:reserved_case:investigate",
      "prevention:privacy:audit",
      "prevention:privacy:manage_requests",
      "prevention:privacy:export_subject",
      "prevention:capa:view",
      "prevention:capa:manage",
      "prevention:capa:complete",
      "prevention:capa:verify",
      "prevention:capa:close",
      "prevention:capa:override_segregation",
      "prevention:capa:reconcile",
      "prevention:incidents:view",
      "prevention:incidents:report",
      "prevention:incidents:triage",
      "prevention:incidents:investigate",
      "prevention:incidents:notify",
      "prevention:incidents:authorize_restart",
      "prevention:incidents:override_segregation",
      "prevention:incidents:close",
      "prevention:incidents:diffuse",
      "prevention:incidents:export",
      "prevention:risk:view",
      "prevention:risk:edit",
      "prevention:risk:review",
      "prevention:risk:approve_legal",
      "prevention:risk:catalog:manage",
      "prevention:risk:program:execute",
      "prevention:risk:override_segregation",
      "prevention:legal:view",
      "prevention:legal:assess",
      "prevention:legal:approve_applicability",
      "prevention:legal:export",
      "prevention:training:view",
      "prevention:training:record",
      "prevention:training:export",
      "prevention:permits:view",
      "prevention:permits:manage",
      "prevention:permits:request",
      "prevention:permits:verify",
      "prevention:permits:approve",
      "prevention:permits:activate",
      "prevention:permits:suspend",
      "prevention:permits:close",
      "prevention:permits:export",
      "prevention:inspections:view",
      "prevention:inspections:manage",
      "prevention:inspections:approve",
      "prevention:inspections:execute",
      "prevention:inspections:review",
      "prevention:inspections:export",
      "prevention:cphs:view",
      "prevention:cphs:manage",
      "prevention:governance:review",
      "prevention:hygiene:view",
      "prevention:hygiene:manage",
      "prevention:hygiene:measure",
      "prevention:emergency:view",
      "prevention:emergency:manage",
      "prevention:emergency:approve",
      "prevention:emergency:drill_execute",
      "prevention:epp:view",
      "prevention:epp:manage",
      "prevention:risk_information:view",
      "prevention:risk_information:record",
      "prevention:reserved_case:report",
      "prevention:department:manage",
      "prevention:lifting:manage",
      "prevention:substances:view",
      "prevention:substances:manage",
      "prevention:heat:manage",
      "prevention:imminent_risk:declare",
      "prevention:sign_own_work",
    ]
    for (const permission of expected) {
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
  })

  it("does not register deleted feature permissions", () => {
    // `prevention:training:*` salió de esta lista el 2026-07-19: capacitación,
    // ODI y competencias volvieron como módulo implementado (DS 44 arts. 15 y
    // 16), no como resto de la poda de 2026-07-02.
    // `prevention:contractors:*` volvió a esta lista el 2026-07-19: Chome opera
    // como empresa contratista en faenas de terceros (CMPC, Biodiversa) con
    // dotación propia, no como empresa principal, así que las obligaciones del
    // DS 76 que el módulo cubría recaen en el mandante y no en Chome.
    // `prevention:emergency:view` salió de esta lista el 20-07-2026: era un
    // slug huérfano de la poda de 2026-07-02, sin implementación. Ahora existe
    // como capacidad real (DS 44 arts. 18-19, plan de emergencia y simulacros).
    const deleted = [
      "prevention:contractors:view",
      "prevention:contractors:manage",
      "prevention:contractors:submit",
      "prevention:contractors:accredit",
      "prevention:contractors:authorize_access",
      "prevention:contractors:coordinate",
      "prevention:contractors:export",
      "prevention:iper:view",
      "prevention:alcohol_tests:view",
      "prevention:equipment_reports:view",
      "prevention:health:view",
      "prevention:epp_matrix:view",
      "prevention:kpis:view",
      "prevention:docs:export",
      "prevention:pdtp:manage",
    ]
    for (const permission of deleted) {
      expect(ALL_MODULE_PERMISSIONS).not.toContain(permission)
    }
  })

  it("grants execution in terreno and centralizes program administration", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // Todo responsable de actividad ejecuta; administrar el programa no.
    // `jefe_mantencion` entró por C2 (2026-08-13): era responsable de tres
    // actividades del programa y no podía siquiera abrir el módulo.
    expect(rolesFor("prevention:pdtp:execute")).toEqual([
      "admin_contrato",
      "administrador",
      "gerente_legal_rrhh",
      "jefe_mantencion",
      "jefe_terreno",
      "prevencionista",
      "prevencionista_faena",
      "subgerente_operaciones",
      "supervisor_terreno",
    ])
    expect(rolesFor("prevention:pdtp:program:manage")).toEqual([
      "administrador",
      "prevencionista",
    ])
    expect(rolesFor("prevention:pdtp:override:manage")).toEqual([
      "administrador",
      "prevencionista",
    ])
    expect(rolesFor("prevention:pdtp:submit_review")).toEqual([
      "administrador",
      "prevencionista",
    ])
    expect(rolesFor("prevention:pdtp:activate")).toEqual([
      "administrador",
      "jefa_chome",
    ])
    expect(rolesFor("prevention:pdtp:lifecycle:manage")).toEqual([
      "administrador",
      "jefa_chome",
    ])
  })

  it("gives campaigns and obligation cancellation their own permissions", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // Las campañas se autorizaban con `prevention:pdtp:program:manage`, el
    // permiso para editar el programa anual: quien corre una campaña en faena no
    // debería poder reescribir el PDTP para conseguirlo.
    for (const permission of ["prevention:campaign:view", "prevention:campaign:manage"]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    expect(rolesFor("prevention:campaign:manage")).toEqual([
      "admin_contrato",
      "administrador",
      "prevencionista",
      "prevencionista_faena",
    ])

    // Cancelar una necesidad compartía `prevention:pdtp:execute` con reportarla:
    // reportar es trabajo de terreno, anular el compromiso es gestión.
    expect(preventionModule.permissions).toContain("prevention:pdtp:obligation:cancel")
    expect(Object.keys(preventionModule.permissionMeta)).toContain("prevention:pdtp:obligation:cancel")
    expect(ALL_MODULE_PERMISSIONS).toContain("prevention:pdtp:obligation:cancel")
    expect(rolesFor("prevention:pdtp:obligation:cancel")).toEqual([
      "administrador",
      "prevencionista",
    ])
    expect(rolesFor("prevention:pdtp:obligation:cancel"))
      .not.toEqual(rolesFor("prevention:pdtp:execute"))

    // Constancias (G17): permiso propio, no `prevention:pdtp:execute` — quien
    // sólo deja constancias no debe poder tocar el resto de la planilla, y
    // viceversa.
    for (const permission of ["prevention:constancias:view", "prevention:constancias:execute"]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    expect(rolesFor("prevention:constancias:execute").sort()).toEqual([
      "administrador", "admin_contrato", "gerente_legal_rrhh", "jefe_mantencion",
      "jefe_terreno", "prevencionista", "prevencionista_faena", "subgerente_operaciones", "supervisor_terreno",
    ].sort())

    // Alcotest (G14): slug nuevo, no `alcohol_tests` — ese está retirado y
    // prohibido más abajo (`deleted`). Envío (N°32) es sólo PRF, según catálogo.
    for (const permission of ["prevention:alcotest:view", "prevention:alcotest:register", "prevention:alcotest:dispatch"]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    expect(rolesFor("prevention:alcotest:dispatch").sort()).toEqual([
      "administrador", "prevencionista", "prevencionista_faena",
    ].sort())
    expect(rolesFor("prevention:alcotest:register").sort()).toEqual([
      "admin_contrato", "administrador", "jefe_terreno", "prevencionista", "prevencionista_faena", "supervisor_terreno",
    ].sort())

    // CGRD del DS 44 (G15): comité propio, distinto del CPHS. Matriz GRD
    // simplificada (2026-09-14): borrador → publicada, sin revisión ni
    // aprobación intermedias.
    for (const permission of [
      "prevention:cgrd:view", "prevention:cgrd:committee:manage", "prevention:cgrd:matrix:edit",
      "prevention:cgrd:matrix:publish", "prevention:cgrd:meeting:manage",
    ]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    /* Segregación de la matriz GRD: la garantía queda en el reparto de
     * permisos, no en una comparación de usuarios dentro del servicio —
     * `publishGrdMatrix` es un solo acto, sin pasos intermedios que comparar.
     * El prevencionista de faena redacta la matriz (`matrix:edit`) y no la
     * publica: `matrix:publish` es de jefatura o administrador. */
    expect(rolesFor("prevention:cgrd:matrix:publish")).not.toContain("prevencionista_faena")
    expect(rolesFor("prevention:cgrd:matrix:publish").sort()).toEqual([
      "administrador", "jefa_chome", "prevencionista",
    ].sort())
  })

  it("separates document preparation from approval/publication and restricts sensitive files", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    /* Quién redacta y envía a revisión. El administrador de contrato entra
     * porque la planilla lo declara corresponsable de la n=43 y hasta ahora
     * sólo podía mirar el documento del que responde. */
    expect(rolesFor("prevention:docs:submit_review")).toEqual([
      "admin_contrato",
      "administrador",
      "prevencionista",
      "prevencionista_faena",
    ])
    /* La jefatura del Departamento de Prevención firma los documentos del área.
     * Quien los redacta —el prevencionista de faena— sigue sin firmarlos, y el
     * servicio impone además que aprobar no sea quien subió ni revisó, y que
     * publicar no sea quien aprobó. */
    expect(rolesFor("prevention:docs:approve")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:docs:publish")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:docs:approve")).not.toContain("prevencionista_faena")
    expect(rolesFor("prevention:docs:publish")).not.toContain("prevencionista_faena")
    expect(rolesFor("prevention:docs:manage_sensitive")).toEqual(["administrador", "jefa_chome"])
  })

  it("does not grant clinical or reserved-case access through general prevention roles", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)

    expect(rolesFor("prevention:health:view_clinical")).toEqual([])
    expect(rolesFor("prevention:health:upload_clinical")).toEqual([])
    expect(rolesFor("prevention:health:manage_surveillance")).toEqual([])
    expect(rolesFor("prevention:reserved_case:view")).toEqual(["gerente_legal_rrhh"])
    expect(rolesFor("prevention:reserved_case:investigate")).toEqual(["gerente_legal_rrhh"])
    // Denunciar (Ley Karin) sí es de todos: no abre casos ajenos.
    expect(rolesFor("prevention:reserved_case:report")).toContain("mecanico")
    expect(rolesFor("prevention:reserved_case:report")).toContain("supervisor_terreno")
    expect(rolesFor("prevention:department:manage").sort()).toEqual(["administrador", "jefa_chome", "prevencionista"])
    // Tanda 3: el riesgo grave e inminente lo declara quien está en terreno; sustancias las mantiene prevención.
    expect(rolesFor("prevention:imminent_risk:declare")).toContain("supervisor_terreno")
    expect(rolesFor("prevention:imminent_risk:declare")).toContain("jefe_mantencion")
    expect(rolesFor("prevention:imminent_risk:declare")).not.toContain("secretaria")
    expect(rolesFor("prevention:substances:manage").sort()).toEqual(["admin_contrato", "administrador", "jefa_chome", "prevencionista", "prevencionista_faena"])
    expect(rolesFor("prevention:substances:view")).toContain("jefe_mantencion")
    expect(rolesFor("prevention:lifting:manage")).toContain("jefe_terreno")
    expect(rolesFor("prevention:heat:manage")).toContain("jefe_terreno")
    expect(rolesFor("prevention:privacy:manage_requests").sort()).toEqual(["administrador", "jefa_chome"])
    expect(rolesFor("prevention:privacy:export_subject")).toEqual(["administrador"])
  })

  it("separates CAPA implementation, verification, closure and overrides", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    expect(rolesFor("prevention:capa:complete")).toEqual([
      "admin_contrato", "administrador", "jefa_chome", "jefe_terreno", "prevencionista", "prevencionista_faena",
    ])
    // Oleada 1 (D11): el jefe de terreno ve y completa, pero no gestiona, verifica ni cierra.
    expect(rolesFor("prevention:capa:view")).toContain("jefe_terreno")
    for (const permission of ["manage", "verify", "close", "override_segregation"]) {
      expect(rolesFor(`prevention:capa:${permission}`), permission).not.toContain("jefe_terreno")
    }
    expect(rolesFor("prevention:capa:view")).not.toContain("supervisor_terreno")
    expect(rolesFor("prevention:capa:verify")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:capa:close")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    // El taller no tiene cuentas: las acciones correctivas de equipos las
    // gestiona Prevención. El jefe de mantención ve la acción que originó su
    // orden de trabajo, pero no la avanza.
    expect(rolesFor("prevention:capa:view")).toContain("jefe_mantencion")
    expect(rolesFor("prevention:capa:complete")).not.toContain("jefe_mantencion")
    expect(rolesFor("prevention:capa:override_segregation")).toEqual(["administrador"])
    // MIPER-08: verificar un control MIPER se segrega por identidad igual que
    // CAPA, así que su escape vive en el mismo lugar y con los mismos roles.
    for (const permission of ["prevention:risk:override_segregation"]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    expect(rolesFor("prevention:risk:override_segregation")).toEqual(["administrador"])
    expect(rolesFor("prevention:capa:reconcile")).toEqual(["administrador"])
    // Misma política para el reinicio de faena tras un accidente grave: quien
    // investigó o verificó las medidas no se autoriza a sí mismo el reinicio.
    expect(rolesFor("prevention:incidents:override_segregation")).toEqual(["administrador"])
  })

  /* Quién firma la MIPER y quién cierra un expediente RE-20. Ninguno de los
   * tres tenía lista cerrada, así que un grant nuevo pasaba en verde y en
   * silencio — que es exactamente lo que no debe ocurrir con la última firma de
   * una evidencia oponible. */
  it("pins who signs the MIPER and who closes an incident file", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    expect(rolesFor("prevention:risk:review")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:risk:approve_legal")).toEqual(["administrador", "gerente_legal_rrhh"])
    expect(rolesFor("prevention:risk:catalog:manage")).toEqual(["administrador", "prevencionista"])
    // Quien levanta la matriz en faena no la firma en ningún paso.
    expect(rolesFor("prevention:risk:edit")).toContain("prevencionista_faena")
    expect(rolesFor("prevention:risk:review")).not.toContain("prevencionista_faena")
    expect(rolesFor("prevention:risk:approve_legal")).not.toContain("prevencionista_faena")

    // Cerrar el caso es de jefatura; investigarlo y difundirlo, de terreno.
    expect(rolesFor("prevention:incidents:close")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:incidents:close")).not.toContain("jefe_terreno")
    expect(rolesFor("prevention:incidents:close")).not.toContain("prevencionista_faena")
    expect(rolesFor("prevention:incidents:diffuse")).toContain("jefe_terreno")
  })

  /* Ejecución del Programa de Trabajo de la MIPER (F2, spec 2026-09-30 §6.3).
   * Permiso propio y no `prevention:risk:edit`: llevar el programa en faena no
   * es corregir la matriz. Y, a diferencia de la ejecución del PDTP, ningún rol
   * del flujo de firmas lo recibe por defecto —ni la Jefatura del Depto. de
   * Prevención, que revisa, ni Legal y RRHH, que aprueban: ejecutar el programa
   * no es firmar la matriz. */
  it("gives program execution its own permission and keeps the signing flow out of it", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    for (const permission of ["prevention:risk:program:execute"]) {
      expect(preventionModule.permissions).toContain(permission)
      expect(Object.keys(preventionModule.permissionMeta)).toContain(permission)
      expect(ALL_MODULE_PERMISSIONS).toContain(permission)
    }
    // Conjunto cerrado del §6.3: terreno, prevención y administración.
    expect(rolesFor("prevention:risk:program:execute")).toEqual([
      "admin_contrato",
      "administrador",
      "jefe_terreno",
      "prevencionista",
      "prevencionista_faena",
      "supervisor_terreno",
    ])
    // Ningún rol del flujo de firmas de la MIPER lo recibe por defecto: la
    // Jefatura (`jefa_chome`) revisa y Legal y RRHH (`gerente_legal_rrhh`)
    // aprueban; ninguno ejecuta el programa.
    for (const role of ["jefa_chome", "gerente_legal_rrhh"]) {
      expect(rolesFor("prevention:risk:program:execute")).not.toContain(role)
    }
  })

  /*
   * La cadena de capacitación se redujo a tres permisos el 2026-09-19. Antes
   * eran nueve, y este bloque protegía tres segregaciones: dictar no aprueba
   * contenido, y convalidar o revocar una competencia no se concede a roles de
   * terreno. Las tres desaparecieron con el modelo por persona —no hay
   * contenido que aprobar ni competencia que convalidar—, así que lo que queda
   * por afirmar es que registrar sigue siendo más restringido que ver.
   */
  it("keeps recording training narrower than viewing it", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    const view = rolesFor("prevention:training:view")
    const record = rolesFor("prevention:training:record")
    expect(record.length).toBeLessThan(view.length)
    for (const role of record) expect(view).toContain(role)
    // La línea de mando en terreno ve el control anual pero no lo registra:
    // marcar una actividad como hecha es del prevencionista.
    expect(record).not.toContain("jefe_terreno")
    expect(record).not.toContain("supervisor_terreno")
  })

  it("splits the work-permit chain across distinct roles", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // Habilitar el inicio del trabajo es el acto más sensible: el jefe de
    // terreno puede solicitar y verificar, pero no aprobar ni habilitar.
    expect(rolesFor("prevention:permits:request")).toContain("jefe_terreno")
    expect(rolesFor("prevention:permits:approve")).not.toContain("jefe_terreno")
    expect(rolesFor("prevention:permits:activate")).not.toContain("jefe_terreno")
    expect(rolesFor("prevention:permits:activate")).not.toContain("admin_contrato")
    expect(rolesFor("prevention:permits:activate")).toEqual([
      "administrador", "prevencionista", "prevencionista_faena",
    ])
    // Suspender ante riesgo es deliberadamente amplio: incluye al CPHS.
    expect(rolesFor("prevention:permits:suspend")).toContain("cphs")
    expect(rolesFor("prevention:permits:suspend")).toContain("jefe_terreno")
  })

  it("separates inspection execution from independent review", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // Quien ejecuta en terreno no cierra: el servicio además valida por actor
    // que el revisor no sea el ejecutante.
    expect(rolesFor("prevention:inspections:execute")).toContain("jefe_terreno")
    expect(rolesFor("prevention:inspections:review")).not.toContain("jefe_terreno")
    expect(rolesFor("prevention:inspections:review")).not.toContain("admin_contrato")
    // Habilitar un instrumento queda en el Jefe del Departamento de Prevención
    // (`prevencionista`) y el administrador. `jefa_chome` es Jefatura: otro cargo.
    expect(rolesFor("prevention:inspections:approve")).toEqual([
      "administrador", "prevencionista",
    ])
    // Taller: el jefe de mantención sólo mira lo que su taller va a recibir.
    // Nadie del taller ejecuta inspecciones — el reporte llega por foto.
    expect(rolesFor("prevention:inspections:view")).toContain("jefe_mantencion")
    expect(rolesFor("prevention:inspections:execute")).not.toContain("jefe_mantencion")
    /* Sube la planilla quien transcribe el reporte físico: el jefe de faena
     * (`jefe_terreno` en RBAC, ver lib/prevention/admin-contrato-label.ts) y el
     * administrador de contrato, que es el otro cargo que lo hace en terreno
     * (decisión de Prevención, 2026-08-23), y el supervisor de terreno, que en
     * Santa Fe es quien lo traspasa (2026-12-09). Sigue acotado: no lo tiene el
     * taller ni quien sólo revisa. */
    // `rolesFor` ordena alfabéticamente, no por declaración.
    expect(rolesFor("prevention:inspections:ingest")).toEqual(["admin_contrato", "jefe_terreno", "supervisor_terreno"])
    expect(rolesFor("prevention:inspections:ingest")).not.toContain("jefe_mantencion")
    expect(rolesFor("prevention:inspections:ingest")).not.toContain("prevencionista")
  })

  /* La excepción a la segregación por actor de todo el módulo. Los servicios
   * impiden firmar el propio trabajo comparando usuarios; este permiso levanta
   * el último eslabón —publicar, cerrar— para la jefatura técnica del área.
   *
   * Lista cerrada a propósito: es el permiso que, mal repartido, deja a una
   * persona firmando sola de punta a punta. Que ensancharlo obligue a tocar
   * este test es el punto. */
  it("keeps self-signing an exception of the technical head, and nobody else", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // `administrador` no se declara: recibe todos los permisos por sí mismo.
    expect(rolesFor("prevention:sign_own_work")).toEqual(["prevencionista"])
    // Nadie de terreno ni de faena firma lo propio.
    for (const role of ["prevencionista_faena", "admin_contrato", "jefe_terreno", "supervisor_terreno", "jefa_chome", "cphs"]) {
      expect(rolesFor("prevention:sign_own_work")).not.toContain(role)
    }
  })

  it("keeps the committee as its own body and management review out of terreno", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // El comité gestiona su propio órgano.
    expect(rolesFor("prevention:cphs:manage")).toContain("cphs")
    // La revisión por la dirección la cierra la jefatura, y desde 2026-09-06
    // también la Jefa del Depto. de Prevención: es la responsable declarada de
    // la N°9 del programa y sin el permiso la actividad sólo podía marcarse a
    // mano en la planilla.
    expect(rolesFor("prevention:governance:review")).toEqual(["administrador", "jefa_chome", "prevencionista"])
    expect(rolesFor("prevention:governance:review")).not.toContain("cphs")
    expect(rolesFor("prevention:governance:review")).not.toContain("jefe_terreno")
  })

  it("keeps hygiene aggregates broadly visible while clinical detail stays nominative", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission)
      .map((grant) => grant.roleSlug)
      .sort()

    // La vista de higiene es agregada y anonimizada: puede concederse amplio.
    expect(rolesFor("prevention:hygiene:view")).toContain("cphs")
    expect(rolesFor("prevention:hygiene:view")).toContain("jefe_terreno")
    // El PRF es el responsable declarado de las actividades N°44 a N°50 del
    // PDTP, así que necesita pronunciarse sobre protocolos y registrar controles
    // de vigilancia. Eso es `assess`.
    expect(rolesFor("prevention:hygiene:assess")).toContain("prevencionista_faena")
    // Pero NO `manage`: ese permiso habilita el catálogo de agentes, que es
    // normativo y global —no tiene faena— así que un PRF de una faena podría
    // editar el catálogo de todas (D19).
    expect(rolesFor("prevention:hygiene:manage")).not.toContain("prevencionista_faena")
    // Ver no habilita a operar: el CPHS y el jefe de terreno siguen sólo mirando.
    expect(rolesFor("prevention:hygiene:assess")).not.toContain("cphs")
    expect(rolesFor("prevention:hygiene:assess")).not.toContain("jefe_terreno")
    // El resultado clínico individual sigue sin grants por defecto.
    expect(rolesFor("prevention:health:view_clinical")).toEqual([])
  })

  // Oleada 1 (D13): el supervisor de terreno solicita y ve permisos de trabajo y difunde; no los verifica ni aprueba.
  it("supervisor_terreno ve y solicita permisos de trabajo y difunde, sin verificar ni aprobar", () => {
    const rolesFor = (permission: string) => preventionModule.defaultGrants
      .filter((grant) => grant.permission === permission).map((grant) => grant.roleSlug)
    expect(rolesFor("prevention:permits:view")).toContain("supervisor_terreno")
    expect(rolesFor("prevention:permits:request")).toContain("supervisor_terreno")
    expect(rolesFor("prevention:incidents:diffuse")).toContain("supervisor_terreno")
    for (const permission of ["verify", "approve", "activate", "suspend", "close", "manage"]) {
      expect(rolesFor(`prevention:permits:${permission}`), permission).not.toContain("supervisor_terreno")
    }
  })
})
