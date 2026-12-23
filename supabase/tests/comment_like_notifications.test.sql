-- NOTI-011 댓글 좋아요 알림(#310): 원 댓글 좋아요가 처음 10개가 될 때 작성자에게 댓글당 1회.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users(id,email) values
 ('31000000-0000-0000-0000-000000000001','cl-author@test.dev'),
 ('31000000-0000-0000-0000-000000000002','cl-writer@test.dev');
insert into auth.users(id,email)
select ('31000000-0000-0000-0000-1000000000' || lpad(n::text,2,'0'))::uuid, 'cl-liker' || n || '@test.dev'
from generate_series(1,20) n;
insert into public.push_tokens(user_id,token,platform)
values ('31000000-0000-0000-0000-000000000001','ExponentPushToken[comment-like]','ios');

insert into private.posts(author_id,type,content) values
 ('31000000-0000-0000-0000-000000000002','post','댓글 좋아요 알림 일반글'),
 ('31000000-0000-0000-0000-000000000002','post','댓글 좋아요 알림 공지'),
 ('31000000-0000-0000-0000-000000000002','post','댓글 좋아요 알림 삭제글');
insert into private.posts(author_id,type,content,created_at,ends_at)
values ('31000000-0000-0000-0000-000000000002','vote','댓글 좋아요 알림 투표글',now(),now() + interval '24 hours');
update private.posts set notice_title='공지' where content='댓글 좋아요 알림 공지';

-- 원 댓글 4개(일반글 25자·투표글·공지·삭제될 글)와 일반글 원 댓글의 답글 1개
insert into private.comments(post_id,author_id,content)
select p.id,'31000000-0000-0000-0000-000000000001',c.content
from (values ('댓글 좋아요 알림 일반글','일이삼사오육칠팔구십일이삼사오육칠팔구십초과다섯'),
             ('댓글 좋아요 알림 투표글','투표글 댓글'),
             ('댓글 좋아요 알림 공지','공지 댓글'),
             ('댓글 좋아요 알림 삭제글','삭제될 글 댓글')) c(post_content,content)
join private.posts p on p.content=c.post_content;
insert into private.comments(post_id,author_id,content,parent_id)
select post_id,'31000000-0000-0000-0000-000000000001','답글',id
from private.comments where content like '일이삼%';

create function pg_temp.comment_id(prefix text) returns bigint language sql as
$$ select id from private.comments where content like prefix || '%' $$;
create function pg_temp.like_comment(target bigint, first_liker int, last_liker int) returns void language sql as $$
  insert into private.comment_likes(comment_id,user_id)
  select target, ('31000000-0000-0000-0000-1000000000' || lpad(n::text,2,'0'))::uuid
  from generate_series(first_liker,last_liker) n
$$;
create function pg_temp.notices(target bigint) returns setof private.notifications language sql as
$$ select * from private.notifications where type='comment_liked' and event_key='comment_like10:' || target $$;

select pg_temp.like_comment(pg_temp.comment_id('일이삼'),1,9);
select is((select count(*) from pg_temp.notices(pg_temp.comment_id('일이삼'))),0::bigint,'9개까지는 알리지 않는다');
select pg_temp.like_comment(pg_temp.comment_id('일이삼'),10,10);
select is((select count(*) from pg_temp.notices(pg_temp.comment_id('일이삼'))),1::bigint,'10개가 되면 한 번 알린다');
select is((select recipient_id::text || ' / ' || title || ' / ' || body || ' / ' || coalesce(actor_id::text,'null')
  from pg_temp.notices(pg_temp.comment_id('일이삼'))),
  '31000000-0000-0000-0000-000000000001 / 내 댓글에 10개 이상의 좋아요가 달렸어요. / ''일이삼사오육칠팔구십일이삼사오육칠팔구십...'' 댓글에 달린 좋아요를 확인해 보세요. / null',
  '댓글 작성자에게 MSG-NOTI-011 문구로, 20자를 넘는 본문은 앞 20자와 ...로 만든다');
select is((select post_id from pg_temp.notices(pg_temp.comment_id('일이삼'))),
  (select post_id from private.comments where id=pg_temp.comment_id('일이삼')),'댓글이 달린 글로 이동한다');
select is((select count(*) from private.notification_push_deliveries d
  join pg_temp.notices(pg_temp.comment_id('일이삼')) n on n.id=d.notification_id),1::bigint,'Push 발송 대상에 넣는다');

delete from private.comment_likes where comment_id=pg_temp.comment_id('일이삼')
  and user_id='31000000-0000-0000-0000-100000000010';
select pg_temp.like_comment(pg_temp.comment_id('일이삼'),10,20);
select is((select count(*) from pg_temp.notices(pg_temp.comment_id('일이삼'))),1::bigint,
  '취소 후 다시 10개가 되거나 20개가 넘어도 다시 보내지 않는다');

select pg_temp.like_comment(pg_temp.comment_id('답글'),1,10);
select is((select count(*) from private.notifications where type='comment_liked' and event_key='comment_like10:' || pg_temp.comment_id('답글')),
  0::bigint,'답글 좋아요는 알리지 않는다');

select pg_temp.like_comment(pg_temp.comment_id('투표글'),1,10);
select pg_temp.like_comment(pg_temp.comment_id('공지'),1,10);
select is((select count(*) from private.notifications where type='comment_liked' and event_key in
  ('comment_like10:' || pg_temp.comment_id('투표글'),'comment_like10:' || pg_temp.comment_id('공지'))),
  2::bigint,'투표글·공지 댓글도 알린다');

update private.posts set deleted_at=now() where content='댓글 좋아요 알림 삭제글';
select pg_temp.like_comment(pg_temp.comment_id('삭제될'),1,10);
select is((select count(*) from pg_temp.notices(pg_temp.comment_id('삭제될'))),0::bigint,
  '10개가 되는 시점에 글이 지워졌으면 알리지 않는다');

-- 보내기 전에 댓글이 지워지면 Push는 보내지 않는다.
select ok(private.push_notification_allowed(
  (select id from pg_temp.notices(pg_temp.comment_id('투표글'))),
  (select id from public.push_tokens where token='ExponentPushToken[comment-like]')),
  '댓글이 남아 있으면 Push를 보낸다');
update private.comments set deleted_at=now() where id=pg_temp.comment_id('투표글');
select ok(not private.push_notification_allowed(
  (select id from pg_temp.notices(pg_temp.comment_id('투표글'))),
  (select id from public.push_tokens where token='ExponentPushToken[comment-like]')),
  '발송 전에 댓글이 지워지면 Push를 보내지 않는다');

insert into private.comment_like_notifications(comment_id,recipient_id)
values (pg_temp.comment_id('삭제될'),'31000000-0000-0000-0000-000000000001');
select private.delete_old_notifications();
select is((select count(*) from private.comment_like_notifications where comment_id=pg_temp.comment_id('투표글')),0::bigint,
  '지워진 댓글의 발송 이력은 정리 작업에서 지운다');
select is((select count(*) from private.comment_like_notifications where comment_id=pg_temp.comment_id('삭제될')),0::bigint,
  '지워진 글에 달린 댓글의 발송 이력도 지운다');
select is((select count(*) from private.comment_like_notifications where comment_id=pg_temp.comment_id('일이삼')),1::bigint,
  '남아 있는 댓글의 발송 이력은 알림이 지워져도 유지한다');

delete from auth.users where id='31000000-0000-0000-0000-000000000001';
select is((select count(*) from private.comment_like_notifications c join private.comments m on m.id=c.comment_id
  where m.post_id in (select id from private.posts where content like '댓글 좋아요 알림%')),0::bigint,'작성자가 탈퇴하면 발송 이력을 지운다');

select ok(not has_table_privilege('authenticated','private.comment_like_notifications','SELECT'),'앱은 발송 이력을 읽지 못한다');

-- 인용은 서비스 글자 수(이모지 조합 1자)로 자르고, 이모지 조합을 깨지 않는다.
select is(private.notification_excerpt(repeat('😀',21),20),repeat('😀',20) || '...','이모지만 있는 긴 본문도 앞 20자를 남긴다');
select is(private.notification_excerpt(repeat('👍🏻',11),20),repeat('👍🏻',11),'피부색 이모지는 1자로 세어 20자 이하면 자르지 않는다');
select is(private.notification_excerpt(repeat('가',19) || '👨‍👩‍👧나',20),repeat('가',19) || '👨‍👩‍👧...','ZWJ 이모지 조합을 통째로 남긴다');
select is(private.notification_excerpt('🇰🇷' || repeat('a',20),20),'🇰🇷' || repeat('a',19) || '...','국기는 1자로 센다');

select * from finish();
rollback;
