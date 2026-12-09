CREATE TABLE "prevention_permit_risk_links" (
	"permit_id" text NOT NULL,
	"risk_entry_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_permit_risk_links_permit_id_risk_entry_id_pk" PRIMARY KEY("permit_id","risk_entry_id")
);
--> statement-breakpoint
CREATE TABLE "prevention_lifting_accessories" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text,
	"kind" text NOT NULL,
	"identifier" text NOT NULL,
	"description" text,
	"working_load_limit_kg" numeric(12, 2) NOT NULL,
	"certificate_path" text,
	"certificate_expires_on" text,
	"status" text DEFAULT 'operativo' NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_lifting_accessories_kind_valid" CHECK ("prevention_lifting_accessories"."kind" IN ('eslinga', 'estrobo', 'grillete', 'gancho', 'cadena', 'balancin', 'otro')),
	CONSTRAINT "prevention_lifting_accessories_status_valid" CHECK ("prevention_lifting_accessories"."status" IN ('operativo', 'observado', 'fuera_de_servicio', 'dado_de_baja')),
	CONSTRAINT "prevention_lifting_accessories_wll_valid" CHECK ("prevention_lifting_accessories"."working_load_limit_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "prevention_lifting_accessory_inspections" (
	"id" text PRIMARY KEY NOT NULL,
	"accessory_id" text NOT NULL,
	"inspected_on" text NOT NULL,
	"result" text NOT NULL,
	"notes" text,
	"inspected_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_lifting_accessory_inspections_result_valid" CHECK ("prevention_lifting_accessory_inspections"."result" IN ('conforme', 'observado', 'rechazado')),
	CONSTRAINT "prevention_lifting_accessory_inspections_notes_required" CHECK ("prevention_lifting_accessory_inspections"."result" = 'conforme' OR length(trim(coalesce("prevention_lifting_accessory_inspections"."notes", ''))) >= 5)
);
--> statement-breakpoint
CREATE TABLE "prevention_lifting_plan_accessories" (
	"plan_id" text NOT NULL,
	"accessory_id" text NOT NULL,
	CONSTRAINT "prevention_lifting_plan_accessories_plan_id_accessory_id_pk" PRIMARY KEY("plan_id","accessory_id")
);
--> statement-breakpoint
CREATE TABLE "prevention_lifting_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"permit_id" text NOT NULL,
	"crane_description" text NOT NULL,
	"crane_identifier" text,
	"load_weight_kg" numeric(12, 2) NOT NULL,
	"rigging_weight_kg" numeric(12, 2) DEFAULT 0 NOT NULL,
	"radius_m" numeric(8, 2) NOT NULL,
	"configuration" text NOT NULL,
	"chart_capacity_kg" numeric(12, 2) NOT NULL,
	"max_wind_kmh" numeric(6, 1),
	"has_anemometer" boolean DEFAULT false NOT NULL,
	"power_lines_nearby" boolean DEFAULT false NOT NULL,
	"power_line_clearance_m" numeric(6, 2),
	"operator_worker_id" text,
	"rigger_worker_id" text,
	"signaler_worker_id" text,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_lifting_plans_weights_valid" CHECK ("prevention_lifting_plans"."load_weight_kg" > 0 AND "prevention_lifting_plans"."rigging_weight_kg" >= 0 AND "prevention_lifting_plans"."chart_capacity_kg" > 0),
	CONSTRAINT "prevention_lifting_plans_radius_valid" CHECK ("prevention_lifting_plans"."radius_m" > 0),
	CONSTRAINT "prevention_lifting_plans_wind_valid" CHECK ("prevention_lifting_plans"."max_wind_kmh" IS NULL OR "prevention_lifting_plans"."max_wind_kmh" > 0),
	CONSTRAINT "prevention_lifting_plans_power_lines_consistent" CHECK ("prevention_lifting_plans"."power_lines_nearby" = false OR "prevention_lifting_plans"."power_line_clearance_m" > 0),
	CONSTRAINT "prevention_lifting_plans_version_positive" CHECK ("prevention_lifting_plans"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "prevention_equipment_holds" (
	"id" text PRIMARY KEY NOT NULL,
	"vehicle_id" text NOT NULL,
	"worksite_id" text,
	"source" text NOT NULL,
	"source_ref" text,
	"reason" text NOT NULL,
	"held_at" timestamp with time zone NOT NULL,
	"held_by_user_id" text,
	"released_at" timestamp with time zone,
	"released_by_user_id" text,
	"release_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_equipment_holds_source_valid" CHECK ("prevention_equipment_holds"."source" IN ('inspection_finding', 'imminent_risk', 'manual')),
	CONSTRAINT "prevention_equipment_holds_reason_valid" CHECK (length(trim("prevention_equipment_holds"."reason")) >= 5),
	CONSTRAINT "prevention_equipment_holds_release_consistent" CHECK (("prevention_equipment_holds"."released_at" IS NULL AND "prevention_equipment_holds"."released_by_user_id" IS NULL) OR ("prevention_equipment_holds"."released_at" IS NOT NULL AND "prevention_equipment_holds"."released_by_user_id" IS NOT NULL AND length(trim(coalesce("prevention_equipment_holds"."release_note", ''))) >= 5))
);
--> statement-breakpoint
CREATE TABLE "prevention_heat_alert_log" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"alert_date" text NOT NULL,
	"source" text NOT NULL,
	"level" text NOT NULL,
	"max_temperature_c" integer,
	"measures" text,
	"recorded_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_heat_alert_log_source_valid" CHECK ("prevention_heat_alert_log"."source" IN ('dmc', 'senapred', 'otra')),
	CONSTRAINT "prevention_heat_alert_log_level_valid" CHECK ("prevention_heat_alert_log"."level" IN ('sin_alerta', 'aviso', 'alerta', 'alarma', 'temprana_preventiva', 'amarilla', 'roja')),
	CONSTRAINT "prevention_heat_alert_log_measures_required" CHECK ("prevention_heat_alert_log"."level" = 'sin_alerta' OR length(trim(coalesce("prevention_heat_alert_log"."measures", ''))) >= 5)
);
--> statement-breakpoint
CREATE TABLE "prevention_heat_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"season" integer NOT NULL,
	"obligations" jsonb NOT NULL,
	"measures" text,
	"status" text DEFAULT 'borrador' NOT NULL,
	"approved_by_user_id" text,
	"approved_at" timestamp with time zone,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_heat_plans_status_valid" CHECK ("prevention_heat_plans"."status" IN ('borrador', 'vigente', 'archivado')),
	CONSTRAINT "prevention_heat_plans_season_valid" CHECK ("prevention_heat_plans"."season" BETWEEN 2025 AND 2100),
	CONSTRAINT "prevention_heat_plans_approved_consistent" CHECK ("prevention_heat_plans"."status" <> 'vigente' OR ("prevention_heat_plans"."approved_by_user_id" IS NOT NULL AND "prevention_heat_plans"."approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "prevention_hazardous_substances" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text,
	"name" text NOT NULL,
	"sds_path" text,
	"sds_issued_on" text,
	"sds_version" text,
	"hazard_classes" text[] DEFAULT '{}'::text[] NOT NULL,
	"un_number" text,
	"storage" text,
	"incompatibilities" text,
	"risk_entry_id" text,
	"status" text DEFAULT 'vigente' NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_hazardous_substances_status_valid" CHECK ("prevention_hazardous_substances"."status" IN ('vigente', 'retirada')),
	CONSTRAINT "prevention_hazardous_substances_un_valid" CHECK ("prevention_hazardous_substances"."un_number" IS NULL OR "prevention_hazardous_substances"."un_number" ~ '^(UN)?[0-9]{4}$')
);
--> statement-breakpoint
CREATE TABLE "prevention_sds_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"substance_id" text NOT NULL,
	"worksite_id" text,
	"delivered_on" text NOT NULL,
	"trip_or_client" text NOT NULL,
	"document_type" text NOT NULL,
	"document_number" text NOT NULL,
	"recorded_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_sds_deliveries_document_type_valid" CHECK ("prevention_sds_deliveries"."document_type" IN ('guia_despacho', 'factura'))
);
--> statement-breakpoint
CREATE TABLE "prevention_sludge_generators" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"worksite_id" text,
	"sludge_class" text NOT NULL,
	"authorization_number" text,
	"authorization_path" text,
	"authorization_expires_on" text,
	"status" text DEFAULT 'vigente' NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_sludge_generators_class_valid" CHECK ("prevention_sludge_generators"."sludge_class" IN ('A', 'B', 'sin_clasificar')),
	CONSTRAINT "prevention_sludge_generators_status_valid" CHECK ("prevention_sludge_generators"."status" IN ('vigente', 'retirado'))
);
--> statement-breakpoint
CREATE TABLE "prevention_substance_positions" (
	"substance_id" text NOT NULL,
	"worker_position_id" text NOT NULL,
	CONSTRAINT "prevention_substance_positions_pk" PRIMARY KEY("substance_id","worker_position_id")
);
--> statement-breakpoint
CREATE TABLE "prevention_imminent_risk_events" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"hazard" text NOT NULL,
	"task" text,
	"location" text,
	"interrupted_by_user_id" text,
	"interrupted_by_name" text NOT NULL,
	"interrupted_at" timestamp with time zone NOT NULL,
	"committee_notified_at" timestamp with time zone,
	"mandante_notified_at" timestamp with time zone,
	"risk_entry_id" text,
	"risk_trigger_id" text,
	"capa_action_id" text,
	"committee_suggestion_id" text,
	"equipment_hold_id" text,
	"resumed_at" timestamp with time zone,
	"resumed_by_user_id" text,
	"resume_authorization" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_imminent_risk_events_hazard_valid" CHECK (length(trim("prevention_imminent_risk_events"."hazard")) >= 5),
	CONSTRAINT "prevention_imminent_risk_events_resume_consistent" CHECK (("prevention_imminent_risk_events"."resumed_at" IS NULL AND "prevention_imminent_risk_events"."resumed_by_user_id" IS NULL) OR ("prevention_imminent_risk_events"."resumed_at" IS NOT NULL AND "prevention_imminent_risk_events"."resumed_by_user_id" IS NOT NULL AND length(trim(coalesce("prevention_imminent_risk_events"."resume_authorization", ''))) >= 10)),
	CONSTRAINT "prevention_imminent_risk_events_resume_after" CHECK ("prevention_imminent_risk_events"."resumed_at" IS NULL OR "prevention_imminent_risk_events"."resumed_at" >= "prevention_imminent_risk_events"."interrupted_at")
);
--> statement-breakpoint
CREATE TABLE "prevention_admin_org_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text,
	"exposure_group_id" text,
	"incident_id" text,
	"kind" text NOT NULL,
	"requested_on" text NOT NULL,
	"folio" text,
	"status" text DEFAULT 'enviada' NOT NULL,
	"response" text,
	"responded_on" text,
	"evidence_path" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_admin_org_requests_kind_valid" CHECK ("prevention_admin_org_requests"."kind" IN ('evaluacion_ambiental', 'evaluacion_puesto', 'calificacion_enfermedad', 'ingreso_vigilancia', 'otro')),
	CONSTRAINT "prevention_admin_org_requests_status_valid" CHECK ("prevention_admin_org_requests"."status" IN ('enviada', 'en_curso', 'respondida', 'cerrada')),
	CONSTRAINT "prevention_admin_org_requests_subject_present" CHECK ("prevention_admin_org_requests"."worker_id" IS NOT NULL OR "prevention_admin_org_requests"."exposure_group_id" IS NOT NULL),
	CONSTRAINT "prevention_admin_org_requests_response_consistent" CHECK ("prevention_admin_org_requests"."status" NOT IN ('respondida', 'cerrada') OR "prevention_admin_org_requests"."responded_on" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "prevention_incident_diep" (
	"incident_id" text PRIMARY KEY NOT NULL,
	"causal_agent" text NOT NULL,
	"exposure_agent_id" text,
	"exposure_group_id" text,
	"worker_position_id" text,
	"position_snapshot" text,
	"symptoms_started_on" text,
	"exposure_years" numeric(5, 1),
	"risk_entry_id" text,
	"notes" text,
	"updated_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_incident_diep_agent_valid" CHECK (length(trim("prevention_incident_diep"."causal_agent")) >= 3),
	CONSTRAINT "prevention_incident_diep_exposure_years_valid" CHECK ("prevention_incident_diep"."exposure_years" IS NULL OR "prevention_incident_diep"."exposure_years" >= 0)
);
--> statement-breakpoint
CREATE TABLE "prevention_position_transfers" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"from_position_id" text,
	"to_position_id" text,
	"from_position_label" text NOT NULL,
	"to_position_label" text NOT NULL,
	"transferred_on" text NOT NULL,
	"reason" text NOT NULL,
	"incident_id" text,
	"admin_org_request_id" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_position_transfers_reason_valid" CHECK (length(trim("prevention_position_transfers"."reason")) >= 10)
);
--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" DROP CONSTRAINT IF EXISTS "prevention_evidence_uploads_domain_check";--> statement-breakpoint
ALTER TABLE "pdtp_annual_evaluations" ADD COLUMN "signed_backup_path" text;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "investigation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_incident_people" ADD COLUMN "position_snapshot" text;--> statement-breakpoint
ALTER TABLE "prevention_risk_map_layouts" ADD COLUMN "miper_version_id" text;--> statement-breakpoint
ALTER TABLE "prevention_permit_types" ADD COLUMN "category" text DEFAULT 'otro' NOT NULL;--> statement-breakpoint
ALTER TABLE "prevention_permit_types" ADD COLUMN "minimum_controls" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "prevention_work_permits" ADD COLUMN "pts_document_id" text;--> statement-breakpoint
ALTER TABLE "prevention_exposure_agents" ADD COLUMN "action_level_value" numeric(14, 4);--> statement-breakpoint
ALTER TABLE "prevention_emergency_contacts" ADD COLUMN "role_code" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_contacts" ADD COLUMN "last_plan_exchange_on" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_drills" ADD COLUMN "participants_count" integer;--> statement-breakpoint
ALTER TABLE "prevention_emergency_drills" ADD COLUMN "participants" jsonb;--> statement-breakpoint
ALTER TABLE "prevention_emergency_drills" ADD COLUMN "simulates_real_emergency" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prevention_emergency_plans" ADD COLUMN "diffused_on" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_plans" ADD COLUMN "diffusion_medium" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_plans" ADD COLUMN "diffusion_evidence_path" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_scenarios" ADD COLUMN "risk_entry_id" text;--> statement-breakpoint
ALTER TABLE "prevention_emergency_scenarios" ADD COLUMN "vep" integer;--> statement-breakpoint
ALTER TABLE "prevention_external_engagements" ADD COLUMN "act_evidence_path" text;--> statement-breakpoint
ALTER TABLE "prevention_permit_risk_links" ADD CONSTRAINT "permit_risk_link_permit_id_fk" FOREIGN KEY ("permit_id") REFERENCES "public"."prevention_work_permits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_permit_risk_links" ADD CONSTRAINT "permit_risk_link_risk_entry_id_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_accessories" ADD CONSTRAINT "prevention_lifting_accessories_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_accessories" ADD CONSTRAINT "prevention_lifting_accessories_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_accessory_inspections" ADD CONSTRAINT "lifting_acc_insp_accessory_id_fk" FOREIGN KEY ("accessory_id") REFERENCES "public"."prevention_lifting_accessories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_accessory_inspections" ADD CONSTRAINT "lifting_acc_insp_inspected_by_user_id_fk" FOREIGN KEY ("inspected_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plan_accessories" ADD CONSTRAINT "lifting_plan_acc_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."prevention_lifting_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plan_accessories" ADD CONSTRAINT "lifting_plan_acc_accessory_id_fk" FOREIGN KEY ("accessory_id") REFERENCES "public"."prevention_lifting_accessories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plans" ADD CONSTRAINT "prevention_lifting_plans_operator_worker_id_workers_id_fk" FOREIGN KEY ("operator_worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plans" ADD CONSTRAINT "prevention_lifting_plans_rigger_worker_id_workers_id_fk" FOREIGN KEY ("rigger_worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plans" ADD CONSTRAINT "prevention_lifting_plans_signaler_worker_id_workers_id_fk" FOREIGN KEY ("signaler_worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plans" ADD CONSTRAINT "prevention_lifting_plans_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_lifting_plans" ADD CONSTRAINT "lifting_plan_permit_id_fk" FOREIGN KEY ("permit_id") REFERENCES "public"."prevention_work_permits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_equipment_holds" ADD CONSTRAINT "prevention_equipment_holds_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_equipment_holds" ADD CONSTRAINT "prevention_equipment_holds_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_equipment_holds" ADD CONSTRAINT "prevention_equipment_holds_held_by_user_id_users_id_fk" FOREIGN KEY ("held_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_equipment_holds" ADD CONSTRAINT "prevention_equipment_holds_released_by_user_id_users_id_fk" FOREIGN KEY ("released_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_heat_alert_log" ADD CONSTRAINT "prevention_heat_alert_log_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_heat_alert_log" ADD CONSTRAINT "prevention_heat_alert_log_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_heat_plans" ADD CONSTRAINT "prevention_heat_plans_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_heat_plans" ADD CONSTRAINT "prevention_heat_plans_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_heat_plans" ADD CONSTRAINT "prevention_heat_plans_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_hazardous_substances" ADD CONSTRAINT "prevention_hazardous_substances_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_hazardous_substances" ADD CONSTRAINT "prevention_hazardous_substances_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_hazardous_substances" ADD CONSTRAINT "hazsub_risk_entry_id_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_sds_deliveries" ADD CONSTRAINT "prevention_sds_deliveries_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_sds_deliveries" ADD CONSTRAINT "prevention_sds_deliveries_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_sds_deliveries" ADD CONSTRAINT "sds_delivery_substance_id_fk" FOREIGN KEY ("substance_id") REFERENCES "public"."prevention_hazardous_substances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_sludge_generators" ADD CONSTRAINT "prevention_sludge_generators_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_sludge_generators" ADD CONSTRAINT "prevention_sludge_generators_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_substance_positions" ADD CONSTRAINT "hazsub_position_substance_id_fk" FOREIGN KEY ("substance_id") REFERENCES "public"."prevention_hazardous_substances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_substance_positions" ADD CONSTRAINT "hazsub_position_worker_position_id_fk" FOREIGN KEY ("worker_position_id") REFERENCES "public"."worker_positions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "prevention_imminent_risk_events_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "prevention_imminent_risk_events_resumed_by_user_id_users_id_fk" FOREIGN KEY ("resumed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "prevention_imminent_risk_events_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_interrupted_by_user_id_fk" FOREIGN KEY ("interrupted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_risk_entry_id_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_risk_trigger_id_fk" FOREIGN KEY ("risk_trigger_id") REFERENCES "public"."prevention_risk_review_triggers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_capa_action_id_fk" FOREIGN KEY ("capa_action_id") REFERENCES "public"."prevention_capa_actions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_committee_suggestion_id_fk" FOREIGN KEY ("committee_suggestion_id") REFERENCES "public"."prevention_committee_meeting_suggestions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_imminent_risk_events" ADD CONSTRAINT "imminent_risk_equipment_hold_id_fk" FOREIGN KEY ("equipment_hold_id") REFERENCES "public"."prevention_equipment_holds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_admin_org_requests" ADD CONSTRAINT "prevention_admin_org_requests_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_admin_org_requests" ADD CONSTRAINT "prevention_admin_org_requests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_admin_org_requests" ADD CONSTRAINT "admin_org_req_exposure_group_id_fk" FOREIGN KEY ("exposure_group_id") REFERENCES "public"."prevention_exposure_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_admin_org_requests" ADD CONSTRAINT "admin_org_req_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."prevention_incidents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "prevention_incident_diep_incident_id_prevention_incidents_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."prevention_incidents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "prevention_incident_diep_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "incident_diep_exposure_agent_id_fk" FOREIGN KEY ("exposure_agent_id") REFERENCES "public"."prevention_exposure_agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "incident_diep_exposure_group_id_fk" FOREIGN KEY ("exposure_group_id") REFERENCES "public"."prevention_exposure_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "incident_diep_worker_position_id_fk" FOREIGN KEY ("worker_position_id") REFERENCES "public"."worker_positions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_diep" ADD CONSTRAINT "incident_diep_risk_entry_id_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "prevention_position_transfers_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "prevention_position_transfers_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "position_transfer_from_position_id_fk" FOREIGN KEY ("from_position_id") REFERENCES "public"."worker_positions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "position_transfer_to_position_id_fk" FOREIGN KEY ("to_position_id") REFERENCES "public"."worker_positions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "position_transfer_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."prevention_incidents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_position_transfers" ADD CONSTRAINT "position_transfer_admin_org_request_id_fk" FOREIGN KEY ("admin_org_request_id") REFERENCES "public"."prevention_admin_org_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prevention_permit_risk_links_entry_idx" ON "prevention_permit_risk_links" USING btree ("risk_entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_lifting_accessories_identifier_unique" ON "prevention_lifting_accessories" USING btree (lower("identifier"));--> statement-breakpoint
CREATE INDEX "prevention_lifting_accessories_worksite_idx" ON "prevention_lifting_accessories" USING btree ("worksite_id","status");--> statement-breakpoint
CREATE INDEX "prevention_lifting_accessory_inspections_accessory_idx" ON "prevention_lifting_accessory_inspections" USING btree ("accessory_id","inspected_on");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_lifting_plans_permit_unique" ON "prevention_lifting_plans" USING btree ("permit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_equipment_holds_open_unique" ON "prevention_equipment_holds" USING btree ("vehicle_id") WHERE "prevention_equipment_holds"."released_at" IS NULL;--> statement-breakpoint
CREATE INDEX "prevention_equipment_holds_worksite_idx" ON "prevention_equipment_holds" USING btree ("worksite_id","held_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_heat_alert_log_worksite_day_unique" ON "prevention_heat_alert_log" USING btree ("worksite_id","alert_date");--> statement-breakpoint
CREATE INDEX "prevention_heat_alert_log_date_idx" ON "prevention_heat_alert_log" USING btree ("alert_date");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_heat_plans_worksite_season_unique" ON "prevention_heat_plans" USING btree ("worksite_id","season");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_hazardous_substances_name_unique" ON "prevention_hazardous_substances" USING btree (lower("name")) WHERE "prevention_hazardous_substances"."status" = 'vigente';--> statement-breakpoint
CREATE INDEX "prevention_hazardous_substances_product_idx" ON "prevention_hazardous_substances" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "prevention_sds_deliveries_substance_idx" ON "prevention_sds_deliveries" USING btree ("substance_id","delivered_on");--> statement-breakpoint
CREATE INDEX "prevention_imminent_risk_events_worksite_idx" ON "prevention_imminent_risk_events" USING btree ("worksite_id","interrupted_at");--> statement-breakpoint
CREATE INDEX "prevention_admin_org_requests_status_idx" ON "prevention_admin_org_requests" USING btree ("status","requested_on");--> statement-breakpoint
CREATE INDEX "prevention_position_transfers_worker_idx" ON "prevention_position_transfers" USING btree ("worker_id","transferred_on");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_position_transfers_worker_day_unique" ON "prevention_position_transfers" USING btree ("worker_id","transferred_on");--> statement-breakpoint
ALTER TABLE "prevention_work_permits" ADD CONSTRAINT "prevention_work_permits_pts_document_id_sst_documents_id_fk" FOREIGN KEY ("pts_document_id") REFERENCES "public"."sst_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_emergency_scenarios" ADD CONSTRAINT "emergency_scenario_risk_entry_id_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_permit_types" ADD CONSTRAINT "prevention_permit_type_category_valid" CHECK ("prevention_permit_types"."category" IN ('altura', 'caliente', 'confinado', 'bloqueo', 'izaje', 'otro'));--> statement-breakpoint
ALTER TABLE "prevention_exposure_agents" ADD CONSTRAINT "prevention_exposure_agent_action_value_positive" CHECK ("prevention_exposure_agents"."action_level_value" IS NULL OR "prevention_exposure_agents"."action_level_value" > 0);--> statement-breakpoint
ALTER TABLE "prevention_emergency_contacts" ADD CONSTRAINT "prevention_emergency_contact_role_code_valid" CHECK ("prevention_emergency_contacts"."role_code" IS NULL OR "prevention_emergency_contacts"."role_code" IN ('mandante_coordinador', 'organismo_administrador', 'bomberos', 'carabineros', 'samu', 'seremi', 'inspeccion_trabajo', 'otro'));--> statement-breakpoint
ALTER TABLE "prevention_emergency_scenarios" ADD CONSTRAINT "prevention_emergency_scenario_vep_valid" CHECK ("prevention_emergency_scenarios"."vep" IS NULL OR "prevention_emergency_scenarios"."vep" IN (1, 2, 4, 8, 16));--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" ADD CONSTRAINT "prevention_evidence_uploads_domain_check" CHECK ("prevention_evidence_uploads"."domain" IN ('campaign', 'cgrd', 'hygiene', 'capa', 'miper', 'signature', 'course', 'riohs', 'indicators', 'karin', 'cphs', 'expert', 'pdtp_eval', 'lifting', 'substances', 'heat', 'engagement', 'occupational_health', 'emergency', 'equipment'));--> statement-breakpoint
-- Tanda 3 · datos (idempotentes).
-- 1) Respaldo firmado de la evaluación anual: pasa del jsonb a su columna (2-D lo guardaba en
--    indicators_snapshot.signedBackup = { path, attachedAt }).
UPDATE "pdtp_annual_evaluations"
SET "signed_backup_path" = "indicators_snapshot"->'signedBackup'->>'path'
WHERE "signed_backup_path" IS NULL
  AND jsonb_typeof("indicators_snapshot") = 'object'
  AND jsonb_typeof("indicators_snapshot"->'signedBackup') = 'object'
  AND coalesce("indicators_snapshot"->'signedBackup'->>'path', '') <> '';
--> statement-breakpoint
-- 2) RIE-05: la metodología RE-04 ya guardada cita la guía vigente del ISP (Res. Ex. E668/2025), no la 149/2020.
UPDATE "prevention_risk_methodologies"
SET "authority_source" = 'Metodología según la Guía del ISP aprobada por Res. Ex. E668/2025. Formato RE-04 CHOME: probabilidad × consecuencia (1-2-4), magnitud del riesgo y clasificación en cuatro bandas.'
WHERE "id" = 'riskmethod-re04-chome'
  AND "authority_source" NOT LIKE '%E668/2025%';
--> statement-breakpoint
-- 3) RIE-13: escenarios mínimos propios de Chome. ON CONFLICT sin destino: también cubre la etiqueta única.
INSERT INTO "prevention_emergency_scenario_types" ("code", "label", "obligation", "is_system", "is_active", "sort_order") VALUES
	('calor_extremo', 'Calor extremo (art. 98 bis DS 594)', 'operational', true, true, 400),
	('accidente_vehicular_ruta', 'Accidente vehicular en ruta', 'operational', true, true, 410),
	('emergencia_faena_mandante', 'Emergencia en la faena del mandante', 'operational', true, true, 420)
ON CONFLICT DO NOTHING;
