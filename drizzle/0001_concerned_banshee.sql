CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text,
	`given_name` text,
	`cwd` text NOT NULL,
	`created_at` integer NOT NULL,
	`conversation` text,
	`screen` text,
	`screen_cols` integer,
	`screen_rows` integer,
	`screen_saved_at` integer
);
