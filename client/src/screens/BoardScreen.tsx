import { useEffect, useEffectEvent, useRef, useState } from "react";
import { socket } from "../socket";
import { CatProvider, ReceiverArt } from "../Cats";
import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { cats } from "../../../server/catalog.json";
import "./board.css";

const categories = ["전체", "같이해요", "질문", "잡담", "홍보"];
const authorName = "몰입냥이";
type Entry = { id: number; cat: number; mine: number; writer?: number; created: number; body: string };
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

function projectUrl(value: string) {
  if (!value || /[\s<>"'\\]/.test(value)) return;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (!url.username && !url.password && url.hostname.includes(".") && !url.hostname.endsWith(".")) return url;
  } catch { return; }
}

function PromoShare({ title, body }: { title: string; body: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const text = "📣 몰입캠프 프로젝트 · " + title + "\n\n" + body;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch { setStatus("manual"); }
  }
  async function share() {
    try { await navigator.share({ text }); }
    catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setStatus("manual");
    }
  }
  return <div className="promo-share">
    <div>
      <button type="button" onClick={copy}>홍보 문구 복사</button>
      {typeof navigator.share === "function" && <button type="button" onClick={share}>공유하기 ↗</button>}
    </div>
    {status === "copied" && <small role="status">복사했어요. 단체 채팅방에 붙여 넣어 보세요.</small>}
    {status === "manual" && <textarea aria-label="직접 복사할 홍보 문구" readOnly rows={5}
      onFocus={e => e.target.select()} value={text} />}
  </div>;
}

function ProjectBody({ text }: { text: string }) {
  return <p>{text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) => {
    if (index % 2 === 0) return part;
    const href = part.replace(/[.,!?;:。，]+$/u, "");
    const url = projectUrl(href);
    if (!url) return part;
    return <span key={index}><a href={url.href} target="_blank" rel="noopener noreferrer ugc">{href}</a>{part.slice(href.length)}</span>;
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
  const [team, setTeam] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, reload] = useState(0);
  const thread = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef(false);
  const writing = view === "write";
  const promoting = draftCategory === "홍보";
  const url = promoting ? projectUrl(link.trim()) : undefined;
  const postTitle = (promoting && team.trim() ? "[" + team.trim() + "] " : "") + title.trim();
  const postBody = body.trim() + (url ? "\n\n" + url.href : "");
  const issue = promoting && link.trim() && !url ? "체험 링크를 확인해 주세요. 예시 https://example.com"
    : postTitle.length > 60 ? "팀 이름을 포함한 제목을 60자 이내로 줄여 주세요."
    : postBody.length > 1000 ? "링크를 포함한 소개를 1,000자 이내로 줄여 주세요." : "";
  const canPost = !!title.trim() && !!body.trim() && !issue;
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
  function writePost(group = category) {
    go("forward", () => {
      setDraftCategory(group === "전체" ? "잡담" : group);
      setError(""); change("write");
    });
  }
  function back() {
    if (saving) return;
    if (view === null) return home();
    if (writing && (title.trim() || body.trim() || team.trim() || link.trim()) && !window.confirm("작성 중인 글을 지울까요?")) return;
    go("back", () => {
      change(null); setTitle(""); setBody(""); setError(""); setPost(undefined);
      setTeam(""); setLink("");
    });
  }
  useScreenBack(back);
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
    if (saving || !body.trim() || (writing && !canPost)) return;
    setSaving(true); setError("");
    try {
      const result = await request(writing ? "" : "?id=" + view, writing ? { title: postTitle, body: postBody, category: draftCategory } : { body });
      setTitle(""); setBody("");
      if (writing) {
        setTeam(""); setLink("");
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
      {writing ? <button className="board-action" disabled={saving || !canPost} onClick={submit}>등록</button>
        : view === null ? <button className="board-action" onClick={() => writePost()}>{category === "홍보" ? "＋ 홍보하기" : "＋ 글쓰기"}</button>
        : post && <button className="board-tag" onClick={() => { if (!saving) { filter(post.category); back(); } }}>{post.category}</button>}
    </header>
    {error && <div role="alert">{error} {error === "불러오지 못했어요." && <button onClick={() => reload(v => v + 1)}>다시 시도</button>}</div>}
    <section hidden={view !== null} className="board-feed">
      <Filters value={category} select={filter} />
      <div className="board-scroll" ref={list}>
        {category === "전체" && <button className="project-intro promo-shortcut" onClick={() => writePost("홍보")}>
          <BoardCat index={4} /><span><b>우리 팀 프로젝트 홍보하기</b>소개와 링크로 공유 문구를 만들어요</span><span aria-hidden="true">›</span>
        </button>}
        {category === "홍보" && posts.length > 0 && <div className="project-intro">
          <BoardCat index={4} /><div><b>몰입캠프 팀 프로젝트</b><br />다른 팀의 작품을 써 보고 댓글을 남겨 보세요.</div>
        </div>}
        {posts.map(p => <button key={p.id} className="post-row" onClick={() => openPost(p.id)}>
          <Author item={p} /><span className="board-tag" data-kind={p.category}>{p.category}</span>
          <b>{p.title}</b><span>{p.body}</span><strong>댓글 {p.replies}</strong>
        </button>)}
        {loading ? <p role="status">불러오는 중…</p> : !error && (more ?
          <button className="board-more" onClick={() => setBefore(posts.at(-1)?.id)}>더 보기</button> :
          posts.length < (category === "홍보" ? 1 : 3) && <div className={"board-empty feed-invite" + (posts.length ? " compact" : "")}>
            <BoardCat index={[1, 0, 2, 3, 4][categories.indexOf(category)]} />
            {!posts.length && <h2>{category === "홍보" ? "우리 팀을 소개해요" : "아직 글이 없어요"}</h2>}
            <p>{posts.length && category === "전체" ? "몰캠 친구들에게 어떤 이야기를 들려줄까요?" : prompts[category]}</p>
            <button className="board-action" onClick={() => writePost()}>{category === "홍보" ? "프로젝트 홍보하기" : posts.length ? "새 글 쓰기" : "첫 글 쓰기"}</button>
          </div>)}
      </div>
    </section>
    {writing ? <section className="board-editor board-scroll">
      <h2>{promoting ? "어떤 프로젝트를 만들었나요?" : "어떤 이야기인가요?"}</h2>
      <Filters writing value={draftCategory} select={setDraftCategory} />
      {promoting && <label className="post-field">
        <span>팀 이름 <small>선택</small></span>
        <input disabled={saving} aria-label="팀 이름" maxLength={40} placeholder="예) 3분반 산책팀"
          value={team} onChange={e => setTeam(e.target.value)} />
      </label>}
      <label className="post-field">
        <span>{promoting ? "프로젝트 이름" : "제목"} <small>{postTitle.length} / 60</small></span>
        <textarea rows={1} disabled={saving} aria-label={promoting ? "프로젝트 이름" : "제목"} maxLength={60} placeholder={promoting ? "예) 캠퍼스 산책 지도" : "제목을 적어 주세요"}
          value={title} onChange={e => setTitle(e.target.value.replace(/[\r\n]+/g, " "))} />
      </label>
      <label className="post-field post-content">
        <span>{promoting ? "프로젝트 소개" : "내용"} <small>{postBody.length} / 1000</small></span>
        <textarea disabled={saving} aria-label={promoting ? "프로젝트 소개" : "내용"} maxLength={1000} placeholder={promoting
          ? "어떤 기능을 써 보면 좋을까요?\n예) 쉬는 시간에 걷기 좋은 10분 코스를 추천해 드려요."
          : "몰캠 친구들에게 하고 싶은 이야기를 적어 주세요."} value={body} onChange={e => setBody(e.target.value)} />
      </label>
      {promoting && <label className="post-field">
        <span>체험 · 시연 링크 <small>선택</small></span>
        <input disabled={saving} aria-label="체험 · 시연 링크" type="url" maxLength={1000}
          autoCapitalize="none" spellCheck={false} placeholder="https://example.com"
          value={link} onChange={e => setLink(e.target.value)} />
      </label>}
      {issue && <small role="alert">{issue}</small>}
      {promoting && canPost && <PromoShare key={postTitle + "\n" + postBody} title={postTitle} body={postBody} />}
      <p>{alias !== undefined && <BoardCat index={alias} />}<span>공개 별명 · {authorName}<br />개인정보는 적지 말아 주세요.</span></p>
    </section> : view !== null && (post ? <>
      <div className="board-scroll thread" ref={thread}>
        <Author item={post} /><h2>{post.title}</h2>
        {post.category === "홍보" ? <>
          <ProjectBody text={post.body} />
          <PromoShare title={post.title} body={post.body} />
        </> : <p>{post.body}</p>}
        <h3>댓글 {post.comments.length}</h3>
        {post.comments.map(reply => <article key={reply.id}>
          <Author item={reply} /><p>{reply.body}</p>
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
