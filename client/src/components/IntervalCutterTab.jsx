import TimelineVisualizer from "./TimelineVisualizer";

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) {
    return "--";
  }

  const rounded = Math.max(0, seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  return `${String(hours).padStart(1, "0")}:${String(minutes).padStart(2, "0")}:${secs
    .toFixed(secs % 1 === 0 ? 0 : 1)
    .padStart(2, "0")}`;
}

const PRESETS = [
  { label: "3 / 3", keepDuration: 3, removeDuration: 3 },
  { label: "3.5 / 3.5", keepDuration: 3.5, removeDuration: 3.5 },
  { label: "5 / 5", keepDuration: 5, removeDuration: 5 },
  { label: "10 / 5", keepDuration: 10, removeDuration: 5 }
];

function IntervalCutterTab({
  form,
  metadata,
  validationErrors,
  onFieldChange,
  onApplyPreset,
  planSummary,
  selectedSegmentId,
  onSelectSegment,
  currentPreviewTime,
  onSeekPreview
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Interval Cutter</h2>
          <p>Build the cut pattern, choose output behavior, and optionally enhance it with scene-aware rules.</p>
        </div>
      </div>

      <div className="preset-row">
        {PRESETS.map((preset) => (
          <button key={preset.label} type="button" className="ghost-button" onClick={() => onApplyPreset(preset)}>
            {preset.label}
          </button>
        ))}
      </div>

      <div className="form-grid three-column">
        <label className="field">
          <span>Cutting mode</span>
          <select value={form.cuttingMode} onChange={(event) => onFieldChange("cuttingMode", event.target.value)}>
            <option value="fixed-interval">Fixed interval mode</option>
            <option value="scene-aware-interval">Scene-aware interval mode</option>
            <option value="scene-only">Scene-only mode</option>
          </select>
          <small>Scene-aware and scene-only modes use cached scene detection data.</small>
        </label>

        <label className="field">
          <span>Keep duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={form.keepDuration}
            onChange={(event) => onFieldChange("keepDuration", event.target.value)}
            disabled={form.cuttingMode === "scene-only"}
          />
          <small>{validationErrors.keepDuration || "Duration kept in each interval cycle."}</small>
        </label>

        <label className="field">
          <span>Remove duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={form.removeDuration}
            onChange={(event) => onFieldChange("removeDuration", event.target.value)}
            disabled={form.cuttingMode === "scene-only"}
          />
          <small>{validationErrors.removeDuration || "Duration removed in each interval cycle."}</small>
        </label>

        <label className="field">
          <span>Pattern mode</span>
          <select
            value={form.patternMode}
            onChange={(event) => onFieldChange("patternMode", event.target.value)}
            disabled={form.cuttingMode === "scene-only"}
          >
            <option value="keep-first">Keep first, remove second</option>
            <option value="remove-first">Remove first, keep second</option>
          </select>
          <small>Choose which interval comes first in each repeated cycle.</small>
        </label>

        <label className="field">
          <span>Start offset (seconds)</span>
          <input
            type="number"
            min="0"
            step="0.1"
            value={form.startOffset}
            onChange={(event) => onFieldChange("startOffset", event.target.value)}
          />
          <small>{validationErrors.startOffset || "Skip an opening portion before processing."}</small>
        </label>

        <label className="field">
          <span>Process max duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={form.maxDuration}
            onChange={(event) => onFieldChange("maxDuration", event.target.value)}
            placeholder="Optional"
          />
          <small>{validationErrors.maxDuration || "Leave blank to process until the end."}</small>
        </label>

        <label className="field">
          <span>Output filename</span>
          <input
            type="text"
            value={form.outputFilename}
            onChange={(event) => onFieldChange("outputFilename", event.target.value)}
          />
          <small>{validationErrors.outputFilename || "A safe .mp4 filename will be enforced."}</small>
        </label>

        <label className="field">
          <span>Output mode</span>
          <select value={form.outputMode} onChange={(event) => onFieldChange("outputMode", event.target.value)}>
            <option value="combined">One complete video</option>
            <option value="segments">Separate kept segments only</option>
            <option value="both">Both complete video and separate segments</option>
          </select>
          <small>Choose whether you want a single output video, separate clips, or both.</small>
        </label>

        <label className="field">
          <span>Output format</span>
          <select value={form.format} onChange={(event) => onFieldChange("format", event.target.value)}>
            <option value="mp4">mp4</option>
          </select>
          <small>This version exports mp4 output.</small>
        </label>

        <label className="field">
          <span>Quality preset</span>
          <select value={form.qualityPreset} onChange={(event) => onFieldChange("qualityPreset", event.target.value)}>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="custom">Custom CRF</option>
          </select>
          <small>High keeps more detail. Low renders faster and smaller.</small>
        </label>

        <label className="field">
          <span>Custom CRF</span>
          <input
            type="number"
            min="0"
            max="51"
            step="1"
            value={form.customCrf}
            onChange={(event) => onFieldChange("customCrf", event.target.value)}
            disabled={form.qualityPreset !== "custom"}
          />
          <small>Used only when custom quality is selected.</small>
        </label>
      </div>

      {form.cuttingMode === "scene-aware-interval" ? (
        <div className="panel inset">
          <h3>Scene-Aware Interval Controls</h3>
          <div className="form-grid three-column">
            <label className="checkbox-row dense">
              <input
                type="checkbox"
                checked={form.snapToSceneChanges}
                onChange={(event) => onFieldChange("snapToSceneChanges", event.target.checked)}
              />
              <span>Snap boundaries to nearby scene changes</span>
            </label>

            <label className="field">
              <span>Snap tolerance (seconds)</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={form.snapToleranceSeconds}
                onChange={(event) => onFieldChange("snapToleranceSeconds", event.target.value)}
              />
            </label>

            <label className="field">
              <span>Minimum kept segment duration</span>
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={form.minimumKeptSegmentDuration}
                onChange={(event) => onFieldChange("minimumKeptSegmentDuration", event.target.value)}
              />
            </label>
          </div>
        </div>
      ) : null}

      {form.cuttingMode === "scene-only" ? (
        <div className="panel inset">
          <h3>Scene-Only Controls</h3>
          <div className="form-grid three-column">
            <label className="field">
              <span>Scene-only strategy</span>
              <select value={form.sceneOnlyStrategy} onChange={(event) => onFieldChange("sceneOnlyStrategy", event.target.value)}>
                <option value="keep-alternate">Keep every alternate scene</option>
                <option value="remove-alternate">Remove every alternate scene</option>
                <option value="keep-first-n">Keep first N seconds of every scene</option>
                <option value="remove-first-n">Remove first N seconds of every scene</option>
                <option value="keep-longer-than">Keep scenes longer than X seconds</option>
                <option value="remove-shorter-than">Remove scenes shorter than X seconds</option>
                <option value="keep-important">Keep scenes marked important</option>
                <option value="remove-manual">Keep scenes not manually removed</option>
              </select>
            </label>

            <label className="field">
              <span>N seconds</span>
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={form.sceneOnlySeconds}
                onChange={(event) => onFieldChange("sceneOnlySeconds", event.target.value)}
              />
            </label>

            <label className="field">
              <span>Duration threshold</span>
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={form.sceneOnlyDurationThreshold}
                onChange={(event) => onFieldChange("sceneOnlyDurationThreshold", event.target.value)}
              />
            </label>
          </div>
        </div>
      ) : null}

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={form.overwrite}
          onChange={(event) => onFieldChange("overwrite", event.target.checked)}
        />
        <span>Overwrite existing output file if it already exists</span>
      </label>

      <div className="summary-banner">
        <p>
          Current plan: {form.cuttingMode === "scene-only"
            ? "Use detected scene boundaries as the main cut source."
            : `Keep ${form.keepDuration || "0"} seconds, remove ${form.removeDuration || "0"} seconds, then repeat.`}
        </p>
        <p>
          Pattern: {form.cuttingMode === "scene-only" ? form.sceneOnlyStrategy : form.patternMode === "keep-first" ? "keep first" : "remove first"}.
        </p>
        <p>
          Output:{" "}
          {form.outputMode === "combined"
            ? "one complete processed video"
            : form.outputMode === "segments"
              ? "a folder of separate kept segments"
              : "both a complete processed video and a folder of separate kept segments"}
          .
        </p>
        {metadata ? (
          <p>
            Estimated output duration: <strong>{formatTime(planSummary.estimatedOutputDuration)}</strong>
          </p>
        ) : (
          <p>Select a video to estimate output duration.</p>
        )}
      </div>

      <TimelineVisualizer
        duration={planSummary.duration}
        segments={planSummary.segments}
        protectedRanges={planSummary.protectedRanges}
        manualRemoveRanges={planSummary.manualRemoveRanges}
        sceneChanges={planSummary.sceneChanges}
        currentTime={currentPreviewTime}
        onSeek={onSeekPreview}
        selectedSegmentId={selectedSegmentId}
        onSelectSegment={onSelectSegment}
      />

      <div className="card-grid">
        <div className="panel inset">
          <h3>Plan Preview</h3>
          {planSummary.plan.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Segment</th>
                    <th>Range</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {planSummary.plan.slice(0, 20).map((segment, index) => (
                    <tr
                      key={segment.id}
                      className={selectedSegmentId === segment.id ? "selected-row" : ""}
                      onClick={() => onSelectSegment(segment.id)}
                    >
                      <td>{index + 1}</td>
                      <td>
                        {formatTime(segment.start)} - {formatTime(segment.end)}
                      </td>
                      <td>{segment.treatmentLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {planSummary.plan.length > 20 ? (
                <p className="muted">Showing the first 20 kept segments out of {planSummary.plan.length}.</p>
              ) : null}
            </div>
          ) : (
            <p>Once the current settings are valid, the kept-segment preview will appear here.</p>
          )}
        </div>

        <div className="panel inset">
          <h3>Guide</h3>
          <p>
            Fixed interval mode repeats a mechanical keep/remove pattern. Scene-aware interval mode keeps
            the interval pattern but tries to snap nearby cuts to scene changes. Scene-only mode uses
            detected scenes themselves as the cut source.
          </p>
          <p>
            Click the timeline to jump the original preview to that moment. Click a table row to highlight
            the same segment on the timeline.
          </p>
          <p>
            {metadata ? `Original duration: ${formatTime(metadata.duration)}` : "Video duration will appear once metadata is loaded."}
          </p>
        </div>
      </div>
    </section>
  );
}

export default IntervalCutterTab;
