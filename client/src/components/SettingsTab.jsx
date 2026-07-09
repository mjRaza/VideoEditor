function SettingsTab({
  settings,
  onChange,
  onSave,
  onTestFfmpeg,
  onCleanTemp,
  ffmpegTestMessage,
  statusMessage
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Settings</h2>
          <p>Configure FFmpeg paths, local folders, quality defaults, and temp file behavior.</p>
        </div>
      </div>

      <div className="form-grid two-column">
        <label className="field">
          <span>FFmpeg path</span>
          <input
            type="text"
            value={settings.ffmpegPath}
            onChange={(event) => onChange("ffmpegPath", event.target.value)}
            placeholder="Leave blank to use ffmpeg from PATH"
          />
          <small>If blank, the server will try a bundled binary first, then the system PATH.</small>
        </label>

        <label className="field">
          <span>FFprobe path</span>
          <input
            type="text"
            value={settings.ffprobePath}
            onChange={(event) => onChange("ffprobePath", event.target.value)}
            placeholder="Leave blank to use ffprobe from PATH"
          />
          <small>If blank, the server will try a bundled binary first, then the system PATH.</small>
        </label>

        <label className="field">
          <span>Input folder path</span>
          <input
            type="text"
            value={settings.inputDir}
            onChange={(event) => onChange("inputDir", event.target.value)}
          />
        </label>

        <label className="field">
          <span>Output folder path</span>
          <input
            type="text"
            value={settings.outputDir}
            onChange={(event) => onChange("outputDir", event.target.value)}
          />
        </label>

        <label className="field">
          <span>Temp folder path</span>
          <input
            type="text"
            value={settings.tempDir}
            onChange={(event) => onChange("tempDir", event.target.value)}
          />
        </label>

        <label className="field">
          <span>Default quality preset</span>
          <select
            value={settings.defaultQualityPreset}
            onChange={(event) => onChange("defaultQualityPreset", event.target.value)}
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
      </div>

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={settings.keepTempFiles}
          onChange={(event) => onChange("keepTempFiles", event.target.checked)}
        />
        <span>Keep temp files after processing for debugging</span>
      </label>

      <div className="action-row">
        <button type="button" className="primary-button" onClick={onSave}>
          Save Settings
        </button>
        <button type="button" className="secondary-button" onClick={onTestFfmpeg}>
          Test FFmpeg
        </button>
        <button type="button" className="ghost-button" onClick={onCleanTemp}>
          Clean Temp
        </button>
      </div>

      {ffmpegTestMessage ? <div className="alert success">{ffmpegTestMessage}</div> : null}
      {statusMessage ? <div className="alert info">{statusMessage}</div> : null}

      <div className="card-grid">
        <div className="panel inset">
          <h3>FFmpeg Help</h3>
          <p>
            If FFmpeg or FFprobe is not found, install both tools and either add them to your system
            PATH or paste their absolute file paths here.
          </p>
        </div>
        <div className="panel inset">
          <h3>Recommended Layout</h3>
          <p>
            Keeping the default local folders usually makes the workflow simplest: put source videos in
            the input folder and let the app write processed results into the output folder.
          </p>
        </div>
      </div>
    </section>
  );
}

export default SettingsTab;
