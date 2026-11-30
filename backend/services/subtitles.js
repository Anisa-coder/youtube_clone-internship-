import path from "node:path";

export const MAX_SUBTITLE_BYTES = 1024 * 1024;

export function subtitlePath(uploadDir, videoFile) {
  return path.join(uploadDir, "videos", path.parse(videoFile).name + ".vtt");
}

export function validateSubtitle(bytes, language = "en") {
  let canonicalLanguage;
  try {
    if (typeof language !== "string" || language.length > 35) throw new RangeError();
    canonicalLanguage = new Intl.Locale(language.trim()).toString();
  } catch {
    return { error: "Enter a valid subtitle language code, such as en or hi" };
  }
  if (!readSubtitleCues(bytes).length) {
    return { error: "Upload a UTF-8 WebVTT subtitle file with at least one timed cue" };
  }
  return { language: canonicalLanguage };
}

function timestampSeconds(timestamp) {
  const [seconds, minutes, hours = 0] = timestamp.split(":").reverse().map(Number);
  return hours * 3600 + minutes * 60 + seconds;
}

export function readSubtitleCues(bytes) {
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
  } catch {
    return [];
  }
  const [header, ...blocks] = source.split(/\n{2,}/);
  if (!/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(header) || header.includes("-->") || source.includes("\0")) return [];

  return blocks.flatMap(block => {
    const lines = block.split("\n");
    const timingIndex = lines[0].includes("-->") ? 0 : 1;
    const timing = lines[timingIndex]?.match(/^((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})[ \t]+-->[ \t]+((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})([ \t].*)?$/);
    if (!timing || /^NOTE(?:[ \t]|$)/.test(lines[0]) || !lines.slice(timingIndex + 1).some(line => line.trim())) return [];
    const start = timestampSeconds(timing[1]);
    const end = timestampSeconds(timing[2]);
    if (!Number.isFinite(end) || end <= start) return [];
    return [{ block, lines, timingIndex, timing, start, end }];
  });
}

export function previewSubtitles(bytes, limit) {
  const limitTimestamp = new Date(limit * 1000).toISOString().slice(11, 23);
  const cues = readSubtitleCues(bytes).filter(cue => cue.start < limit).map(cue => {
    if (cue.end <= limit) return cue.block;
    cue.lines[cue.timingIndex] = `${cue.timing[1]} --> ${limitTimestamp}${cue.timing[3] || ""}`;
    return cue.lines.join("\n");
  });
  return ["WEBVTT", ...cues, ""].join("\n\n");
}
