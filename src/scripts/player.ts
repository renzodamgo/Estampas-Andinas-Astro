// Single audio player for the whole page: the live stream and the recorded shows.
// UI scripts subscribe to the state and call the actions; nothing here touches the DOM.
import { HISTORY_URL, NOW_PLAYING_URL, RECORDINGS_URL, STREAM_URL } from "../components/radio/config";

export type Song = { title?: string; artist?: string; text?: string; art?: string };
export type HistoryItem = { played_at: number; song: Song };
export type Episode = {
  id: string;
  title: string;
  description_short?: string;
  publish_at: number;
  is_published?: boolean;
  has_media?: boolean;
  media?: { length_text?: string; length?: number } | null;
  links: { download: string };
};
type CurrentTrack = {
  id?: string | number;
  title?: string;
  artist?: string;
  album?: string | null;
  duration_ms?: number;
} | null;
type NowPlayingResponse = {
  station_slug?: string;
  station_name?: string;
  running?: boolean;
  is_live?: boolean;
  live_dj_name?: string | null;
  live_title?: string | null;
  program_title?: string | null;
  current_track?: CurrentTrack;
  next_track?: CurrentTrack;
  elapsed_ms?: number;
  remaining_ms?: number;
  listeners_current?: number;
  listeners_unique?: number;
  updated_at?: string;
};
type HistoryEntry = {
  id?: string | number;
  title?: string;
  artist?: string;
  source?: string;
  started_at?: string;
  duration_ms?: number;
};
type PublicRecording = {
  id: string | number;
  title?: string;
  description?: string | null;
  dj_name?: string | null;
  started_at?: string;
  ended_at?: string | null;
  duration_ms?: number;
  format?: string | null;
  audio_url?: string;
};

export type PlayerState = {
  mode: "live" | "episode";
  playing: boolean;
  loading: boolean;
  online: boolean;
  isLive: boolean;
  streamer: string;
  title: string;
  artist: string;
  art: string | null;
  listeners: number;
  duration: number;
  elapsed: number;
  history: HistoryItem[];
  episodes: Episode[];
  episodesLoaded: boolean;
  episode: Episode | null;
  lowMount: { url: string; bitrate: number } | null;
  saver: boolean;
  needsTap: boolean;
  error: string;
  volume: number;
};

// ---------- helpers ----------
const conn = (navigator as unknown as {
  connection?: { saveData?: boolean; effectiveType?: string };
}).connection;
export const slowNet = () =>
  !!conn && (!!conn.saveData || /(^|-)[23]g$/.test(conn.effectiveType || ""));
export const verySlowNet = () =>
  !!conn && (!!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ""));

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

// ---------- state ----------
const savedVolume = store.get("ea-volume");
const state: PlayerState = {
  mode: "live",
  playing: false,
  loading: false,
  online: true,
  isLive: false,
  streamer: "",
  title: "Estampas Andinas",
  artist: "Música andina, huaynos tarmeños y más",
  art: null,
  listeners: 0,
  duration: 0,
  elapsed: 0,
  history: [],
  episodes: [],
  episodesLoaded: false,
  episode: null,
  lowMount: null,
  saver: false,
  needsTap: false,
  error: "",
  volume: savedVolume !== null && savedVolume !== "" ? Number(savedVolume) || 0 : 80,
};

const listeners = new Set<(s: PlayerState) => void>();
export const getState = () => state;
export function subscribe(fn: (s: PlayerState) => void) {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}
function emit() {
  listeners.forEach((fn) => fn(state));
}

const audio = new Audio();
audio.preload = "none";
audio.volume = state.volume / 100;

let defaultStream = STREAM_URL;
let baseElapsed = 0;
let fetchedAt = Date.now();
let songDuration = 0;
let currentId: string | number | null = null;
let userStopped = false;
const saverPref = () => store.get("ea-saver"); // "1" | "0" | null (= automatic)
const wantsSaver = () => saverPref() === "1" || (saverPref() === null && slowNet());
state.saver = wantsSaver();

// ---------- album art ----------
const artCache = new Map<string, Promise<string | null>>();
// DamianCast does not expose cover art; resolve the URL if one is present and
// fall back to our logo otherwise. Skipped on 2G / Data Saver.
export function resolveArt(url?: string | null): Promise<string | null> {
  if (!url || verySlowNet()) return Promise.resolve(null);
  let hit = artCache.get(url);
  if (!hit) {
    hit = fetch(url)
      .then(async (res) => {
        if (!res.ok) {
          if (res.body && res.body.cancel) void res.body.cancel();
          return null;
        }
        return URL.createObjectURL(await res.blob());
      })
      .catch(() => null);
    artCache.set(url, hit);
  }
  return hit;
}

// ---------- playback ----------
const liveUrl = () => (state.saver && state.lowMount ? state.lowMount.url : defaultStream);

async function startAudio(src: string, auto = false) {
  state.error = "";
  state.needsTap = false;
  state.loading = true;
  emit();
  audio.src = src;
  audio.load();
  try {
    await audio.play(); // old browsers return undefined, which await accepts
  } catch {
    state.loading = false;
    state.playing = false;
    audio.removeAttribute("src");
    if (auto) {
      state.needsTap = true;
      armFirstGesture();
    } else {
      state.error = "No se pudo reproducir. Intenta de nuevo en unos segundos.";
    }
    emit();
  }
}

export async function playLive(auto = false) {
  if (!state.online) return;
  disarmFirstGesture();
  userStopped = false;
  state.mode = "live";
  state.episode = null;
  state.duration = songDuration;
  state.error = "";
  await startAudio(liveUrl(), auto);
}

export async function playEpisode(ep: Episode) {
  disarmFirstGesture();
  userStopped = true;
  if (state.mode === "episode" && state.episode?.id === ep.id) {
    toggle();
    return;
  }
  state.mode = "episode";
  state.episode = ep;
  state.duration = ep.media?.length || 0;
  state.elapsed = 0;
  await startAudio(ep.links.download);
  setMediaSession();
}

export function stop() {
  disarmFirstGesture();
  userStopped = true;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  state.playing = false;
  state.loading = false;
  state.needsTap = false;
  if (state.mode === "episode") {
    state.mode = "live";
    state.episode = null;
    state.duration = songDuration;
  }
  emit();
}

export function toggle() {
  disarmFirstGesture();
  if (state.mode === "episode") {
    // Keep the position of a recorded show when pausing.
    if (audio.paused) void audio.play().catch(() => {});
    else audio.pause();
    return;
  }
  if (state.playing || state.loading) stop();
  else void playLive();
}

export function seek(fraction: number) {
  if (state.mode !== "episode") return;
  const total = audio.duration || state.duration;
  if (total) audio.currentTime = Math.max(0, Math.min(1, fraction)) * total;
}

export function setVolume(v: number) {
  state.volume = v;
  audio.volume = v / 100;
  store.set("ea-volume", String(v));
  emit();
}

export function setSaver(on: boolean) {
  state.saver = on;
  store.set("ea-saver", on ? "1" : "0");
  emit();
  if (state.mode === "live" && (state.playing || state.loading)) void playLive();
}

audio.addEventListener("playing", () => {
  state.loading = false;
  state.playing = true;
  state.needsTap = false;
  emit();
});
audio.addEventListener("pause", () => {
  if (state.mode === "episode" && audio.getAttribute("src")) {
    state.playing = false;
    emit();
  }
});
audio.addEventListener("ended", () => {
  if (state.mode === "episode") stop();
});
audio.addEventListener("error", () => {
  if (!audio.getAttribute("src")) return;
  const wasEpisode = state.mode === "episode";
  stop();
  if (!wasEpisode && !state.online) return;
  state.error = wasEpisode
    ? "No se pudo cargar el programa. Intenta de nuevo."
    : "Se cortó la transmisión. Presiona reproducir para reconectar.";
  emit();
});

// Browsers block sound until the visitor interacts, so when autoplay is refused we
// start on the first tap/key on an empty area of the page.
function onFirstGesture(e: Event) {
  disarmFirstGesture();
  const target = e.target as Element | null;
  if (target?.closest("a, button, input, label, select, [role=slider]")) return;
  if (e.type === "keydown") {
    const key = (e as KeyboardEvent).key;
    if (key === "Tab" || key === "Shift" || key === "Escape") return;
  }
  if (!userStopped && !state.playing && !state.loading) void playLive();
}
function armFirstGesture() {
  document.addEventListener("pointerdown", onFirstGesture, { once: true });
  document.addEventListener("keydown", onFirstGesture, { once: true });
}
function disarmFirstGesture() {
  document.removeEventListener("pointerdown", onFirstGesture);
  document.removeEventListener("keydown", onFirstGesture);
}

// ---------- lock screen controls ----------
function setMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const ep = state.mode === "episode" ? state.episode : null;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: ep ? ep.title : state.title,
    artist: ep ? "Estampas Andinas" : state.artist || "Estampas Andinas",
    album: ep ? "Programas anteriores" : "Estampas Andinas",
    artwork: state.art && !ep ? [{ src: state.art, sizes: "512x512" }] : [],
  });
  navigator.mediaSession.setActionHandler("play", () => (state.playing ? undefined : toggleOrLive()));
  navigator.mediaSession.setActionHandler("pause", () => (state.playing ? toggle() : undefined));
}
function toggleOrLive() {
  if (state.mode === "episode") toggle();
  else void playLive();
}

// ---------- now playing (polled) ----------
async function refresh() {
  try {
    const res = await fetch(NOW_PLAYING_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as NowPlayingResponse;

    state.online = Boolean(data.running);
    state.isLive = Boolean(data.is_live);
    state.streamer = String(data.live_dj_name ?? "");
    state.listeners = Number(data.listeners_current) || 0;
    state.lowMount = null;
    defaultStream = STREAM_URL;
    state.saver = wantsSaver();
    if (!state.online) state.error = "";

    const track = data.current_track ?? null;
    const liveTitle = String(data.live_title ?? "").trim();
    const dj = state.streamer.trim();
    const trackTitle = String(track?.title ?? "").trim();
    const trackArtist = String(track?.artist ?? "").trim();
    const stationName = String(data.station_name ?? "").trim() || "Estampas Andinas";
    const title = state.isLive
      ? liveTitle || trackTitle || stationName
      : trackTitle || stationName;
    const artist = state.isLive
      ? dj || trackArtist
      : trackArtist || (track ? "" : "Música andina, huaynos tarmeños y más");

    const durationMs = Number(track?.duration_ms) || 0;
    const elapsedMs = Number(data.elapsed_ms) || 0;
    const remainingMs = Number(data.remaining_ms) || 0;
    songDuration =
      durationMs > 0 ? durationMs / 1000 : Math.max(0, (elapsedMs + remainingMs) / 1000);
    baseElapsed = Math.max(0, elapsedMs / 1000);
    fetchedAt = Date.now();
    if (state.mode === "live") state.duration = songDuration;

    state.title = title;
    state.artist = artist;
    const id = `${state.isLive ? "live" : "music"}|${track?.id ?? ""}|${state.isLive ? liveTitle : ""}|${state.isLive ? dj : ""}`;
    if (id !== currentId) {
      currentId = id;
      state.art = await resolveArt(null);
      setMediaSession();
    }
  } catch {
    // Keep the last known state; the next poll retries.
  }
  emit();
}

async function refreshHistory() {
  try {
    const res = await fetch(HISTORY_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const raw = await res.json();
    const entries = Array.isArray(raw) ? (raw as HistoryEntry[]) : [];
    state.history = entries
      .map((entry) => ({
        played_at: Date.parse(String(entry.started_at ?? "")) / 1000,
        song: {
          title: String(entry.title ?? ""),
          artist: String(entry.artist ?? ""),
        },
      }))
      .filter((item) => Number.isFinite(item.played_at) && item.played_at > 0)
      .sort((a, b) => b.played_at - a.played_at)
      .slice(0, 30);
  } catch {
    // Keep the last known history; the next poll retries.
  }
  emit();
}

function tick() {
  state.elapsed =
    state.mode === "episode"
      ? audio.currentTime || 0
      : Math.min(songDuration || Infinity, baseElapsed + (Date.now() - fetchedAt) / 1000);
  if (state.mode === "episode" && audio.duration && isFinite(audio.duration)) {
    state.duration = audio.duration;
  }
  emit();
}

// ---------- recorded shows ----------
async function loadEpisodes() {
  try {
    const res = await fetch(RECORDINGS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const raw = await res.json();
    const recordings = Array.isArray(raw) ? (raw as PublicRecording[]) : [];
    state.episodes = recordings
      .map((r): Episode | null => {
        if (!r.audio_url) return null;
        const publishAt = Date.parse(String(r.started_at ?? "")) / 1000;
        if (!Number.isFinite(publishAt)) return null;
        const length = Math.max(0, Number(r.duration_ms) || 0) / 1000;
        return {
          id: String(r.id),
          title: String(r.title ?? "Programa anterior"),
          description_short: r.description ?? undefined,
          publish_at: publishAt,
          is_published: true,
          has_media: true,
          media: { length },
          links: { download: r.audio_url },
        };
      })
      .filter((e): e is Episode => e !== null)
      .sort((a, b) => b.publish_at - a.publish_at);
  } catch {
    /* keep the section hidden */
  }
  state.episodesLoaded = true;
  emit();
}

// ---------- start ----------
let started = false;
export function init() {
  if (started) return;
  started = true;
  const first = refresh();
  void refreshHistory();
  void loadEpisodes();
  const begin = () => {
    void first.then(() => {
      if (!state.online) return;
      if (verySlowNet()) {
        state.needsTap = true; // Data Saver / 2G: never start by itself
        emit();
      } else {
        void playLive(true);
      }
    });
  };
  // Let the page and the photo finish loading before the stream competes for bandwidth.
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin);
  setInterval(() => {
    if (document.hidden && !state.playing) return;
    void refresh();
  }, 15_000);
  setInterval(() => {
    if (document.hidden) return;
    void refreshHistory();
  }, 30_000);
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void refresh();
      void refreshHistory();
    }
  });
}
