CREATE TABLE `winseal_device_keys` (
	`device_id` text PRIMARY KEY NOT NULL,
	`public_key_spki` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
