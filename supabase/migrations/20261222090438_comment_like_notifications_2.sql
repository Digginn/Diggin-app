SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.notification_excerpt(value text, max_length integer)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO ''
  AS $function$
  select case when private.char_count(private.notification_text(value)) > max_length
    then rtrim(substring(private.notification_text(value) from
      '^(?:[\U0001F1E6-\U0001F1FF]{2}|.[̀-ͯ︎️⃐-⃿\U0001F3FB-\U0001F3FF\U000E0020-\U000E007F]*(?:‍.[̀-ͯ︎️⃐-⃿\U0001F3FB-\U0001F3FF\U000E0020-\U000E007F]*)*){0,' || max_length || '}')) || '...'
    else private.notification_text(value) end;
$function$;

CREATE OR REPLACE FUNCTION private.delete_old_notifications()
  RETURNS integer
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with deleted_history as (
    delete from private.comment_like_notifications h
    using private.comments c join private.posts p on p.id = c.post_id
    where c.id = h.comment_id and (c.deleted_at is not null or p.deleted_at is not null)
  ), deleted as (
    delete from private.notifications where created_at < now() - interval '30 days' returning 1
  )
  select count(*)::integer from deleted;
$function$;

CREATE OR REPLACE FUNCTION private.notify_comment_liked()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  target private.comments%rowtype;
begin
  select * into target from private.comments where id = new.comment_id;
  if target.parent_id is not null or target.author_id is null or target.deleted_at is not null or
     target.hidden_at is not null or
     not exists (select 1 from private.posts p where p.id = target.post_id and p.deleted_at is null and p.hidden_at is null) or
     (select count(*) from private.comment_likes l where l.comment_id = target.id) <> 10 then
    return new;
  end if;
  insert into private.comment_like_notifications(comment_id, recipient_id) values (target.id, target.author_id)
  on conflict do nothing;
  if not found then return new; end if;
  insert into private.notifications(recipient_id, type, post_id, title, body, event_key)
  values (target.author_id, 'comment_liked', target.post_id, '내 댓글에 10개 이상의 좋아요가 달렸어요.',
          '''' || private.notification_excerpt(target.content, 20) || ''' 댓글에 달린 좋아요를 확인해 보세요.',
          'comment_like10:' || target.id)
  on conflict (event_key) do nothing;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.push_notification_allowed (
  notification_id bigint,
  token_id        bigint
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1 from private.notifications n
    join private.posts p on p.id = n.post_id
    join public.profiles u on u.id = n.recipient_id
    join public.push_tokens t on t.id = token_id and t.user_id = n.recipient_id
    left join private.notification_settings s on s.user_id = n.recipient_id
    where n.id = notification_id and n.created_at > now() - interval '24 hours'
      and u.status <> 'suspended' and coalesce(s.push_enabled, true)
      and p.deleted_at is null and p.hidden_at is null
      and (n.type not in ('post_commented', 'comment_liked') or exists (
        select 1 from private.comments c
        left join private.comments parent on parent.id = c.parent_id
        where c.post_id = n.post_id and n.event_key in ('comment:' || c.id, 'reply:' || c.id, 'comment_like10:' || c.id)
          and c.deleted_at is null and c.hidden_at is null
          and (c.parent_id is null or (parent.deleted_at is null and parent.hidden_at is null))
      ))
      and (n.actor_id is null or private.notification_actor_visible(n.recipient_id, n.actor_id))
  );
$function$;

ALTER TABLE "private"."comment_like_notifications"
  ADD CONSTRAINT "comment_like_notifications_comment_id_fkey" FOREIGN KEY (comment_id) REFERENCES private.comments(id) ON DELETE CASCADE;

ALTER TABLE "private"."comment_like_notifications"
  ADD CONSTRAINT "comment_like_notifications_recipient_id_fkey" FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

CREATE INDEX comment_like_notifications_recipient_idx ON private.comment_like_notifications USING btree (recipient_id);


REVOKE ALL ON FUNCTION "private"."notify_comment_liked"() FROM PUBLIC, anon, authenticated;

-- NOTI-011 배포 전에 이미 좋아요 10개를 넘긴 원 댓글은 발송한 것으로 기록한다.
-- 기록이 없으면 취소로 9개가 됐다가 다시 10개가 될 때 '처음 10개' 알림이 나간다.
-- 트리거 등록부터 기록까지 좋아요 변경을 막아 그 사이 9개로 줄어 기록이 빠지지 않게 한다.
-- 마이그레이션 도구가 문장마다 따로 실행해도 잠금이 유지되도록 한 블록으로 묶는다.
-- 좋아요 요청(set_comment_like)과 같은 순서로 comments를 먼저 잠근다. 반대 순서면 요청이 잡은 댓글 행을
-- 기록의 외래 키 확인이 기다려 교착된다. 댓글 행 FOR UPDATE까지 막아야 해서 EXCLUSIVE다(일반 조회는 됨).
DO $$
BEGIN
  LOCK TABLE private.comments IN EXCLUSIVE MODE;
  LOCK TABLE private.comment_likes IN SHARE ROW EXCLUSIVE MODE;

  CREATE TRIGGER comment_likes_notify_comment_author
    AFTER INSERT ON private.comment_likes
    FOR EACH ROW
    EXECUTE FUNCTION private.notify_comment_liked();

  INSERT INTO private.comment_like_notifications(comment_id, recipient_id)
  SELECT c.id, c.author_id
  FROM private.comments c
  WHERE c.parent_id IS NULL AND c.author_id IS NOT NULL
    AND (SELECT count(*) FROM private.comment_likes l WHERE l.comment_id = c.id) >= 10
  ON CONFLICT DO NOTHING;
END;
$$;
