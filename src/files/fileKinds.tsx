import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Presentation,
  type LucideIcon,
} from "lucide-react";

/** The extension of a page id or file name ("xlsx"), lower case, or "". */
export function extOf(id: string): string {
  const name = id.slice(id.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

const GROUPS: { exts: string[]; kind: FileGroup }[] = [
  { exts: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"], kind: "image" },
  { exts: ["mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "wav"], kind: "audio" },
  { exts: ["mp4", "webm", "ogv", "mov", "m4v"], kind: "video" },
  { exts: ["xlsx", "xls", "xlsm", "csv", "ods"], kind: "sheet" },
  { exts: ["docx", "doc", "odt", "rtf"], kind: "doc" },
  { exts: ["pptx", "ppt", "odp"], kind: "slides" },
  { exts: ["zip", "7z", "rar", "tar", "gz", "tgz"], kind: "archive" },
  {
    exts: [
      "txt",
      "log",
      "json",
      "xml",
      "yaml",
      "yml",
      "ini",
      "conf",
      "cfg",
      "ps1",
      "psm1",
      "bat",
      "cmd",
      "sh",
      "py",
      "js",
      "ts",
      "sql",
      "reg",
      "html",
      "css",
      "toml",
      "md",
      "tsv",
      "nfo",
      "out",
      "err",
      "trace",
    ],
    kind: "text",
  },
];

export type FileGroup = "image" | "audio" | "video" | "sheet" | "doc" | "slides" | "archive" | "text" | "other";

export function groupOf(ext: string): FileGroup {
  return GROUPS.find((g) => g.exts.includes(ext))?.kind ?? "other";
}

const ICONS: Record<FileGroup, LucideIcon> = {
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  sheet: FileSpreadsheet,
  doc: FileText,
  slides: Presentation,
  archive: FileArchive,
  text: FileCode,
  other: File,
};

/** The symbol of a file in the chapter tree and its card. */
export function fileIcon(id: string): LucideIcon {
  return extOf(id) === "pdf" ? FileType : ICONS[groupOf(extOf(id))];
}

/** "12,4 MB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Byte`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toLocaleString("de-DE", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[u]}`;
}
