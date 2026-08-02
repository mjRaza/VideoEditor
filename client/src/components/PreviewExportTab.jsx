import JobProgress from "./JobProgress";
import TimelineVisualizer from "./TimelineVisualizer";

function PreviewExportTab({
  outputs,
  selectedOutput,
  selectedOutputVersion,
  onSelectOutput,
  onRefreshOutputs,
  onGenerate,
  onCancel,
  onDeleteOutput,
  onOpenFolder,
  activeJob,
  selectedVideo,
  planSummary,
  currentPreviewTime,
  onSeekPreview,
  selectedSegmentId,
  onSelectSegment
}) {
  const busy = activeJob && (activeJob.status === "processing" || activeJob.status === "queued");

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Preview &amp; Export</h2>
          <p>Generate the processed video, follow progress live, then preview, download, or delete outputs.</p>
        </div>
      </div>

      <div className="action-row">
        <button type="button" className="primary-button" onClick={onGenerate} disabled={!selectedVideo || busy}>
          Generate Video
        </button>
        <button type="button" className="secondary-button" onClick={onCancel} disabled={!busy}>
          Cancel Processing
        </button>
        <button type="button" className="ghost-button" onClick={onRefreshOutputs}>
          Refresh Outputs
        </button>
        <button type="button" className="ghost-button" onClick={onOpenFolder}>
          Open Output Folder
        </button>
      </div>

      <JobProgress job={activeJob} />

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
          <div className="panel-header compact">
            <div>
              <h3>Output Videos</h3>
              <p>Files are read directly from the backend output folder.</p>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Size</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {outputs.map((output) => (
                  <tr
                    key={output.filename}
                    className={selectedOutput === output.filename ? "selected-row" : ""}
                    onClick={() => onSelectOutput(output.filename)}
                  >
                    <td>{output.filename}</td>
                    <td>{(output.sizeBytes / 1024 / 1024).toFixed(1)} MB</td>
                    <td>{new Date(output.modifiedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!outputs.length ? <p className="muted">No processed outputs yet.</p> : null}
          </div>
        </div>

        <div className="panel inset">
          <h3>Preview Output</h3>
          {selectedOutput ? (
            <>
              <video
                key={`${selectedOutput}-${selectedOutputVersion}`}
                className="video-player"
                controls
                src={`/api/outputs/${encodeURIComponent(selectedOutput)}/stream?v=${selectedOutputVersion}`}
              />
              <div className="action-row compact">
                <a
                  className="secondary-button anchor-button"
                  href={`/api/outputs/${encodeURIComponent(selectedOutput)}/stream?download=1&v=${selectedOutputVersion}`}
                >
                  Download
                </a>
                <button type="button" className="danger-button" onClick={() => onDeleteOutput(selectedOutput)}>
                  Delete Output
                </button>
              </div>
            </>
          ) : (
            <p>Select an output video to preview and export it.</p>
          )}
        </div>
      </div>
    </section>
  );
}

export default PreviewExportTab;
