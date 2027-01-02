import { moderationEvent } from "../moderation.mjs";

export function boardRepository(db) {
  if(db?.driver==="dynamodb")return db.board;
  function withReactions(entries) {
    const counts=new Map(entries.map(entry=>[entry.id,{}]));
    const rows=db.prepare(`SELECT entry,emoji,count(*) n FROM board_reactions
      WHERE entry IN (SELECT value FROM json_each(?)) GROUP BY entry,emoji`).all(JSON.stringify([...counts.keys()]));
    for(const row of rows)counts.get(row.entry)[row.emoji]=row.n;
    return entries.map(entry=>({...entry,reactions:counts.get(entry.id)}));
  }
  return {
    post:id=>withReactions(db.prepare("SELECT b.*,p.photo FROM board_entries b LEFT JOIN board_photos p ON p.id=b.id WHERE b.id=? AND b.parent IS NULL").all(id))[0],
    comments:id=>withReactions(db.prepare("SELECT c.*,r.reply_to AS replyTo FROM board_entries c LEFT JOIN board_reply_targets r ON c.id=r.id WHERE c.parent=? ORDER BY c.id").all(id)),
    // 한 사람이 글과 그 댓글에 단 이모지. { 항목 ID: [이모지] }
    reacted(post,author) {
      const mine={};
      for(const row of db.prepare(`SELECT r.entry,r.emoji FROM board_reactions r JOIN board_entries e ON e.id=r.entry
        WHERE r.author=? AND (e.id=? OR e.parent=?)`).all(author,post,post))(mine[row.entry]??=[]).push(row.emoji);
      return mine;
    },
    react({post,entry,author,emoji,on,limit}) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const found=db.prepare("SELECT id FROM board_entries WHERE id=? AND coalesce(parent,id)=?").get(entry,post);
        if(!found){db.exec("ROLLBACK");return {status:404};}
        const own=()=>db.prepare("SELECT emoji FROM board_reactions WHERE entry=? AND author=?").all(entry,author).map(row=>row.emoji);
        const mine=own();
        if(on&&!mine.includes(emoji)&&mine.length>=limit){db.exec("ROLLBACK");return {status:409};}
        db.prepare(on?"INSERT OR IGNORE INTO board_reactions(entry,author,emoji) VALUES(?,?,?)"
          :"DELETE FROM board_reactions WHERE entry=? AND author=? AND emoji=?").run(entry,author,emoji);
        const result={reactions:withReactions([found])[0].reactions,mine:own()};
        db.exec("COMMIT");return result;
      }catch(error){if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    },
    list:(category,before)=>withReactions(db.prepare(`SELECT p.*,EXISTS(SELECT 1 FROM board_photos WHERE id=p.id) AS hasPhoto,(SELECT count(*) FROM board_entries c WHERE c.parent=p.id) AS replies
      FROM board_entries p WHERE parent IS NULL AND id<? AND (? IS NULL OR category=?) ORDER BY id DESC LIMIT 21`).all(before,category,category)),
    change({id,commentId,owner,admin,action,title,body,category,photo}) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const post=db.prepare("SELECT author,category FROM board_entries WHERE id=? AND parent IS NULL").get(id);
        const target=commentId?db.prepare("SELECT author FROM board_entries WHERE id=? AND parent=?").get(commentId,id):post;
        const own=target?.author===owner;
        const allowed=own||action==="delete"&&admin&&db.prepare("SELECT 1 FROM administrators WHERE username=?").get(admin.username);
        if(!post||!target||!allowed){
          db.exec("ROLLBACK");
          return {status:!post||!target?404:403};
        }
        if(action==="delete"){
          // Keep the rate limit intact even when a post and its replies are removed.
          db.prepare("INSERT INTO board_recent SELECT id,author,created FROM board_entries WHERE (id=? OR parent=?) AND created>?")
            .run(commentId??id,commentId??id,Date.now()-60000);
          db.prepare("DELETE FROM board_entries WHERE id=? AND author=?").run(commentId??id,target.author);
          if(!own){
            const event=moderationEvent(admin.username,id,commentId);
            db.prepare("INSERT INTO admin_events(created_at,actor,action,target) VALUES(?,?,?,?)")
              .run(Date.now(),event.actor,event.action,event.target);
          }
        }else if(commentId){
          db.prepare("UPDATE board_entries SET body=? WHERE id=? AND parent=? AND author=?").run(body,commentId,id,owner);
        }else{
          db.prepare("UPDATE board_entries SET title=?,body=?,category=? WHERE id=? AND author=?").run(title,body,category,id,owner);
          if(photo===null)db.prepare("DELETE FROM board_photos WHERE id=?").run(id);
          else if(photo)db.prepare("INSERT OR REPLACE INTO board_photos(id,photo) VALUES(?,?)").run(id,photo);
        }
        db.exec("COMMIT");
        return {category:post.category};
      }catch(error){if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    },
    create(entry) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM board_recent WHERE created<=?").run(entry.created-60000);
        const n=db.prepare(`SELECT (SELECT count(*) FROM board_entries WHERE author=? AND created>?) +
          (SELECT count(*) FROM board_recent WHERE author=?) AS n`).get(entry.author,entry.created-60000,entry.author).n;
        if(n>=20){db.exec("ROLLBACK");return {status:429};}
        if(entry.parent&&!db.prepare("SELECT 1 FROM board_entries WHERE id=? AND parent IS NULL").get(entry.parent)){
          db.exec("ROLLBACK");return {status:404};
        }
        if(entry.replyTo&&!db.prepare(`SELECT 1 FROM board_entries c WHERE c.id=? AND c.parent=?
          AND NOT EXISTS (SELECT 1 FROM board_reply_targets WHERE id=c.id)`).get(entry.replyTo,entry.parent)){
          db.exec("ROLLBACK");return {status:404};
        }
        // Older databases use INTEGER PRIMARY KEY, which can reuse the last deleted ID.
        const result=db.prepare(`INSERT INTO board_entries(id,parent,category,title,body,author,cat,created)
          VALUES(max(?,coalesce((SELECT max(id)+1 FROM board_entries),1),
            coalesce((SELECT max(id)+1 FROM board_recent),1)),?,?,?,?,?,?,?)`)
          .run(entry.created,entry.parent,entry.category,entry.title,entry.body,entry.author,entry.cat,entry.created);
        if(entry.replyTo)db.prepare("INSERT INTO board_reply_targets(id,reply_to) VALUES(?,?)").run(result.lastInsertRowid,entry.replyTo);
        if(entry.photo)db.prepare("INSERT INTO board_photos(id,photo) VALUES(?,?)").run(result.lastInsertRowid,entry.photo);
        db.exec("COMMIT");return {id:Number(result.lastInsertRowid)};
      }catch(error){if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    },
  };
}
