CREATE TABLE `focus_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`colour` text NOT NULL,
	`position` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `focus_categories_name_key_unique` ON `focus_categories` (`name_key`);--> statement-breakpoint
CREATE TABLE `focuses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`tags` text NOT NULL,
	`category_id` text,
	`links` text NOT NULL,
	`started_at` integer NOT NULL,
	`minutes` integer NOT NULL,
	`ended_at` integer,
	`frozen_at` integer
);
