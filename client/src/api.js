const DEFAULT_HEADERS = {
  "Content-Type": "application/json"
};

async function request(path, options = {}) {
  const response = await fetch(path, options);

  if (!response.ok) {
    const maybeJson = await response.json().catch(() => null);
    throw new Error(maybeJson?.error || `Request failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

export function getVideos() {
  return request("/api/videos");
}

export function getVideoMetadata(filename) {
  return request(`/api/videos/${encodeURIComponent(filename)}/metadata`);
}

export function getOutputs() {
  return request("/api/outputs");
}

export function getSettings() {
  return request("/api/settings");
}

export function saveSettings(payload) {
  return request("/api/settings", {
    method: "POST",
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(payload)
  });
}

export function testFfmpeg(payload) {
  return request("/api/settings/test-ffmpeg", {
    method: "POST",
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(payload)
  });
}

export function cleanTemp() {
  return request("/api/temp/clean", {
    method: "POST"
  });
}

export function createJob(payload) {
  return request("/api/jobs", {
    method: "POST",
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(payload)
  });
}

export function getJob(jobId) {
  return request(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export function cancelJob(jobId) {
  return request(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST"
  });
}

export function deleteOutput(filename) {
  return request(`/api/outputs/${encodeURIComponent(filename)}`, {
    method: "DELETE"
  });
}

export function openOutputFolder() {
  return request("/api/outputs/open-folder", {
    method: "POST"
  });
}

export function startSceneAnalysis(payload) {
  return request("/api/scene-detection/analyze", {
    method: "POST",
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(payload)
  });
}

export function getSceneJob(jobId) {
  return request(`/api/scene-detection/${encodeURIComponent(jobId)}`);
}

export function cancelSceneJob(jobId) {
  return request(`/api/scene-detection/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST"
  });
}

export function getSceneCache(filename) {
  return request(`/api/scene-detection/cache/${encodeURIComponent(filename)}`);
}

export function clearSceneCache(filename) {
  return request(`/api/scene-detection/cache/${encodeURIComponent(filename)}`, {
    method: "DELETE"
  });
}

export function updateSceneAction(filename, payload) {
  return request(`/api/scene-detection/cache/${encodeURIComponent(filename)}/action`, {
    method: "POST",
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(payload)
  });
}
