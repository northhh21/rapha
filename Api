// Vercel serverless function: latest Last.fm track, no API key needed.
// Optional env var: LASTFM_USER (Vercel -> Settings -> Environment Variables). Defaults below.
const DEFAULT_USER = "Rapahayal";
const dec = s => s.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#0?39;/g,"'");
module.exports = async (req, res) => {
  try {
    const user = process.env.LASTFM_USER || DEFAULT_USER;
    const r = await fetch("https://ws.audioscrobbler.com/1.0/user/" + encodeURIComponent(user) + "/recenttracks.rss");
    if (!r.ok) return res.status(502).json({ error: "lastfm " + r.status });
    const xml = await r.text();
    const item = (xml.match(/<item>([\s\S]*?)<\/item>/) || [])[1];
    if (!item) return res.status(204).end();
    const raw = ((item.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").trim();
    const link = ((item.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "").trim();
    const parts = dec(raw).split(/\s[–-]\s/);
    const artist = parts.shift() || "";
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    res.status(200).json({
      isPlaying: false,
      title: parts.join(" - "),
      artist,
      albumImageUrl: "",
      songUrl: link.startsWith("https://") ? link : ""
    });
  } catch (e) {
    res.status(500).json({ error: "failed" });
  }
};
