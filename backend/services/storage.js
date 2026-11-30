import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

let cachedClient = null;
let cachedSignature = "";

export function storageKey(...parts) {
  return parts.flatMap(part => String(part || "").split(/[\\/]+/)).filter(Boolean).join("/");
}

export function objectStorageEnabled(config) {
  return Boolean(config.objectStorage?.endpoint && config.objectStorage?.bucket && config.objectStorage?.accessKeyId && config.objectStorage?.secretAccessKey);
}

function client(config) {
  if (!objectStorageEnabled(config)) return null;
  const storage = config.objectStorage;
  const signature = `${storage.endpoint}|${storage.region}|${storage.accessKeyId}|${storage.forcePathStyle}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedSignature = signature;
    cachedClient = new S3Client({
      endpoint: storage.endpoint,
      region: storage.region,
      forcePathStyle: storage.forcePathStyle,
      credentials: { accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey },
    });
  }
  return cachedClient;
}

async function localExists(filePath) {
  try { return await stat(filePath); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

export async function storedMetadata(config, key, localPath = "") {
  const local = localPath ? await localExists(localPath) : null;
  if (local) return { size: local.size, contentType: mimeFor(localPath), local: true };
  const s3 = client(config);
  if (!s3) return null;
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key) }));
    return { size: Number(head.ContentLength || 0), contentType: head.ContentType || mimeFor(key), local: false };
  } catch (error) {
    if (["NoSuchKey", "NotFound", "NoSuchBucket"].includes(error.name) || error.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

export async function putFile(config, key, filePath, contentType = "application/octet-stream") {
  const s3 = client(config);
  if (!s3) return false;
  const metadata = await stat(filePath);
  await s3.send(new PutObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key), Body: createReadStream(filePath), ContentLength: metadata.size, ContentType: contentType }));
  return true;
}

export async function putBuffer(config, key, buffer, contentType = "application/octet-stream") {
  const s3 = client(config);
  if (!s3) return false;
  await s3.send(new PutObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key), Body: buffer, ContentLength: buffer.length, ContentType: contentType }));
  return true;
}

export async function deleteStored(config, key) {
  const s3 = client(config);
  if (!s3) return false;
  await s3.send(new DeleteObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key) }));
  return true;
}

export async function deleteStoredPrefix(config, prefix) {
  const s3 = client(config);
  if (!s3) return 0;
  const normalizedPrefix = `${storageKey(prefix).replace(/\/$/, "")}/`;
  let continuationToken;
  let deleted = 0;
  do {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: config.objectStorage.bucket, Prefix: normalizedPrefix, ContinuationToken: continuationToken }));
    const objects = (listed.Contents || []).flatMap(item => item.Key ? [{ Key: item.Key }] : []);
    if (objects.length) {
      const result = await s3.send(new DeleteObjectsCommand({ Bucket: config.objectStorage.bucket, Delete: { Objects: objects, Quiet: true } }));
      if (result.Errors?.length) throw new Error(`Could not delete ${result.Errors.length} stored media object(s)`);
      deleted += objects.length;
    }
    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (continuationToken);
  return deleted;
}

export async function readStoredBuffer(config, key, localPath = "") {
  if (localPath && await localExists(localPath)) return readFile(localPath);
  const s3 = client(config);
  if (!s3) throw Object.assign(new Error("Stored media is unavailable"), { code: "ENOENT" });
  const result = await s3.send(new GetObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key) }));
  return Buffer.from(await result.Body.transformToByteArray());
}

export async function ensureLocalFile(config, key, localPath) {
  if (await localExists(localPath)) return localPath;
  const s3 = client(config);
  if (!s3) throw Object.assign(new Error("Stored media is unavailable"), { code: "ENOENT" });
  const result = await s3.send(new GetObjectCommand({ Bucket: config.objectStorage.bucket, Key: storageKey(key) }));
  await mkdir(path.dirname(localPath), { recursive: true });
  await pipeline(result.Body, createWriteStream(localPath, { flags: "wx" })).catch(async error => {
    if (error.code !== "EEXIST") throw error;
  });
  return localPath;
}

export async function uploadDirectory(config, localDirectory, keyPrefix) {
  if (!objectStorageEnabled(config)) return 0;
  let uploaded = 0;
  for (const entry of await readdir(localDirectory, { withFileTypes: true })) {
    const local = path.join(localDirectory, entry.name);
    const key = storageKey(keyPrefix, entry.name);
    if (entry.isDirectory()) uploaded += await uploadDirectory(config, local, key);
    else if (entry.isFile()) { await putFile(config, key, local, mimeFor(entry.name)); uploaded++; }
  }
  return uploaded;
}

export function mimeFor(filename) {
  const extension = path.extname(filename).toLowerCase();
  return ({ ".mp4": "video/mp4", ".webm": "video/webm", ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".vtt": "text/vtt; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" })[extension] || "application/octet-stream";
}

function contentDisposition(filename) {
  const safe = String(filename || "download").replace(/[\r\n"\\]/g, "_");
  return `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

export async function sendStoredFile({ config, key, localPath, req, res, next, contentType, downloadName = "", cacheControl = "private, no-store" }) {
  const local = localPath ? await localExists(localPath) : null;
  res.set("Cache-Control", cacheControl);
  if (contentType) res.type(contentType);
  if (downloadName) res.set("Content-Disposition", contentDisposition(downloadName));
  if (local) return res.sendFile(localPath, error => { if (error && !res.headersSent) next(error); });
  const s3 = client(config);
  if (!s3) return next(Object.assign(new Error("Stored media is unavailable"), { status: 404 }));
  try {
    const objectKey = storageKey(key);
    const head = await s3.send(new HeadObjectCommand({ Bucket: config.objectStorage.bucket, Key: objectKey }));
    const total = Number(head.ContentLength || 0);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") || "");
    let rangeHeader;
    if (range && total) {
      const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2] || 0));
      const end = range[1] ? Math.min(total - 1, range[2] ? Number(range[2]) : total - 1) : total - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= total) return res.status(416).set("Content-Range", `bytes */${total}`).end();
      rangeHeader = `bytes=${start}-${end}`;
      res.status(206).set({ "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) });
    } else if (total) res.set("Content-Length", String(total));
    res.set("Accept-Ranges", "bytes");
    if (!contentType && head.ContentType) res.type(head.ContentType);
    const result = await s3.send(new GetObjectCommand({ Bucket: config.objectStorage.bucket, Key: objectKey, ...(rangeHeader ? { Range: rangeHeader } : {}) }));
    result.Body.once("error", next).pipe(res);
  } catch (error) {
    if (["NoSuchKey", "NotFound", "NoSuchBucket"].includes(error.name)) return res.status(404).end();
    next(error);
  }
}

export async function writeLocalAndStored(config, key, localPath, buffer, contentType) {
  await mkdir(path.dirname(localPath), { recursive: true });
  await writeFile(localPath, buffer, { flag: "wx" });
  await putBuffer(config, key, buffer, contentType);
}
