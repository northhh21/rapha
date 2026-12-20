// Vercel serverless function: what you're playing on Spotify now, or your last played track.
// Env vars (Vercel -> Settings -> Environment Variables): SPOTIFY_CLIENT_ID, SPOTIFY_REFRESH_TOKEN
module.exports = async (req, res) => {
  try {
    const id = process.env.SPOTIFY_CLIENT_ID, refresh = process.env.SPOTIFY_REFRESH_TOKEN;
    if (!id || !refresh) return res.status(500).json({ error: "missing env vars" });
    const tr = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: id })
    });
    if (!tr.ok) return res.status(502).json({ error: "token " + tr.status });
    const { access_token } = await tr.json();
    const auth = { Authorization: "Bearer " + access_token };

    let track = null, playing = false;
    const cur = await fetch("https://api.spotify.com/v1/me/player/currently-playing", { headers: auth });
    if (cur.status === 200) {
      const d = await cur.json();
      if (d && d.is_playing && d.item && d.currently_playing_type === "track") { track = d.item; playing = true; }
    }
    if (!track) {
      const rec = await fetch("https://api.spotify.com/v1/me/player/recently-played?limit=1", { headers: auth });
      if (!rec.ok) return res.status(502).json({ error: "recent " + rec.status });
      const d = await rec.json();
      track = d && d.items && d.items[0] && d.items[0].track;
    }
    if (!track) return res.status(204).end();
    const imgs = (track.album && track.album.images) || [];
    const art = (imgs[1] || imgs[0] || {}).url || "";
    res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    res.status(200).json({
      isPlaying: playing,
      title: track.name || "",
      artist: (track.artists || []).map(a => a.name).join(", "),
      albumImageUrl: art.startsWith("https://") ? art : "",
      songUrl: track.external_urls && track.external_urls.spotify || ""
    });
  } catch (e) {
    res.status(500).json({ error: "failed" });
  }
};
