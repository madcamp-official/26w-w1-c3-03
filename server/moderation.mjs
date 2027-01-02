// 관리자가 다른 사람의 글이나 댓글을 지울 때 남기는 기록. 글 내용과 작성자는 남기지 않는다.
export const moderationEvent = (actor, id, commentId) => ({
  actor,
  action: commentId ? "delete_comment" : "delete_post",
  target: "글 " + id + (commentId ? " 댓글 " + commentId : ""),
});
