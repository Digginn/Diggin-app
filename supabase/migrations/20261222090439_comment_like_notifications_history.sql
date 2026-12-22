-- NOTI-011 배포 전에 이미 좋아요 10개를 넘긴 원 댓글은 발송한 것으로 기록한다.
-- 기록이 없으면 취소로 9개가 됐다가 다시 10개가 될 때 '처음 10개' 알림이 나간다.
insert into private.comment_like_notifications(comment_id, recipient_id)
select c.id, c.author_id
from private.comments c
where c.parent_id is null and c.author_id is not null
  and (select count(*) from private.comment_likes l where l.comment_id = c.id) >= 10
on conflict do nothing;
