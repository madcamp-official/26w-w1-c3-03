export const boardId=id=>String(id).padStart(16,"0");
export const boardPK=id=>"BOARD#POST#"+id;
export const boardFeed=category=>"BOARD#FEED#"+(category??"ALL");
export function boardRecord(entry,replies=0){return {...entry,entityType:entry.parent===null?"BOARD_POST":"BOARD_COMMENT",
  ...(entry.parent===null?{replies}:{})};}
export function boardFeedItem(id){return {entityType:"BOARD_FEED",id};}
