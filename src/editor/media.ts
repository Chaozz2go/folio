export type MediaKind = "image" | "audio" | "video";

const AUDIO = new Set(["mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "opus"]);
const VIDEO = new Set(["mp4", "webm", "ogv", "mov", "m4v"]);

/**
 * How an embedded file (`![…](src)`) is shown: music and videos get a player,
 * everything else stays an image. Decided by the file extension only.
 */
export function mediaKind(src: string): MediaKind {
  const path = src.trim().replace(/^<|>$/g, "").split(/[?#]/)[0];
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (!path.includes(".")) return "image";
  if (AUDIO.has(ext)) return "audio";
  if (VIDEO.has(ext)) return "video";
  return "image";
}
