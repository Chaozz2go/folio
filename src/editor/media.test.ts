// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mediaKind } from "./media";

describe("mediaKind", () => {
  it("tells music, video and images apart by extension", () => {
    expect(mediaKind("../dateien/lied.MP3")).toBe("audio");
    expect(mediaKind("../dateien/a%20b.flac")).toBe("audio");
    expect(mediaKind("<../dateien/Mein Film.mp4>")).toBe("video");
    expect(mediaKind("../dateien/clip.webm?x=1")).toBe("video");
    expect(mediaKind("../bilder/foto.png")).toBe("image");
    expect(mediaKind("../dateien/ohne-endung")).toBe("image");
  });
});
