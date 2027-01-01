export function boardRepository(db) {
  if(db?.driver==="dynamodb")return db.board;
  return {
    post:id=>db.prepare("SELECT * FROM board_entries WHERE id=? AND parent IS NULL").get(id),
    comments:id=>db.prepare("SELECT * FROM board_entries WHERE parent=? ORDER BY id").all(id),
    list:(category,before)=>db.prepare(`SELECT p.*,(SELECT count(*) FROM board_entries c WHERE c.parent=p.id) AS replies
      FROM board_entries p WHERE parent IS NULL AND id<? AND (? IS NULL OR category=?) ORDER BY id DESC LIMIT 21`).all(before,category,category),
    create(entry) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const n=db.prepare("SELECT count(*) n FROM board_entries WHERE author=? AND created>?").get(entry.author,entry.created-60000).n;
        if(n>=20){db.exec("ROLLBACK");return {status:429};}
        if(entry.parent&&!db.prepare("SELECT 1 FROM board_entries WHERE id=? AND parent IS NULL").get(entry.parent)){
          db.exec("ROLLBACK");return {status:404};
        }
        const result=db.prepare("INSERT INTO board_entries(parent,category,title,body,author,cat,created) VALUES(?,?,?,?,?,?,?)")
          .run(entry.parent,entry.category,entry.title,entry.body,entry.author,entry.cat,entry.created);
        db.exec("COMMIT");return {id:Number(result.lastInsertRowid)};
      }catch(error){if(db.isTransaction)db.exec("ROLLBACK");throw error;}
    },
  };
}
