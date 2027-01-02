export function boardRepository(db) {
  if(db?.driver==="dynamodb")return db.board;
  return {
    post:id=>db.prepare("SELECT * FROM board_entries WHERE id=? AND parent IS NULL").get(id),
    comments:id=>db.prepare("SELECT * FROM board_entries WHERE parent=? ORDER BY id").all(id),
    list:(category,before)=>db.prepare(`SELECT p.*,(SELECT count(*) FROM board_entries c WHERE c.parent=p.id) AS replies
      FROM board_entries p WHERE parent IS NULL AND id<? AND (? IS NULL OR category=?) ORDER BY id DESC LIMIT 21`).all(before,category,category),
    change({id,commentId,owner,action,title,body,category}) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const post=db.prepare("SELECT author,category FROM board_entries WHERE id=? AND parent IS NULL").get(id);
        const target=commentId?db.prepare("SELECT author FROM board_entries WHERE id=? AND parent=?").get(commentId,id):post;
        if(!post||!target||target.author!==owner){
          db.exec("ROLLBACK");
          return {status:!post||!target?404:403};
        }
        if(action==="delete"){
          // Keep the rate limit intact even when a post and its replies are removed.
          db.prepare("INSERT INTO board_recent SELECT id,author,created FROM board_entries WHERE (id=? OR parent=?) AND created>?")
            .run(commentId??id,commentId??id,Date.now()-60000);
          db.prepare("DELETE FROM board_entries WHERE id=? AND author=?").run(commentId??id,owner);
        }else if(commentId){
          db.prepare("UPDATE board_entries SET body=? WHERE id=? AND parent=? AND author=?").run(body,commentId,id,owner);
        }else{
          db.prepare("UPDATE board_entries SET title=?,body=?,category=? WHERE id=? AND author=?").run(title,body,category,id,owner);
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
        // Older databases use INTEGER PRIMARY KEY, which can reuse the last deleted ID.
        const result=db.prepare(`INSERT INTO board_entries(id,parent,category,title,body,author,cat,created)
          VALUES(max(?,coalesce((SELECT max(id)+1 FROM board_entries),1),
            coalesce((SELECT max(id)+1 FROM board_recent),1)),?,?,?,?,?,?,?)`)
          .run(entry.created,entry.parent,entry.category,entry.title,entry.body,entry.author,entry.cat,entry.created);
        db.exec("COMMIT");return {id:Number(result.lastInsertRowid)};
      }catch(error){if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    },
  };
}
