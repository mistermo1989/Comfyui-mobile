import { env } from '../lib/env.js';

async function request(path, options = {}) {
  if (!env.RUNPOD_API_KEY) {
    const error = new Error('RUNPOD_API_KEY is not configured');
    error.status = 503;
    throw error;
  }

  const response = await fetch(`${env.RUNPOD_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.RUNPOD_API_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error || body?.message || `RunPod API returned ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return body;
}

export const runpod = {
  listGpus: () => request('/catalog/gpus'),
  listPods: () => request('/pods'),
  getPod: (id) => request(`/pods/${encodeURIComponent(id)}`),

  createPod: ({ gpuId, gpuCount = 1, diskGb = env.RUNPOD_CONTAINER_DISK_GB, cloud = 'COMMUNITY', image, templateId }) => {
    if (env.RUNPOD_VOLUME_GB !== 0) {
      const error = new Error('Temporary storage policy requires RUNPOD_VOLUME_GB=0');
      error.status = 400;
      throw error;
    }

    const selectedTemplate = templateId || env.RUNPOD_POD_TEMPLATE_ID;
    const selectedImage = image;
    if (!selectedTemplate && !selectedImage) {
      const error = new Error('Provide an image or configure RUNPOD_POD_TEMPLATE_ID before creating a Pod');
      error.status = 400;
      throw error;
    }

    const payload = {
      name: env.RUNPOD_POD_NAME,
      startSsh: true,
      cloud,
      disk: diskGb,
      ports: ['8188/http', '22/tcp'],
      gpu: { id: gpuId, count: gpuCount }
    };

    if (selectedTemplate) payload.templateId = selectedTemplate;
    if (selectedImage) payload.image = selectedImage;

    // Intentionally omit "mounts": this project uses temporary container disk only.
    return request('/pods', { method: 'POST', body: JSON.stringify(payload) });
  },

  startPod: (id) => request(`/pods/${encodeURIComponent(id)}/action`, {
    method: 'POST', body: JSON.stringify({ action: 'start' })
  }),
  stopPod: (id) => request(`/pods/${encodeURIComponent(id)}/action`, {
    method: 'POST', body: JSON.stringify({ action: 'stop' })
  }),
  terminatePod: (id) => request(`/pods/${encodeURIComponent(id)}`, { method: 'DELETE' })
};
