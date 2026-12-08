import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/wallpaper-preview.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText;
const { getVideoPreview, isBlankVideoPreview } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

function fixture(t, { active = [], colorAt = () => [210, 120, 65, 255], mode = "normal", duration = 10 } = {}) {
  const names = ["document", "window", "HTMLMediaElement"];
  const original = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const videos = [], canvases = [], delays = [];
  class Video extends EventTarget {
    constructor() { super(); this.src = ""; this.readyState = 0; this.videoWidth = 1920; this.videoHeight = 1080; this.duration = duration; this.time = 0; this.seeks = []; }
    get currentTime() { return this.time; }
    set currentTime(value) { this.time = value; this.seeks.push(value); queueMicrotask(() => { this.readyState = 2; this.dispatchEvent(new Event("seeked")); }); }
    get pixel() { return colorAt(this.time); }
    load() {
      if (!this.src || mode === "timeout") return;
      queueMicrotask(() => {
        if (mode === "error") this.dispatchEvent(new Event("error"));
        else { this.readyState = 2; this.dispatchEvent(new Event("loadedmetadata")); }
      });
    }
    removeAttribute(name) { if (name === "src") this.src = ""; }
    play() { throw new Error("Preview generation must not start video playback"); }
  }
  globalThis.document = {
    querySelectorAll: () => active,
    createElement: tag => {
      if (tag === "video") { const video = new Video(); videos.push(video); return video; }
      assert.equal(tag, "canvas");
      const canvas = { width: 0, height: 0, pixel: [0, 0, 0, 255],
        getContext: () => ({ drawImage: image => { canvas.pixel = image.pixel; }, getImageData: () => ({ data: Uint8ClampedArray.from(Array.from({ length: 24 * 24 }, () => canvas.pixel).flat()) }) }),
        toDataURL: () => "data:image/webp;test," + canvas.pixel.join(",") };
      canvases.push(canvas); return canvas;
    }
  };
  globalThis.HTMLMediaElement = { HAVE_CURRENT_DATA: 2 };
  globalThis.window = { setTimeout: (action, delay) => { delays.push(delay); return setTimeout(action, Math.min(delay, 20)); }, clearTimeout };
  t.after(() => names.forEach((name, index) => { if (original[index]) Object.defineProperty(globalThis, name, original[index]); else delete globalThis[name]; }));
  return { videos, canvases, delays };
}

test("video preview detection rejects saved black/transparent frames but retains dark artwork", t => {
  fixture(t);
  assert.equal(isBlankVideoPreview({ pixel: [0, 0, 0, 255] }), true);
  assert.equal(isBlankVideoPreview({ pixel: [120, 80, 45, 0] }), true);
  assert.equal(isBlankVideoPreview({ pixel: [3, 7, 13, 255] }), false);
  assert.equal(isBlankVideoPreview({ pixel: [210, 120, 65, 255] }), false);
});

test("preview recovery reuses a decoded desktop frame without another video or playback", async t => {
  const active = [{ currentSrc: "desktop-video", readyState: 4, videoWidth: 1920, videoHeight: 1080, pixel: [210, 120, 65, 255] }];
  const f = fixture(t, { active });
  assert.match(await getVideoPreview("desktop-video"), /210,120,65/);
  assert.equal(f.videos.length, 0);
  assert.ok(f.canvases.every(canvas => canvas.width <= 1280 && canvas.height <= 1280));
});

test("black intro frames are skipped within one bounded decoder and all resources are released", async t => {
  const f = fixture(t, { colorAt: time => time < 1.1 ? [0, 0, 0, 255] : [210, 120, 65, 255] });
  assert.match(await getVideoPreview("black-intro"), /210,120,65/);
  assert.deepEqual(f.videos[0].seeks, [0.35, 1, 3.5]);
  assert.equal(f.videos[0].src, "");
  assert.ok(f.delays.every(delay => delay > 0 && delay <= 8000));
});

test("concurrent thumbnail requests share a decoder and a completed request does not retain it", async t => {
  const f = fixture(t);
  const first = getVideoPreview("shared-video"), second = getVideoPreview("shared-video");
  assert.equal(first, second); await first;
  assert.equal(f.videos.length, 1);
  await getVideoPreview("shared-video");
  assert.equal(f.videos.length, 2);
  assert.ok(f.videos.every(video => video.src === ""));
});

test("unknown-duration videos can skip a black opening instead of saving an empty preview", async t => {
  const f = fixture(t, { duration: Infinity, colorAt: time => time < 0.5 ? [0, 0, 0, 255] : [210, 120, 65, 255] });
  assert.match(await getVideoPreview("unknown-duration"), /210,120,65/);
  assert.deepEqual(f.videos[0].seeks, [0.35, 1]);
  assert.equal(f.videos[0].src, "");
});

test("all-black videos fail cleanly and remain retryable", async t => {
  const f = fixture(t, { colorAt: () => [0, 0, 0, 255] });
  await assert.rejects(getVideoPreview("all-black"), /no usable frame/);
  await assert.rejects(getVideoPreview("all-black"), /no usable frame/);
  assert.equal(f.videos.length, 2); assert.ok(f.videos.every(video => video.src === ""));
});

test("decoder errors release their source and permit a later retry", async t => {
  const f = fixture(t, { mode: "error" });
  await assert.rejects(getVideoPreview("broken-video"), /could not be decoded/);
  await assert.rejects(getVideoPreview("broken-video"), /could not be decoded/);
  assert.equal(f.videos.length, 2); assert.ok(f.videos.every(video => video.src === ""));
});

test("decoder timeouts are bounded and release their source", async t => {
  const f = fixture(t, { mode: "timeout" });
  await assert.rejects(getVideoPreview("stalled-video"), /could not be decoded/);
  assert.equal(f.videos[0].src, ""); assert.equal(f.delays.length, 1);
});
