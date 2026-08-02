const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { spawn } = require("child_process");

const { ensureDirSync, normalizeReferencedFilename, safeJoin, sanitizeFilename } = require("./utils");
const { roundTime } = require("./planBuilder");

const sceneJobs = new Map();

function getSceneCacheDirectory(settings) {
  return path.join(path.dirname(settings.logsDir), "config", "scene-cache");
}

function getSceneThumbnailDirectory(settings, filename) {
  return path.join(getSceneCacheDirectory(settings), "thumbnails", sanitizeFilename(path.parse(filename).name));
}

function getSceneCachePath(settings, filename) {
  return path.join(
    getSceneCacheDirectory(settings),
    `${sanitizeFilename(path.parse(filename).name)}.scenes.json`
  );
}

function getSceneLogDirectory(settings) {
  return path.join(settings.logsDir, "scene-detection");
}

function getBinaryPaths(settings) {
  const ffmpeg = settings.ffmpegPath || require("ffmpeg-static");
  const ffprobe = settings.ffprobePath || require("ffprobe-static").path;
  return { ffmpeg, ffprobe };
}

function buildInputFingerprint(stats, filename) {
  return `${filename}:${stats.size}:${stats.mtimeMs}`;
}

function readSceneCache(settings, filename) {
  const cachePath = getSceneCachePath(settings, filename);
  if (!fs.existsSync(cachePath)) {
    return null;
  }

  return JSON.parse(fs.readFileSync(cachePath, "utf8"));
}

function writeSceneCache(settings, filename, value) {
  const cacheDirectory = getSceneCacheDirectory(settings);
  ensureDirSync(cacheDirectory);
  const cachePath = getSceneCachePath(settings, filename);
  fs.writeFileSync(cachePath, JSON.stringify(value, null, 2), "utf8");
  return cachePath;
}

function deleteSceneCache(settings, filename) {
  const cachePath = getSceneCachePath(settings, filename);
  if (fs.existsSync(cachePath)) {
    fs.unlinkSync(cachePath);
  }

  const thumbnailDirectory = getSceneThumbnailDirectory(settings, filename);
  if (fs.existsSync(thumbnailDirectory)) {
    fs.rmSync(thumbnailDirectory, { recursive: true, force: true });
  }
}

function createSceneJob(payload) {
  const jobId = `scene_${randomUUID()}`;
  const job = {
    jobId,
    status: "queued",
    percent: 0,
    stage: "Queued",
    message: "Waiting to start",
    error: null,
    result: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currentProcess: null,
    cancelRequested: false,
    payload
  };

  sceneJobs.set(jobId, job);
  return job;
}

function updateSceneJob(jobId, patch) {
  const job = sceneJobs.get(jobId);
  if (!job) {
    return null;
  }

  Object.assign(job, patch, { updatedAt: Date.now() });
  return job;
}

function getSceneJob(jobId) {
  return sceneJobs.get(jobId) || null;
}

function cancelSceneJob(jobId) {
  const job = sceneJobs.get(jobId);
  if (!job) {
    return null;
  }

  job.cancelRequested = true;
  if (job.currentProcess && !job.currentProcess.killed) {
    job.currentProcess.kill("SIGTERM");
  }

  return updateSceneJob(jobId, {
    status: "cancelled",
    stage: "Cancelled",
    message: "Scene detection cancelled."
  });
}

function parseFfmpegProgressLine(line) {
  const match = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) {
    return null;
  }

  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function parseSceneMetadata(output) {
  const sceneChanges = [];
  const regex = /frame:\s*\d+\s+pts:\s*\d+\s+pts_time:([0-9.]+)[\s\S]*?lavfi\.(?:scene_score|scd\.score)=([0-9.]+)/g;
  let match = regex.exec(output);

  while (match) {
    sceneChanges.push({
      time: roundTime(Number(match[1])),
      score: roundTime(Number(match[2]))
    });
    match = regex.exec(output);
  }

  return sceneChanges;
}

function filterSceneChanges(sceneChanges, options) {
  const filtered = [];
  const processStart = Math.max(0, Number(options.startOffset) || 0);
  const processEnd =
    options.maxDuration !== null && options.maxDuration !== undefined
      ? processStart + Number(options.maxDuration)
      : Number.MAX_SAFE_INTEGER;
  const minimumGap = Math.max(0.1, Number(options.minSceneLength) || 1.5);

  for (const marker of sceneChanges.sort((left, right) => left.time - right.time)) {
    if (marker.time < processStart || marker.time > processEnd) {
      continue;
    }

    const previous = filtered[filtered.length - 1];
    if (previous && marker.time - previous.time < minimumGap) {
      if ((marker.score || 0) > (previous.score || 0)) {
        filtered[filtered.length - 1] = marker;
      }
      continue;
    }

    filtered.push(marker);
  }

  return filtered;
}

function buildScenesFromMarkers(duration, sceneChanges, options) {
  const processStart = Math.max(0, Number(options.startOffset) || 0);
  const processEnd =
    options.maxDuration !== null && options.maxDuration !== undefined
      ? Math.min(duration, processStart + Number(options.maxDuration))
      : duration;
  const boundaries = [processStart, ...sceneChanges.map((marker) => marker.time), processEnd];
  const scenes = [];

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = roundTime(boundaries[index]);
    const end = roundTime(boundaries[index + 1]);
    if (end - start <= 0.0001) {
      continue;
    }

    scenes.push({
      id: `scene_${index + 1}`,
      index: index + 1,
      start,
      end,
      duration: roundTime(end - start),
      score: index === 0 ? null : sceneChanges[index - 1]?.score ?? null,
      protected: false,
      removed: false,
      important: false
    });
  }

  return scenes;
}

async function probeDuration(inputPath, settings) {
  const { ffprobe } = getBinaryPaths(settings);
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffprobe,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", inputPath],
      { windowsHide: true }
    );
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `FFprobe failed with code ${code}`));
        return;
      }
      resolve(Number(stdout.trim() || 0));
    });
  });
}

function mergeManualSceneState(cached, freshScenes) {
  if (!cached || !Array.isArray(cached.scenes)) {
    return freshScenes;
  }

  return freshScenes.map((scene) => {
    const previous = cached.scenes.find((entry) => entry.index === scene.index);
    return previous
      ? {
          ...scene,
          protected: Boolean(previous.protected),
          removed: Boolean(previous.removed),
          important: Boolean(previous.important),
          label: previous.label || scene.label
        }
      : scene;
  });
}

async function generateSceneThumbnail({
  settings,
  inputPath,
  filename,
  scene,
  index
}) {
  const { ffmpeg } = getBinaryPaths(settings);
  const thumbnailDirectory = getSceneThumbnailDirectory(settings, filename);
  ensureDirSync(thumbnailDirectory);
  const thumbnailName = `scene-${String(index + 1).padStart(3, "0")}.jpg`;
  const thumbnailPath = path.join(thumbnailDirectory, thumbnailName);

  await new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      ["-y", "-hide_banner", "-ss", String(scene.start), "-i", inputPath, "-frames:v", "1", "-q:v", "3", thumbnailPath],
      { windowsHide: true }
    );
    let stderr = "";

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Thumbnail generation failed with code ${code}`));
        return;
      }
      resolve();
    });
  });

  return thumbnailName;
}

async function analyzeScenesWithFFmpeg({
  inputPath,
  filename,
  settings,
  threshold,
  minSceneLength,
  startOffset,
  maxDuration,
  saveThumbnails,
  onProgress
}) {
  const { ffmpeg } = getBinaryPaths(settings);
  const duration = await probeDuration(inputPath, settings);
  const processDuration =
    maxDuration !== null && maxDuration !== undefined
      ? Math.min(duration - startOffset, maxDuration)
      : Math.max(0, duration - startOffset);
  const thresholdValue = Number(threshold) || 10;
  const thresholdRatio = Math.min(0.95, Math.max(0.01, thresholdValue / 100));
  const startValue = Math.max(0, Number(startOffset) || 0);
  const logDirectory = getSceneLogDirectory(settings);
  ensureDirSync(logDirectory);

  onProgress?.({
    percent: 8,
    stage: "Running FFmpeg scene analysis",
    message: "Scanning frames for scene changes."
  });

  const metadataChunks = [];

  await new Promise((resolve, reject) => {
    const args = [
      "-hide_banner",
      "-ss",
      String(startValue),
      ...(processDuration > 0 ? ["-t", String(processDuration)] : []),
      "-i",
      inputPath,
      "-vf",
      `select=gt(scene\\,${thresholdRatio}),metadata=print:file=-`,
      "-an",
      "-f",
      "null",
      process.platform === "win32" ? "NUL" : "/dev/null"
    ];
    const child = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      metadataChunks.push(chunk.toString());
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      metadataChunks.push(text);
      stderr += text;
      const seconds = parseFfmpegProgressLine(text);
      if (seconds !== null && processDuration > 0) {
        const percent = 8 + Math.min(52, Math.round((seconds / processDuration) * 52));
        onProgress?.({
          percent,
          stage: "Running FFmpeg scene analysis",
          message: `Scanning video frames around ${roundTime(seconds)}s`
        });
      }
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Scene detection failed with code ${code}`));
        return;
      }
      resolve();
    });
  });

  onProgress?.({
    percent: 64,
    stage: "Parsing scene scores",
    message: "Converting FFmpeg metadata into scene markers."
  });

  const rawSceneChanges = parseSceneMetadata(metadataChunks.join("\n"));
  const sceneChanges = filterSceneChanges(rawSceneChanges, {
    startOffset,
    maxDuration,
    minSceneLength
  });

  onProgress?.({
    percent: 76,
    stage: "Building scene list",
    message: "Constructing scene ranges from detected changes."
  });

  let scenes = buildScenesFromMarkers(duration, sceneChanges, {
    startOffset,
    maxDuration
  });

  if (saveThumbnails) {
    onProgress?.({
      percent: 84,
      stage: "Generating thumbnails",
      message: "Saving scene-start thumbnails."
    });

    const sceneLimit = Math.min(scenes.length, 300);
    for (let index = 0; index < sceneLimit; index += 1) {
      try {
        const thumbnail = await generateSceneThumbnail({
          settings,
          inputPath,
          filename,
          scene: scenes[index],
          index
        });
        scenes[index].thumbnail = thumbnail;
      } catch (error) {
        scenes[index].thumbnailError = error.message;
      }
    }
  }

  const averageSceneDuration =
    scenes.length > 0
      ? roundTime(scenes.reduce((sum, scene) => sum + scene.duration, 0) / scenes.length)
      : 0;

  return {
    filename,
    duration: roundTime(duration),
    engine: "ffmpeg-scdet",
    threshold: thresholdValue,
    minSceneLength: Number(minSceneLength) || 1.5,
    createdAt: new Date().toISOString(),
    sceneChanges,
    scenes,
    stats: {
      sceneChangesCount: sceneChanges.length,
      scenesCount: scenes.length,
      averageSceneDuration,
      shortestSceneDuration: scenes.length
        ? Math.min(...scenes.map((scene) => scene.duration))
        : 0,
      longestSceneDuration: scenes.length
        ? Math.max(...scenes.map((scene) => scene.duration))
        : 0
    }
  };
}

async function startSceneDetectionJob({
  settings,
  inputPath,
  filename,
  payload
}) {
  const job = createSceneJob(payload);

  updateSceneJob(job.jobId, {
    status: "processing",
    stage: "Preparing scene detection",
    percent: 3,
    message: "Preparing scene detection job."
  });

  const inputStats = fs.statSync(inputPath);
  const inputHash = buildInputFingerprint(inputStats, filename);
  const existingCache = readSceneCache(settings, filename);

  analyzeScenesWithFFmpeg({
    inputPath,
    filename,
    settings,
    threshold: payload.threshold,
    minSceneLength: payload.minSceneLength,
    startOffset: payload.startOffset,
    maxDuration: payload.maxDuration,
    saveThumbnails: payload.saveThumbnails,
    onProgress: ({ percent, stage, message }) => {
      updateSceneJob(job.jobId, {
        percent,
        stage,
        message
      });
    }
  })
    .then((result) => {
      const mergedScenes = mergeManualSceneState(existingCache, result.scenes);
      const sceneCache = {
        ...result,
        inputHash,
        manualEditsUpdatedAt: existingCache?.manualEditsUpdatedAt || null,
        scenes: mergedScenes,
        protectedRanges: mergedScenes
          .filter((scene) => scene.protected)
          .map((scene) => ({
            start: scene.start,
            end: scene.end,
            label: scene.label || `Protected scene ${scene.index}`
          })),
        manualRemoveRanges: mergedScenes
          .filter((scene) => scene.removed)
          .map((scene) => ({
            start: scene.start,
            end: scene.end,
            label: scene.label || `Removed scene ${scene.index}`
          }))
      };
      writeSceneCache(settings, filename, sceneCache);
      updateSceneJob(job.jobId, {
        status: "done",
        percent: 100,
        stage: "Done",
        message: "Scene detection completed successfully.",
        result: sceneCache
      });
    })
    .catch((error) => {
      updateSceneJob(job.jobId, {
        status: "failed",
        stage: "Failed",
        message: error.message || "Scene detection failed.",
        error: error.message || "Scene detection failed."
      });
    });

  return job;
}

function getCachedSceneResult(settings, inputPath, filename) {
  const cached = readSceneCache(settings, filename);
  if (!cached) {
    return null;
  }

  const stats = fs.statSync(inputPath);
  const inputHash = buildInputFingerprint(stats, filename);
  if (cached.inputHash !== inputHash) {
    return null;
  }

  return cached;
}

function updateCachedSceneAction(settings, inputPath, filename, payload) {
  const cached = getCachedSceneResult(settings, inputPath, filename);
  if (!cached) {
    throw new Error("No valid cached scene result was found for this video.");
  }

  const sceneIndex = Number(payload.sceneIndex);
  const scene = cached.scenes.find((entry) => entry.index === sceneIndex);
  if (!scene) {
    throw new Error("Scene not found.");
  }

  switch (payload.action) {
    case "protect-scene":
      scene.protected = !scene.protected;
      break;
    case "remove-scene":
      scene.removed = !scene.removed;
      break;
    case "mark-important":
      scene.important = !scene.important;
      break;
    case "delete-marker": {
      const index = cached.sceneChanges.findIndex((entry) => roundTime(entry.time) === roundTime(scene.end));
      if (index >= 0) {
        cached.sceneChanges.splice(index, 1);
      }
      cached.scenes = cached.scenes.filter((entry) => entry.index !== sceneIndex);
      cached.scenes = cached.scenes.map((entry, idx) => ({
        ...entry,
        index: idx + 1
      }));
      break;
    }
    default:
      throw new Error("Invalid scene action.");
  }

  if (payload.action !== "delete-marker") {
    cached.protectedRanges = cached.scenes
      .filter((entry) => entry.protected)
      .map((entry) => ({
        start: entry.start,
        end: entry.end,
        label: entry.label || `Protected scene ${entry.index}`
      }));
    cached.manualRemoveRanges = cached.scenes
      .filter((entry) => entry.removed)
      .map((entry) => ({
        start: entry.start,
        end: entry.end,
        label: entry.label || `Removed scene ${entry.index}`
      }));
  }

  cached.manualEditsUpdatedAt = new Date().toISOString();
  writeSceneCache(settings, filename, cached);
  return cached;
}

function getSceneThumbnailPath(settings, filename, thumbName) {
  const directory = getSceneThumbnailDirectory(settings, filename);
  return safeJoin(directory, thumbName);
}

module.exports = {
  cancelSceneJob,
  createSceneJob,
  deleteSceneCache,
  getCachedSceneResult,
  getSceneCacheDirectory,
  getSceneCachePath,
  getSceneJob,
  getSceneLogDirectory,
  getSceneThumbnailPath,
  readSceneCache,
  startSceneDetectionJob,
  updateCachedSceneAction,
  writeSceneCache
};
