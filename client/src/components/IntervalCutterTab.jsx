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
  planSummary
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Interval Cutter</h2>
          <p>Define the repeating keep/remove pattern, quality, and output name for this video.</p>
        </div>
      </div>

      <div className="preset-row">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="ghost-button"
            onClick={() => onApplyPreset(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="form-grid three-column">
        <label className="field">
          <span>Keep duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={form.keepDuration}
            onChange={(event) => onFieldChange("keepDuration", event.target.value)}
          />
          <small>{validationErrors.keepDuration || "Duration kept in each cycle."}</small>
        </label>

        <label className="field">
          <span>Remove duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={form.removeDuration}
            onChange={(event) => onFieldChange("removeDuration", event.target.value)}
          />
          <small>{validationErrors.removeDuration || "Duration removed in each cycle."}</small>
        </label>

        <label className="field">
          <span>Pattern mode</span>
          <select
            value={form.patternMode}
            onChange={(event) => onFieldChange("patternMode", event.target.value)}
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
          <small>{validationErrors.outputFilename || "A safe .mp4 name will be enforced."}</small>
        </label>

        <label className="field">
          <span>Output mode</span>
          <select value={form.outputMode} onChange={(event) => onFieldChange("outputMode", event.target.value)}>
            <option value="combined">One complete video</option>
            <option value="segments">Separate kept segments only</option>
            <option value="both">Both complete video and separate segments</option>
          </select>
          <small>Choose whether you want one final video, every kept clip separately, or both.</small>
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
          Current plan: Keep {form.keepDuration || "0"} seconds, remove {form.removeDuration || "0"}{" "}
          seconds, then repeat.
        </p>
        <p>Pattern: {form.patternMode === "keep-first" ? "keep first" : "remove first"}.</p>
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
                  {planSummary.plan.slice(0, 12).map((segment) => (
                    <tr key={`${segment.start}-${segment.index}`}>
                      <td>{segment.index + 1}</td>
                      <td>
                        {formatTime(segment.start)} - {formatTime(segment.start + segment.duration)}
                      </td>
                      <td>{segment.treatmentLabel || (segment.transformed ? "Kept + transformed" : "Kept normal")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {planSummary.plan.length > 12 ? (
                <p className="muted">
                  Showing the first 12 kept segments out of {planSummary.plan.length}.
                </p>
              ) : null}
            </div>
          ) : (
            <p>Once the numbers are valid, the kept segment preview will appear here.</p>
          )}
        </div>

        <div className="panel inset">
          <h3>Guide</h3>
          <p>
            Example: with keep 3 and remove 3 in keep-first mode, the app keeps 0-3, removes 3-6,
            keeps 6-9, removes 9-12, and continues until the selected range ends.
          </p>
          <p>
            Decimal values are supported, so patterns like 3.5 keep and 2.5 remove work as well.
          </p>
          <p>
            {metadata
              ? `Original duration: ${formatTime(metadata.duration)}`
              : "Video duration will appear here once metadata is loaded."}
          </p>
        </div>
      </div>
    </section>
  );
}

export default IntervalCutterTab;
