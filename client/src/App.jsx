import { useEffect, useMemo, useState } from "react";

import {
  cancelJob,
  cleanTemp,
  createJob,
  deleteOutput,
  getJob,
  getOutputs,
  getSettings,
  getVideoMetadata,
  getVideos,
  openOutputFolder,
  saveSettings,
  testFfmpeg
} from "./api";
import IntervalCutterTab from "./components/IntervalCutterTab";
import Layout from "./components/Layout";
import PreviewExportTab from "./components/PreviewExportTab";
import SettingsTab from "./components/SettingsTab";
import TransformTab from "./components/TransformTab";
import VideoSelector from "./components/VideoSelector";

const TABS = [
  { id: "video", label: "Video Selection", step: "01" },
  { id: "cutter", label: "Interval Cutter", step: "02" },
  { id: "transform", label: "Transform Pattern", step: "03" },
  { id: "preview", label: "Preview & Export", step: "04" },
  { id: "settings", label: "Settings", step: "05" }
];

const DEFAULT_FORM = {
  keepDuration: "3",
  removeDuration: "3",
  patternMode: "keep-first",
  startOffset: "0",
  maxDuration: "",
  outputFilename: "",
  overwrite: false,
  outputMode: "combined",
  format: "mp4",
  qualityPreset: "high",
  customCrf: "18"
};

const DEFAULT_TRANSFORMS = {
  enabled: false,
  target: "none",
  customNth: "4",
  reversePlayback: "off",
  rotate: "none",
  flip: "none",
  muteAudioOnTransformedSegments: false
};

function toNumber(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function shouldTransformSegment(keptIndex, transforms) {
  if (!transforms.enabled || transforms.target === "none") {
    return false;
  }

  if (
    transforms.reversePlayback === "off" &&
    transforms.rotate === "none" &&
    transforms.flip === "none" &&
    !transforms.muteAudioOnTransformedSegments
  ) {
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

function buildPlanSummary(metadata, form, transforms) {
  if (!metadata) {
    return {
      plan: [],
      estimatedOutputDuration: 0
    };
  }

  const keepDuration = toNumber(form.keepDuration);
  const removeDuration = toNumber(form.removeDuration);
  const startOffset = Math.max(0, toNumber(form.startOffset) || 0);
  const maxDuration = toNumber(form.maxDuration);

  if (!(keepDuration > 0) || !(removeDuration > 0) || startOffset >= metadata.duration) {
    return {
      plan: [],
      estimatedOutputDuration: 0
    };
  }

  const available = Math.max(0, metadata.duration - startOffset);
  const processDuration = maxDuration ? Math.min(maxDuration, available) : available;
  const cycle = keepDuration + removeDuration;
  const plan = [];

  let cursor = 0;
  let keptIndex = 0;

  while (cursor < processDuration - 0.0001) {
    const keepStart = form.patternMode === "remove-first" ? cursor + removeDuration : cursor;
    const keepEnd = Math.min(processDuration, keepStart + keepDuration);

    if (keepStart < processDuration && keepEnd - keepStart > 0.0001) {
      plan.push({
        index: plan.length,
        start: Number((startOffset + keepStart).toFixed(3)),
        duration: Number((keepEnd - keepStart).toFixed(3)),
        transformed: shouldTransformSegment(keptIndex, transforms),
        treatmentLabel: shouldTransformSegment(keptIndex, transforms)
          ? buildTransformLabel(transforms)
          : "Normal"
      });
      keptIndex += 1;
    }

    cursor += cycle;
  }

  return {
    plan,
    estimatedOutputDuration: plan.reduce((sum, segment) => sum + segment.duration, 0)
  };
}

function validateForm(form) {
  const errors = {};
  const keepDuration = toNumber(form.keepDuration);
  const removeDuration = toNumber(form.removeDuration);
  const startOffset = toNumber(form.startOffset);
  const maxDuration = toNumber(form.maxDuration);

  if (!(keepDuration > 0)) {
    errors.keepDuration = "Keep duration must be greater than 0.";
  }

  if (!(removeDuration > 0)) {
    errors.removeDuration = "Remove duration must be greater than 0.";
  }

  if (startOffset !== null && startOffset < 0) {
    errors.startOffset = "Start offset cannot be negative.";
  }

  if (form.maxDuration !== "" && !(maxDuration > 0)) {
    errors.maxDuration = "Max duration must be greater than 0 when provided.";
  }

  if (!form.outputFilename.trim()) {
    errors.outputFilename = "An output filename is required.";
  }

  return errors;
}

function buildTransformLabel(transforms) {
  const labels = [];

  if (transforms.flip !== "none") {
    labels.push(transforms.flip === "horizontal" ? "Horizontal flip" : "Vertical flip");
  }

  if (transforms.rotate !== "none") {
    labels.push(
      transforms.rotate === "180"
        ? "Rotate 180"
        : transforms.rotate === "90cw"
          ? "Rotate 90 clockwise"
          : "Rotate 90 counterclockwise"
    );
  }

  if (transforms.reversePlayback !== "off") {
    labels.push(
      transforms.reversePlayback === "video-only"
        ? "Reverse video"
        : transforms.reversePlayback === "video-audio"
          ? "Reverse video + audio"
          : "Reverse video + mute audio"
    );
  }

  if (transforms.muteAudioOnTransformedSegments) {
    labels.push("Mute transformed audio");
  }

  return labels.length ? labels.join(" + ") : "Transformed";
}

function buildTransformExplanation(transforms) {
  if (!transforms.enabled || transforms.target === "none") {
    return "Transform: no kept segments will be transformed.";
  }

  const pieces = [];

  if (transforms.rotate !== "none") {
    pieces.push(`rotate ${transforms.target === "alternate" ? "alternate kept segments" : "targeted kept segments"} ${transforms.rotate === "180" ? "180 degrees" : transforms.rotate === "90cw" ? "90 degrees clockwise" : "90 degrees counterclockwise"}`);
  }

  if (transforms.flip !== "none") {
    pieces.push(`${transforms.flip} flip on targeted kept segments`);
  }

  if (transforms.reversePlayback !== "off") {
    pieces.push(
      transforms.reversePlayback === "video-only"
        ? "reverse video on targeted kept segments"
        : transforms.reversePlayback === "video-audio"
          ? "reverse video and audio on targeted kept segments"
          : "reverse video and mute audio on targeted kept segments"
    );
  }

  if (transforms.muteAudioOnTransformedSegments) {
    pieces.push("mute transformed segment audio");
  }

  const targetText =
    transforms.target === "every"
      ? "every kept segment"
      : transforms.target === "alternate"
        ? "alternate kept segments, so kept #1 stays normal, kept #2 is transformed, kept #3 stays normal, kept #4 is transformed"
        : transforms.target === "every-2nd"
          ? "every 2nd kept segment"
          : transforms.target === "every-3rd"
            ? "every 3rd kept segment"
            : `every ${transforms.customNth || 1}th kept segment`;

  return `Transform target: ${targetText}. ${pieces.length ? pieces.join(", ") + "." : "No visible transform is selected yet."}`;
}

function App() {
  const [activeTab, setActiveTab] = useState("video");
  const [videos, setVideos] = useState([]);
  const [selectedVideo, setSelectedVideo] = useState("");
  const [metadata, setMetadata] = useState(null);
  const [outputs, setOutputs] = useState([]);
  const [selectedOutput, setSelectedOutput] = useState("");
  const [settings, setSettings] = useState({
    ffmpegPath: "",
    ffprobePath: "",
    inputDir: "",
    outputDir: "",
    tempDir: "",
    defaultQualityPreset: "high",
    keepTempFiles: false
  });
  const [form, setForm] = useState(DEFAULT_FORM);
  const [transforms, setTransforms] = useState(DEFAULT_TRANSFORMS);
  const [validationErrors, setValidationErrors] = useState({});
  const [videoError, setVideoError] = useState("");
  const [globalMessage, setGlobalMessage] = useState("");
  const [ffmpegTestMessage, setFfmpegTestMessage] = useState("");
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [activeJob, setActiveJob] = useState(null);

  const planSummary = useMemo(
    () => buildPlanSummary(metadata, form, transforms),
    [metadata, form, transforms]
  );
  const selectedOutputRecord = useMemo(
    () => outputs.find((output) => output.filename === selectedOutput) || null,
    [outputs, selectedOutput]
  );
  const selectedOutputVersion = selectedOutputRecord
    ? new Date(selectedOutputRecord.modifiedAt).getTime()
    : activeJob?.updatedAt || Date.now();

  useEffect(() => {
    void Promise.all([loadVideos(), loadOutputs(), loadSettingsState()]);
  }, []);

  useEffect(() => {
    if (!activeJob?.jobId) {
      return undefined;
    }

    if (!["queued", "processing"].includes(activeJob.status)) {
      if (activeJob.status === "completed") {
        void loadOutputs();
      }
      return undefined;
    }

    const timer = window.setInterval(async () => {
      try {
        const nextJob = await getJob(activeJob.jobId);
        setActiveJob(nextJob);
        if (nextJob.status === "completed") {
          setSelectedOutput(nextJob.outputFilename || "");
          setActiveTab("preview");
          setGlobalMessage(nextJob.message || "Video processing completed successfully.");
          await loadOutputs();
        }
        if (nextJob.status === "failed") {
          setGlobalMessage(nextJob.error || "Video processing failed.");
        }
      } catch (error) {
        setGlobalMessage(error.message);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeJob?.jobId, activeJob?.status]);

  async function loadVideos() {
    try {
      const response = await getVideos();
      setVideos(response.videos);

      if (!selectedVideo && response.videos.length) {
        const firstVideo = response.videos[0].filename;
        setSelectedVideo(firstVideo);
        await selectVideo(firstVideo);
      }
    } catch (error) {
      setVideoError(error.message);
    }
  }

  async function loadOutputs() {
    try {
      const response = await getOutputs();
      setOutputs(response.outputs);
      if (response.outputs.length) {
        const stillExists = response.outputs.some((output) => output.filename === selectedOutput);
        if (!selectedOutput || !stillExists) {
          setSelectedOutput(response.outputs[0].filename);
        }
      }
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function loadSettingsState() {
    try {
      const response = await getSettings();
      setSettings((previous) => ({
        ...previous,
        ...response
      }));

      if (response.lastJobConfig) {
        setForm({
          keepDuration: String(response.lastJobConfig.keepDuration ?? 3),
          removeDuration: String(response.lastJobConfig.removeDuration ?? 3),
          patternMode: response.lastJobConfig.patternMode || "keep-first",
          startOffset: String(response.lastJobConfig.startOffset ?? 0),
          maxDuration:
            response.lastJobConfig.maxDuration === null ||
            response.lastJobConfig.maxDuration === undefined
              ? ""
              : String(response.lastJobConfig.maxDuration),
          outputFilename: response.lastJobConfig.outputFilename || "",
          overwrite: Boolean(response.lastJobConfig.overwrite),
          outputMode: response.lastJobConfig.outputMode || "combined",
          format: response.lastJobConfig.format || "mp4",
          qualityPreset: response.lastJobConfig.quality?.preset || response.defaultQualityPreset || "high",
          customCrf: String(response.lastJobConfig.quality?.crf ?? 18)
        });
        setTransforms({
          enabled: Boolean(response.lastJobConfig.transforms?.enabled),
          target: response.lastJobConfig.transforms?.target || "none",
          customNth: String(response.lastJobConfig.transforms?.customNth ?? 4),
          reversePlayback: response.lastJobConfig.transforms?.reversePlayback || "off",
          rotate: response.lastJobConfig.transforms?.rotate || "none",
          flip: response.lastJobConfig.transforms?.flip || "none",
          muteAudioOnTransformedSegments: Boolean(
            response.lastJobConfig.transforms?.muteAudioOnTransformedSegments
          )
        });
      }
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function selectVideo(filename) {
    if (!filename) {
      setSelectedVideo("");
      setMetadata(null);
      return;
    }

    setSelectedVideo(filename);
    setIsLoadingMetadata(true);
    setVideoError("");

    try {
      const response = await getVideoMetadata(filename);
      setMetadata(response);
      setForm((previous) => ({
        ...previous,
        outputFilename:
          previous.outputFilename ||
          `${filename.replace(/\.[^.]+$/, "")}_processed.mp4`
      }));
    } catch (error) {
      setVideoError(error.message);
      setMetadata(null);
    } finally {
      setIsLoadingMetadata(false);
    }
  }

  function handleFormChange(field, value) {
    setForm((previous) => ({
      ...previous,
      [field]: value
    }));
  }

  function handlePresetApply(preset) {
    setForm((previous) => ({
      ...previous,
      keepDuration: String(preset.keepDuration),
      removeDuration: String(preset.removeDuration)
    }));
  }

  function handleTransformChange(field, value) {
    setTransforms((previous) => ({
      ...previous,
      [field]: value
    }));
  }

  async function handleGenerate() {
    const errors = validateForm(form);
    setValidationErrors(errors);
    setGlobalMessage("");

    if (Object.keys(errors).length) {
      setActiveTab("cutter");
      return;
    }

    if (!selectedVideo) {
      setGlobalMessage("Please select an input video before generating.");
      setActiveTab("video");
      return;
    }

    try {
      const payload = {
        filename: selectedVideo,
        keepDuration: Number(form.keepDuration),
        removeDuration: Number(form.removeDuration),
        patternMode: form.patternMode,
        startOffset: Number(form.startOffset || 0),
        maxDuration: form.maxDuration === "" ? null : Number(form.maxDuration),
        outputFilename: form.outputFilename,
        overwrite: form.overwrite,
        outputMode: form.outputMode,
        format: form.format,
        quality: {
          preset: form.qualityPreset,
          crf: Number(form.customCrf || 18)
        },
        transforms: {
          enabled: transforms.enabled,
          target: transforms.target,
          customNth: Number(transforms.customNth || 4),
          reversePlayback: transforms.reversePlayback,
          rotate: transforms.rotate,
          flip: transforms.flip,
          muteAudioOnTransformedSegments: transforms.muteAudioOnTransformedSegments
        }
      };

      const response = await createJob(payload);
      setActiveJob({
        jobId: response.jobId,
        status: "queued",
        stage: "Queued",
        percent: 0,
        message: "Job created. Waiting for backend processing to begin."
      });
      setActiveTab("preview");
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleCancel() {
    if (!activeJob?.jobId) {
      return;
    }

    try {
      await cancelJob(activeJob.jobId);
      const nextJob = await getJob(activeJob.jobId);
      setActiveJob(nextJob);
      setGlobalMessage("Cancellation requested.");
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleDeleteOutput(filename) {
    if (!filename) {
      return;
    }

    try {
      await deleteOutput(filename);
      setGlobalMessage("Output deleted.");
      if (selectedOutput === filename) {
        setSelectedOutput("");
      }
      await loadOutputs();
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleSaveSettings() {
    try {
      const response = await saveSettings(settings);
      setSettings((previous) => ({
        ...previous,
        ...response
      }));
      setGlobalMessage("Settings saved.");
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleTestFfmpeg() {
    try {
      const response = await testFfmpeg(settings);
      setFfmpegTestMessage(
        `FFmpeg OK: ${response.result.ffmpeg} | FFprobe OK: ${response.result.ffprobe}`
      );
      setGlobalMessage("");
    } catch (error) {
      setFfmpegTestMessage("");
      setGlobalMessage(error.message);
    }
  }

  async function handleCleanTemp() {
    try {
      await cleanTemp();
      setGlobalMessage("Temp folder cleaned.");
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleOpenOutputFolder() {
    try {
      await openOutputFolder();
      setGlobalMessage("Output folder opened.");
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  return (
    <Layout tabs={TABS} activeTab={activeTab} onTabChange={setActiveTab}>
      {globalMessage ? <div className="alert info full-width">{globalMessage}</div> : null}

      {activeTab === "video" ? (
        <VideoSelector
          videos={videos}
          selectedVideo={selectedVideo}
          metadata={metadata}
          onSelectVideo={(filename) => {
            void selectVideo(filename);
          }}
          onRefresh={() => {
            void loadVideos();
          }}
          isLoadingMetadata={isLoadingMetadata}
          error={videoError}
        />
      ) : null}

      {activeTab === "cutter" ? (
        <IntervalCutterTab
          form={form}
          metadata={metadata}
          validationErrors={validationErrors}
          onFieldChange={handleFormChange}
          onApplyPreset={handlePresetApply}
          planSummary={planSummary}
        />
      ) : null}

      {activeTab === "transform" ? (
        <TransformTab
          transforms={transforms}
          onChange={handleTransformChange}
          explanation={buildTransformExplanation(transforms)}
          planSummary={planSummary}
        />
      ) : null}

      {activeTab === "preview" ? (
        <PreviewExportTab
          outputs={outputs}
          selectedOutput={selectedOutput}
          selectedOutputVersion={selectedOutputVersion}
          onSelectOutput={setSelectedOutput}
          onRefreshOutputs={() => {
            void loadOutputs();
          }}
          onGenerate={() => {
            void handleGenerate();
          }}
          onCancel={() => {
            void handleCancel();
          }}
          onDeleteOutput={(filename) => {
            void handleDeleteOutput(filename);
          }}
          onOpenFolder={() => {
            void handleOpenOutputFolder();
          }}
          activeJob={activeJob}
          selectedVideo={selectedVideo}
        />
      ) : null}

      {activeTab === "settings" ? (
        <SettingsTab
          settings={settings}
          onChange={(field, value) => {
            setSettings((previous) => ({
              ...previous,
              [field]: value
            }));
          }}
          onSave={() => {
            void handleSaveSettings();
          }}
          onTestFfmpeg={() => {
            void handleTestFfmpeg();
          }}
          onCleanTemp={() => {
            void handleCleanTemp();
          }}
          ffmpegTestMessage={ffmpegTestMessage}
          statusMessage={
            globalMessage.includes("FFmpeg") || globalMessage.includes("Temp") ? globalMessage : ""
          }
        />
      ) : null}
    </Layout>
  );
}

export default App;
