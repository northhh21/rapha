// Vercel serverless function: visitor testimonials stored in Upstash Redis.
// Env vars (added automatically when you connect Upstash from Vercel -> Storage):
//   KV_REST_API_URL + KV_REST_API_TOKEN   (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
// Env var you add yourself (Secret): ADMIN_KEY, a password only you know, used to delete notes.
const crypto = require("crypto");

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const LIST = "testimonials";
const MAX_KEEP = 200;       // most recent notes kept
const MAX_TEXT = 280;
const MAX_NAME = 24;
const DEFAULT_NAME = "someone who stopped by";

async function redis(...cmd) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const clean = (s, max) =>
  String(s == null ? "" : s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

// No links, emails, phone numbers or obvious spam.
const BAD = [
  /https?:\/\//i, /\bwww\./i, /\b[a-z0-9-]+\.(com|net|org|io|ru|xyz|ng|co|me|app|dev|link|site|online|top|click)\b/i,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, /\+?\d[\d\s().-]{8,}\d/, /(.)\1{9,}/,
  /\b(f+u+c+k+|sh[i1]+t+|b[i1]tch|c[u]nt|n[i1]gg|porn|viagra|casino|crypto\s*giveaway|airdrop)\w*/i
];
const looksBad = (s) => BAD.some((re) => re.test(s));

const ipHash = (req) => {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
  return crypto.createHash("sha256").update(ip + "|rapha-testimonials").digest("hex").slice(0, 24);
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!URL_ || !TOKEN) return res.status(500).json({ error: "storage not connected" });
  try {
    if (req.method === "GET") {
      const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 100, 1), MAX_KEEP);
      const rows = await redis("LRANGE", LIST, 0, limit - 1);
      const notes = [];
      for (const r of rows || []) { try { notes.push(JSON.parse(r)); } catch (_) {} }
      return res.status(200).json({ notes });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      if (body.website) return res.status(200).json({ ok: true });            // honeypot: bots fill this in
      const text = clean(body.text, MAX_TEXT);
      const name = clean(body.name, MAX_NAME).replace(/\n/g, " ");
      if (text.length < 2) return res.status(400).json({ error: "Write a little more." });
      if (looksBad(text) || (name && looksBad(name)))
        return res.status(400).json({ error: "No links, contact details or bad words, please." });

      const who = ipHash(req);
      const gap = await redis("SET", "rl:" + who, "1", "NX", "EX", 45);        // one note every 45 seconds
      if (gap !== "OK") return res.status(429).json({ error: "Easy there. Try again in a minute." });
      const day = await redis("INCR", "day:" + who);
      if (day === 1) await redis("EXPIRE", "day:" + who, 86400);
      if (day > 5) return res.status(429).json({ error: "That's enough for today. Thank you!" });

      const note = {
        id: crypto.randomBytes(6).toString("hex"),
        name: name || DEFAULT_NAME,
        text,
        t: Date.now()
      };
      await redis("LPUSH", LIST, JSON.stringify(note));
      await redis("LTRIM", LIST, 0, MAX_KEEP - 1);
      return res.status(200).json({ ok: true, note });
    }

    if (req.method === "DELETE") {
      const admin = process.env.ADMIN_KEY;
      const given = String(req.headers["x-admin-key"] || "");
      const ok = admin && given.length === admin.length &&
        crypto.timingSafeEqual(Buffer.from(given), Buffer.from(admin));
      if (!ok) return res.status(401).json({ error: "nope" });
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const id = clean(body.id, 40);
      const rows = await redis("LRANGE", LIST, 0, MAX_KEEP - 1);
      const hit = (rows || []).find((r) => { try { return JSON.parse(r).id === id; } catch (_) { return false; } });
      if (!hit) return res.status(404).json({ error: "not found" });
      await redis("LREM", LIST, 1, hit);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server" });
  }
};
