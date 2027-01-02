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
    post:id=>withReactions(db.prepare("SELECT * FROM board_entries WHERE id=? AND parent IS NULL").all(id))[0],
    comments:id=>withReactions(db.prepare("SELECT * FROM board_entries WHERE parent=? ORDER BY id").all(id)),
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
    list:(category,before)=>withReactions(db.prepare(`SELECT p.*,(SELECT count(*) FROM board_entries c WHERE c.parent=p.id) AS replies
      FROM board_entries p WHERE parent IS NULL AND id<? AND (? IS NULL OR category=?) ORDER BY id DESC LIMIT 21`).all(before,category,category)),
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
