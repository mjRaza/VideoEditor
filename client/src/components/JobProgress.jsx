function formatClock(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return "--";
  }

  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((part, index) => String(part).padStart(index === 0 ? 1 : 2, "0"))
    .join(":");
}

function JobProgress({ job }) {
  if (!job) {
    return (
      <div className="panel inset">
        <h3>Job Progress</h3>
        <p>No job is running yet.</p>
      </div>
    );
  }

  return (
    <div className="panel inset">
      <h3>Job Progress</h3>
      <div className="progress-shell">
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${job.percent || 0}%` }} />
        </div>
        <strong>{job.percent || 0}%</strong>
      </div>
      <dl className="meta-grid compact">
        <div>
          <dt>Status</dt>
          <dd>{job.status}</dd>
        </div>
        <div>
          <dt>Stage</dt>
          <dd>{job.stage}</dd>
        </div>
        <div>
          <dt>Elapsed</dt>
          <dd>{formatClock(job.elapsedMs)}</dd>
        </div>
        <div>
          <dt>ETA</dt>
          <dd>{formatClock(job.estimatedRemainingMs)}</dd>
        </div>
      </dl>
      <p>{job.message}</p>
      {job.error ? <div className="alert error">{job.error}</div> : null}
    </div>
  );
}

export default JobProgress;
