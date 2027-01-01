CREATE TYPE "analytics_event_type" AS ENUM('pageview', 'event', 'identify', 'performance', 'error');--> statement-breakpoint
CREATE TYPE "heatmap_event_type" AS ENUM('click', 'scroll');--> statement-breakpoint
CREATE TABLE "analytics_event" (
	"id" text PRIMARY KEY,
	"project_id" text NOT NULL,
	"type" "analytics_event_type" NOT NULL,
	"session_id" text NOT NULL,
	"visitor_id" text NOT NULL,
	"identity_id" text,
	"name" text,
	"url" text NOT NULL,
	"path" text NOT NULL,
	"query" text,
	"hash" text,
	"hostname" text,
	"referrer_domain" text,
	"referrer_path" text,
	"title" text,
	"screen" text,
	"language" text,
	"timezone" text,
	"data" jsonb,
	"lcp" double precision,
	"inp" double precision,
	"cls" double precision,
	"fcp" double precision,
	"ttfb" double precision,
	"duration" integer,
	"error_name" text,
	"error_message" text,
	"error_stack" text,
	"error_source" text,
	"error_line" integer,
	"error_column" integer,
	"user_agent" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analytics_identity" (
	"id" text PRIMARY KEY,
	"project_id" text NOT NULL,
	"distinct_id" text NOT NULL,
	"traits" jsonb,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analytics_session" (
	"id" text PRIMARY KEY,
	"project_id" text NOT NULL,
	"session_id" text NOT NULL,
	"visitor_id" text NOT NULL,
	"identity_id" text,
	"entry_url" text,
	"referrer_domain" text,
	"pageviews" integer DEFAULT 0 NOT NULL,
	"events" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "heatmap_point" (
	"id" text PRIMARY KEY,
	"project_id" text NOT NULL,
	"session_id" text NOT NULL,
	"visitor_id" text NOT NULL,
	"path" text NOT NULL,
	"type" "heatmap_event_type" NOT NULL,
	"x" integer,
	"y" integer,
	"page_width" integer,
	"page_height" integer,
	"viewport_width" integer,
	"viewport_height" integer,
	"scroll_pct" integer,
	"selector" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_domain" (
	"id" text PRIMARY KEY,
	"project_id" text NOT NULL,
	"pattern" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "analytics_event_project_occurred_idx" ON "analytics_event" ("project_id","occurred_at");--> statement-breakpoint
CREATE INDEX "analytics_event_project_session_idx" ON "analytics_event" ("project_id","session_id");--> statement-breakpoint
CREATE INDEX "analytics_event_project_visitor_idx" ON "analytics_event" ("project_id","visitor_id");--> statement-breakpoint
CREATE INDEX "analytics_event_project_type_occurred_idx" ON "analytics_event" ("project_id","type","occurred_at");--> statement-breakpoint
CREATE INDEX "analytics_event_project_path_idx" ON "analytics_event" ("project_id","path");--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_identity_project_distinct_uidx" ON "analytics_identity" ("project_id","distinct_id");--> statement-breakpoint
CREATE INDEX "analytics_identity_project_lastSeen_idx" ON "analytics_identity" ("project_id","last_seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_session_project_session_uidx" ON "analytics_session" ("project_id","session_id");--> statement-breakpoint
CREATE INDEX "analytics_session_project_lastSeen_idx" ON "analytics_session" ("project_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "analytics_session_project_visitor_idx" ON "analytics_session" ("project_id","visitor_id");--> statement-breakpoint
CREATE INDEX "heatmap_point_project_path_occurred_idx" ON "heatmap_point" ("project_id","path","occurred_at");--> statement-breakpoint
CREATE INDEX "heatmap_point_project_type_occurred_idx" ON "heatmap_point" ("project_id","type","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_domain_project_pattern_uidx" ON "project_domain" ("project_id","pattern");--> statement-breakpoint
CREATE INDEX "project_domain_projectId_idx" ON "project_domain" ("project_id");--> statement-breakpoint
ALTER TABLE "analytics_event" ADD CONSTRAINT "analytics_event_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "analytics_event" ADD CONSTRAINT "analytics_event_identity_id_analytics_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "analytics_identity"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "analytics_identity" ADD CONSTRAINT "analytics_identity_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "analytics_session" ADD CONSTRAINT "analytics_session_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "analytics_session" ADD CONSTRAINT "analytics_session_identity_id_analytics_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "analytics_identity"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "heatmap_point" ADD CONSTRAINT "heatmap_point_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_domain" ADD CONSTRAINT "project_domain_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;