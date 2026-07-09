const fs = require("fs");
const path = require("path");

const SERVER_ROOT = path.resolve(__dirname, "..");
const SETTINGS_PATH = path.join(SERVER_ROOT, "config", "settings.json");
const SUPPORTED_EXTENSIONS = [".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v"];

const DEFAULT_SETTINGS = {
  ffmpegPath: "",
  ffprobePath: "",
  inputDir: path.join(SERVER_ROOT, "input-videos"),
  outputDir: path.join(SERVER_ROOT, "output-videos"),
  tempDir: path.join(SERVER_ROOT, "temp"),
  logsDir: path.join(SERVER_ROOT, "logs"),
  defaultQualityPreset: "high",
  keepTempFiles: false,
  lastJobConfig: {
    keepDuration: 3,
    removeDuration: 3,
    patternMode: "keep-first",
    startOffset: 0,
    maxDuration: null,
    outputFilename: "",
    overwrite: false,
    outputMode: "combined",
    format: "mp4",
    quality: {
      preset: "high",
      crf: 18
    },
    transforms: {
      enabled: false,
      target: "none",
      customNth: 4,
      reversePlayback: "off",
      rotate: "none",
      flip: "none",
      muteAudioOnTransformedSegments: false
    }
  }
};

function ensureDirSync(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true });
}

function readJsonFileSafe(filePath, fallbackValue) {
  try {
    if (!fs.existsSync(filePath)) {
      return fallbackValue;
    }

    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    return fallbackValue;
  }
}

function writeJsonFile(filePath, value) {
  ensureDirSync(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function resolveSettingDirectory(candidatePath, fallbackPath) {
  if (!candidatePath || typeof candidatePath !== "string") {
    return fallbackPath;
  }

  if (path.isAbsolute(candidatePath)) {
    return path.normalize(candidatePath);
  }

  return path.resolve(SERVER_ROOT, candidatePath);
}

function normalizeSettings(rawSettings = {}) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    lastJobConfig: {
      ...DEFAULT_SETTINGS.lastJobConfig,
      ...(rawSettings.lastJobConfig || {}),
      quality: {
        ...DEFAULT_SETTINGS.lastJobConfig.quality,
        ...((rawSettings.lastJobConfig || {}).quality || {})
      },
      transforms: {
        ...DEFAULT_SETTINGS.lastJobConfig.transforms,
        ...((rawSettings.lastJobConfig || {}).transforms || {})
      }
    }
  };

  if (!["combined", "segments", "both"].includes(merged.lastJobConfig.outputMode)) {
    merged.lastJobConfig.outputMode = DEFAULT_SETTINGS.lastJobConfig.outputMode;
  }

  const normalized = {
    ...merged,
    inputDir: resolveSettingDirectory(merged.inputDir, DEFAULT_SETTINGS.inputDir),
    outputDir: resolveSettingDirectory(merged.outputDir, DEFAULT_SETTINGS.outputDir),
    tempDir: resolveSettingDirectory(merged.tempDir, DEFAULT_SETTINGS.tempDir),
    logsDir: resolveSettingDirectory(merged.logsDir, DEFAULT_SETTINGS.logsDir)
  };

  return normalized;
}

function loadSettings() {
  const savedSettings = readJsonFileSafe(SETTINGS_PATH, DEFAULT_SETTINGS);
  const normalized = normalizeSettings(savedSettings);
  ensureAppDirectories(normalized);
  if (!fs.existsSync(SETTINGS_PATH)) {
    saveSettings(normalized);
  }
  return normalized;
}

function saveSettings(settings) {
  const normalized = normalizeSettings(settings);
  ensureAppDirectories(normalized);
  writeJsonFile(SETTINGS_PATH, normalized);
  return normalized;
}

function ensureAppDirectories(settings) {
  ensureDirSync(settings.inputDir);
  ensureDirSync(settings.outputDir);
  ensureDirSync(settings.tempDir);
  ensureDirSync(settings.logsDir);
  ensureDirSync(path.dirname(SETTINGS_PATH));
}

function sanitizeFilename(filename, fallbackName = "output") {
  const input = String(filename || "").trim();
  const cleaned = input
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/\.+/g, ".")
    .replace(/^[_\.]+|[_\.]+$/g, "");

  return cleaned || fallbackName;
}

function normalizeReferencedFilename(filename) {
  const value = String(filename || "").trim();

  if (!value) {
    throw new Error("Filename is required.");
  }

  if (path.basename(value) !== value) {
    throw new Error("Invalid filename.");
  }

  return value;
}

function ensureOutputFilename(filename, format = "mp4", fallbackStem = "output") {
  const safeFormat = format === "mp4" ? "mp4" : "mp4";
  const safeName = sanitizeFilename(filename, `${fallbackStem}.${safeFormat}`);
  const parsed = path.parse(safeName);
  const finalBase = sanitizeFilename(parsed.name || fallbackStem, fallbackStem);
  return `${finalBase}.${safeFormat}`;
}

function isSupportedVideo(filename) {
  return SUPPORTED_EXTENSIONS.includes(path.extname(filename || "").toLowerCase());
}

function safeJoin(baseDir, filename) {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, filename);
  if (!target.startsWith(resolvedBase + path.sep) && target !== resolvedBase) {
    throw new Error("Invalid path.");
  }
  return target;
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getQualityProfile(quality, defaultPreset = "high") {
  const presetName = quality?.preset || defaultPreset || "high";
  const presets = {
    high: { crf: 18, ffmpegPreset: "veryfast", audioBitrate: "192k" },
    medium: { crf: 23, ffmpegPreset: "veryfast", audioBitrate: "160k" },
    low: { crf: 28, ffmpegPreset: "veryfast", audioBitrate: "128k" },
    custom: {
      crf: clamp(toNumber(quality?.crf) ?? 18, 0, 51),
      ffmpegPreset: "veryfast",
      audioBitrate: "192k"
    }
  };

  return presets[presetName] || presets.high;
}

function parseFrameRate(frameRateText) {
  if (!frameRateText || typeof frameRateText !== "string") {
    return null;
  }

  if (!frameRateText.includes("/")) {
    const direct = Number(frameRateText);
    return Number.isFinite(direct) ? direct : null;
  }

  const [numerator, denominator] = frameRateText.split("/").map(Number);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }

  return numerator / denominator;
}

function hasTransformOperations(transforms = {}) {
  if (!transforms.enabled) {
    return false;
  }

  if (transforms.target === "none") {
    return false;
  }

  return (
    transforms.reversePlayback !== "off" ||
    transforms.rotate !== "none" ||
    transforms.flip !== "none" ||
    Boolean(transforms.muteAudioOnTransformedSegments)
  );
}

function shouldTransformKeptSegment(keptIndex, transforms = {}) {
  if (!hasTransformOperations(transforms)) {
    return false;
  }

  switch (transforms.target) {
    case "every":
      return true;
    case "alternate":
      return keptIndex % 2 === 1;
    case "every-2nd":
      return (keptIndex + 1) % 2 === 0;
    case "every-3rd":
      return (keptIndex + 1) % 3 === 0;
    case "custom": {
      const nth = Math.max(1, toNumber(transforms.customNth) || 1);
      return (keptIndex + 1) % nth === 0;
    }
    default:
      return false;
  }
}

function buildSegmentPlan(options) {
  const {
    duration,
    keepDuration,
    removeDuration,
    patternMode,
    startOffset = 0,
    maxDuration = null,
    transforms = {}
  } = options;

  const effectiveStart = Math.max(0, toNumber(startOffset) || 0);
  const availableDuration = Math.max(0, duration - effectiveStart);
  const processDuration = maxDuration ? Math.min(availableDuration, maxDuration) : availableDuration;
  const cycleDuration = keepDuration + removeDuration;
  const plan = [];

  let cycleStart = 0;
  let keptIndex = 0;

  while (cycleStart < processDuration - 0.0001) {
    const keepWindowStart =
      patternMode === "remove-first" ? cycleStart + removeDuration : cycleStart;
    const keepWindowEnd = keepWindowStart + keepDuration;

    if (keepWindowStart < processDuration) {
      const boundedEnd = Math.min(processDuration, keepWindowEnd);
      const segmentDuration = boundedEnd - keepWindowStart;

      if (segmentDuration > 0.0001) {
        const transformed = shouldTransformKeptSegment(keptIndex, transforms);
        plan.push({
          index: plan.length,
          keptIndex,
          start: effectiveStart + keepWindowStart,
          duration: Number(segmentDuration.toFixed(3)),
          transformed,
          rotate: transformed ? transforms.rotate : "none",
          flip: transformed ? transforms.flip : "none",
          reversePlayback: transformed ? transforms.reversePlayback : "off",
          muteAudioOnTransformedSegments:
            transformed && Boolean(transforms.muteAudioOnTransformedSegments)
        });
        keptIndex += 1;
      }
    }

    cycleStart += cycleDuration;
  }

  return {
    plan,
    effectiveStart,
    processDuration: Number(processDuration.toFixed(3)),
    estimatedOutputDuration: Number(
      plan.reduce((sum, segment) => sum + segment.duration, 0).toFixed(3)
    )
  };
}

function appendLog(logFilePath, message) {
  ensureDirSync(path.dirname(logFilePath));
  const line = `[${new Date().toISOString()}] ${message}\n`;
  fs.appendFileSync(logFilePath, line, "utf8");
}

function removeDirectorySafe(directoryPath) {
  if (fs.existsSync(directoryPath)) {
    fs.rmSync(directoryPath, { recursive: true, force: true });
  }
}

function formatSeconds(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const secs = Math.floor(value % 60);
  return [hours, minutes, secs]
    .map((unit, index) => String(unit).padStart(index === 0 ? 1 : 2, "0"))
    .join(":");
}

module.exports = {
  DEFAULT_SETTINGS,
  SERVER_ROOT,
  SETTINGS_PATH,
  SUPPORTED_EXTENSIONS,
  appendLog,
  buildSegmentPlan,
  clamp,
  ensureAppDirectories,
  ensureDirSync,
  ensureOutputFilename,
  formatSeconds,
  getQualityProfile,
  hasTransformOperations,
  isSupportedVideo,
  loadSettings,
  normalizeSettings,
  normalizeReferencedFilename,
  parseFrameRate,
  readJsonFileSafe,
  removeDirectorySafe,
  safeJoin,
  sanitizeFilename,
  saveSettings,
  shouldTransformKeptSegment,
  toNumber,
  writeJsonFile
};
