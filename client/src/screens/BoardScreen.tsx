import { useEffect, useEffectEvent, useRef, useState } from "react";
import { socket } from "../socket";
import { CatProvider, ReceiverArt } from "../Cats";
import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { cats, boardReactions, boardReactionLimit } from "../../../server/catalog.json";
import "./board.css";

const categories = ["전체", "같이해요", "질문", "잡담", "홍보"];
const authorName = "몰입냥이";
// 목록에서는 개수만 오고, 글을 열면 내가 단 이모지인지(mine)도 함께 온다.
type Reaction = { emoji: string; count: number; mine?: number };
type Entry = { id: number; cat: number; mine: number; writer?: number; created: number; body: string; reactions: Reaction[] };
type Post = Entry & { category: string; title: string; replies: number; comments: Entry[] };
type Feed = { cat: number; posts: Post[]; more: boolean };
const endpoint = "/api/auth/board";

async function request(path: string, payload?: object) {
  const response = await fetch(endpoint + path, {
    signal: AbortSignal.timeout(10000),
    ...(payload && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function age(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return minutes + "분 전";
  if (minutes < 1440) return Math.floor(minutes / 60) + "시간 전";
  return new Date(time).toLocaleDateString("ko-KR");
}

export function BoardCat({ index }: { index: number }) {
  return <span className="album-face board-face" style={{ background: cats[index][2] }} aria-hidden="true">
    <CatProvider pair={index}><ReceiverArt /></CatProvider>
  </span>;
}

function Author({ item }: { item: Entry }) {
  return <span className="post-author"><BoardCat index={item.cat} />
    {authorName}{item.mine ? " (나)" : ""}{item.writer ? " · 글쓴이" : ""} · {age(item.created)}
  </span>;
}

function toggled(reactions: Reaction[], emoji: string, on: boolean) {
  return boardReactions.flatMap(([key]) => {
    const old = reactions.find(r => r.emoji === key) ?? { emoji: key, count: 0, mine: 0 };
    const next = key === emoji && !!old.mine !== on ? { ...old, count: old.count + (on ? 1 : -1), mine: Number(on) } : old;
    return next.count > 0 ? [next] : [];
  });
}

function ReactionSummary({ reactions }: { reactions: Reaction[] }) {
  const total = reactions.reduce((sum, r) => sum + r.count, 0);
  if (!total) return null;
  const top = [...reactions].sort((a, b) => b.count - a.count).slice(0, 3);
  return <span className="reaction-summary">
    <span>{top.map(r => boardReactions.find(([key]) => key === r.emoji)?.[1])}</span>{total}
  </span>;
}

function Reactions({ item, react }: { item: Entry; react: (item: Entry, emoji: string, on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const mine = item.reactions.filter(r => r.mine).map(r => r.emoji);
  const full = mine.length >= boardReactionLimit;
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!bar.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function button([key, symbol, label]: string[], count?: number) {
    const on = mine.includes(key);
    return <button type="button" key={key} aria-pressed={on} disabled={full && !on}
      aria-label={label + (count ? " " + count + "명" : "")} onClick={() => react(item, key, !on)}>
      <span aria-hidden="true">{symbol}</span>{count}
    </button>;
  }
  return <div className="reactions" ref={bar} onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    {boardReactions.map(choice => {
      const count = item.reactions.find(r => r.emoji === choice[0])?.count;
      return count ? button(choice, count) : null;
    })}
    <button type="button" className="reaction-add" aria-label="이모지 달기" aria-expanded={open}
      onClick={() => setOpen(v => !v)}><span aria-hidden="true">☺</span>＋</button>
    {open && <div className="board-emoji-picker" role="group" aria-label="이모지 고르기">
      {boardReactions.map(choice => button(choice))}
      {full && <small>{boardReactionLimit}개까지 달 수 있어요</small>}
    </div>}
  </div>;
}

function ProjectBody({ text }: { text: string }) {
  return <p>{text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) => {
    if (index % 2 === 0) return part;
    const href = part.replace(/[.,!?;:。，]+$/u, "");
    try {
      const url = new URL(href);
      if (url.username || url.password) return part;
      return <span key={index}><a href={url.href} target="_blank" rel="noopener noreferrer ugc">{href}</a>{part.slice(href.length)}</span>;
    } catch { return part; }
  })}</p>;
}

function Filters({ value, select, writing = false }: { value: string; select: (s: string) => void; writing?: boolean }) {
  return <nav aria-label="게시글 분류">{categories.slice(writing ? 1 : 0).map(c =>
    <button type="button" key={c} data-kind={c} aria-pressed={value === c} onClick={() => select(c)}>{c}</button>)}</nav>;
}

const prompts: Record<string, string> = {
  전체: "몰캠 친구들에게 첫 이야기를 들려주세요.",
  같이해요: "같이 밥 먹거나 산책할 친구를 찾아보세요.",
  질문: "막힌 코드부터 캠퍼스 생활까지 물어보세요.",
  잡담: "오늘 있었던 소소한 일을 들려주세요.",
  홍보: "몰입캠프에서 만든 프로젝트와 체험 링크를 공유해 주세요.",
};

export function BoardScreen({ home }: { home: () => void }) {
  const [alias, setAlias] = useState<number>();
  const [category, select] = useState("전체");
  const [view, change] = useState<number | "write" | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [more, setMore] = useState(false);
  const [post, setPost] = useState<Post>();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [draftCategory, setDraftCategory] = useState("잡담");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, reload] = useState(0);
  const thread = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef(false);
  const writing = view === "write";
  const promoting = draftCategory === "홍보";
  const drafts = useRef(new Map<number, string>());
  function updateComment(text: string) {
    if (typeof view !== "number") return;
    setBody(text);
    const key = "flowcat.comment." + view;
    if (text) drafts.current.set(view, text);
    else drafts.current.delete(view);
    try {
      if (text) sessionStorage.setItem(key, text);
      else sessionStorage.removeItem(key);
    } catch { /* The in-memory draft still survives navigation within the board. */ }
  }
  function openPost(id: number) {
    let draft = drafts.current.get(id) ?? "";
    try { draft = sessionStorage.getItem("flowcat.comment." + id) ?? draft; } catch { /* Storage unavailable */ }
    go("forward", () => { setBody(draft); change(id); });
  }
  function writePost() {
    go("forward", () => {
      setDraftCategory(category === "전체" ? "잡담" : category);
      setError(""); change("write");
    });
  }
  function back() {
    if (saving) return;
    if (view === null) return home();
    if (writing && (title.trim() || body.trim()) && !window.confirm("작성 중인 글을 지울까요?")) return;
    go("back", () => {
      change(null); setTitle(""); setBody(""); setError(""); setPost(undefined);
    });
  }
  useScreenBack(back);
  const sending = useRef(Promise.resolve());
  const unsent = useRef(0);
  function react(item: Entry, emoji: string, on: boolean) {
    if (!post) return;
    const postId = post.id;
    function show(change: (reactions: Reaction[]) => Reaction[]) {
      function patch<T extends Entry>(entry: T): T {
        return entry.id === item.id ? { ...entry, reactions: change(entry.reactions) } : entry;
      }
      setPost(now => now?.id === postId ? { ...patch(now), comments: now.comments.map(patch) } : now);
    }
    setError("");
    show(reactions => toggled(reactions, emoji, on));
    // 연달아 눌러도 누른 순서대로 저장하고, 마지막 응답만 화면에 맞춘다.
    unsent.current++;
    sending.current = sending.current.then(async () => {
      try {
        const saved: Entry = await request("?id=" + postId, { entry: item.id, reaction: emoji, on });
        if (unsent.current === 1) show(() => saved.reactions);
        if (item.id === postId) setPosts(items => items.map(p => p.id === postId ? { ...p, reactions: saved.reactions } : p));
      } catch (e) {
        show(reactions => toggled(reactions, emoji, !on));
        setError(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : "이모지를 저장하지 못했어요. 다시 시도해 주세요.");
      } finally { unsent.current--; }
    });
  }
  const [before, setBefore] = useState<number>();
  const loadedPage = useRef<number>(undefined);
  const refreshDue = useRef(false);
  const newestId = useEffectEvent(() => posts[0]?.id);
  useEffect(() => {
    if (writing) return;
    let active = true;
    let busy = false;
    let retry: number | undefined;
    const params = new URLSearchParams();
    if (category !== "전체") params.set("category", category);

    async function load(older?: number, background = false) {
      busy = true;
      if (!older) refreshDue.current = false;
      if (!background) { setLoading(true); setError(""); }
      try {
        if (view) {
          const detail = await request("?id=" + view);
          if (active) setPost(detail);
          return;
        }
        const newest = newestId();
        const query = new URLSearchParams(params);
        if (older) query.set("before", String(older));
        const fresh: Post[] = [];
        // A suspended tab may have missed more than one page of new posts.
        while (active) {
          const feed: Feed = await request("?" + query);
          if (!active) return;
          fresh.push(...feed.posts);
          const last = feed.posts.at(-1);
          if (!older && newest && last && last.id > newest && feed.more) {
            query.set("before", String(last.id));
            continue;
          }
          if (older) loadedPage.current = older;
          if (older || !newest) setMore(feed.more);
          setAlias(feed.cat);
          setPosts(prev => {
            if (older) return [...prev, ...fresh];
            const oldest = fresh.at(-1)?.id;
            return oldest ? [...fresh, ...prev.filter(p => p.id < oldest)] : prev;
          });
          if (!background || !newest) setError("");
          break;
        }
      } catch {
        if (!active) return;
        if (background) retry = window.setTimeout(refresh, 5000);
        else setError("불러오지 못했어요.");
      } finally {
        busy = false;
        if (active && !background) setLoading(false);
        if (active && refreshDue.current) refresh();
      }
    }
    function refresh() {
      if (!active || document.hidden) return;
      if (busy) { refreshDue.current = true; return; }
      window.clearTimeout(retry);
      void load(undefined, true);
    }
    function onEvent(event: string, post: { category: string }) {
      if (event === "board_post" && (category === "전체" || category === post.category)) refresh();
    }
    if (view === null) {
      socket.onAny(onEvent);
      socket.on("connect", refresh);
      document.addEventListener("visibilitychange", refresh);
    }
    const older = before && loadedPage.current !== before ? before : undefined;
    void load(older, view === null && !older && !!newestId());
    return () => {
      active = false;
      if (view === null && (busy || retry !== undefined)) refreshDue.current = true;
      window.clearTimeout(retry);
      socket.offAny(onEvent);
      socket.off("connect", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [view, category, revision, before, writing]);
  useEffect(() => {
    if (post && bottom.current && thread.current) {
      thread.current.scrollTop = thread.current.scrollHeight;
      bottom.current = false;
    }
  }, [post]);
  function filter(c: string) {
    loadedPage.current = undefined;
    select(c); setBefore(undefined); setPosts([]); setMore(false); reload(v => v + 1);
    list.current?.scrollTo(0, 0);
  }
  async function submit() {
    if (saving || !body.trim() || (writing && !title.trim())) return;
    setSaving(true); setError("");
    try {
      const result = await request(writing ? "" : "?id=" + view, writing ? { title, body, category: draftCategory } : { body });
      setTitle(""); setBody("");
      if (writing) {
        filter(promoting ? "홍보" : "전체");
        change(result.id);
      } else {
        updateComment("");
        bottom.current = true;
        setPosts(items => items.map(item => item.id === view ? { ...item, replies: item.replies + 1 } : item));
        reload(v => v + 1);
      }
    } catch (e) {
      setError(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : "등록하지 못했어요. 다시 시도해 주세요.");
    } finally { setSaving(false); }
  }
  return <main className="community">
    <header>
      <button aria-label="뒤로 가기" disabled={saving} onClick={back}>←</button>
      <h1>{writing ? promoting ? "홍보 글쓰기" : "글쓰기" : "몰캠 게시판"}</h1>
      {writing ? <button className="board-action" disabled={saving || !title.trim() || !body.trim()} onClick={submit}>등록</button>
        : view === null ? <button className="board-action" onClick={writePost}>{category === "홍보" ? "＋ 홍보하기" : "＋ 글쓰기"}</button>
        : post && <button className="board-tag" onClick={() => { if (!saving) { filter(post.category); back(); } }}>{post.category}</button>}
    </header>
    {error && <div role="alert">{error} {error === "불러오지 못했어요." && <button onClick={() => reload(v => v + 1)}>다시 시도</button>}</div>}
    <section hidden={view !== null} className="board-feed">
      <Filters value={category} select={filter} />
      <div className="board-scroll" ref={list}>
        {category === "홍보" && posts.length > 0 && <div className="project-intro">
          <BoardCat index={4} /><div><b>몰입캠프 팀 프로젝트</b><br />다른 팀의 작품을 써 보고 댓글을 남겨 보세요.</div>
        </div>}
        {posts.map(p => <button key={p.id} className="post-row" onClick={() => openPost(p.id)}>
          <Author item={p} /><span className="board-tag" data-kind={p.category}>{p.category}</span>
          <b>{p.title}</b><span>{p.body}</span><strong><ReactionSummary reactions={p.reactions} />댓글 {p.replies}</strong>
        </button>)}
        {loading ? <p role="status">불러오는 중…</p> : !error && (more ?
          <button className="board-more" onClick={() => setBefore(posts.at(-1)?.id)}>더 보기</button> :
          posts.length < (category === "홍보" ? 1 : 3) && <div className={"board-empty feed-invite" + (posts.length ? " compact" : "")}>
            <BoardCat index={[1, 0, 2, 3, 4][categories.indexOf(category)]} />
            {!posts.length && <h2>{category === "홍보" ? "우리 팀을 소개해요" : "아직 글이 없어요"}</h2>}
            <p>{posts.length && category === "전체" ? "몰캠 친구들에게 어떤 이야기를 들려줄까요?" : prompts[category]}</p>
            <button className="board-action" onClick={writePost}>{category === "홍보" ? "프로젝트 홍보하기" : posts.length ? "새 글 쓰기" : "첫 글 쓰기"}</button>
          </div>)}
      </div>
    </section>
    {writing ? <section className="board-editor board-scroll">
      <h2>{promoting ? "어떤 프로젝트를 만들었나요?" : "어떤 이야기인가요?"}</h2>
      <Filters writing value={draftCategory} select={setDraftCategory} />
      <label className="post-field">
        <span>제목 <small>{title.length} / 60</small></span>
        <textarea rows={1} disabled={saving} aria-label="제목" maxLength={60} placeholder={promoting ? "[팀 이름] 프로젝트 이름" : "제목을 적어 주세요"}
          value={title} onChange={e => setTitle(e.target.value.replace(/[\r\n]+/g, " "))} />
      </label>
      <label className="post-field post-content">
        <span>내용 <small>{body.length} / 1000</small></span>
        <textarea disabled={saving} aria-label="내용" maxLength={1000} placeholder={promoting
          ? "프로젝트와 추천 기능을 소개해 주세요.\n\n체험 링크나 시연 영상 주소를 https://로 시작해 적으면 바로 열 수 있어요."
          : "몰캠 친구들에게 하고 싶은 이야기를 적어 주세요."} value={body} onChange={e => setBody(e.target.value)} />
      </label>
      <p>{alias !== undefined && <BoardCat index={alias} />}<span>공개 별명 · {authorName}<br />개인정보는 적지 말아 주세요.</span></p>
    </section> : view !== null && (post ? <>
      <div className="board-scroll thread" ref={thread}>
        <Author item={post} /><h2>{post.title}</h2>
        {post.category === "홍보" ? <ProjectBody text={post.body} /> : <p>{post.body}</p>}
        <Reactions key={post.id} item={post} react={react} />
        <h3>댓글 {post.comments.length}</h3>
        {post.comments.map(reply => <article key={reply.id}>
          <Author item={reply} /><p>{reply.body}</p>
          <Reactions item={reply} react={react} />
        </article>)}
        {!post.comments.length && <div className="board-empty"><BoardCat index={1} />첫 댓글을 남겨 보세요!</div>}
      </div>
      <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <div className="comment-draft">
          <textarea rows={1} readOnly={saving} aria-label="댓글" placeholder="댓글을 적어 주세요" maxLength={200}
            value={body} onChange={e => updateComment(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }} />
          {body && <small>{body.length} / 200</small>}
        </div>
        <button disabled={!body.trim() || saving}>등록</button>
      </form>
    </> : !error && <p role="status">불러오는 중…</p>)}
  </main>;
}
