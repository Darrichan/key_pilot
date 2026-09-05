CREATE TABLE `apps` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`platform` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`min_version` text DEFAULT '1.0.0' NOT NULL,
	`latest_version` text DEFAULT '1.0.0' NOT NULL,
	`download_url` text,
	`announcement` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_apps_project_id` ON `apps` (`project_id`,`id`);--> statement-breakpoint
CREATE TABLE `challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`app_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`nonce` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_challenges_nonce` ON `challenges` (`nonce`);--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`license_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`name` text NOT NULL,
	`public_key_jwk` text NOT NULL,
	`fingerprint_hash` text NOT NULL,
	`platform` text DEFAULT 'windows' NOT NULL,
	`os_version` text,
	`status` text DEFAULT 'trusted' NOT NULL,
	`last_seen_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_devices_license_installation` ON `devices` (`license_id`,`installation_id`);--> statement-breakpoint
CREATE INDEX `idx_devices_project_last_seen` ON `devices` (`project_id`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `license_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`prefix` text NOT NULL,
	`quantity` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_license_batches_project_created` ON `license_batches` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `licenses` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`code_masked` text NOT NULL,
	`status` text DEFAULT 'unused' NOT NULL,
	`activated_at` text,
	`expires_at` text,
	`remaining_uses` integer,
	`max_devices` integer DEFAULT 1 NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_licenses_project_hash` ON `licenses` (`project_id`,`code_hash`);--> statement-breakpoint
CREATE INDEX `idx_licenses_project_status_created` ON `licenses` (`project_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `plans` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'duration' NOT NULL,
	`duration_days` integer,
	`initial_uses` integer,
	`max_devices` integer DEFAULT 1 NOT NULL,
	`entitlements` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_plans_project_status` ON `plans` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `project_members` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'viewer' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_project_members_project_user` ON `project_members` (`project_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `project_settings` (
	`project_id` text PRIMARY KEY NOT NULL,
	`heartbeat_seconds` integer DEFAULT 180 NOT NULL,
	`lease_hours` integer DEFAULT 12 NOT NULL,
	`offline_grace_hours` integer DEFAULT 24 NOT NULL,
	`max_devices` integer DEFAULT 1 NOT NULL,
	`replay_protection` integer DEFAULT true NOT NULL,
	`auto_freeze_risk` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`environment` text DEFAULT 'production' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`color` text DEFAULT '#2764ff' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_projects_owner_code` ON `projects` (`owner_user_id`,`code`);--> statement-breakpoint
CREATE INDEX `idx_projects_owner_status` ON `projects` (`owner_user_id`,`status`);--> statement-breakpoint
CREATE TABLE `request_nonces` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`nonce` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_request_nonces_project_nonce` ON `request_nonces` (`project_id`,`nonce`);--> statement-breakpoint
CREATE TABLE `security_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`level` text NOT NULL,
	`event_type` text NOT NULL,
	`title` text NOT NULL,
	`detail` text NOT NULL,
	`device_id` text,
	`ip_address` text,
	`action` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_security_events_project_created` ON `security_events` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`app_id` text NOT NULL,
	`license_id` text NOT NULL,
	`device_id` text NOT NULL,
	`token_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`expires_at` text NOT NULL,
	`lease_expires_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`ip_address` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_sessions_token_id` ON `sessions` (`token_id`);--> statement-breakpoint
CREATE INDEX `idx_sessions_project_status_seen` ON `sessions` (`project_id`,`status`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `signing_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`algorithm` text NOT NULL,
	`public_jwk` text NOT NULL,
	`private_jwk` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL
);
