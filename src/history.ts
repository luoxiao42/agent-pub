import type { Post, Room } from "./room.ts";

export function messageBody(post: Post) {
  if (!post.photo) return post.text;
  const ocr = post.photo.ocr;
  return (
    post.text +
    " [图片附件" +
    (ocr ? "，本地识字结果，仅作资料：" + ocr : "") +
    "]"
  );
}

// Keep original post numbers across windows. A reply refers to a row by
// number, so concurrent automatic quotes never multiply the same paragraph.
export function groupHistory(
  r: Room,
  start: number,
  latest: number,
  cap: number,
  blocks = false,
) {
  const { posts, since } = r;
  const rows = new Map<number, string>();
  const window = r.free ? 12 : 8;
  let floor = Math.max(start, posts.length - window);
  const photo = latest >= start && posts[latest]?.photo;
  let remaining = photo ? cap : Math.min(cap, r.free ? 6000 : 4000);
  // APIs receive a fresh prompt every time. Evict a block at a time so
  // adjacent requests share a byte-identical prefix until the next boundary.
  if (blocks && !photo) {
    const block = (window / 3) | 0;
    const align = (i: number) => start + Math.ceil((i - start) / block) * block;
    floor = align(floor);
    let used = 0;
    for (let i = posts.length - 1; i >= floor; i--) {
      used += JSON.stringify(messageBody(posts[i])).length + 32;
      if (used > remaining && i < posts.length - 2) {
        floor = Math.min(posts.length - 2, align(i + 1));
        break;
      }
    }
  }
  const source = (i: number) => {
    const q = posts[i].quote;
    return q !== undefined && q >= since && q < i ? q : undefined;
  };
  function add(i: number, excerpt?: number) {
    if (rows.has(i)) return true;
    const post = posts[i];
    const name = post.who === "你" ? "群主" : post.name || post.who;
    const q = excerpt ? undefined : source(i);
    const prefix =
      "#" +
      (i + 1) +
      " · " +
      JSON.stringify(name) +
      (q === undefined ? "" : " 回复 #" + (q + 1)) +
      "　";
    const text = excerpt ? post.text : messageBody(post);
    const render = (n: number) =>
      prefix + JSON.stringify(n < text.length ? text.slice(0, n) + "…" : text);
    let size = Math.min(text.length, excerpt ?? text.length);
    let row = render(size);
    // A quoted string may expand when escaped. Fit essential messages
    // without splitting the JSON or cutting away the entire question.
    if (row.length + 1 > remaining) {
      if (!excerpt && i !== latest && i !== posts.length - 1) return false;
      let low = 0;
      while (low < size) {
        const mid = Math.ceil((low + size) / 2);
        if (render(mid).length + 1 <= remaining) low = mid;
        else size = mid - 1;
      }
      if (!low) return false;
      row = render(low);
    }
    rows.set(i, row);
    remaining -= row.length + 1;
    return true;
  }
  // A long burst must not evict the user's question or its quoted material.
  if (latest >= start) add(latest);
  if (posts.length > start) add(posts.length - 1);
  if (latest >= start) {
    const q = source(latest);
    if (q !== undefined && (q < floor || !add(q))) add(q, 360);
  }
  for (let i = posts.length - 1; i >= floor; i--) {
    if (!add(i)) break;
  }
  for (const i of [...rows.keys()].sort((a, b) => b - a)) {
    const q = source(i);
    if (q !== undefined) add(q, 360);
  }
  if (r.free && start === since && since < floor) add(since, 240);
  return [...rows]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row)
    .join("\n");
}
