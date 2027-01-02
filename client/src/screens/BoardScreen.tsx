import { useEffect, useLayoutEffect, useEffectEvent, useRef, useState } from "react";
import { socket } from "../socket";
import { CatProvider, ReceiverArt, CatArt } from "../Cats";
import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { cats, boardReactions, boardReactionLimit } from "../../../server/catalog.json";
import "./board.css";

const defaultCategory = "홍보";
const categoryCats: Record<string, number> = { 홍보: 4, 전체: 1, 같이해요: 0, 질문: 2, 잡담: 3 };
const categories = Object.keys(categoryCats);
const writingCategories = categories.filter(c => c !== "전체");
const authorName = "몰입냥이";
// 목록에서는 개수만 오고, 글을 열면 내가 단 이모지인지(mine)도 함께 온다.
type Reaction = { emoji: string; count: number; mine?: number };
type Entry = { replyTo?: number; id: number; cat: number; mine: number; writer?: number; anonymousNo?: number; created: number; body: string; reactions: Reaction[] };
type Post = Entry & { photo?: string; hasPhoto?: boolean; category: string; title: string; replies: number; comments: Entry[] };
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
    <span className="author-label">
      <span>{item.writer ? <b className="writer-badge">글쓴이</b> : item.anonymousNo ? "익명 " + item.anonymousNo : authorName}
        {!!item.mine && " (나)"}</span>
      <time dateTime={new Date(item.created).toISOString()}>{age(item.created)}</time>
    </span>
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
  const [above, setAbove] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  // Reserve room in the thread, including when the keyboard reduces its height.
  useLayoutEffect(() => {
    const row = bar.current, menu = picker.current;
    const thread = row?.closest(".thread");
    if (!open || !row || !menu || !thread) return;
    function fit() {
      if (!row || !menu || !thread) return;
      const bounds = thread.getBoundingClientRect();
      const buttons = row.querySelector(".reaction-buttons")!.getBoundingClientRect();
      const below = bounds.bottom - buttons.bottom;
      setAbove(below < menu.offsetHeight + 8 && buttons.top - bounds.top > below);
    }
    const observer = new ResizeObserver(() => {
      fit();
      row.scrollIntoView({ block: "nearest" });
    });
    observer.observe(thread);
    observer.observe(menu);
    fit();
    return () => observer.disconnect();
  }, [open]);
  const mine = item.reactions.filter(r => r.mine).map(r => r.emoji);
  const full = mine.length >= boardReactionLimit;
  useLayoutEffect(() => {
    if (open) bar.current?.scrollIntoView({block:"nearest"});
  }, [open, above, full]);
  useEffect(() => {
    if (!open) return;
    function outside(event: MouseEvent) {
      if (bar.current && !event.composedPath().includes(bar.current)) setOpen(false);
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [open]);
  function button([key, symbol, label]: string[], count?: number) {
    const on = mine.includes(key);
    return <button type="button" key={key} aria-pressed={on} disabled={full && !on}
      aria-label={label + (count ? " " + count + "명" : "")} onClick={() => react(item, key, !on)}>
      <span aria-hidden="true">{symbol}</span>{count}
    </button>;
  }
  return <div className="reactions" ref={bar} onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    <div className="reaction-buttons">
    {boardReactions.map(choice => {
      const count = item.reactions.find(r => r.emoji === choice[0])?.count;
      return count ? button(choice, count) : null;
    })}
    <button type="button" className="reaction-add" aria-label="이모지 달기" aria-expanded={open}
      onClick={() => setOpen(v => !v)}><span aria-hidden="true">☺</span>＋</button>
    </div>
    {open && <div ref={picker} data-above={above} className="board-emoji-picker" role="group" aria-label="이모지 고르기">
      {boardReactions.map(choice => button(choice))}
      {full && <small>{boardReactionLimit}개까지 달 수 있어요</small>}
    </div>}
  </div>;
}

function projectUrl(value: string) {
  if (!value || /[\s<>"'\\]/.test(value)) return;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (!url.username && !url.password && url.hostname.includes(".") && !url.hostname.endsWith(".")) return url;
  } catch { return; }
}

function BoardIcon({ name }: { name: "edit" | "delete" | "photo" | "comment" }) {
  const paths = {
    comment: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
    edit: "M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4",
    delete: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7m4-7v7",
    photo: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2 M3 17l6-6 5 5 3-3 4 4 M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  };
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

async function preparePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15 * 1024 ** 2)
    throw new Error("15MB 이하의 JPG, PNG, WebP 사진을 선택해 주세요.");
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    for (const edge of [1600, 1200, 900, 640, 480]) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL("image/jpeg", 0.83);
      if (photo.startsWith("data:image/jpeg;") && photo.length <= 380000) return photo;
    }
    throw new Error("사진 크기를 줄여 다시 시도해 주세요.");
  } finally { URL.revokeObjectURL(image.src); }
}

function splitProject(body: string) {
  const suffix = body.match(/\n\n(https?:\/\/\S+)$/);
  if (!suffix) return { text: body };
  const url = projectUrl(suffix[1]);
  return url?.href === suffix[1] ? { text: body.slice(0, suffix.index), url } : { text: body };
}

function ProjectBody({ body }: { body: string }) {
  const { text, url: demo } = splitProject(body);
  return <p>{text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) => {
    if (index % 2 === 0) return part;
    const href = part.replace(/[.,!?;:。，]+$/u, "");
    const url = projectUrl(href);
    if (!url) return part;
    return <span key={index}><a href={url.href} target="_blank" rel="noopener noreferrer ugc">{href}</a>{part.slice(href.length)}</span>;
  })}{demo && <a className="project-demo" href={demo.href} target="_blank" rel="noopener noreferrer ugc">
    프로젝트 체험하기 ↗ <small>{demo.hostname}</small>
  </a>}</p>;
}

function groupComments(comments: Entry[]) {
  const groups = new Map<number, { original?: Entry; replies: Entry[] }>();
  for (const item of comments) {
    const id = item.replyTo ?? item.id;
    if (!groups.has(id)) groups.set(id, { replies: [] });
    const group = groups.get(id)!;
    if (item.replyTo) group.replies.push(item);
    else group.original = item;
  }
  return Array.from(groups, ([id, group]) => ({ id, ...group }));
}

const categoryIcons: Record<string, string> = {
  홍보: "M4 8h4l10-4v15L8 15H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2ZM8 8v7m-3 0 1 6h4l-1-5m12-6v3",
  전체: "M4 3h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  같이해요: "M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20q0-6 8-6t8 6M17 5a3.5 3.5 0 0 1 0 7m2 3q3 1 3 5",
  질문: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.2Q12 12.5 12 14m0 3v.2",
  잡담: "M21 11c0 5-4 8-9 8l-3-.4L4 21l1-5a8 8 0 0 1-2-5c0-5 4-8 9-8s9 3 9 8ZM8 11h.2m3.8 0h.2m3.8 0h.2",
};

function Filters({ value, select, writing = false, icons = false }: { value: string; select: (s: string) => void; writing?: boolean; icons?: boolean }) {
  return <nav aria-label={writing ? "작성할 글의 분류" : "게시판 이동"}>{(writing ? writingCategories : categories).map(c =>
    <button type="button" key={c} data-kind={c} aria-pressed={value === c} onClick={() => select(c)}>
      {icons && <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={categoryIcons[c]} /></svg>}
      {c}
    </button>)}</nav>;
}

const prompts: Record<string, string> = {
  전체: "몰캠 친구들에게 첫 이야기를 들려주세요.",
  같이해요: "같이 밥 먹거나 산책할 친구를 찾아보세요.",
  질문: "막힌 코드부터 캠퍼스 생활까지 물어보세요.",
  잡담: "오늘 있었던 소소한 일을 들려주세요.",
  홍보: "몰입캠프에서 만든 프로젝트 이름과 TMI를 들려주세요.",
};

export type BoardDraft = Pick<Post, "category" | "title" | "body">;

export function BoardScreen({ home, initialDraft }: { home: () => void; initialDraft?: BoardDraft }) {
  const [wide, setWide] = useState(() => matchMedia("(min-width: 960px)").matches);
  useEffect(() => {
    const media = matchMedia("(min-width: 960px)");
    const resize = () => setWide(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  const [alias, setAlias] = useState<number>();
  const [category, select] = useState(initialDraft?.category ?? defaultCategory);
  const [view, change] = useState<number | "write" | null>(initialDraft ? "write" : null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [more, setMore] = useState(false);
  const [post, setPost] = useState<Post>();
  const [editingReply, editReply] = useState<{ id: number; text: string; composing?: boolean }>();
  const newReply = useRef<number | undefined>(undefined);
  const [deleting, setDeleting] = useState<Entry>();
  const confirmDelete = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(initialDraft?.title ?? "");
  const [body, setBody] = useState(initialDraft?.body ?? "");
  const [draftCategory, setDraftCategory] = useState(initialDraft?.category ?? defaultCategory);
  const [photo, setPhoto] = useState<string>();
  const photoInput = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  async function attach(file: File) {
    setProcessing(true); setError("");
    try { setPhoto(await preparePhoto(file)); }
    catch (e) { setError(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : "사진을 읽지 못했어요. 다른 사진을 골라 주세요."); }
    finally { setProcessing(false); }
  }
  const [link, setLink] = useState("");
  const [feedError, setFeedError] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, reload] = useState(0);
  const thread = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef(false);
  const viewer = useRef<HTMLDialogElement>(null);
  const cancelReply = useRef<HTMLDialogElement>(null);
  const afterDiscard = useRef<(() => void) | undefined>(undefined);
  const [zoomed, setZoomed] = useState(false);
  const pan = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = pan.current;
    if (box && zoomed) box.scrollTo((box.scrollWidth - box.clientWidth) / 2, (box.scrollHeight - box.clientHeight) / 2);
  }, [zoomed]);
  const writing = view === "write";
  const editingPost = writing && !!post;
  const promoting = draftCategory === "홍보";
  const url = promoting ? projectUrl(link.trim()) : undefined;
  const postTitle = title.trim();
  const postBody = body.trim() + (url ? "\n\n" + url.href : "");
  const issue = promoting && link.trim() && !url ? "체험 링크를 확인해 주세요. 예시 https://example.com"
    : postBody.length > 1000 ? "링크를 포함한 내용을 1,000자 이내로 줄여 주세요." : "";
  const missing = !postTitle ? (promoting ? "프로젝트 이름" : "제목") : !body.trim() ? (promoting ? "TMI" : "내용") : "";
  const canPost = !processing && !missing && !issue;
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
  function restoreComment(id: number) {
    let draft = drafts.current.get(id) ?? "";
    try { draft = sessionStorage.getItem("flowcat.comment." + id) ?? draft; } catch { /* Storage unavailable */ }
    setBody(draft);
  }
  function openPost(id: number) {
    if (saving || processing || writing || view === id) return;
    const open = () => {
      setPost(undefined); setError(""); restoreComment(id); change(id);
    };
    if (wide) leaveReply(open);
    else go("forward", open);
  }
  function editPost(item: Post) {
    const promo = item.category === "홍보";
    const project = promo ? splitProject(item.body) : undefined;
    setPhoto(item.photo); setTitle(item.title);
    setLink(project?.url?.href ?? "");
    setBody(project?.text ?? item.body);
    setDraftCategory(item.category);
    setError(""); change("write");
  }
  function leaveEditor(id: number) {
    setPhoto(undefined);
    setTitle(""); setLink(""); setError("");
    restoreComment(id); change(id);
  }
  function writePost(group = category) {
    go("forward", () => {
      setPost(undefined); setBody("");
      setDraftCategory(group === "전체" ? defaultCategory : group);
      setError(""); change("write");
    });
  }
  function canLeaveEditor() {
    if (!writing) return true;
    if (!post) return !(photo || postTitle || body.trim() || link.trim()) || window.confirm("작성 중인 글을 지울까요?");
    const original = post.category === "홍보" ? splitProject(post.body) : undefined;
    const changed = photo !== post.photo || title !== post.title || body !== (original?.text ?? post.body) ||
      link !== (original?.url?.href ?? "") || draftCategory !== post.category;
    return !changed || window.confirm("수정한 내용을 저장하지 않고 이동할까요?");
  }
  function leaveReply(next?: () => void) {
    if (editingReply) {
      const original = editingReply.composing ? "" : post?.comments.find(c => c.id === editingReply.id)?.body;
      if (editingReply.text !== original) {
        afterDiscard.current = next;
        cancelReply.current?.showModal();
        return;
      }
      editReply(undefined);
      setError("");
    }
    next?.();
  }
  function navigateBoard(next: () => void) {
    if (!canLeaveEditor()) return;
    setPhoto(undefined); setTitle(""); setLink("");
    leaveReply(next);
  }
  function back() {
    if (saving || processing) return;
    if (viewer.current?.open) return viewer.current.close();
    if (cancelReply.current?.open) return cancelReply.current.close();
    if (deleting) { confirmDelete.current?.close(); return; }
    if (editingReply) return leaveReply();
    if (!canLeaveEditor()) return;
    if (writing && post) {
      leaveEditor(post.id);
      return;
    }
    if (view === null || (wide && !writing)) return home();
    go("back", () => {
      setPhoto(undefined); change(null); setTitle(""); setBody(""); setError(""); setPost(undefined);
      setLink("");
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
  useEffect(() => {
    if (wide && view === null && posts.length) {
      restoreComment(posts[0].id);
      change(posts[0].id);
    }
  }, [wide, view, posts]);

  useEffect(() => {
    if (typeof view !== "number") return;
    let active = true;
    request("?id=" + view).then(detail => {
      if (active) setPost(detail);
    }).catch(() => {
      if (active) setError("불러오지 못했어요.");
    });
    return () => { active = false; };
  }, [view, revision]);

  const showFeed = !writing && (wide || view === null);
  const oldestId = useEffectEvent(() => posts.at(-1)?.id);
  useEffect(() => {
    if (!showFeed) return;
    let active = true;
    let busy = false;
    let retry: number | undefined;
    const params = new URLSearchParams();
    if (category !== "전체") params.set("category", category);

    async function load(older?: number, background = false) {
      busy = true;
      if (!older) refreshDue.current = false;
      if (!background) { setLoading(true); setFeedError(false); }
      try {
        const oldest = oldestId();
        const query = new URLSearchParams(params);
        if (older) query.set("before", String(older));
        const fresh: Post[] = [];
        // Reconcile edits, moves and deletions across all pages already on screen.
        while (active) {
          const feed: Feed = await request("?" + query);
          if (!active) return;
          fresh.push(...feed.posts);
          const last = feed.posts.at(-1);
          if (!older && oldest && last && last.id > oldest && feed.more) {
            query.set("before", String(last.id));
            continue;
          }
          if (older) loadedPage.current = older;
          setMore(feed.more);
          setAlias(feed.cat);
          setPosts(prev => older ? [...prev, ...fresh] : fresh);
          setFeedError(false);
          break;
        }
      } catch {
        if (!active) return;
        if (background) retry = window.setTimeout(refresh, 5000);
        else setFeedError(true);
      } finally {
        busy = false;
        if (active) setLoading(false);
        if (active && refreshDue.current) refresh();
      }
    }
    function refresh() {
      if (!active || document.hidden) return;
      if (busy) { refreshDue.current = true; return; }
      window.clearTimeout(retry);
      void load(undefined, true);
    }
    function onEvent(event: string, post: { category: string; previous?: string }) {
      if (event === "board_post" && (category === "전체" || category === post.category || category === post.previous)) refresh();
    }
    socket.onAny(onEvent);
    socket.on("connect", refresh);
    document.addEventListener("visibilitychange", refresh);
    const older = before && loadedPage.current !== before ? before : undefined;
    void load(older, !older && !!oldestId());
    return () => {
      active = false;
      if (busy || retry !== undefined) refreshDue.current = true;
      window.clearTimeout(retry);
      socket.offAny(onEvent);
      socket.off("connect", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [showFeed, category, revision, before]);
  useEffect(() => {
    if (post && newReply.current) {
      const row = thread.current?.querySelector('[data-comment="' + newReply.current + '"]');
      if (row) {
        row.scrollIntoView({ block: "nearest" });
        newReply.current = undefined;
      }
    }
    if (post && bottom.current && thread.current) {
      thread.current.scrollTop = thread.current.scrollHeight;
      bottom.current = false;
    }
  }, [post]);
  function filter(c: string) {
    change(null); setPost(undefined); setBody(""); setError("");
    loadedPage.current = undefined;
    select(c); setBefore(undefined); setPosts([]); setMore(false); reload(v => v + 1);
    list.current?.scrollTo(0, 0);
  }
  async function submit() {
    if (saving || !body.trim() || (writing && !canPost)) return;
    setSaving(true); setError("");
    try {
      if (writing && post) {
        await request("?id=" + post.id, { action: "edit", photo: photo ?? null, title: postTitle, body: postBody, category: draftCategory });
        const updated = { ...post, photo, hasPhoto: !!photo, title: postTitle, body: postBody, category: draftCategory };
        if (category !== "전체" && category !== draftCategory) filter(draftCategory);
        setPost(updated);
        setPosts(items => items.map(item => item.id === post.id ? { ...updated, photo: undefined, replies: post.comments.length } : item)
          .filter(item => category === "전체" || category === item.category));
        leaveEditor(post.id);
        return;
      }
      const result = await request(writing ? "" : "?id=" + view, writing ? { photo, title: postTitle, body: postBody, category: draftCategory } : { body });
      setTitle(""); setBody("");
      if (writing) {
        setPhoto(undefined); setLink("");
        filter(category === draftCategory || promoting ? draftCategory : "전체");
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
  async function submitReply() {
    if (!post || saving || !editingReply?.composing || !editingReply.text.trim()) return;
    setSaving(true); setError("");
    try {
      const result = await request("?id=" + post.id, { replyTo: editingReply.id, body: editingReply.text.trim() });
      newReply.current = result.replyId;
      editReply(undefined);
      setPosts(items => items.map(item => item.id === post.id ? { ...item, replies: item.replies + 1 } : item));
      reload(v => v + 1);
    } catch (e) {
      setError(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : "답글을 등록하지 못했어요. 다시 시도해 주세요.");
    } finally { setSaving(false); }
  }
  async function changeEntry(action: "edit" | "delete") {
    if (!post || saving) return;
    const target = action === "delete" ? deleting : editingReply;
    if (!target) return;
    const commentId = target.id === post.id ? undefined : target.id;
    const text = action === "edit" ? editingReply?.text.trim() : undefined;
    if (action === "edit" && !text) return;
    setSaving(true); setError("");
    try {
      await request("?id=" + post.id, { action, commentId, body: text });
      if (!commentId) {
        updateComment("");
        setPosts(items => items.filter(item => item.id !== post.id));
        setPost(undefined); change(null);
      } else {
        const comments = text ? post.comments.map(c => c.id === commentId ? { ...c, body: text } : c)
          : post.comments.filter(c => c.id !== commentId);
        setPost({ ...post, comments });
        setPosts(items => items.map(item => item.id === post.id ? { ...item, replies: comments.length } : item));
        editReply(undefined);
        reload(v => v + 1);
      }
    } catch (e) {
      setError(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : "변경하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSaving(false);
      if (action === "delete") confirmDelete.current?.close();
    }
  }
  function byline(item: Entry) {
    const isPost = item.id === post?.id;
    const kind = isPost ? "게시글" : item.replyTo ? "답글" : "댓글";
    return <div className="board-byline">
      <Author item={item} />
      {!!item.mine && !editingReply && <div className="board-tools">
        <button disabled={saving} aria-label={kind + " 수정"} onClick={() => {
          setError("");
          if (isPost && post) editPost(post);
          else editReply({ id: item.id, text: item.body });
        }}><BoardIcon name="edit" />수정</button>
        <button disabled={saving} aria-label={kind + " 삭제"} className="board-danger" onClick={() => {
          setDeleting(item); confirmDelete.current?.showModal();
        }}><BoardIcon name="delete" />삭제</button>
      </div>}
    </div>;
  }
  const navigationLocked = saving || processing;
  const boardLinks = <div inert={navigationLocked}>
    <Filters icons={wide} value={category} select={next => navigateBoard(() => filter(next))} />
  </div>;
  const locked = navigationLocked || writing || !!editingReply;
  const writeButton = <button className="board-action write-post" disabled={navigationLocked || writing}
    onClick={() => leaveReply(() => writePost())}>{wide ? <BoardIcon name="edit" /> : "＋　"}{category === "홍보" ? "홍보하기" : "글쓰기"}</button>;
  return <main className="community" data-wide={wide}>
    {wide && <header className="board-desktop">
      <button type="button" className="board-home" disabled={navigationLocked} onClick={() => navigateBoard(home)} aria-label="몰입 냥이 홈으로" title="홈으로">
        <BoardCat index={2} /><b>몰입 냥이</b>
      </button>
      {boardLinks}
      {!writing && writeButton}
    </header>}
    <div className="board-layout" data-writing={writing}>
    <section hidden={!showFeed} inert={navigationLocked || writing} className="board-feed">
      <div className="feed-heading">
        {!wide && <button onClick={home}>←　홈으로</button>}
        <h1>몰캠 게시판</h1>
        {wide ? <span>최신순</span> : <CatProvider caller={3} pair={2}><CatArt /></CatProvider>}
      </div>
      {!wide && <Filters value={category} select={filter} />}
      {feedError && <div role="alert">목록을 불러오지 못했어요. <button onClick={() => reload(v => v + 1)}>다시 시도</button></div>}
      <div className="board-scroll" ref={list}>

        {category === "전체" && <button className="project-intro promo-shortcut" onClick={() => leaveReply(() => writePost("홍보"))}>
          <BoardCat index={4} /><span><b>{wide ? "프로젝트 홍보하기" : "우리 팀 프로젝트 홍보하기"}</b>{!wide && "프로젝트 이름과 TMI를 적어 보세요"}</span><span aria-hidden="true">›</span>
        </button>}
        {!wide && category === "홍보" && posts.length > 0 && <div className="project-intro">
          <BoardCat index={4} /><div><b>몰입캠프 팀 프로젝트</b><br />다른 팀의 작품을 써 보고 댓글을 남겨 보세요.</div>
        </div>}
        {posts.map(p => <button key={p.id} aria-current={p.id === post?.id} className="post-row" onClick={() => openPost(p.id)}>
          <span className="board-tag" data-kind={p.category}>{p.category}</span>
          {wide ? <time dateTime={new Date(p.created).toISOString()}>{p.mine ? "내 글 · " : ""}{age(p.created)}</time> : <Author item={p} />}
          <b>{p.hasPhoto && <span className="photo-mark" aria-label="사진 첨부"><BoardIcon name="photo" /></span>}{p.title}</b>
          <span>{p.category === "홍보" ? splitProject(p.body).text : p.body}</span>
          <strong>{wide && <BoardCat index={p.cat} />}<ReactionSummary reactions={p.reactions} /><span className="reply-count" aria-label={"댓글 " + p.replies}>
            <BoardIcon name="comment" />{p.replies}
          </span></strong>
        </button>)}
        {loading ? <p role="status">불러오는 중…</p> : !feedError && (more ?
          <button className="board-more" onClick={() => setBefore(posts.at(-1)?.id)}>더 보기</button> :
          posts.length < (category === "홍보" ? 1 : 3) && <div className={"board-empty feed-invite" + (posts.length ? " compact" : "")}>
            <BoardCat index={categoryCats[category]} />
            {!posts.length && <h2>{category === "홍보" ? "프로젝트를 소개해요" : "아직 글이 없어요"}</h2>}
            <p>{posts.length && category === "전체" ? "몰캠 친구들에게 어떤 이야기를 들려줄까요?" : prompts[category]}</p>
            <button className="board-action" onClick={() => leaveReply(() => writePost())}>{category === "홍보" ? "프로젝트 홍보하기" : posts.length ? "새 글 쓰기" : "첫 글 쓰기"}</button>
          </div>)}
      </div>
      {!wide && writeButton}
    </section>
    {(wide || view !== null) && <div className="board-panel">
    {(!wide || writing) && <header className="board-panel-header">
      <div className="board-heading">
        <button aria-label="뒤로 가기" disabled={navigationLocked} onClick={back}>←</button>
        <h1>{editingPost ? "게시글 수정" : writing ? promoting ? "홍보 글쓰기" : "글쓰기" : "몰캠 게시판"}</h1>
        {!wide && writing && <button className="board-mobile-home" aria-label="홈으로" disabled={navigationLocked} onClick={() => navigateBoard(home)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10 12 3l9 7v11h-6v-7H9v7H3Z" />
          </svg>홈
        </button>}
      </div>
      {!wide && writing && boardLinks}
    </header>}
    {error && <div role="alert">{error} {error === "불러오지 못했어요." && <button onClick={() => reload(v => v + 1)}>다시 시도</button>}</div>}
    {writing ? <><section className="board-editor board-scroll">
      <h2>글 분류</h2>
      <Filters writing value={draftCategory} select={setDraftCategory} />
      <small className="board-required" role="status">{missing ? missing + (missing === "TMI" ? "를" : "을") + " 입력해 주세요." : processing ? "사진을 준비하고 있어요." : ""}</small>
      <label className="post-field">
        <span>{promoting ? "프로젝트 이름" : "제목"} · 필수 <small>{postTitle.length} / 60</small></span>
        <textarea required rows={1} disabled={saving} aria-label={promoting ? "프로젝트 이름" : "제목"} maxLength={60} placeholder={promoting ? "예) 캠퍼스 산책 지도" : "제목을 적어 주세요"}
          value={title} onChange={e => setTitle(e.target.value.replace(/[\r\n]+/g, " "))} />
      </label>
      <label className="post-field post-content">
        <span>{promoting ? "TMI" : "내용"} · 필수 <small>{postBody.length} / 1000</small></span>
        <textarea required disabled={saving} aria-label={promoting ? "TMI" : "내용"} maxLength={1000} placeholder={promoting
          ? "예) 고양이를 세 번 누르면 비밀 지도가 열려요!"
          : "몰캠 친구들에게 하고 싶은 이야기를 적어 주세요."} value={body} onChange={e => setBody(e.target.value)} />
      </label>
      {promoting && <label className="post-field">
        <span>체험 · 시연 링크 <small>선택</small></span>
        <input disabled={saving} aria-label="체험 · 시연 링크" type="url" maxLength={1000}
          autoCapitalize="none" spellCheck={false} placeholder="https://example.com"
          value={link} onChange={e => setLink(e.target.value)} />
      </label>}
      {issue && <small role="alert">{issue}</small>}
      <div className="board-attachment">
        <input hidden ref={photoInput} type="file" aria-label="첨부할 사진" accept="image/jpeg,image/png,image/webp"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void attach(file);
          }} />
        {photo && <img src={photo} alt="첨부 사진 미리보기" />}
        <button type="button" disabled={saving || processing} onClick={() => photoInput.current?.click()}>
          <BoardIcon name="photo" />{processing ? "사진 준비 중…" : photo ? "사진 변경" : "사진 첨부"}
        </button>
        {photo ? <button disabled={saving || processing} onClick={() => { setPhoto(undefined); setError(""); }}>사진 빼기</button>
          : <small>1장 · 최대 15MB</small>}
      </div>
      <p>{alias !== undefined && <BoardCat index={alias} />}<span>공개 별명 · {authorName}<br />개인정보는 적지 말아 주세요.</span></p>
      <small>로그인 후 쓴 글은 같은 계정으로 다른 기기에서도 수정할 수 있어요.</small>
    </section>
    <button className="board-action save-post" disabled={saving || !canPost} onClick={submit}>{editingPost ? "수정 내용 저장" : "등록하기"}</button>
    </> : view === null ? <div className="board-empty"><BoardCat index={2} />{loading ? "불러오는 중…" : "첫 이야기를 들려주세요."}</div> : (post ? <>
      <div className="board-scroll thread" ref={thread}>
        <div className={post.photo ? "post-heading" : "post-heading illustrated"} data-kind={post.category}>
          <button className="board-tag" data-kind={post.category} disabled={locked} onClick={() => filter(post.category)}>{post.category}</button>
          <h2>{post.title}</h2>
          {!post.photo && <div className="post-art" aria-hidden="true">
            <CatProvider pair={post.cat} caller={categoryCats[post.category]}><CatArt /></CatProvider>
          </div>}
        </div>
        {byline(post)}
        {post.photo && <>
          <button className="photo-open" aria-label="첨부 사진 확대" onClick={() => viewer.current?.showModal()}>
            <img className="board-photo" src={post.photo} alt={post.title + " 첨부 사진"} />
            <span>확대 ↗</span>
          </button>
          <dialog ref={viewer} className="photo-viewer" aria-label="첨부 사진" onClose={() => setZoomed(false)}>
            <div className="photo-controls">
              <button onClick={() => setZoomed(v => !v)}>{zoomed ? "화면에 맞추기" : "2배 확대"}</button>
              <button autoFocus onClick={() => viewer.current?.close()}>닫기 ✕</button>
            </div>
            <div className="photo-pan" ref={pan} tabIndex={0} data-zoomed={zoomed}>
              <img src={post.photo} alt={post.title + " 첨부 사진"} />
            </div>
          </dialog>
        </>}
        {post.category === "홍보" ? <ProjectBody body={post.body} /> : <p>{post.body}</p>}
        <Reactions key={post.id} item={post} react={react} />
        <h3>댓글 {post.comments.length}</h3>
        {groupComments(post.comments).map(({ id, original, replies }) => <div key={id} className="comment-group">
          {!original && <div className="removed-comment">삭제된 댓글입니다.</div>}
          {(original ? [original, ...replies] : replies).map(reply => <article key={reply.id}
            data-comment={reply.id} className={reply.replyTo ? "nested-reply" : undefined}>
          {byline(reply)}
          {(editingReply?.id !== reply.id || editingReply.composing) && <>
            <p>{reply.body}</p>
            <div className="comment-actions">
              <Reactions item={reply} react={react} />
              {!reply.replyTo && !editingReply && <button type="button" className="reply-start" disabled={saving}
                onClick={() => { setError(""); editReply({ id: reply.id, text: "", composing: true }); }}>
                <span aria-hidden="true">↳</span> 답글
              </button>}
            </div>
          </>}
          {editingReply?.id === reply.id && <div className="board-reply-edit">
            <textarea autoFocus rows={2} aria-label={editingReply.composing ? "답글" : "댓글 수정 내용"} placeholder={editingReply.composing ? "답글을 적어 주세요" : undefined} maxLength={200} readOnly={saving}
              value={editingReply.text} onChange={e => editReply({ ...editingReply, text: e.target.value })}
              onKeyDown={e => {
                if (!editingReply.composing || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                e.preventDefault();
                if (!e.repeat) void submitReply();
              }} />
            <div><small>{editingReply.text.length} / 200</small>
              <button disabled={saving} onClick={back}>취소</button>
              <button className="board-action" disabled={saving || !editingReply.text.trim()}
                onClick={() => editingReply.composing ? submitReply() : changeEntry("edit")}>{editingReply.composing ? "답글 등록" : "저장"}</button>
            </div>
          </div>}
          </article>)}
        </div>)}
        {!post.comments.length && <div className="board-empty"><BoardCat index={1} />첫 댓글을 남겨 보세요!</div>}
      </div>
      {!editingReply && <form onSubmit={e => { e.preventDefault(); void submit(); }}>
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
      </form>}
    </> : !error && <p role="status">불러오는 중…</p>)}
    </div>}
    </div>
    <dialog className="board-confirm" ref={cancelReply} aria-labelledby="cancel-reply-title"
      onClose={() => { afterDiscard.current = undefined; }}>
      <h2 id="cancel-reply-title">{editingReply?.composing ? "답글 작성을 그만둘까요?" : "댓글 수정을 그만둘까요?"}</h2>
      <p>작성한 내용은 저장되지 않아요.</p>
      <div><button onClick={() => cancelReply.current?.close()}>{editingReply?.composing ? "계속 작성" : "계속 수정"}</button>
        <button onClick={() => {
          const next = afterDiscard.current;
          cancelReply.current?.close();
          editReply(undefined); setError("");
          next?.();
        }}>{editingReply?.composing ? "작성 취소" : "수정 취소"}</button></div>
    </dialog>
    <dialog className="board-confirm" ref={confirmDelete} aria-labelledby="delete-title" aria-describedby="delete-note"
      onCancel={e => { if (saving) e.preventDefault(); }} onClose={() => setDeleting(undefined)}>
      <BoardCat index={deleting?.cat ?? 2} />
      <h2 id="delete-title">{deleting?.id === post?.id ? "게시글을 삭제할까요?" : deleting?.replyTo ? "답글을 삭제할까요?" : "댓글을 삭제할까요?"}</h2>
      <blockquote>{deleting?.id === post?.id ? post?.title : deleting?.body}</blockquote>
      <p id="delete-note">{post && deleting?.id === post.id && post.comments.length > 0 && <>
        댓글 {post.comments.length}개도 함께 삭제돼요.<br />
      </>}{deleting && post?.comments.some(c => c.replyTo === deleting.id) && <>이 댓글에 달린 답글은 남아요.<br /></>}삭제한 내용은 복구할 수 없어요.</p>
      <div><button disabled={saving} onClick={() => confirmDelete.current?.close()}>취소</button>
        <button disabled={saving} onClick={() => changeEntry("delete")}>{saving ? "삭제 중…" : "삭제하기"}</button></div>
    </dialog>
  </main>;
}
