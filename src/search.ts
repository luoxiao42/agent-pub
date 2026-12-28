// The operator chooses the search endpoint. The browser supplies only keywords.
export async function search(endpoint: string, query: string, request = fetch) {
  if (
    !endpoint ||
    typeof query !== "string" ||
    !query.trim() ||
    query.length > 200
  )
    throw Error("无效搜索");
  const url = new URL(endpoint);
  if (
    url.username ||
    url.password ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error("检查搜索地址");
  url.searchParams.set("q", query.trim());
  url.searchParams.set("format", "json");
  const r = await request(url, {
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!r.ok || !r.body) throw Error("搜索失败");
  let raw = "";
  for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
    raw += chunk;
    if (raw.length > 1000000) throw Error("搜索响应超限");
  }
  const results: unknown[] = JSON.parse(raw).results;
  if (!Array.isArray(results)) throw Error("不支持的响应");
  const seen = new Set<string>();
  const hits: string[] = [];
  for (const item of results) {
    if (!item || typeof item !== "object") continue;
    const { title, url: link, content } = item as Record<string, unknown>;
    if (
      typeof title !== "string" ||
      typeof link !== "string" ||
      link.length > 700 ||
      !URL.canParse(link) ||
      !/^https?:\/\//i.test(link) ||
      new URL(link).username ||
      new URL(link).password ||
      seen.has(link)
    )
      continue;
    seen.add(link);
    const clean = (s: string) => s.replace(/\s+/g, " ").trim();
    hits.push(
      [
        clean(title).slice(0, 140),
        link,
        typeof content === "string" ? clean(content).slice(0, 420) : "",
      ].join("\n"),
    );
    if (hits.length === 6) break;
  }
  return hits.join("\n\n");
}
