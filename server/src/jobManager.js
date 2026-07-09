const { randomUUID } = require("crypto");

class JobManager {
  constructor() {
    this.jobs = new Map();
  }

  createJob(initialPayload = {}) {
    const jobId = randomUUID();
    const now = Date.now();
    const job = {
      jobId,
      status: "queued",
      stage: "Queued",
      percent: 0,
      message: "Waiting to start",
      outputFilename: null,
      error: null,
      startedAt: now,
      updatedAt: now,
      elapsedMs: 0,
      estimatedRemainingMs: null,
      cancelRequested: false,
      currentProcess: null,
      payload: initialPayload
    };

    this.jobs.set(jobId, job);
    return job;
  }

  getJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return null;
    }

    const elapsedMs = Date.now() - job.startedAt;
    return {
      ...job,
      elapsedMs,
      estimatedRemainingMs: job.estimatedRemainingMs
    };
  }

  updateJob(jobId, patch) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return null;
    }

    Object.assign(job, patch, {
      updatedAt: Date.now()
    });

    return job;
  }

  bindProcess(jobId, childProcess) {
    return this.updateJob(jobId, { currentProcess: childProcess });
  }

  clearProcess(jobId) {
    return this.updateJob(jobId, { currentProcess: null });
  }

  markProcessing(jobId, stage, percent, message) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return null;
    }

    const elapsedMs = Date.now() - job.startedAt;
    let estimatedRemainingMs = null;

    if (percent > 0) {
      estimatedRemainingMs = Math.max(0, Math.round((elapsedMs / percent) * (100 - percent)));
    }

    return this.updateJob(jobId, {
      status: "processing",
      stage,
      percent,
      message,
      error: null,
      estimatedRemainingMs
    });
  }

  markCompleted(jobId, outputFilename, message = "Video processing completed successfully.") {
    return this.updateJob(jobId, {
      status: "completed",
      stage: "Done",
      percent: 100,
      message,
      outputFilename,
      error: null,
      currentProcess: null,
      estimatedRemainingMs: 0
    });
  }

  markFailed(jobId, error) {
    return this.updateJob(jobId, {
      status: "failed",
      stage: "Failed",
      message: error.message || "Video processing failed.",
      error: error.message || "Video processing failed.",
      currentProcess: null
    });
  }

  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return null;
    }

    job.cancelRequested = true;
    if (job.currentProcess && !job.currentProcess.killed) {
      job.currentProcess.kill("SIGTERM");
    }

    return this.updateJob(jobId, {
      status: "cancelled",
      stage: "Cancelled",
      message: "Cancellation requested.",
      currentProcess: null
    });
  }
}

module.exports = JobManager;
