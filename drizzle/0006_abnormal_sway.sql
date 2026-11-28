CREATE TABLE `project_device_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`key_x` text,
	`key_y` text,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_device_blocks_installation` ON `project_device_blocks` (`project_id`,`installation_id`);--> statement-breakpoint
CREATE INDEX `idx_device_blocks_signing_key` ON `project_device_blocks` (`project_id`,`key_x`,`key_y`);--> statement-breakpoint
INSERT OR IGNORE INTO project_device_blocks(id, project_id, installation_id, key_x, key_y, name, created_at)
SELECT d.id, d.project_id, d.installation_id, json_extract(d.public_key_jwk, '$.x'),
  json_extract(d.public_key_jwk, '$.y'), d.name, d.updated_at
FROM devices d JOIN projects p ON p.id = d.project_id WHERE d.status = 'blocked';
--> statement-breakpoint
UPDATE sessions SET status = 'revoked' WHERE status = 'active' AND EXISTS(
  SELECT 1 FROM devices d JOIN project_device_blocks b ON b.project_id = d.project_id
  WHERE d.id = sessions.device_id AND (b.installation_id = d.installation_id
    OR (b.key_x = json_extract(d.public_key_jwk, '$.x') AND b.key_y = json_extract(d.public_key_jwk, '$.y'))));
