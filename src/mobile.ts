import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { isIP, SocketAddress } from "node:net";
import type { RequestListener, ServerResponse } from "node:http";

// An opt-in second listener. Configuration never widens access to the local control endpoints.
export function mobileGateway(handle: RequestListener) {
  const addr = process.env.PUB_MOBILE_IP;
  if (!addr) return;
  const port = Number(process.env.PUB_MOBILE_PORT || 3443);
  const family = isIP(addr);
  if (!family) throw Error("请指定手机服务监听的网卡 IP");
  const ip = new SocketAddress({
    address: addr,
    family: family === 6 ? "ipv6" : "ipv4",
  }).address;
  const origin = new URL(
    process.env.PUB_MOBILE_ORIGIN ||
      "https://" + (family === 6 ? "[" + ip + "]" : ip) + ":" + port,
  );
  if (
    origin.protocol !== "https:" ||
    origin.href !== origin.origin + "/" ||
    ["0.0.0.0", "::", "::ffff:0.0.0.0"].includes(ip)
  )
    throw Error("需要单独指定可信网卡和 HTTPS 域名");
  const sessions = new Map<string, number>();
  function atLimit() {
    for (const [key, until] of sessions)
      if (until <= Date.now()) sessions.delete(key);
    return sessions.size >= 2;
  }
  const streams = new Set<ServerResponse>();
  let code = "",
    expires = 0;
  const server = createServer(
    {
      key: readFileSync(process.env.PUB_TLS_KEY!),
      cert: readFileSync(process.env.PUB_TLS_CERT!),
    },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
      );
      if (
        req.headers.host !== origin.host ||
        (req.headers.origin && req.headers.origin !== origin.origin) ||
        (req.method === "POST" && req.headers.origin !== origin.origin)
      )
        return res.writeHead(403).end();
      if (req.url === "/pair" && req.method === "POST") {
        let body = "";
        try {
          for await (const part of req) {
            body += part;
            if (body.length > 256) throw Error();
          }
        } catch {
          return res.writeHead(400).end();
        }
        if (
          !code ||
          atLimit() ||
          Date.now() >= expires ||
          new URLSearchParams(body).get("code") !== code
        )
          return res.writeHead(403).end("Invalid or expired code");
        code = "";
        const key = randomBytes(32).toString("hex");
        sessions.set(key, Date.now() + 86400000);
        return res
          .writeHead(303, {
            "Set-Cookie":
              "__Host-pub=" +
              key +
              "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400",
            Location: "/",
          })
          .end();
      }
      const key =
        req.headers.cookie?.match(
          /(?:^|;\s*)__Host-pub=([a-f0-9]{64})(?:;|$)/,
        )?.[1] || "";
      const until = sessions.get(key) || 0;
      if (Date.now() >= until) {
        if (req.url !== "/" || req.method !== "GET")
          return res.writeHead(401).end();
        return res
          .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
          .end(
            '<meta name="viewport" content="width=device-width,initial-scale=1"><h2>Agent Pub · 手机配对</h2><form action="/pair" method="post"><label>电脑端生成的一次性配对码 <input name="code" autocomplete="off" required></label><button>连接</button></form>',
          );
      }
      if (req.url === "/mobile") return res.writeHead(403).end();
      if (req.url === "/events") {
        streams.add(res);
        const timer = setTimeout(() => res.end(), until - Date.now());
        res.on("close", () => {
          streams.delete(res);
          clearTimeout(timer);
        });
      }
      handle(req, res);
    },
  );
  server.listen(port, ip, () => console.log("Mobile HTTPS", origin.origin));
  function revoke() {
    code = "";
    sessions.clear();
    for (const stream of streams) stream.end();
  }
  return {
    command(action: string) {
      if (action === "revoke") {
        revoke();
        return { message: "已断开所有手机" };
      }
      if (atLimit())
        return {
          message: "已配对两个浏览器。请先撤销全部配对，或等待会话到期。",
        };
      code = randomBytes(10).toString("hex");
      expires = Date.now() + 120000;
      return {
        message: origin.origin + "\n一次性配对码（2 分钟内有效）\n" + code,
      };
    },
    close() {
      revoke();
      server.close();
      setTimeout(() => server.closeAllConnections(), 1000).unref();
    },
  };
}
