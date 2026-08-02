import TimelineVisualizer from "./TimelineVisualizer";

function formatTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${String(hours).padStart(1, "0")}:${String(minutes).padStart(2, "0")}:${secs
    .toFixed(secs % 1 === 0 ? 0 : 1)
    .padStart(2, "0")}`;
}

function SceneDetectionTab({
  selectedVideo,
  sceneSettings,
  onSceneSettingChange,
  onAnalyze,
  onCancel,
  onLoadCache,
  onClearCache,
  onSceneAction,
  sceneJob,
  sceneData,
  planSummary,
  selectedSegmentId,
  onSelectSegment,
  currentPreviewTime,
  onSeekPreview
}) {
  const busy = sceneJob && ["queued", "processing"].includes(sceneJob.status);

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Scene Detection</h2>
          <p>Analyze visual scene changes, cache the result locally, and use them to improve the cut plan.</p>
        </div>
      </div>

      <div className="form-grid three-column">
        <label className="field">
          <span>Detection engine</span>
          <select value={sceneSettings.engine} onChange={(event) => onSceneSettingChange("engine", event.target.value)}>
            <option value="ffmpeg-scdet">FFmpeg scdet</option>
          </select>
          <small>FFmpeg scene detection runs locally and does not require a database.</small>
        </label>

        <label className="field">
          <span>Sensitivity preset</span>
          <select
            value={sceneSettings.sensitivityPreset}
            onChange={(event) => onSceneSettingChange("sensitivityPreset", event.target.value)}
          >
            <option value="high">High sensitivity</option>
            <option value="balanced">Balanced</option>
            <option value="low">Low sensitivity</option>
            <option value="custom">Custom</option>
          </select>
          <small>High sensitivity finds more cuts. Low sensitivity is stricter.</small>
        </label>

        <label className="field">
          <span>Threshold</span>
          <input
            type="number"
            min="1"
            step="0.5"
            value={sceneSettings.threshold}
            onChange={(event) => onSceneSettingChange("threshold", event.target.value)}
          />
          <small>Balanced default is 10.</small>
        </label>

        <label className="field">
          <span>Min scene length (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={sceneSettings.minSceneLength}
            onChange={(event) => onSceneSettingChange("minSceneLength", event.target.value)}
          />
        </label>

        <label className="field">
          <span>Start offset (seconds)</span>
          <input
            type="number"
            min="0"
            step="0.1"
            value={sceneSettings.startOffset}
            onChange={(event) => onSceneSettingChange("startOffset", event.target.value)}
          />
        </label>

        <label className="field">
          <span>Max duration (seconds)</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={sceneSettings.maxDuration}
            onChange={(event) => onSceneSettingChange("maxDuration", event.target.value)}
            placeholder="Optional"
          />
        </label>
      </div>

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={sceneSettings.saveThumbnails}
          onChange={(event) => onSceneSettingChange("saveThumbnails", event.target.checked)}
        />
        <span>Save scene thumbnails</span>
      </label>

      <div className="action-row">
        <button type="button" className="primary-button" disabled={!selectedVideo || busy} onClick={onAnalyze}>
          Analyze
        </button>
        <button type="button" className="secondary-button" disabled={!busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="ghost-button" disabled={!selectedVideo} onClick={onLoadCache}>
          Load cached result
        </button>
        <button type="button" className="ghost-button" disabled={!selectedVideo} onClick={onClearCache}>
          Clear cached result
        </button>
      </div>

      {sceneJob ? (
        <div className="panel inset">
          <div className="progress-shell">
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${sceneJob.percent || 0}%` }} />
            </div>
            <strong>{sceneJob.percent || 0}%</strong>
          </div>
          <p>
            <strong>{sceneJob.stage}</strong> - {sceneJob.message}
          </p>
          {sceneJob.error ? <div className="alert error">{sceneJob.error}</div> : null}
        </div>
      ) : null}

      <div className="summary-banner">
        <p>
          Scene detection markers only: run analysis to add vertical scene markers to the timeline without
          changing your cut plan.
        </p>
        <p>
          Scene-aware interval cutting: keep your interval pattern but snap boundaries near scene changes to
          avoid awkward mid-shot cuts.
        </p>
        <p>
          Scene-only mode: use whole detected scenes as the main cutting source.
        </p>
      </div>

      <TimelineVisualizer
        duration={planSummary.duration}
        segments={planSummary.segments}
        protectedRanges={sceneData?.protectedRanges || []}
        manualRemoveRanges={sceneData?.manualRemoveRanges || []}
        sceneChanges={sceneData?.sceneChanges || []}
        currentTime={currentPreviewTime}
        onSeek={onSeekPreview}
        selectedSegmentId={selectedSegmentId}
        onSelectSegment={onSelectSegment}
      />

      <div className="card-grid">
        <div className="panel inset">
          <h3>Detection Results</h3>
          <dl className="meta-grid compact">
            <div>
              <dt>Scene changes</dt>
              <dd>{sceneData?.stats?.sceneChangesCount || sceneData?.sceneChanges?.length || 0}</dd>
            </div>
            <div>
              <dt>Scenes</dt>
              <dd>{sceneData?.stats?.scenesCount || sceneData?.scenes?.length || 0}</dd>
            </div>
            <div>
              <dt>Average scene</dt>
              <dd>{formatTime(sceneData?.stats?.averageSceneDuration || 0)}</dd>
            </div>
            <div>
              <dt>Shortest scene</dt>
              <dd>{formatTime(sceneData?.stats?.shortestSceneDuration || 0)}</dd>
            </div>
            <div>
              <dt>Longest scene</dt>
              <dd>{formatTime(sceneData?.stats?.longestSceneDuration || 0)}</dd>
            </div>
          </dl>
        </div>

        <div className="panel inset">
          <h3>Scene List</h3>
          {sceneData?.scenes?.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Scene</th>
                    <th>Start</th>
                    <th>End</th>
                    <th>Duration</th>
                    <th>Score</th>
                    <th>Thumbnail</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sceneData.scenes.slice(0, 40).map((scene) => (
                    <tr key={scene.id || scene.index}>
                      <td>{scene.index}</td>
                      <td>{formatTime(scene.start)}</td>
                      <td>{formatTime(scene.end)}</td>
                      <td>{formatTime(scene.duration)}</td>
                      <td>{scene.score ?? "--"}</td>
                      <td>
                        {scene.thumbnail ? (
                          <img
                            className="scene-thumb"
                            src={`/api/scene-detection/thumbnails/${encodeURIComponent(selectedVideo)}/${encodeURIComponent(scene.thumbnail)}`}
                            alt={`Scene ${scene.index}`}
                          />
                        ) : (
                          "No thumb"
                        )}
                      </td>
                      <td>
                        <div className="table-action-stack">
                          <button type="button" className="ghost-button" onClick={() => onSeekPreview(scene.start)}>
                            Preview
                          </button>
                          <button type="button" className="ghost-button" onClick={() => onSceneAction("protect-scene", scene.index)}>
                            {scene.protected ? "Unprotect" : "Protect"}
                          </button>
                          <button type="button" className="ghost-button" onClick={() => onSceneAction("remove-scene", scene.index)}>
                            {scene.removed ? "Keep" : "Remove"}
                          </button>
                          <button type="button" className="ghost-button" onClick={() => onSceneAction("mark-important", scene.index)}>
                            {scene.important ? "Unmark" : "Important"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {sceneData.scenes.length > 40 ? (
                <p className="muted">Showing the first 40 scenes for readability.</p>
              ) : null}
            </div>
          ) : (
            <p>
              No scene cache loaded yet. If no scene changes are detected, try lowering the threshold or
              using high sensitivity.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default SceneDetectionTab;
