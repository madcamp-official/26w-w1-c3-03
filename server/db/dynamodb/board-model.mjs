export const boardId=id=>String(id).padStart(16,"0");
export const boardPK=id=>"BOARD#POST#"+id;
export const boardFeed=category=>"BOARD#FEED#"+(category??"ALL");
export const boardReactionSK=(author,id="")=>"REACTION#"+author+"#"+(id&&boardId(id));
// 이모지별 개수는 글·댓글 원본에 숫자 속성으로 둔다. 속성이 없는 기존 항목은 0개다.
export const boardCount=emoji=>"reaction_"+emoji;
export const boardCounts=item=>Object.fromEntries(Object.entries(item).filter(([key])=>key.startsWith("reaction_"))
  .map(([key,count])=>[key.slice("reaction_".length),count]));
export function boardRecord(entry,replies=0){return {...entry,entityType:entry.parent===null?"BOARD_POST":"BOARD_COMMENT",
  ...(entry.parent===null?{replies}:{})};}
export function boardFeedItem(id){return {entityType:"BOARD_FEED",id};}
