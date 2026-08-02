const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const cors = require("cors");
const express = require("express");
const morgan = require("morgan");

const JobManager = require("./jobManager");
const { processVideo, probeVideo, testBinaries } = require("./ffmpegService");
const { buildProcessingPlan } = require("./planBuilder");
const {
  deleteSceneCache,
  getCachedSceneResult,
  getSceneJob,
  getSceneThumbnailPath,
  startSceneDetectionJob,
  cancelSceneJob,
  updateCachedSceneAction
} = require("./sceneDetectionService");
const {
  ensureAppDirectories,
  ensureOutputFilename,
  loadSettings,
  normalizeReferencedFilename,
  normalizeSettings,
  removeDirectorySafe,
  saveSettings,
  toNumber
} = require("./utils");
const {
  getInputVideoPath,
  getOutputVideoPath,
  listInputVideos,
  listOutputVideos
} = require("./videoScanner");

const app = express();
const port = Number(process.env.PORT || 4000);
const jobManager = new JobManager();

let settings = loadSettings();
ensureAppDirectories(settings);

app.use(
  cors({
    origin: true,
    credentials: true
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

function getSettings() {
  return settings;
}

function updateSettings(nextSettings) {
  settings = saveSettings(nextSettings);
  return settings;
}

function respondWithError(res, statusCode, message) {
  res.status(statusCode).json({ error: message });
}

function getMimeType(filename) {
  const extension = path.extname(filename).toLowerCase();
  const map = {
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".mov": "video/quicktime",
    ".avi": "video/x-msvideo",
    ".webm": "video/webm",
    ".m4v": "video/x-m4v"
  };

  return map[extension] || "application/octet-stream";
}

function cleanupJobArtifacts(outputPath, jobId, outputFilename = null) {
  if (outputPath && fs.existsSync(outputPath)) {
    fs.unlinkSync(outputPath);
  }

  if (outputFilename) {
    removeDirectorySafe(getSegmentOutputDirectory(outputFilename));
  }

  const jobTempPath = path.join(getSettings().tempDir, jobId);
  removeDirectorySafe(jobTempPath);
}

function getSegmentOutputDirectory(outputFilename) {
  return path.join(getSettings().outputDir, `${path.parse(outputFilename).name}_segments`);
}

function writeOutputSidecar(settings, payload, result, plan) {
  const sidecarName = `${path.parse(payload.outputFilename).name}.json`;
  const sidecarPath = path.join(settings.outputDir, sidecarName);
  const document = {
    input: payload.filename,
    output: result.outputFilename,
    cuttingMode: payload.cuttingMode,
    sceneDetection: payload.sceneDetection
      ? {
          engine: payload.sceneDetection.engine,
          threshold: payload.sceneDetection.threshold,
          minSceneLength: payload.sceneDetection.minSceneLength,
          sceneChangesCount: payload.sceneDetection.sceneChangesCount
        }
      : null,
    outputMode: payload.outputMode,
    segments: plan.keptSegments
  };
  fs.writeFileSync(sidecarPath, JSON.stringify(document, null, 2), "utf8");
}

function streamVideoFile(req, res, filePath) {
  if (!fs.existsSync(filePath)) {
    respondWithError(res, 404, "Requested video file was not found.");
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  const wantsDownload = req.query.download === "1";
  const contentDisposition = wantsDownload
    ? `attachment; filename="${path.basename(filePath)}"`
    : `inline; filename="${path.basename(filePath)}"`;

  res.setHeader("Content-Type", getMimeType(filePath));
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Disposition", contentDisposition);

  if (!range) {
    res.setHeader("Content-Length", fileSize);
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const [startText, endText] = range.replace(/bytes=/, "").split("-");
  const start = Number(startText);
  const end = endText ? Number(endText) : fileSize - 1;

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || end >= fileSize) {
    res.status(416).end();
    return;
  }

  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
  res.setHeader("Content-Length", end - start + 1);
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

function validateJobPayload(payload) {
  const keepDuration = toNumber(payload.keepDuration);
  const removeDuration = toNumber(payload.removeDuration);
  const startOffset = toNumber(payload.startOffset) ?? 0;
  const maxDuration = toNumber(payload.maxDuration);
  const patternMode = payload.patternMode;
  const format = payload.format || "mp4";
  const outputMode = payload.outputMode || "combined";
  const cuttingMode = payload.cuttingMode || "fixed-interval";

  if (!payload.filename) {
    return { error: "Please select an input video." };
  }

  if (!(keepDuration > 0)) {
    return { error: "Keep duration must be greater than 0 seconds." };
  }

  if (!(removeDuration > 0)) {
    return { error: "Remove duration must be greater than 0 seconds." };
  }

  if (startOffset < 0) {
    return { error: "Start offset cannot be negative." };
  }

  if (maxDuration !== null && !(maxDuration > 0)) {
    return { error: "Max duration must be greater than 0 when provided." };
  }

  if (!["keep-first", "remove-first"].includes(patternMode)) {
    return { error: "Invalid pattern mode selected." };
  }

  if (format !== "mp4") {
    return { error: "Only mp4 output is supported in this version." };
  }

  if (!["combined", "segments", "both"].includes(outputMode)) {
    return { error: "Invalid output mode selected." };
  }

  if (!["fixed-interval", "scene-aware-interval", "scene-only"].includes(cuttingMode)) {
    return { error: "Invalid cutting mode selected." };
  }

  const safeOutputFilename = ensureOutputFilename(
    payload.outputFilename,
    format,
    `${path.parse(payload.filename).name}_processed`
  );

  return {
    value: {
      filename: normalizeReferencedFilename(payload.filename),
      keepDuration,
      removeDuration,
      patternMode,
      startOffset,
      maxDuration,
      outputFilename: safeOutputFilename,
      overwrite: Boolean(payload.overwrite),
      outputMode,
      cuttingMode,
      format,
      sceneAwareOptions: {
        snapToSceneChanges: Boolean(payload.sceneAwareOptions?.snapToSceneChanges),
        snapToleranceSeconds: toNumber(payload.sceneAwareOptions?.snapToleranceSeconds) ?? 1,
        minimumKeptSegmentDuration:
          toNumber(payload.sceneAwareOptions?.minimumKeptSegmentDuration) ?? 1,
        minimumRemovedSegmentDuration:
          toNumber(payload.sceneAwareOptions?.minimumRemovedSegmentDuration) ?? 1,
        preferLongerKeptSegments: Boolean(payload.sceneAwareOptions?.preferLongerKeptSegments),
        avoidTinySegments: Boolean(payload.sceneAwareOptions?.avoidTinySegments)
      },
      sceneOnlyOptions: {
        strategy: payload.sceneOnlyOptions?.strategy || "keep-alternate",
        seconds: toNumber(payload.sceneOnlyOptions?.seconds) ?? 3,
        durationThreshold: toNumber(payload.sceneOnlyOptions?.durationThreshold) ?? 3
      },
      sceneDetection: payload.sceneDetection || null,
      quality: {
        preset: payload.quality?.preset || getSettings().defaultQualityPreset,
        crf: toNumber(payload.quality?.crf) ?? 18
      },
      transforms: {
        enabled: Boolean(payload.transforms?.enabled),
        target: payload.transforms?.target || "none",
        customNth: toNumber(payload.transforms?.customNth) ?? 4,
        reversePlayback: payload.transforms?.reversePlayback || "off",
        rotate: payload.transforms?.rotate || "none",
        flip: payload.transforms?.flip || "none",
        muteAudioOnTransformedSegments: Boolean(
          payload.transforms?.muteAudioOnTransformedSegments
        )
      }
    }
  };
}

app.get("/api/videos", (req, res) => {
  res.json({ videos: listInputVideos(getSettings()) });
});

app.get("/api/videos/:filename/metadata", async (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const inputPath = getInputVideoPath(getSettings(), filename);

    if (!fs.existsSync(inputPath)) {
      respondWithError(res, 404, "Selected input video was not found.");
      return;
    }

    const metadata = await probeVideo(inputPath, getSettings());
    res.json(metadata);
  } catch (error) {
    respondWithError(res, 500, error.message || "Unable to read video metadata.");
  }
});

app.get("/api/videos/:filename/stream", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const inputPath = getInputVideoPath(getSettings(), filename);
    streamVideoFile(req, res, inputPath);
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to stream input video.");
  }
});

app.post("/api/jobs", async (req, res) => {
  try {
    const validation = validateJobPayload(req.body || {});
    if (validation.error) {
      respondWithError(res, 400, validation.error);
      return;
    }

    const payload = validation.value;
    const inputPath = getInputVideoPath(getSettings(), payload.filename);

    if (!fs.existsSync(inputPath)) {
      respondWithError(res, 404, "Selected input video file does not exist.");
      return;
    }

    const outputPath = getOutputVideoPath(getSettings(), payload.outputFilename);
    const segmentsOutputDir = getSegmentOutputDirectory(payload.outputFilename);
    const needsCombinedOutput = payload.outputMode !== "segments";
    const needsSeparateSegments = payload.outputMode === "segments" || payload.outputMode === "both";

    if (needsCombinedOutput && fs.existsSync(outputPath) && !payload.overwrite) {
      respondWithError(
        res,
        409,
        "An output file with that name already exists. Enable overwrite or choose a new filename."
      );
      return;
    }

    if (needsSeparateSegments && fs.existsSync(segmentsOutputDir) && !payload.overwrite) {
      respondWithError(
        res,
        409,
        "A segment output folder with that name already exists. Enable overwrite or choose a new filename."
      );
      return;
    }

    const metadata = await probeVideo(inputPath, getSettings());
    if (payload.startOffset >= metadata.duration) {
      respondWithError(res, 400, "Start offset must be smaller than the video duration.");
      return;
    }

    const cachedSceneData = getCachedSceneResult(getSettings(), inputPath, payload.filename);
    if (payload.cuttingMode !== "fixed-interval" && !cachedSceneData) {
      respondWithError(
        res,
        400,
        "Scene-aware and scene-only cutting require a cached scene detection result. Run Scene Detection first."
      );
      return;
    }

    const previewPlan = buildProcessingPlan({
      duration: metadata.duration,
      keepDuration: payload.keepDuration,
      removeDuration: payload.removeDuration,
      patternMode: payload.patternMode,
      startOffset: payload.startOffset,
      maxDuration: payload.maxDuration,
      transforms: payload.transforms,
      cuttingMode: payload.cuttingMode,
      sceneData: cachedSceneData || {},
      sceneAwareOptions: {
        enabled: payload.sceneAwareOptions.snapToSceneChanges,
        snapToleranceSeconds: payload.sceneAwareOptions.snapToleranceSeconds,
        minimumKeptSegmentDuration: payload.sceneAwareOptions.minimumKeptSegmentDuration
      },
      sceneOnlyOptions: payload.sceneOnlyOptions
    });

    if (previewPlan.estimatedOutputDuration <= 0) {
      respondWithError(res, 400, "The current interval settings would produce an empty output.");
      return;
    }

    const job = jobManager.createJob(payload);

    updateSettings({
      ...getSettings(),
      lastJobConfig: payload
    });

    processVideo({
      job,
      jobManager,
      settings: getSettings(),
      inputPath,
      outputPath,
      payload,
      metadata,
      sceneData: cachedSceneData || {}
    })
      .then((result) => {
        if (job.cancelRequested) {
          cleanupJobArtifacts(outputPath, job.jobId, payload.outputFilename);
          return;
        }
        writeOutputSidecar(getSettings(), payload, result, previewPlan);
        const completionMessage =
          result.outputSegmentsDirName && result.outputFilename
            ? `Video processing completed successfully. Combined output saved and separate kept segments were exported to ${result.outputSegmentsDirName}.`
            : result.outputSegmentsDirName
              ? `Video processing completed successfully. Separate kept segments were exported to ${result.outputSegmentsDirName}.`
              : "Video processing completed successfully.";
        jobManager.markCompleted(job.jobId, result.outputFilename, completionMessage);
      })
      .catch((error) => {
        if (job.cancelRequested) {
          cleanupJobArtifacts(outputPath, job.jobId, payload.outputFilename);
          return;
        }
        cleanupJobArtifacts(outputPath, job.jobId, payload.outputFilename);
        jobManager.markFailed(job.jobId, error);
      });

    res.status(202).json({ jobId: job.jobId });
  } catch (error) {
    respondWithError(res, 500, error.message || "Unable to start video job.");
  }
});

app.post("/api/scene-detection/analyze", async (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.body?.filename);
    const inputPath = getInputVideoPath(getSettings(), filename);

    if (!fs.existsSync(inputPath)) {
      respondWithError(res, 404, "Selected input video file does not exist.");
      return;
    }

    const payload = {
      filename,
      engine: req.body?.engine || "ffmpeg-scdet",
      threshold: toNumber(req.body?.threshold) ?? 10,
      minSceneLength: toNumber(req.body?.minSceneLength) ?? 1.5,
      startOffset: toNumber(req.body?.startOffset) ?? 0,
      maxDuration: toNumber(req.body?.maxDuration),
      saveThumbnails: Boolean(req.body?.saveThumbnails)
    };

    const job = await startSceneDetectionJob({
      settings: getSettings(),
      inputPath,
      filename,
      payload
    });

    res.status(202).json({ jobId: job.jobId });
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to start scene detection.");
  }
});

app.get("/api/scene-detection/:jobId", (req, res) => {
  const job = getSceneJob(req.params.jobId);
  if (!job) {
    respondWithError(res, 404, "Scene detection job not found.");
    return;
  }

  res.json(job);
});

app.post("/api/scene-detection/:jobId/cancel", (req, res) => {
  const job = cancelSceneJob(req.params.jobId);
  if (!job) {
    respondWithError(res, 404, "Scene detection job not found.");
    return;
  }

  res.json({ success: true });
});

app.get("/api/scene-detection/cache/:filename", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const inputPath = getInputVideoPath(getSettings(), filename);
    if (!fs.existsSync(inputPath)) {
      respondWithError(res, 404, "Selected input video file does not exist.");
      return;
    }

    const cached = getCachedSceneResult(getSettings(), inputPath, filename);
    if (!cached) {
      respondWithError(res, 404, "No valid cached scene result found for this video.");
      return;
    }

    res.json(cached);
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to load scene cache.");
  }
});

app.post("/api/scene-detection/cache/:filename/action", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const inputPath = getInputVideoPath(getSettings(), filename);
    if (!fs.existsSync(inputPath)) {
      respondWithError(res, 404, "Selected input video file does not exist.");
      return;
    }

    const updated = updateCachedSceneAction(getSettings(), inputPath, filename, req.body || {});
    res.json(updated);
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to update scene cache.");
  }
});

app.delete("/api/scene-detection/cache/:filename", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    deleteSceneCache(getSettings(), filename);
    res.json({ success: true });
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to clear scene cache.");
  }
});

app.get("/api/scene-detection/thumbnails/:filename/:thumbName", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const thumbName = normalizeReferencedFilename(req.params.thumbName);
    const thumbnailPath = getSceneThumbnailPath(getSettings(), filename, thumbName);
    if (!fs.existsSync(thumbnailPath)) {
      respondWithError(res, 404, "Thumbnail not found.");
      return;
    }

    res.sendFile(thumbnailPath);
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to serve thumbnail.");
  }
});

app.get("/api/jobs/:jobId", (req, res) => {
  const job = jobManager.getJob(req.params.jobId);
  if (!job) {
    respondWithError(res, 404, "Job not found.");
    return;
  }

  res.json(job);
});

app.post("/api/jobs/:jobId/cancel", (req, res) => {
  const job = jobManager.getJob(req.params.jobId);
  if (!job) {
    respondWithError(res, 404, "Job not found.");
    return;
  }

  if (job.status !== "processing" && job.status !== "queued") {
    respondWithError(res, 400, "Only queued or processing jobs can be cancelled.");
    return;
  }

  jobManager.cancelJob(req.params.jobId);
  res.json({ success: true });
});

app.get("/api/outputs", (req, res) => {
  res.json({ outputs: listOutputVideos(getSettings()) });
});

app.delete("/api/outputs/:filename", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const outputPath = getOutputVideoPath(getSettings(), filename);

    if (!fs.existsSync(outputPath)) {
      respondWithError(res, 404, "Output file was not found.");
      return;
    }

    fs.unlinkSync(outputPath);
    res.json({ success: true });
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to delete output file.");
  }
});

app.get("/api/outputs/:filename/stream", (req, res) => {
  try {
    const filename = normalizeReferencedFilename(req.params.filename);
    const outputPath = getOutputVideoPath(getSettings(), filename);
    streamVideoFile(req, res, outputPath);
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to stream output video.");
  }
});

app.get("/api/settings", (req, res) => {
  res.json(getSettings());
});

app.post("/api/settings", (req, res) => {
  try {
    const proposed = normalizeSettings({
      ...getSettings(),
      ...req.body
    });

    updateSettings(proposed);
    res.json(getSettings());
  } catch (error) {
    respondWithError(res, 400, error.message || "Unable to save settings.");
  }
});

app.post("/api/settings/test-ffmpeg", async (req, res) => {
  try {
    const candidateSettings = normalizeSettings({
      ...getSettings(),
      ...(req.body || {})
    });
    const result = await testBinaries(candidateSettings);
    res.json({
      success: true,
      result
    });
  } catch (error) {
    respondWithError(
      res,
      400,
      `${error.message || "Unable to detect FFmpeg."} Install FFmpeg and FFprobe, then update the paths in Settings.`
    );
  }
});

app.post("/api/temp/clean", (req, res) => {
  try {
    const tempDir = getSettings().tempDir;
    const entries = fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [];

    for (const entry of entries) {
      if (entry === ".gitkeep") {
        continue;
      }
      removeDirectorySafe(path.join(tempDir, entry));
    }

    res.json({ success: true });
  } catch (error) {
    respondWithError(res, 500, error.message || "Unable to clean temp folder.");
  }
});

app.post("/api/outputs/open-folder", (req, res) => {
  const outputDir = getSettings().outputDir;
  const platform = os.platform();

  let command;
  let args;

  if (platform === "win32") {
    command = "explorer.exe";
    args = [outputDir];
  } else if (platform === "darwin") {
    command = "open";
    args = [outputDir];
  } else {
    command = "xdg-open";
    args = [outputDir];
  }

  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    child.unref();
    res.json({ success: true });
  } catch (error) {
    respondWithError(res, 500, "Unable to open the output folder automatically on this machine.");
  }
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  respondWithError(res, 500, error.message || "Unexpected server error.");
});

app.listen(port, () => {
  console.log(`Local Interval Video Cutter backend running on http://localhost:${port}`);
});
