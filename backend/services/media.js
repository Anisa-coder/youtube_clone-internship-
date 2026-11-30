import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import MediaJob from "../model/media-job.js";
import Video from "../model/video.js";
import { ensureLocalFile, readStoredBuffer, storageKey, uploadDirectory } from "./storage.js";

const QUALITIES = [480, 720, 1080, 2160];
const PREVIEW_INTERVAL_SECONDS = 10;
let workerRunning = false;

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-8000); });
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(new Error(`${path.basename(command)} exited with ${code}: ${stderr}`)));
  });
}

async function probe(config, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ffprobePath, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", input], { windowsHide: true });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", code => {
      if (code !== 0) return reject(new Error(`ffprobe exited with ${code}: ${stderr.slice(-2000)}`));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error("ffprobe returned invalid metadata")); }
    });
  });
}

export async function probeVideoDuration(config, input) {
  const metadata = await probe(config, input);
  const duration = Number(metadata.format?.duration || 0);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Video duration is unavailable");
  return duration;
}

export async function queueExistingVideos() {
  const videos = await Video.find({ processingStatus: { $ne: "ready" } }).select("_id").limit(1000);
  for (const video of videos) {
    await MediaJob.updateOne({ video: video._id }, { $setOnInsert: { video: video._id, status: "pending" } }, { upsert: true });
    await MediaJob.updateOne(
      { video: video._id, status: "failed", error: /^spawn ff(?:mpeg|probe) ENOENT$/ },
      { $set: { status: "pending", attempts: 0, error: "", lockedAt: null } },
    );
  }
  const previewsMissing = await Video.find({
    processingStatus: "ready",
    $or: [{ previewCount: { $exists: false } }, { previewCount: { $lte: 0 } }],
  }).select("_id").limit(1000);
  for (const video of previewsMissing) {
    await MediaJob.updateOne(
      { video: video._id },
      { $set: { status: "pending", attempts: 0, error: "", lockedAt: null }, $setOnInsert: { video: video._id } },
      { upsert: true },
    );
  }
}

async function generatePreviews(config, video, input, durationSeconds) {
  const previewDir = path.join(config.uploadDir, "media", String(video._id), "previews");
  await mkdir(previewDir, { recursive: true });
  await run(config.ffmpegPath, [
    "-y", "-i", input,
    "-vf", `fps=1/${PREVIEW_INTERVAL_SECONDS},scale=320:-2`,
    "-q:v", "4", "-start_number", "0",
    path.join(previewDir, "preview-%05d.jpg"),
  ]);
  return Math.max(1, Math.ceil(durationSeconds / PREVIEW_INTERVAL_SECONDS));
}

async function processVideo(config, job) {
  const video = await Video.findById(job.video);
  if (!video) { await MediaJob.deleteOne({ _id: job._id }); return; }
  const input = path.join(config.uploadDir, "videos", video.videoFile);
  await ensureLocalFile(config, storageKey("videos", video.videoFile), input);
  const metadata = await probe(config, input);
  const stream = metadata.streams?.[0];
  const sourceHeight = Number(stream?.height || 0);
  const durationSeconds = Number(metadata.format?.duration || 0);
  if (!sourceHeight || !Number.isFinite(durationSeconds)) throw new Error("Video metadata is unavailable");
  if (video.renditions?.length && !video.previewCount) {
    const previewCount = await generatePreviews(config, video, input, durationSeconds);
    await uploadDirectory(config, path.join(config.uploadDir, "media", String(video._id), "previews"), storageKey("media", video._id, "previews"));
    await Video.updateOne({ _id: video._id }, { $set: {
      processingStatus: "ready", processingError: "", durationSeconds,
      previewIntervalSeconds: PREVIEW_INTERVAL_SECONDS, previewCount,
    } });
    await MediaJob.updateOne({ _id: job._id }, { $set: { status: "complete", error: "" } });
    return;
  }
  const heights = QUALITIES.filter(height => height <= sourceHeight);
  if (!heights.length) heights.push(Math.min(480, sourceHeight));
  const renditions = [];
  for (const height of heights) {
    const relativeDir = path.join(String(video._id), String(height));
    const outputDir = path.join(config.uploadDir, "media", relativeDir);
    await mkdir(outputDir, { recursive: true });
    const downloadPath = path.join(outputDir, "video.mp4");
    const playlistPath = path.join(outputDir, "index.m3u8");
    await run(config.ffmpegPath, ["-y", "-i", input, "-vf", `scale=-2:min(${height}\\,ih)`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", downloadPath]);
    await run(config.ffmpegPath, ["-y", "-i", downloadPath, "-c", "copy", "-start_number", "0", "-hls_time", "6", "-hls_list_size", "0", "-hls_playlist_type", "vod", "-hls_flags", "independent_segments", "-hls_segment_filename", path.join(outputDir, "segment-%05d.ts"), playlistPath]);
    renditions.push({ quality: height, playlistFile: path.join(relativeDir, "index.m3u8").replaceAll("\\", "/"), downloadFile: path.join(relativeDir, "video.mp4").replaceAll("\\", "/"), fileSize: (await stat(downloadPath)).size });
  }
  const previewCount = await generatePreviews(config, video, input, durationSeconds);
  await uploadDirectory(config, path.join(config.uploadDir, "media", String(video._id)), storageKey("media", video._id));
  await Video.updateOne({ _id: video._id }, { $set: {
    processingStatus: "ready", processingError: "", durationSeconds, renditions,
    previewIntervalSeconds: PREVIEW_INTERVAL_SECONDS, previewCount,
  } });
  await MediaJob.updateOne({ _id: job._id }, { $set: { status: "complete", error: "" } });
}

export async function recoverMediaJobs(config) {
  if (workerRunning) return;
  workerRunning = true;
  try {
    await MediaJob.updateMany({ status: "processing", lockedAt: { $lte: new Date(Date.now() - 30 * 60 * 1000) } }, { $set: { status: "pending", lockedAt: null } });
    const job = await MediaJob.findOneAndUpdate({ status: "pending", attempts: { $lt: 3 } }, { $set: { status: "processing", lockedAt: new Date() }, $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, returnDocument: "after" });
    if (!job) return;
    await Video.updateOne({ _id: job.video, processingStatus: { $ne: "ready" } }, { $set: { processingStatus: "processing" } });
    try { await processVideo(config, job); }
    catch (error) {
      const retry = job.attempts < 3;
      await Promise.all([
        MediaJob.updateOne({ _id: job._id }, { $set: { status: retry ? "pending" : "failed", error: error.message, lockedAt: null } }),
        Video.updateOne({ _id: job.video }, { $set: { processingStatus: retry ? "pending" : "failed", processingError: error.message } }),
      ]);
    }
  } finally { workerRunning = false; }
}

export function createPlaybackToken(config, claims) {
  const payload = Buffer.from(JSON.stringify({ ...claims, exp: Date.now() + 15 * 60 * 1000 })).toString("base64url");
  const mac = createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyPlaybackToken(config, token, videoId) {
  if (typeof token !== "string" || token.length > 3000) return null;
  const [payload, supplied] = token.split(".");
  if (!payload || !supplied) return null;
  const expected = createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");
  const left = Buffer.from(expected), right = Buffer.from(supplied);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return claims.videoId === videoId && claims.exp > Date.now() ? claims : null;
  } catch { return null; }
}

export async function protectedPlaylist(config, video, rendition, token, previewSeconds = null) {
  const filePath = path.join(config.uploadDir, "media", rendition.playlistFile);
  const source = (await readStoredBuffer(config, storageKey("media", rendition.playlistFile), filePath)).toString("utf8");
  let elapsed = 0;
  const output = [];
  const lines = source.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith("#EXTINF:")) {
      const duration = Number(line.slice(8).split(",")[0]);
      if (previewSeconds !== null && elapsed >= previewSeconds) break;
      output.push(line);
      const segment = lines[index + 1];
      if (segment && !segment.startsWith("#")) {
        output.push(`/api/videos/${video._id}/segments/${rendition.quality}/${encodeURIComponent(segment)}?token=${encodeURIComponent(token)}`);
        elapsed += duration;
        index += 1;
      }
    } else if (line && line !== "#EXT-X-ENDLIST") output.push(line);
  }
  output.push("#EXT-X-ENDLIST", "");
  return output.join("\n");
}
