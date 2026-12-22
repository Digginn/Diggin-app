SET local check_function_bodies = off;

CREATE TABLE "private"."comment_like_notifications" (
  "comment_id"   bigint                   NOT NULL,
  "recipient_id" uuid                     NOT NULL,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "comment_like_notifications_pkey" PRIMARY KEY (comment_id)
);

ALTER TABLE "private"."comment_like_notifications"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "private"."comment_like_notifications" FROM PUBLIC, anon, authenticated;

ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'comment_liked' AFTER 'post_liked';

