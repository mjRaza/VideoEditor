const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const bundledFfmpegPath = require("ffmpeg-static");
const ffprobeStatic = require("ffprobe-static");

const {
  appendLog,
  ensureDirSync,
  formatSeconds,
  getQualityProfile,
  parseFrameRate,
  removeDirectorySafe
} = require("./utils");
const { buildProcessingPlan } = require("./planBuilder");

function isExistingFile(candidatePath) {
  try {
    return Boolean(candidatePath) && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile();
  } catch (error) {
    return false;
  }
}

function isExistingDirectory(candidatePath) {
  try {
    return Boolean(candidatePath) && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isDirectory();
  } catch (error) {
    return false;
  }
}

function resolveConfiguredBinary(configuredValue, executableName) {
  const normalized = String(configuredValue || "").trim();
  if (!normalized) {
    return null;
  }

  if (isExistingDirectory(normalized)) {
    const nestedPath = path.join(normalized, executableName);
    return isExistingFile(nestedPath) ? nestedPath : normalized;
  }

  return normalized;
}

function getSiblingBinaryPath(referencePath, executableName) {
  if (!referencePath || !path.isAbsolute(referencePath)) {
    return null;
  }

  const siblingPath = path.join(path.dirname(referencePath), executableName);
  return isExistingFile(siblingPath) ? siblingPath : null;
}

function getBinaryPaths(settings) {
  const ffmpegExecutable = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const ffprobeExecutable = process.platform === "win32" ? "ffprobe.exe" : "ffprobe";

  const configuredFfmpeg = resolveConfiguredBinary(settings.ffmpegPath, ffmpegExecutable);
  const configuredFfprobe = resolveConfiguredBinary(settings.ffprobePath, ffprobeExecutable);
  const bundledFfprobePath = ffprobeStatic?.path || null;

  const ffmpegPath = configuredFfmpeg || bundledFfmpegPath || "ffmpeg";
  const ffprobePath =
    configuredFfprobe ||
    getSiblingBinaryPath(configuredFfmpeg, ffprobeExecutable) ||
    getSiblingBinaryPath(ffmpegPath, ffprobeExecutable) ||
    bundledFfprobePath ||
    "ffprobe";

  return {
    ffmpeg: ffmpegPath,
    ffprobe: ffprobePath
  };
}

function collectProcessOutput(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true
    });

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
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(new Error(stderr || stdout || `Process exited with code ${code}.`));
    });
  });
}

async function probeVideo(filePath, settings) {
  const { ffprobe } = getBinaryPaths(settings);
  const args = ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath];
  let stdout;

  try {
    ({ stdout } = await collectProcessOutput(ffprobe, args));
  } catch (error) {
    if (error.code === "ENOENT" || /ENOENT/.test(error.message || "")) {
      throw new Error(
        "FFprobe could not be started. Install FFmpeg/FFprobe or set their paths in Settings."
      );
    }
    throw error;
  }

  const parsed = JSON.parse(stdout);
  const videoStream = parsed.streams.find((stream) => stream.codec_type === "video");
  const audioStream = parsed.streams.find((stream) => stream.codec_type === "audio");
  const stats = fs.statSync(filePath);

  if (!videoStream) {
    throw new Error("No video stream was found in the selected file.");
  }

  return {
    filename: path.basename(filePath),
    duration: Number(parsed.format.duration || 0),
    width: Number(videoStream.width || 0),
    height: Number(videoStream.height || 0),
    fps: parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate) || null,
    videoCodec: videoStream.codec_name || "unknown",
    audioCodec: audioStream?.codec_name || null,
    sizeBytes: stats.size,
    hasAudio: Boolean(audioStream)
  };
}

async function testBinaries(settings) {
  const { ffmpeg, ffprobe } = getBinaryPaths(settings);
  let ffmpegResult;
  let ffprobeResult;

  try {
    ffmpegResult = await collectProcessOutput(ffmpeg, ["-version"]);
    ffprobeResult = await collectProcessOutput(ffprobe, ["-version"]);
  } catch (error) {
    if (error.code === "ENOENT" || /ENOENT/.test(error.message || "")) {
      throw new Error(
        "FFmpeg or FFprobe could not be started. Install them or set their paths in Settings."
      );
    }
    throw error;
  }
  const ffmpegFirstLine =
    ffmpegResult.stdout.split(/\r?\n/)[0] || ffmpegResult.stderr.split(/\r?\n/)[0] || "ffmpeg detected";
  const ffprobeFirstLine =
    ffprobeResult.stdout.split(/\r?\n/)[0] ||
    ffprobeResult.stderr.split(/\r?\n/)[0] ||
    "ffprobe detected";

  return {
    ffmpeg: ffmpegFirstLine,
    ffprobe: ffprobeFirstLine
  };
}

function parseProgress(stdoutLine, durationSeconds) {
  const [key, value] = stdoutLine.split("=");
  if (!key || value === undefined) {
    return null;
  }

  if (key === "out_time_ms") {
    const microseconds = Number(value);
    if (!Number.isFinite(microseconds) || !durationSeconds) {
      return null;
    }
    return Math.min(1, microseconds / 1000000 / durationSeconds);
  }

  return null;
}

function spawnFfmpegProcess(command, args, options) {
  const { job, jobManager, logFilePath, stage, progressRange, durationSeconds, message } = options;

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true
    });

    jobManager.bindProcess(job.jobId, child);
    appendLog(logFilePath, `Spawned: ${command} ${args.join(" ")}`);

    let stdoutBuffer = "";
    let stderrBuffer = "";

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";

      for (const line of lines) {
        const ratio = parseProgress(line, durationSeconds);
        if (ratio !== null) {
          const percent = Math.round(progressRange.start + ratio * progressRange.size);
          jobManager.markProcessing(job.jobId, stage, percent, message);
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderrBuffer += text;
      appendLog(logFilePath, text.trim());
    });

    child.on("error", (error) => {
      jobManager.clearProcess(job.jobId);
      reject(error);
    });

    child.on("close", (code) => {
      jobManager.clearProcess(job.jobId);

      if (job.cancelRequested) {
        reject(new Error("Job cancelled by user."));
        return;
      }

      if (code !== 0) {
        reject(new Error(stderrBuffer || `FFmpeg exited with code ${code}.`));
        return;
      }

      resolve();
    });
  });
}

function getRotationFilter(rotate) {
  switch (rotate) {
    case "90cw":
      return "transpose=1";
    case "90ccw":
      return "transpose=2";
    case "180":
      return "hflip,vflip";
    default:
      return null;
  }
}

function getFlipFilter(flip) {
  switch (flip) {
    case "horizontal":
      return "hflip";
    case "vertical":
      return "vflip";
    default:
      return null;
  }
}

function buildTransformSummary(segment) {
  const labels = [];

  if (segment.rotate && segment.rotate !== "none") {
    labels.push(`rotate=${segment.rotate}`);
  }

  if (segment.flip && segment.flip !== "none") {
    labels.push(`flip=${segment.flip}`);
  }

  if (segment.reversePlayback && segment.reversePlayback !== "off") {
    labels.push(`reverse=${segment.reversePlayback}`);
  }

  if (segment.muteAudioOnTransformedSegments) {
    labels.push("mute-audio");
  }

  return labels.length ? labels.join(", ") : "normal";
}

function buildSegmentFilterGraph(segment, metadata, useSilentAudio) {
  const videoFilters = [];

  if (segment.transformed && segment.reversePlayback !== "off") {
    videoFilters.push("reverse");
  }

  const rotationFilter = getRotationFilter(segment.rotate);
  if (rotationFilter) {
    videoFilters.push(rotationFilter);
  }

  const flipFilter = getFlipFilter(segment.flip);
  if (flipFilter) {
    videoFilters.push(flipFilter);
  }

  videoFilters.push(
    `scale=${metadata.width}:${metadata.height}:force_original_aspect_ratio=decrease`,
    `pad=${metadata.width}:${metadata.height}:(ow-iw)/2:(oh-ih)/2`,
    "setsar=1",
    "format=yuv420p",
    "setpts=PTS-STARTPTS"
  );

  const chains = [`[0:v]${videoFilters.join(",")}[v]`];

  if (metadata.hasAudio) {
    if (useSilentAudio) {
      chains.push(`[1:a]atrim=duration=${segment.duration},asetpts=PTS-STARTPTS[a]`);
    } else {
      const audioFilters = [];
      if (segment.transformed && segment.reversePlayback === "video-audio") {
        audioFilters.push("areverse");
      }
      audioFilters.push("aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo");
      audioFilters.push("asetpts=PTS-STARTPTS");
      chains.push(`[0:a]${audioFilters.join(",")}[a]`);
    }
  }

  return chains.join(";");
}

function getSegmentOutputDirectory(settings, outputFilename) {
  const stem = path.parse(outputFilename).name;
  return path.join(settings.outputDir, `${stem}_segments`);
}

function copySegmentsToOutput(jobTempDir, plan, outputDirectory) {
  ensureDirSync(outputDirectory);

  for (let index = 0; index < plan.length; index += 1) {
    const sourceName = `segment-${String(index).padStart(4, "0")}.mp4`;
    const destinationName = `segment-${String(index + 1).padStart(3, "0")}.mp4`;
    fs.copyFileSync(path.join(jobTempDir, sourceName), path.join(outputDirectory, destinationName));
  }
}

async function runSegmentMode({
  job,
  jobManager,
  settings,
  inputPath,
  outputPath,
  metadata,
  payload,
  sceneData,
  logFilePath
}) {
  const { ffmpeg } = getBinaryPaths(settings);
  const qualityProfile = getQualityProfile(payload.quality, settings.defaultQualityPreset);
  const planResult = buildProcessingPlan({
    duration: metadata.duration,
    keepDuration: payload.keepDuration,
    removeDuration: payload.removeDuration,
    patternMode: payload.patternMode,
    startOffset: payload.startOffset,
    maxDuration: payload.maxDuration,
    transforms: payload.transforms,
    cuttingMode: payload.cuttingMode,
    sceneData,
    sceneAwareOptions: {
      enabled: payload.sceneAwareOptions?.snapToSceneChanges,
      snapToleranceSeconds: payload.sceneAwareOptions?.snapToleranceSeconds,
      minimumKeptSegmentDuration: payload.sceneAwareOptions?.minimumKeptSegmentDuration
    },
    sceneOnlyOptions: payload.sceneOnlyOptions
  });
  const plan = planResult.keptSegments;
  const estimatedOutputDuration = planResult.estimatedOutputDuration;

  if (!plan.length) {
    throw new Error("The current keep/remove settings would produce an empty output.");
  }

  const jobTempDir = path.join(settings.tempDir, job.jobId);
  ensureDirSync(jobTempDir);

  const concatListPath = path.join(jobTempDir, "concat-list.txt");
  const shouldCreateCombinedOutput = payload.outputMode !== "segments";
  const shouldExportSeparateSegments = payload.outputMode === "segments" || payload.outputMode === "both";
  const outputSegmentsDir = getSegmentOutputDirectory(settings, payload.outputFilename);

  for (let index = 0; index < plan.length; index += 1) {
    const segment = plan[index];
    const segmentFilename = `segment-${String(index).padStart(4, "0")}.mp4`;
    const segmentPath = path.join(jobTempDir, segmentFilename);
    const useSilentAudio =
      metadata.hasAudio &&
      segment.transformed &&
      (segment.muteAudioOnTransformedSegments || segment.reversePlayback === "video-mute-audio");

    const filterGraph = buildSegmentFilterGraph(segment, metadata, useSilentAudio);
    const progressStart = 10 + Math.round((index / plan.length) * 70);
    const progressEnd = 10 + Math.round(((index + 1) / plan.length) * 70);

    const args = [
      "-y",
      "-hide_banner",
      "-fflags",
      "+genpts",
      "-ss",
      String(segment.start),
      "-t",
      String(segment.duration),
      "-i",
      inputPath,
      ...(useSilentAudio
        ? ["-f", "lavfi", "-t", String(segment.duration), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]
        : []),
      "-filter_complex",
      filterGraph,
      "-map",
      "[v]",
      ...(metadata.hasAudio ? ["-map", "[a]"] : ["-an"]),
      "-c:v",
      "libx264",
      "-preset",
      qualityProfile.ffmpegPreset,
      "-crf",
      String(qualityProfile.crf),
      "-pix_fmt",
      "yuv420p",
      ...(metadata.hasAudio
        ? ["-c:a", "aac", "-b:a", qualityProfile.audioBitrate, "-ar", "48000", "-ac", "2"]
        : []),
      "-avoid_negative_ts",
      "make_zero",
      "-movflags",
      "+faststart",
      "-progress",
      "pipe:1",
      "-nostats",
      segmentPath
    ];

    const stage = segment.transformed ? "Applying transformations" : "Extracting segments";
    const message = `Processing kept segment ${index + 1} of ${plan.length} (${buildTransformSummary(segment)})`;
    jobManager.markProcessing(job.jobId, stage, progressStart, message);

    await spawnFfmpegProcess(ffmpeg, args, {
      job,
      jobManager,
      logFilePath,
      stage,
      progressRange: { start: progressStart, size: Math.max(1, progressEnd - progressStart) },
      durationSeconds: segment.duration,
      message
    });
  }

  if (shouldExportSeparateSegments) {
    jobManager.markProcessing(
      job.jobId,
      "Exporting separate segments",
      82,
      "Saving each kept segment as its own output clip."
    );
    removeDirectorySafe(outputSegmentsDir);
    copySegmentsToOutput(jobTempDir, plan, outputSegmentsDir);
  }

  if (!shouldCreateCombinedOutput) {
    if (!settings.keepTempFiles) {
      jobManager.markProcessing(job.jobId, "Cleaning temp files", 96, "Removing temporary files.");
      removeDirectorySafe(jobTempDir);
    }

    return {
      combinedOutputCreated: false,
      outputFilename: null,
      outputSegmentsDirName: path.basename(outputSegmentsDir),
      estimatedOutputDuration
    };
  }

  const concatList = plan
    .map((_, index) =>
      `file '${path.join(jobTempDir, `segment-${String(index).padStart(4, "0")}.mp4`).replace(/\\/g, "/").replace(/'/g, "'\\''")}'`
    )
    .join("\n");
  fs.writeFileSync(concatListPath, concatList, "utf8");

  const concatArgs = [
    "-y",
    "-hide_banner",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    concatListPath,
    "-fflags",
    "+genpts",
    "-c:v",
    "libx264",
    "-preset",
    qualityProfile.ffmpegPreset,
    "-crf",
    String(qualityProfile.crf),
    "-pix_fmt",
    "yuv420p",
    ...(metadata.hasAudio
      ? ["-c:a", "aac", "-b:a", qualityProfile.audioBitrate, "-ar", "48000", "-ac", "2"]
      : ["-an"]),
    "-movflags",
    "+faststart",
    "-progress",
    "pipe:1",
    "-nostats",
    outputPath
  ];

  jobManager.markProcessing(job.jobId, "Concatenating final output", 82, "Combining processed segments.");

  await spawnFfmpegProcess(ffmpeg, concatArgs, {
    job,
    jobManager,
    logFilePath,
    stage: "Concatenating final output",
    progressRange: { start: 82, size: 13 },
    durationSeconds: estimatedOutputDuration,
    message: "Concatenating processed segments."
  });

  if (!settings.keepTempFiles) {
    jobManager.markProcessing(job.jobId, "Cleaning temp files", 96, "Removing temporary files.");
    removeDirectorySafe(jobTempDir);
  }

  return {
    combinedOutputCreated: true,
    outputFilename: payload.outputFilename,
    outputSegmentsDirName: shouldExportSeparateSegments ? path.basename(outputSegmentsDir) : null,
    estimatedOutputDuration
  };
}

async function processVideo({
  job,
  jobManager,
  settings,
  inputPath,
  outputPath,
  payload,
  metadata,
  sceneData = {}
}) {
  const logFilePath = path.join(settings.logsDir, `job-${job.jobId}.log`);

  appendLog(logFilePath, `Starting job for ${path.basename(inputPath)} -> ${path.basename(outputPath)}`);
  jobManager.markProcessing(job.jobId, "Scanning video", 3, "Validating selected video file.");
  jobManager.markProcessing(job.jobId, "Building segment plan", 8, "Preparing FFmpeg processing plan.");

  const result = await runSegmentMode({
    job,
    jobManager,
    settings,
    inputPath,
    outputPath,
    metadata,
    payload,
    sceneData,
    logFilePath
  });

  if (job.cancelRequested) {
    throw new Error("Job cancelled by user.");
  }

  appendLog(
    logFilePath,
    `Completed job in ${formatSeconds((Date.now() - job.startedAt) / 1000)}. Output: ${outputPath}`
  );

  return {
    ...result,
    modeUsed: "segment-based"
  };
}

module.exports = {
  processVideo,
  probeVideo,
  testBinaries
};
