ALTER TABLE `sessions` ADD `touched_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `sessions` SET `touched_at` = CAST(strftime('%s', 'now') AS INTEGER) * 1000;
