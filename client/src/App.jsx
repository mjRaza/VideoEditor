import { useEffect, useMemo, useState } from "react";

import {
  cancelJob,
  cancelSceneJob,
  cleanTemp,
  clearSceneCache,
  createJob,
  deleteOutput,
  getJob,
  getOutputs,
  getSceneCache,
  getSceneJob,
  getSettings,
  getVideoMetadata,
  getVideos,
  openOutputFolder,
  saveSettings,
  startSceneAnalysis,
  testFfmpeg,
  updateSceneAction
} from "./api";
import IntervalCutterTab from "./components/IntervalCutterTab";
import Layout from "./components/Layout";
import PreviewExportTab from "./components/PreviewExportTab";
import SceneDetectionTab from "./components/SceneDetectionTab";
import SettingsTab from "./components/SettingsTab";
import TransformTab from "./components/TransformTab";
import VideoSelector from "./components/VideoSelector";
import { buildPlanSummary } from "./planUtils";

const TABS = [
  { id: "video", label: "Video Selection", step: "01" },
  { id: "cutter", label: "Interval Cutter", step: "02" },
  { id: "transform", label: "Transform Pattern", step: "03" },
  { id: "scene", label: "Scene Detection", step: "04" },
  { id: "preview", label: "Preview & Export", step: "05" },
  { id: "settings", label: "Settings", step: "06" }
];

const DEFAULT_FORM = {
  cuttingMode: "fixed-interval",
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
  customCrf: "18",
  snapToSceneChanges: true,
  snapToleranceSeconds: "1",
  minimumKeptSegmentDuration: "1",
  minimumRemovedSegmentDuration: "1",
  sceneOnlyStrategy: "keep-alternate",
  sceneOnlySeconds: "3",
  sceneOnlyDurationThreshold: "3"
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

const DEFAULT_SCENE_SETTINGS = {
  engine: "ffmpeg-scdet",
  sensitivityPreset: "balanced",
  threshold: "10",
  minSceneLength: "1.5",
  startOffset: "0",
  maxDuration: "",
  saveThumbnails: true
};

function toNumber(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validateForm(form) {
  const errors = {};
  const keepDuration = toNumber(form.keepDuration);
  const removeDuration = toNumber(form.removeDuration);
  const startOffset = toNumber(form.startOffset);
  const maxDuration = toNumber(form.maxDuration);

  if (form.cuttingMode !== "scene-only") {
    if (!(keepDuration > 0)) {
      errors.keepDuration = "Keep duration must be greater than 0.";
    }

    if (!(removeDuration > 0)) {
      errors.removeDuration = "Remove duration must be greater than 0.";
    }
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

function applySensitivityPreset(preset) {
  switch (preset) {
    case "high":
      return "8";
    case "low":
      return "14";
    case "balanced":
      return "10";
    default:
      return null;
  }
}

function buildTransformExplanation(transforms) {
  if (!transforms.enabled || transforms.target === "none") {
    return "Transform: no kept segments will be transformed.";
  }

  const pieces = [];
  if (transforms.flip !== "none") {
    pieces.push(transforms.flip === "horizontal" ? "horizontal flip" : "vertical flip");
  }
  if (transforms.rotate !== "none") {
    pieces.push(
      transforms.rotate === "180"
        ? "rotate 180 degrees"
        : transforms.rotate === "90cw"
          ? "rotate 90 degrees clockwise"
          : "rotate 90 degrees counterclockwise"
    );
  }
  if (transforms.reversePlayback !== "off") {
    pieces.push(
      transforms.reversePlayback === "video-only"
        ? "reverse video"
        : transforms.reversePlayback === "video-audio"
          ? "reverse video and audio"
          : "reverse video and mute audio"
    );
  }
  if (transforms.muteAudioOnTransformedSegments) {
    pieces.push("mute transformed audio");
  }

  const target =
    transforms.target === "every"
      ? "every kept segment"
      : transforms.target === "alternate"
        ? "alternate kept segments, so kept #1 stays normal and kept #2 gets the transform"
        : transforms.target === "every-2nd"
          ? "every 2nd kept segment"
          : transforms.target === "every-3rd"
            ? "every 3rd kept segment"
            : `every ${transforms.customNth || 1}th kept segment`;

  return `Transform target: ${target}. ${pieces.length ? pieces.join(", ") + "." : "No visible transform is selected yet."}`;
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
  const [sceneSettings, setSceneSettings] = useState(DEFAULT_SCENE_SETTINGS);
  const [sceneData, setSceneData] = useState(null);
  const [sceneJob, setSceneJob] = useState(null);
  const [validationErrors, setValidationErrors] = useState({});
  const [videoError, setVideoError] = useState("");
  const [globalMessage, setGlobalMessage] = useState("");
  const [ffmpegTestMessage, setFfmpegTestMessage] = useState("");
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [pendingSeekTime, setPendingSeekTime] = useState(0);
  const [selectedSegmentId, setSelectedSegmentId] = useState(null);

  const planSummary = useMemo(
    () => buildPlanSummary(metadata, form, transforms, sceneData || {}),
    [metadata, form, transforms, sceneData]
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
    if (!activeJob?.jobId || !["queued", "processing"].includes(activeJob.status)) {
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

  useEffect(() => {
    if (!sceneJob?.jobId || !["queued", "processing"].includes(sceneJob.status)) {
      return undefined;
    }

    const timer = window.setInterval(async () => {
      try {
        const nextJob = await getSceneJob(sceneJob.jobId);
        setSceneJob(nextJob);
        if (nextJob.status === "done" && nextJob.result) {
          setSceneData(nextJob.result);
          setGlobalMessage("Scene detection completed successfully.");
        }
        if (nextJob.status === "failed") {
          setGlobalMessage(nextJob.error || "Scene detection failed.");
        }
      } catch (error) {
        setGlobalMessage(error.message);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [sceneJob?.jobId, sceneJob?.status]);

  async function loadVideos() {
    try {
      const response = await getVideos();
      setVideos(response.videos);

      if (!selectedVideo && response.videos.length) {
        await selectVideo(response.videos[0].filename);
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
          cuttingMode: response.lastJobConfig.cuttingMode || "fixed-interval",
          keepDuration: String(response.lastJobConfig.keepDuration ?? 3),
          removeDuration: String(response.lastJobConfig.removeDuration ?? 3),
          patternMode: response.lastJobConfig.patternMode || "keep-first",
          startOffset: String(response.lastJobConfig.startOffset ?? 0),
          maxDuration:
            response.lastJobConfig.maxDuration === null || response.lastJobConfig.maxDuration === undefined
              ? ""
              : String(response.lastJobConfig.maxDuration),
          outputFilename: response.lastJobConfig.outputFilename || "",
          overwrite: Boolean(response.lastJobConfig.overwrite),
          outputMode: response.lastJobConfig.outputMode || "combined",
          format: response.lastJobConfig.format || "mp4",
          qualityPreset: response.lastJobConfig.quality?.preset || response.defaultQualityPreset || "high",
          customCrf: String(response.lastJobConfig.quality?.crf ?? 18),
          snapToSceneChanges: Boolean(response.lastJobConfig.sceneAwareOptions?.snapToSceneChanges ?? true),
          snapToleranceSeconds: String(response.lastJobConfig.sceneAwareOptions?.snapToleranceSeconds ?? 1),
          minimumKeptSegmentDuration: String(
            response.lastJobConfig.sceneAwareOptions?.minimumKeptSegmentDuration ?? 1
          ),
          minimumRemovedSegmentDuration: String(
            response.lastJobConfig.sceneAwareOptions?.minimumRemovedSegmentDuration ?? 1
          ),
          sceneOnlyStrategy: response.lastJobConfig.sceneOnlyOptions?.strategy || "keep-alternate",
          sceneOnlySeconds: String(response.lastJobConfig.sceneOnlyOptions?.seconds ?? 3),
          sceneOnlyDurationThreshold: String(
            response.lastJobConfig.sceneOnlyOptions?.durationThreshold ?? 3
          )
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
      setSceneData(null);
      return;
    }

    setSelectedVideo(filename);
    setIsLoadingMetadata(true);
    setVideoError("");

    try {
      const response = await getVideoMetadata(filename);
      setMetadata(response);
      setPreviewCurrentTime(0);
      setPendingSeekTime(0);
      setSelectedSegmentId(null);
      setForm((previous) => ({
        ...previous,
        outputFilename: previous.outputFilename || `${filename.replace(/\.[^.]+$/, "")}_processed.mp4`
      }));
      await loadSceneCache(filename);
    } catch (error) {
      setVideoError(error.message);
      setMetadata(null);
      setSceneData(null);
    } finally {
      setIsLoadingMetadata(false);
    }
  }

  async function loadSceneCache(filename = selectedVideo) {
    if (!filename) {
      return;
    }

    try {
      const cached = await getSceneCache(filename);
      setSceneData(cached);
    } catch (error) {
      setSceneData(null);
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

  function handleSceneSettingChange(field, value) {
    setSceneSettings((previous) => {
      const next = {
        ...previous,
        [field]: value
      };

      if (field === "sensitivityPreset") {
        const threshold = applySensitivityPreset(value);
        if (threshold !== null) {
          next.threshold = threshold;
        }
      }

      return next;
    });
  }

  function handleSeekPreview(time) {
    setPendingSeekTime(time);
    setPreviewCurrentTime(time);
    setActiveTab("video");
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

    if (form.cuttingMode !== "fixed-interval" && !sceneData) {
      setGlobalMessage("Run Scene Detection first before using scene-aware or scene-only cutting.");
      setActiveTab("scene");
      return;
    }

    try {
      const payload = {
        filename: selectedVideo,
        cuttingMode: form.cuttingMode,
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
        sceneAwareOptions: {
          snapToSceneChanges: form.snapToSceneChanges,
          snapToleranceSeconds: Number(form.snapToleranceSeconds || 1),
          minimumKeptSegmentDuration: Number(form.minimumKeptSegmentDuration || 1),
          minimumRemovedSegmentDuration: Number(form.minimumRemovedSegmentDuration || 1),
          preferLongerKeptSegments: true,
          avoidTinySegments: true
        },
        sceneOnlyOptions: {
          strategy: form.sceneOnlyStrategy,
          seconds: Number(form.sceneOnlySeconds || 3),
          durationThreshold: Number(form.sceneOnlyDurationThreshold || 3)
        },
        sceneDetection: sceneData
          ? {
              engine: sceneData.engine,
              threshold: sceneData.threshold,
              minSceneLength: sceneData.minSceneLength,
              sceneChangesCount: sceneData.sceneChanges?.length || 0
            }
          : null,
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

  async function handleAnalyzeScenes() {
    if (!selectedVideo) {
      setGlobalMessage("Please select a video before running scene detection.");
      return;
    }

    try {
      const response = await startSceneAnalysis({
        filename: selectedVideo,
        engine: sceneSettings.engine,
        threshold: Number(sceneSettings.threshold || 10),
        minSceneLength: Number(sceneSettings.minSceneLength || 1.5),
        startOffset: Number(sceneSettings.startOffset || 0),
        maxDuration: sceneSettings.maxDuration === "" ? null : Number(sceneSettings.maxDuration),
        saveThumbnails: sceneSettings.saveThumbnails
      });
      setSceneJob({
        jobId: response.jobId,
        status: "queued",
        stage: "Queued",
        percent: 0,
        message: "Scene detection job created."
      });
    } catch (error) {
      setGlobalMessage(error.message);
    }
  }

  async function handleSceneAction(action, sceneIndex) {
    if (!selectedVideo) {
      return;
    }

    try {
      const updated = await updateSceneAction(selectedVideo, {
        action,
        sceneIndex
      });
      setSceneData(updated);
      setGlobalMessage("Scene cache updated.");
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

  async function handleCancelSceneJob() {
    if (!sceneJob?.jobId) {
      return;
    }

    try {
      await cancelSceneJob(sceneJob.jobId);
      const nextJob = await getSceneJob(sceneJob.jobId);
      setSceneJob(nextJob);
      setGlobalMessage("Scene detection cancellation requested.");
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

  async function handleClearSceneCache() {
    if (!selectedVideo) {
      return;
    }

    try {
      await clearSceneCache(selectedVideo);
      setSceneData(null);
      setGlobalMessage("Scene cache cleared.");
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
          currentTime={previewCurrentTime}
          seekToTime={pendingSeekTime}
          onPreviewTimeChange={setPreviewCurrentTime}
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
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={setSelectedSegmentId}
          currentPreviewTime={previewCurrentTime}
          onSeekPreview={handleSeekPreview}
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

      {activeTab === "scene" ? (
        <SceneDetectionTab
          selectedVideo={selectedVideo}
          sceneSettings={sceneSettings}
          onSceneSettingChange={handleSceneSettingChange}
          onAnalyze={() => {
            void handleAnalyzeScenes();
          }}
          onCancel={() => {
            void handleCancelSceneJob();
          }}
          onLoadCache={() => {
            void loadSceneCache();
          }}
          onClearCache={() => {
            void handleClearSceneCache();
          }}
          onSceneAction={(action, sceneIndex) => {
            void handleSceneAction(action, sceneIndex);
          }}
          sceneJob={sceneJob}
          sceneData={sceneData}
          planSummary={planSummary}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={setSelectedSegmentId}
          currentPreviewTime={previewCurrentTime}
          onSeekPreview={handleSeekPreview}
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
          planSummary={planSummary}
          currentPreviewTime={previewCurrentTime}
          onSeekPreview={handleSeekPreview}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={setSelectedSegmentId}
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
