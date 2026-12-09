import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Cloud, Cpu, HardDrive, RefreshCw, Power, Trash2, Server, ShieldCheck } from 'lucide-react';

const clean = value => String(value || '').trim().replace(/\\/+$/, '');

function getGpuName(gpu) {
  return gpu.displayName || gpu.name || gpu.id || 'Unknown GPU';
}

function getPodStatus(pod) {
  return pod.status || pod.desiredStatus || pod.runtimeStatus || 'UNKNOWN';
}

export default function RunPodPanel() {
  const [apiUrl, setApiUrl] = useState(localStorage.getItem('app_api_url') || '');
  const [secret, setSecret] = useState(localStorage.getItem('app_secret') || '');
  const [gpus, setGpus] = useState([]);
  const [pods, setPods] = useState([]);
  const [readiness, setReadiness] = useState({});
  const [gpuId, setGpuId] = useState('');
  const [diskGb, setDiskGb] = useState(100);
  const [cloud, setCloud] = useState('COMMUNITY');
  const [image, setImage] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const apiRoot = useMemo(() => `${clean(apiUrl)}/api`, [apiUrl]);

  const callApi = useCallback(async (path, options = {}) => {
    if (!clean(apiUrl)) throw new Error('ใส่ Backend API URL ก่อน เช่น https://api.example.com');
    if (!secret.trim()) throw new Error('ใส่ App API Secret ก่อน');
    const response = await fetch(`${apiRoot}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'x-app-secret': secret.trim(),
        ...(options.headers || {})
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Backend HTTP ${response.status}`);
    return body;
  }, [apiRoot, apiUrl, secret]);

  function saveConnection() {
    localStorage.setItem('app_api_url', clean(apiUrl));
    localStorage.setItem('app_secret', secret.trim());
    setMessage('บันทึกการเชื่อมต่อ Backend แล้ว');
    setError('');
  }

  const loadGpus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await callApi('/runpod/gpus');
      const list = Array.isArray(data) ? data : (data.gpus || []);
      setGpus(list);
      if (!gpuId && list.length) setGpuId(list[0].id || list[0].gpuTypeId || '');
      setMessage(`โหลด GPU catalog แล้ว ${list.length} รายการ`);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [callApi, gpuId]);

  const loadPods = useCallback(async () => {
    try {
      const data = await callApi('/runpod/pods');
      setPods(Array.isArray(data) ? data : (data.pods || []));
    } catch (e) {
      setError(e.message);
    }
  }, [callApi]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadGpus(), loadPods()]);
  }, [loadGpus, loadPods]);

  useEffect(() => {
    if (clean(apiUrl) && secret.trim()) {
      loadPods();
    }
  }, []);

  useEffect(() => {
    if (!clean(apiUrl) || !secret.trim()) return undefined;
    const timer = window.setInterval(loadPods, 15000);
    return () => window.clearInterval(timer);
  }, [apiUrl, secret, loadPods]);

  async function checkReadiness(id) {
    setReadiness(current => ({ ...current, [id]: { loading: true } }));
    try {
      const result = await callApi(`/runpod/pods/${encodeURIComponent(id)}/readiness`);
      setReadiness(current => ({ ...current, [id]: result }));
    } catch (e) {
      setReadiness(current => ({ ...current, [id]: { loading: false, error: e.message } }));
    }
  }

  async function createPod() {
    if (!gpuId) return setError('เลือก GPU ก่อน');
    if (!image.trim() && !templateId.trim()) return setError('ต้องระบุ Docker Image หรือ Template ID');
    if (image.trim() && templateId.trim()) return setError('เลือกใช้ Docker Image หรือ Template ID อย่างใดอย่างหนึ่ง');
    const approved = window.confirm(`ยืนยันสร้าง RunPod GPU Pod?\\nGPU: ${gpuId}\\nContainer Disk: ${diskGb} GB\\nStorage: Temporary (ไม่มี Network Volume)\\nการสร้าง Pod จะเริ่มคิดค่าใช้จ่ายตามอัตราของ RunPod`);
    if (!approved) return;

    setBusy(true);
    setError('');
    setMessage('กำลังส่งคำขอสร้าง Pod...');
    try {
      const pod = await callApi('/runpod/pods', {
        method: 'POST',
        body: JSON.stringify({
          gpuId,
          gpuCount: 1,
          diskGb: Number(diskGb),
          cloud,
          ...(image.trim() ? { image: image.trim() } : {}),
          ...(templateId.trim() ? { templateId: templateId.trim() } : {})
        })
      });
      setMessage(`ส่งคำขอสร้าง Pod แล้ว: ${pod.id || pod.pod?.id || 'รอรับ Pod ID'} — ระบบจะตรวจสถานะต่อ`);
      await loadPods();
    } catch (e) {
      setError(e.message);
      setMessage('');
    } finally {
      setBusy(false);
    }
  }

  async function podAction(id, action) {
    if (action === 'terminate' && !window.confirm('ยืนยัน Terminate Pod นี้? ข้อมูลบน Container Disk ชั่วคราวจะสูญหาย')) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'terminate') {
        await callApi(`/runpod/pods/${encodeURIComponent(id)}`, { method: 'DELETE' });
        setMessage(`ส่งคำสั่ง Terminate แล้ว: ${id}`);
      } else {
        await callApi(`/runpod/pods/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' });
        setMessage(`ส่งคำสั่ง ${action} แล้ว: ${id}`);
      }
      await loadPods();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="runpod-page">
      <div className="section-heading">
        <h1>RunPod Manager</h1>
        <button className="small-btn" onClick={refreshAll} disabled={loading || busy}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="panel">
        <div className="runpod-title"><Server size={18} /><b>Backend Connection</b></div>
        <p className="hint">ใช้ URL ของ ComfyUI Mobile API Server และ App API Secret เท่านั้น ห้ามใส่ RunPod API Key ในแอป</p>
        <label>Backend API URL</label>
        <input value={apiUrl} onChange={e => setApiUrl(e.target.value)} placeholder="https://your-api.example.com" type="url" />
        <label>App API Secret</label>
        <input value={secret} onChange={e => setSecret(e.target.value)} placeholder="APP_API_SECRET" type="password" autoComplete="off" />
        <button className="primary full" onClick={saveConnection}>Save Backend Connection</button>
      </div>

      <div className="panel">
        <div className="runpod-title"><Cpu size={18} /><b>Deploy GPU Pod</b></div>
        <div className="runpod-policy"><ShieldCheck size={16} /> Temporary storage only — no Network Volume</div>
        <label>GPU</label>
        <select value={gpuId} onChange={e => setGpuId(e.target.value)}>
          <option value="">เลือก GPU</option>
          {gpus.map((gpu, index) => {
            const id = gpu.id || gpu.gpuTypeId;
            const memory = gpu.memoryInGb ? ` · ${gpu.memoryInGb} GB` : '';
            return <option key={id || index} value={id}>{getGpuName(gpu)}{memory}</option>;
          })}
        </select>
        <button className="small-btn full" onClick={loadGpus} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'กำลังโหลด GPU...' : 'Load GPU Catalog'}
        </button>

        <label>Container Disk: {diskGb} GB</label>
        <select value={diskGb} onChange={e => setDiskGb(Number(e.target.value))}>
          {[50, 100, 150, 200, 250, 300, 500].map(n => <option key={n} value={n}>{n} GB</option>)}
        </select>

        <label>Cloud Type</label>
        <select value={cloud} onChange={e => setCloud(e.target.value)}>
          <option value="COMMUNITY">Community Cloud</option>
          <option value="SECURE">Secure Cloud</option>
        </select>

        <label>ComfyUI Docker Image</label>
        <input value={image} onChange={e => { setImage(e.target.value); if (e.target.value) setTemplateId(''); }} placeholder="เช่น your-comfyui-image:tag" />
        <div className="runpod-or">หรือ</div>
        <label>RunPod Template ID</label>
        <input value={templateId} onChange={e => { setTemplateId(e.target.value); if (e.target.value) setImage(''); }} placeholder="Template ID" />

        <p className="hint">ต้องกรอก Image หรือ Template อย่างใดอย่างหนึ่ง ก่อนสร้าง Pod จะเริ่มคิดค่า GPU ตามราคาของ RunPod</p>
        <button className="primary full" onClick={createPod} disabled={busy || !gpuId || (!image.trim() && !templateId.trim())}>
          <Cloud size={17} /> {busy ? 'กำลังดำเนินการ...' : 'Create GPU Pod'}
        </button>
      </div>

      {(message || error) && <div className={error ? 'error' : 'success'}>{error || message}</div>}

      <div className="section-heading">
        <h2>Your Pods ({pods.length})</h2>
        <button className="small-btn" onClick={loadPods} disabled={busy}><RefreshCw size={14} /> Refresh</button>
      </div>

      {!pods.length && <div className="empty"><Server size={26} /><b>ยังไม่พบ Pod</b><small>เชื่อมต่อ Backend แล้วกด Refresh หรือ Load GPU Catalog</small></div>}
      {pods.map((pod, index) => {
        const id = pod.id || pod.podId || String(index);
        const status = getPodStatus(pod);
        const runtimeState = String(pod.runtimeStatus || '').toLowerCase();
        const running = String(status).toUpperCase() === 'RUNNING' && (runtimeState === '' || runtimeState === 'running');
        const stopped = ['EXITED', 'STOPPED'].includes(String(status).toUpperCase()) || runtimeState === 'stopped';
        return (
          <div className="pod-card" key={id}>
            <div className="row">
              <div><b>{pod.name || 'ComfyUI Mobile Pod'}</b><small>{id}</small></div>
              <span className="pill">{status}</span>
            </div>
            <p className="hint">{pod.machine?.gpuType?.displayName || pod.machine?.gpuType?.name || pod.gpu?.displayName || 'GPU details unavailable'}</p>
            {pod.runtime?.uptimeInSeconds != null && <p className="hint">Uptime: {Math.floor(pod.runtime.uptimeInSeconds / 60)} min</p>}
            {running && <p className="runpod-policy"><AlertTriangle size={14} /> Pod ทำงานอยู่และอาจมีค่าใช้จ่ายต่อเนื่อง</p>}
            <div className="pod-actions">
              {running && <button className="small-btn" onClick={() => checkReadiness(id)} disabled={readiness[id]?.loading || busy}><RefreshCw size={14} /> {readiness[id]?.loading ? 'Checking...' : 'Check ComfyUI'}</button>}
              {stopped && <button className="small-btn" onClick={() => podAction(id, 'start')} disabled={busy}><Power size={14} /> Start</button>}
              {running && <button className="small-btn" onClick={() => podAction(id, 'stop')} disabled={busy}><Power size={14} /> Stop</button>}
              <button className="danger" onClick={() => podAction(id, 'terminate')} disabled={busy}><Trash2 size={14} /> Terminate</button>
            </div>
            {readiness[id]?.ready && (
              <div className="readiness-ready">
                <b>ComfyUI is Ready</b>
                <a href={readiness[id].comfyuiUrl} target="_blank" rel="noreferrer">{readiness[id].comfyuiUrl}</a>
                <small>ลิงก์ HTTP Proxy นี้เปิดสาธารณะและไม่มีการยืนยันตัวตนในตัว RunPod ควรเพิ่มระบบป้องกันก่อนใช้กับข้อมูลส่วนตัว</small>
              </div>
            )}
            {readiness[id] && !readiness[id].ready && !readiness[id].loading && (
              <p className="hint">{readiness[id].reason || readiness[id].error || 'ComfyUI ยังไม่พร้อม'}</p>
            )}
          </div>
        );
      })}
      <p className="hint runpod-footnote">สถานะ Pod จะอัปเดตทุก 15 วินาทีเมื่อเปิดหน้านี้ การ Terminate จะลบข้อมูลใน Container Disk ชั่วคราว</p>
    </section>
  );
}
