// Renders a marketing reel: a 1080x1920 H.264/AAC video made of real app
// screenshots, on-screen captions, word-by-word subtitles and the AI voice-over.
//
// In GitHub Actions (marketing-reels workflow) it asks the API for the next reel,
// renders it, uploads it to the signed storage link and reports back:
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... ADMIN_API_KEY=... node scripts/render-reel.mjs
// Locally, to try a reel without the API:
//   node scripts/render-reel.mjs --local reel.json out.mp4
//   (reel.json: { "language": "en", "scenes": [{ "caption", "shot", "audio": base64 WAV, "voice"? }] })
//
// Needs Playwright with Chromium and ffmpeg. The log is public: it never prints
// the script, links or error details from the platforms.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FPS = 30;
const WIDTH = 1080;
const HEIGHT = 1920;
/** Silence after each scene's voice, and before the first one. */
const SCENE_PAUSE = 0.45;
const LEAD_IN = 0.25;
const CROSSFADE = 0.3;
const SHOTS = new Set(["dashboard-mobile", "dashboard", "usage", "scores", "savings-engine", "family-insights", "assistant", "end"]);
/** Desktop screenshots are zoomed in on their top-left part so the text stays readable on a phone. */
const WIDE = new Set(["dashboard", "usage", "scores", "savings-engine", "family-insights"]);

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

/** Reads a 16-bit PCM WAV file (what the API sends). */
export function readWav(buffer) {
  if (buffer.length < 44 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") throw new Error("Not a WAV file");
  let offset = 12;
  let format = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === "fmt ") {
      format = { channels: buffer.readUInt16LE(start + 2), sampleRate: buffer.readUInt32LE(start + 4), bits: buffer.readUInt16LE(start + 14) };
    } else if (id === "data") {
      if (!format || format.bits !== 16) throw new Error("Only 16-bit PCM WAV is supported");
      const data = buffer.subarray(start, Math.min(buffer.length, start + size));
      return { ...format, data, seconds: data.length / (format.sampleRate * format.channels * 2) };
    }
    offset = start + size + (size % 2);
  }
  throw new Error("WAV file without audio data");
}

function wavFile(pcm, sampleRate, channels) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Scene timings and one WAV with the voice-overs and the pauses between them. */
export function buildTimeline(scenes) {
  const voices = scenes.map((scene) => readWav(Buffer.from(String(scene.audio ?? ""), "base64")));
  const { sampleRate, channels } = voices[0];
  if (voices.some((voice) => voice.sampleRate !== sampleRate || voice.channels !== channels)) throw new Error("The voice-overs have different formats");
  const silence = (seconds) => Buffer.alloc(Math.round(seconds * sampleRate) * channels * 2);
  const parts = [silence(LEAD_IN)];
  const timeline = [];
  let time = 0;
  voices.forEach((voice, index) => {
    const lead = index === 0 ? LEAD_IN : 0;
    // The last scene (the brand card) stays a little longer.
    const pause = index === voices.length - 1 ? 1.2 : SCENE_PAUSE;
    timeline.push({ start: time, voiceStart: time + lead, voiceSeconds: voice.seconds, end: time + lead + voice.seconds + pause });
    time += lead + voice.seconds + pause;
    parts.push(voice.data, silence(pause));
  });
  return { timeline, duration: time, wav: wavFile(Buffer.concat(parts), sampleRate, channels) };
}

/** Subtitle lines of up to 7 words / 34 characters, each with the share of the voice where it starts. */
export function subtitleChunks(text) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const total = words.join(" ").length || 1;
  const chunks = [];
  let current = [];
  let offset = 0;
  let chunkStart = 0;
  for (const word of words) {
    const length = [...current, word].join(" ").length;
    if (current.length && (current.length >= 7 || length > 34)) {
      chunks.push({ words: current, from: chunkStart / total });
      chunkStart = offset;
      current = [];
    }
    current.push(word);
    offset += word.length + 1;
  }
  if (current.length) chunks.push({ words: current, from: chunkStart / total });
  return chunks.map((chunk, index) => ({ ...chunk, to: index + 1 < chunks.length ? chunks[index + 1].from : 1 }));
}

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const dataUrl = (file, type) => `data:${type};base64,${readFileSync(path.join(root, file)).toString("base64")}`;

function pageHtml(scenes, timeline) {
  const fontLatin = dataUrl("client/public/fonts/inter/inter-latin-variable.woff2", "font/woff2");
  const fontExt = dataUrl("client/public/fonts/inter/inter-latin-ext-variable.woff2", "font/woff2");
  const logo = dataUrl("client/public/assets/logo.png", "image/png");
  const shots = new Map();
  for (const scene of scenes) {
    if (scene.shot !== "end" && !shots.has(scene.shot)) shots.set(scene.shot, dataUrl(`client/public/images/app/${scene.shot}.webp`, "image/webp"));
  }
  const sceneHtml = scenes.map((scene, index) => {
    const end = scene.shot === "end";
    const chunks = subtitleChunks(scene.voice ?? "");
    const subtitles = chunks.map((chunk, chunkIndex) => `<div class="sub" data-chunk="${chunkIndex}">${chunk.words.map((word) => `<span>${escapeHtml(word)}</span>`).join(" ")}</div>`).join("");
    return `<section class="scene${end ? " end" : ""}" data-index="${index}">
  ${end
    ? `<img class="end-logo" src="${logo}" alt=""><h1 class="caption">${escapeHtml(scene.caption)}</h1><div class="url">subveris.com</div>`
    : `<h1 class="caption">${escapeHtml(scene.caption)}</h1><div class="shot"><img class="${WIDE.has(scene.shot) ? "wide" : "tall"}" src="${shots.get(scene.shot)}" alt=""></div>`}
  <div class="subs">${subtitles}</div>
</section>`;
  }).join("\n");
  const data = {
    timeline,
    chunks: scenes.map((scene) => subtitleChunks(scene.voice ?? "").map((chunk) => ({ from: chunk.from, to: chunk.to, words: chunk.words.map((word) => word.length) }))),
    crossfade: CROSSFADE,
  };
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(${fontLatin}) format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC; }
@font-face { font-family: Inter; src: url(${fontExt}) format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
html, body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
body { font-family: Inter, sans-serif; background: #f4f7fb; color: #0f172a; }
/* Platform buttons sit on the right and the account name and caption at the bottom: text stays clear of both. */
.progress { position: absolute; top: 96px; left: 72px; right: 72px; display: flex; gap: 10px; z-index: 5; }
.progress i { flex: 1; height: 8px; border-radius: 4px; background: rgba(15, 23, 42, 0.12); overflow: hidden; }
.progress i b { display: block; height: 100%; width: 0; background: #0059b3; }
body.on-end .progress i { background: rgba(255, 255, 255, 0.28); }
body.on-end .progress i b { background: #fff; }
.brand { position: absolute; top: 150px; left: 72px; display: flex; align-items: center; gap: 20px; font-size: 40px; font-weight: 650; letter-spacing: -0.01em; z-index: 5; }
.brand img { width: 68px; height: 68px; border-radius: 16px; }
body.on-end .brand { color: #fff; }
.scene { position: absolute; inset: 0; opacity: 0; padding: 270px 150px 0 72px; }
.scene.end { background: #0059b3; color: #fff; padding-top: 560px; }
.caption { font-size: 76px; line-height: 1.08; font-weight: 760; letter-spacing: -0.03em; text-wrap: balance; max-width: 858px; }
.end .caption { font-size: 88px; margin-top: 56px; }
.end-logo { width: 168px; height: 168px; border-radius: 40px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25); }
.url { font-size: 84px; font-weight: 780; margin-top: 36px; letter-spacing: -0.02em; }
.shot { position: absolute; left: 72px; right: 72px; top: 640px; height: 620px; border-radius: 36px; overflow: hidden; background: #fff; border: 2px solid #dbe4ef; box-shadow: 0 30px 80px rgba(15, 23, 42, 0.14); }
.shot img { display: block; transform-origin: 0 0; }
.shot img.wide { width: 175%; }
.shot img.tall { width: 100%; }
.subs { position: absolute; left: 72px; right: 150px; top: 1320px; height: 200px; }
.sub { position: absolute; left: 0; top: 0; opacity: 0; display: inline-block; max-width: 100%; padding: 18px 26px; border-radius: 22px; background: rgba(15, 23, 42, 0.86); color: rgba(255, 255, 255, 0.55); font-size: 46px; line-height: 1.25; font-weight: 650; }
.end .sub { background: rgba(255, 255, 255, 0.16); }
.sub span.said { color: #fff; }
</style></head><body>
<div class="progress">${scenes.map(() => "<i><b></b></i>").join("")}</div>
<div class="brand"><img src="${logo}" alt="">Subveris</div>
${sceneHtml}
<script>
const DATA = ${JSON.stringify(data)};
const scenes = Array.from(document.querySelectorAll(".scene"));
const bars = Array.from(document.querySelectorAll(".progress b"));
const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
window.__seek = (t) => {
  let current = 0;
  DATA.timeline.forEach((slot, index) => {
    const scene = scenes[index];
    const last = index === DATA.timeline.length - 1;
    const fadeIn = index === 0 ? 1 : ease((t - slot.start) / DATA.crossfade);
    const fadeOut = last ? 1 : 1 - ease((t - slot.end) / DATA.crossfade);
    const visible = t >= slot.start && (last || t < slot.end + DATA.crossfade);
    scene.style.opacity = visible ? String(Math.min(fadeIn, fadeOut)) : "0";
    scene.style.zIndex = String(index + 1);
    if (t >= slot.start) current = index;
    const local = t - slot.start;
    const caption = scene.querySelector(".caption");
    const enter = ease(local / 0.45);
    caption.style.transform = "translateY(" + (1 - enter) * 40 + "px)";
    caption.style.opacity = String(enter);
    const image = scene.querySelector(".shot img");
    if (image) {
      // Slow zoom over the scene.
      const span = Math.max(0.1, slot.end - slot.start);
      const progress = Math.min(1, Math.max(0, local / span));
      image.style.transform = "scale(" + (1 + 0.07 * progress) + ") translateY(" + (-2.5 * progress) + "%)";
      const card = scene.querySelector(".shot");
      const lift = ease((local - 0.1) / 0.5);
      card.style.transform = "translateY(" + (1 - lift) * 60 + "px)";
      card.style.opacity = String(lift);
    }
    const logo = scene.querySelector(".end-logo");
    if (logo) logo.style.transform = "scale(" + (0.85 + 0.15 * ease(local / 0.5)) + ")";
    // Subtitles follow the voice: words light up as they are said.
    const said = (t - slot.voiceStart) / Math.max(0.1, slot.voiceSeconds);
    scene.querySelectorAll(".sub").forEach((element, chunkIndex) => {
      const chunk = DATA.chunks[index][chunkIndex];
      const active = (said >= chunk.from || chunkIndex === 0) && (said < chunk.to || chunkIndex === DATA.chunks[index].length - 1);
      element.style.opacity = active && t >= slot.voiceStart - 0.05 ? "1" : "0";
      const total = chunk.words.reduce((sum, length) => sum + length + 1, 0);
      let reached = 0;
      element.querySelectorAll("span").forEach((word, wordIndex) => {
        const share = chunk.from + (chunk.to - chunk.from) * (reached / total);
        word.classList.toggle("said", said >= share);
        reached += chunk.words[wordIndex] + 1;
      });
    });
    const bar = bars[index];
    bar.style.width = (t >= slot.end ? 100 : t <= slot.start ? 0 : ((t - slot.start) / (slot.end - slot.start)) * 100) + "%";
  });
  document.body.classList.toggle("on-end", scenes[current].classList.contains("end") && t >= DATA.timeline[current].start + DATA.crossfade / 2);
};
</script></body></html>`;
}

function run(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}: ${stderr.split("\n").slice(-4).join(" ")}`))));
    if (input) input(child.stdin).catch((error) => { child.kill(); reject(error); });
  });
}

/** Renders the reel to outFile. Returns the duration in seconds and the size in bytes. */
export async function renderReel(reel, outFile) {
  const scenes = (reel.scenes ?? []).map((scene) => ({ ...scene, shot: SHOTS.has(scene.shot) ? scene.shot : "dashboard-mobile" }));
  if (scenes.length < 2) throw new Error("A reel needs at least two scenes");
  const { timeline, duration, wav } = buildTimeline(scenes);
  const work = mkdtempSync(path.join(os.tmpdir(), "reel-"));
  try {
    const audioFile = path.join(work, "voice.wav");
    writeFileSync(audioFile, wav);
    const { chromium } = createRequire(import.meta.url)("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
      await page.setContent(pageHtml(scenes, timeline), { waitUntil: "load" });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images).map((image) => image.decode().catch(() => undefined)));
      });
      const frames = Math.ceil(duration * FPS);
      await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-y",
        "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
        "-i", audioFile,
        "-map", "0:v", "-map", "1:a",
        "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1",
        "-r", String(FPS), "-g", String(FPS * 2), "-keyint_min", String(FPS * 2), "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
        "-shortest", "-movflags", "+faststart",
        outFile,
      ], async (stdin) => {
        for (let frame = 0; frame < frames; frame++) {
          await page.evaluate((t) => window.__seek(t), frame / FPS);
          const jpeg = await page.screenshot({ type: "jpeg", quality: 90 });
          if (!stdin.write(jpeg)) await new Promise((resolve) => stdin.once("drain", resolve));
        }
        stdin.end();
      });
    } finally {
      await browser.close();
    }
    return { durationSec: Math.round(duration * 100) / 100, bytes: statSync(outFile).size };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// The job: ask the API, render, upload, report
// ---------------------------------------------------------------------------

/** Error text for the API and the public log: no links (the upload link is secret). */
function safeError(error) {
  return String(error?.message ?? error ?? "unknown error").replace(/https?:\/\/\S+/g, "[link]").replace(/token=\S+/gi, "[token]").slice(0, 400);
}

async function api(pathname, body) {
  const base = `${String(process.env.SUPABASE_URL).replace(/\/+$/, "")}/functions/v1/api`;
  const response = await fetch(`${base}${pathname}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SUPABASE_ANON_KEY}`,
      apikey: process.env.SUPABASE_ANON_KEY,
      "x-api-key": process.env.ADMIN_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(280_000),
  });
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) throw new Error(`The API answered HTTP ${response.status}${payload?.error ? `: ${payload.error}` : ""}`);
  return payload;
}

async function job() {
  for (const name of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "ADMIN_API_KEY"]) {
    if (!process.env[name]) throw new Error(`${name} must be set`);
  }
  const next = await api("/marketing/jobs/reels/next");
  if (next.status !== "render") {
    console.log(next.status === "idle" ? "No reel waits to be rendered." : `No reel rendered: ${next.reason ?? next.status}`);
    return;
  }
  const reel = next.reel;
  const outFile = path.join(mkdtempSync(path.join(os.tmpdir(), "reel-out-")), "reel.mp4");
  let result;
  try {
    result = await renderReel(reel, outFile);
    if (result.bytes > 50 * 1024 * 1024) throw new Error("The video is larger than 50 MB");
    const upload = await fetch(next.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "x-upsert": "true", "cache-control": "max-age=3600" },
      body: readFileSync(outFile),
      signal: AbortSignal.timeout(280_000),
    });
    if (!upload.ok) throw new Error(`The upload was refused (HTTP ${upload.status})`);
  } catch (error) {
    const message = safeError(error);
    await api("/marketing/jobs/reels/report", { id: reel.id, ok: false, error: message });
    console.log("The render failed; it is tried again on the next run.");
    throw new Error(message);
  } finally {
    rmSync(path.dirname(outFile), { recursive: true, force: true });
  }
  const report = await api("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: result.durationSec, bytes: result.bytes });
  if (report.status === "rendered") {
    console.log(`Reel rendered (${result.durationSec}s, ${(result.bytes / 1048576).toFixed(1)} MB). Channels: ${report.channels}, published: ${report.published}, waiting: ${report.waiting}, failed: ${report.failed}.`);
  } else {
    console.log(`The API did not accept the video${report.retry ? "; it is tried again on the next run" : ""}.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const task = args[0] === "--local"
    ? renderReel(JSON.parse(readFileSync(args[1], "utf8")), path.resolve(args[2] ?? "reel.mp4")).then((result) => console.log(`Rendered ${result.durationSec}s, ${result.bytes} bytes`))
    : job();
  task.catch((error) => {
    console.error(`Reel job failed: ${safeError(error)}`);
    process.exit(1);
  });
}
