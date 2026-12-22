// The official YouTube IFrame player, and nothing else: no downloads, no copies, no frames of the video kept.
// The script loads only when a player first opens. Nothing is drawn over the player. The page keeps its Referer
// (strict-origin-when-cross-origin), without which YouTube refuses to play (error 153).
import { useEffect, useRef, useState } from "react";
import { watchUrl } from "./scenes";

interface YTPlayer {
  loadVideoById(a: { videoId: string; startSeconds?: number; endSeconds?: number }): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  pauseVideo(): void;
  playVideo(): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  getVideoData?(): { title?: string; author?: string; video_id?: string };
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: { events: Record<string, (e: { data: number; target: YTPlayer }) => void> }) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YTNamespace> | null = null;
/** Loads https://www.youtube.com/iframe_api once, the first time a player opens. */
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  loading ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT!);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error("YouTube did not load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Error codes of the IFrame API that mean this video will not play here. */
const BAD = new Set([2, 5, 100, 101, 150, 153]);
const NOT_PLAYING_MS = 10_000;
export const CANNOT_PLAY = "This recording cannot be played here. Open it on YouTube instead.";
/** After 10 s without playing: maybe slow, maybe blocked; nothing says which, so the sentence does not guess. */
export const NOT_STARTED = "The video has not started yet. If it stays like this, open it on YouTube.";
const ENDED = 0;
const PLAYING = 1;

export interface PlayerHandle {
  time(): number;
  seek(s: number): void;
  pause(): void;
  play(): void;
  info(): { title: string; author: string } | null;
}

/**
 * One YouTube player. A change of video, start or end loads that clip into the same player. With `end`, it stops there
 * and calls onEnded once. Starts muted; the player's own controls stay.
 */
export function YouTubePlayer(p: {
  video: string;
  start: number;
  end?: number;
  onEnded?: () => void;
  onProblem?: (problem: string | null) => void;
  onHandle?: (h: PlayerHandle | null) => void;
  onInfo?: (info: { title: string; author: string }) => void;
  className?: string;
  title: string;
  /** Change it to play the same clip again from its start. */
  again?: number;
}) {
  const box = useRef<HTMLIFrameElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const cb = useRef(p);
  cb.current = p;
  const clip = useRef({ video: p.video, start: p.start, end: p.end, ended: false, played: false, again: p.again });
  const first = useRef({ video: p.video, start: p.start, end: p.end });
  const [src] = useState(() => {
    const q = new URLSearchParams({ enablejsapi: "1", autoplay: "1", mute: "1", playsinline: "1", rel: "0", start: String(Math.floor(p.start)), origin: window.location.origin });
    if (p.end !== undefined) q.set("end", String(Math.ceil(p.end)));
    return `https://www.youtube.com/embed/${p.video}?${q.toString()}`;
  });

  // Not playing about 10 s after a clip was asked for: say so (a blocked or missing video often sends no error at all).
  const arm = useRef<number | undefined>(undefined);
  const watch = () => {
    window.clearTimeout(arm.current);
    arm.current = window.setTimeout(() => {
      if (!clip.current.played) cb.current.onProblem?.(NOT_STARTED);
    }, NOT_PLAYING_MS);
  };

  useEffect(() => {
    let live = true;
    watch();
    loadApi().then(
      (YT) => {
        if (!live || !box.current) return;
        player.current = new YT.Player(box.current, {
          events: {
            onReady: () => {
              ready.current = true;
              const pl = player.current!;
              const c = clip.current;
              // The clip changed while the player was still loading.
              if (c.video !== first.current.video || c.start !== first.current.start || c.end !== first.current.end) {
                pl.loadVideoById({ videoId: c.video, startSeconds: c.start, ...(c.end !== undefined ? { endSeconds: c.end } : {}) });
              }
              cb.current.onHandle?.({
                time: () => pl.getCurrentTime(),
                seek: (s) => pl.seekTo(Math.max(0, s), true),
                pause: () => pl.pauseVideo(),
                play: () => pl.playVideo(),
                info: () => {
                  const d = pl.getVideoData?.();
                  return d && (d.title || d.author) ? { title: d.title ?? "", author: d.author ?? "" } : null;
                },
              });
            },
            onStateChange: (e) => {
              // A late event of the video before belongs to the clip before.
              const vid = player.current?.getVideoData?.()?.video_id;
              if (vid && vid !== clip.current.video) return;
              // Playing counts only inside this clip: right after a switch the player may still report the old place.
              const now = player.current?.getCurrentTime() ?? -1;
              const inClip = now >= clip.current.start - 2 && (clip.current.end === undefined || now <= clip.current.end + 1);
              if (e.data === PLAYING && inClip) {
                if (!clip.current.played) {
                  clip.current.played = true;
                  cb.current.onProblem?.(null);
                }
                const d = player.current?.getVideoData?.();
                if (d && (d.title || d.author)) cb.current.onInfo?.({ title: d.title ?? "", author: d.author ?? "" });
              }
              // An ENDED of the clip before (it can arrive after the next clip was asked for) must not end this one.
              const c = clip.current;
              if (e.data === ENDED && c.end !== undefined && !c.ended && c.played && (player.current?.getCurrentTime() ?? 0) >= c.end - 1) {
                clip.current.ended = true;
                cb.current.onEnded?.();
              }
            },
            onError: (e) => {
              if (BAD.has(e.data)) cb.current.onProblem?.(CANNOT_PLAY);
            },
          },
        });
      },
      () => live && cb.current.onProblem?.(CANNOT_PLAY),
    );
    // The end of a clip, also when the player passes it without an ENDED event (after a seek, for example).
    const tick = window.setInterval(() => {
      const pl = player.current;
      const c = clip.current;
      if (!pl || !ready.current || c.end === undefined || c.ended) return;
      const now = pl.getCurrentTime();
      const vid = pl.getVideoData?.()?.video_id;
      if (pl.getPlayerState() !== PLAYING || now < c.start - 2 || now > c.end + 5 || (vid && vid !== c.video)) return; // not this clip yet
      if (!c.played) {
        c.played = true;
        cb.current.onProblem?.(null);
      }
      if (now >= c.end) {
        pl.pauseVideo();
        c.ended = true;
        cb.current.onEnded?.();
      }
    }, 250);
    return () => {
      live = false;
      window.clearInterval(tick);
      window.clearTimeout(arm.current);
      cb.current.onHandle?.(null);
      try {
        player.current?.destroy();
      } catch {
        /* already gone */
      }
      player.current = null;
      ready.current = false;
    };
  }, []);

  // Another clip: load it into the same player.
  useEffect(() => {
    const c = clip.current;
    if (c.video === p.video && c.start === p.start && c.end === p.end && c.again === p.again) return;
    clip.current = { video: p.video, start: p.start, end: p.end, ended: false, played: false, again: p.again };
    cb.current.onProblem?.(null);
    watch();
    if (player.current && ready.current) player.current.loadVideoById({ videoId: p.video, startSeconds: p.start, ...(p.end !== undefined ? { endSeconds: p.end } : {}) });
  }, [p.video, p.start, p.end, p.again]);

  return (
    <iframe
      ref={box}
      className={p.className ?? "yt"}
      src={src}
      title={p.title}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

export function OpenOnYouTube({ video, at }: { video: string; at: number }) {
  return (
    <a className="yt__open" href={watchUrl(video, at)} target="_blank" rel="noopener noreferrer">
      Open on YouTube ↗
    </a>
  );
}
