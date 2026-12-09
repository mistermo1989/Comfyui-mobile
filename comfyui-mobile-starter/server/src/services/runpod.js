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

  checkComfyUI: async (id) => {
    const pod = await request(`/pods/${encodeURIComponent(id)}`);
    const status = String(pod.status || pod.desiredStatus || '').toUpperCase();
    const ports = pod.runtime?.ports || [];
    const portExposed = ports.some((port) =>
      Number(port.privatePort ?? port.private) === 8188 &&
      String(port.type || 'http').toLowerCase() === 'http'
    );
    const comfyuiUrl = `https://${encodeURIComponent(id)}-8188.proxy.runpod.net`;

    if (status !== 'RUNNING' || !pod.runtime || !portExposed) {
      return {
        podId: id,
        status: status || 'UNKNOWN',
        ready: false,
        comfyuiUrl,
        reason: status !== 'RUNNING'
          ? 'Pod ยังไม่อยู่ในสถานะ RUNNING'
          : !pod.runtime
            ? 'Container ยังเริ่มทำงานไม่เสร็จ'
            : 'ไม่พบพอร์ต HTTP 8188 ที่เปิดใช้งาน'
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(`${comfyuiUrl}/system_stats`, {
        signal: controller.signal
      });
      if (!response.ok) {
        return { podId: id, status, ready: false, comfyuiUrl, reason: `ComfyUI ตอบ HTTP ${response.status}` };
      }
      await response.json().catch(() => null);
      return { podId: id, status, ready: true, comfyuiUrl };
    } catch {
      return { podId: id, status, ready: false, comfyuiUrl, reason: 'ยังติดต่อ ComfyUI ไม่ได้ กรุณารอสักครู่แล้วตรวจอีกครั้ง' };
    } finally {
      clearTimeout(timeout);
    }
  },

  createPod: ({ gpuId, gpuCount = 1, diskGb = env.RUNPOD_CONTAINER_DISK_GB, cloud = 'COMMUNITY', image, templateId }) => {
    if (env.RUNPOD_VOLUME_GB !== 0) {
      const error = new Error('Temporary storage policy requires RUNPOD_VOLUME_GB=0');
      error.status = 400;
      throw error;
    }

    const selectedImage = image;
    const selectedTemplate = selectedImage ? '' : (templateId || env.RUNPOD_POD_TEMPLATE_ID);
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
