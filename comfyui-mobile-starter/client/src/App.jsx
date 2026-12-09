import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Activity, Box, Cloud, Home,
  Settings, Wifi, WifiOff, RefreshCw, Server,
  Play, Download, Clock, CheckCircle, AlertCircle, Workflow
} from 'lucide-react';
import WorkflowEditor from './components/WorkflowEditor.jsx';

const SAVED_URL = localStorage.getItem('comfyui_url') || '';

const TEMPLATE_CATALOG = [{
  id: 'z-image-turbo',
  name: 'Z-Image Turbo',
  category: 'Text to Image',
  description: 'Comfy-Org official workflow · 8 steps · BF16',
  source: 'https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_z_image_turbo.json',
  models: [
    { node: 'UNETLoader', input: 'unet_name', file: 'z_image_turbo_bf16.safetensors', folder: 'diffusion_models', url: 'https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/diffusion_models/z_image_turbo_bf16.safetensors' },
    { node: 'CLIPLoader', input: 'clip_name', file: 'qwen_3_4b.safetensors', folder: 'text_encoders', url: 'https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors' },
    { node: 'VAELoader', input: 'vae_name', file: 'ae.safetensors', folder: 'vae', url: 'https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors' }
  ]
}];

function makeTemplateWorkflow(templateId) {
  if (templateId !== 'z-image-turbo') return {};
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'z_image_turbo_bf16.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen_3_4b.safetensors', type: 'lumina2', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: 'A cinematic portrait, natural skin texture, detailed lighting', clip: ['2', 0] } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    '6': { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['1', 0], shift: 3 } },
    '7': { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '8': { class_type: 'KSampler', inputs: { seed: 0, steps: 8, cfg: 1, sampler_name: 'res_multistep', scheduler: 'simple', denoise: 1, model: ['6', 0], positive: ['4', 0], negative: ['5', 0], latent_image: ['7', 0] } },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    '10': { class_type: 'SaveImage', inputs: { filename_prefix: 'z-image-turbo', images: ['9', 0] } }
  };
}

function cleanUrl(value) {
  return value.trim().replace(/\/+$/, '');
}

function downloadLabel(state) {
  if (!state) return 'Download to Pod';
  if (state.status === 'queued') return 'อยู่ในคิวดาวน์โหลด';
  if (state.status === 'downloading') return `กำลังดาวน์โหลด ${Math.round(state.progress || 0)}%`;
  if (state.status === 'completed') return 'ดาวน์โหลดเสร็จแล้ว';
  if (state.status === 'paused') return 'หยุดชั่วคราว';
  if (state.status === 'error') return 'ลองดาวน์โหลดอีกครั้ง';
  return 'Download to Pod';
}

export default function App() {
  const [tab, setTab] = useState('Home');
  const [url, setUrl] = useState(SAVED_URL);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [serverInfo, setServerInfo] = useState(null);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedTemplateWorkflow, setSelectedTemplateWorkflow] = useState(null);
  const [templateCheck, setTemplateCheck] = useState(null);
  const [templateCheckLoading, setTemplateCheckLoading] = useState(false);
  const [runpodDirectAvailable, setRunpodDirectAvailable] = useState(null);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [bridgeMessage, setBridgeMessage] = useState('');
  const [downloadStates, setDownloadStates] = useState({});
  const bridgeFrameRef = useRef(null);
  const bridgePendingRef = useRef(new Map());

  const [checkpoints, setCheckpoints] = useState([]);
  const [loras, setLoras] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(false);

  const [checkpoint, setCheckpoint] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState(
    'low quality, blurry, distorted, deformed'
  );
  const [steps, setSteps] = useState(20);
  const [cfg, setCfg] = useState(7);
  const [width, setWidth] = useState(512);
  const [height, setHeight] = useState(512);
  const [seed, setSeed] = useState(-1);
  const [selectedLora, setSelectedLora] = useState('');
  const [loraStrength, setLoraStrength] = useState(0.8);

  const [generating, setGenerating] = useState(false);
  const [generationMessage, setGenerationMessage] = useState('');
  const [queue, setQueue] = useState({ running: [], pending: [] });
  const [gallery, setGallery] = useState([]);

  const bridgeRequest = useCallback((action, payload = {}, timeoutMs = 10000) => new Promise((resolve, reject) => {
    const frame = bridgeFrameRef.current;
    if (!frame?.contentWindow) {
      reject(new Error('ยังไม่พบ ComfyUI Bridge frame'));
      return;
    }

    let origin;
    try {
      origin = new URL(cleanUrl(url)).origin;
    } catch {
      reject(new Error('ComfyUI URL ไม่ถูกต้อง'));
      return;
    }

    const requestId = `cmb-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const timer = window.setTimeout(() => {
      bridgePendingRef.current.delete(requestId);
      reject(new Error('ComfyUI Bridge ไม่ตอบสนอง กรุณาตรวจสอบว่าได้ติดตั้ง Bridge และ Restart ComfyUI แล้ว'));
    }, timeoutMs);

    bridgePendingRef.current.set(requestId, { resolve, reject, timer });
    frame.contentWindow.postMessage({
      channel: 'comfyui-mobile-bridge',
      requestId,
      action,
      ...payload
    }, origin);
  }), [url]);

  useEffect(() => {
    function handleBridgeMessage(event) {
      const frame = bridgeFrameRef.current;
      if (!frame?.contentWindow || event.source !== frame.contentWindow) return;

      let expectedOrigin;
      try { expectedOrigin = new URL(cleanUrl(url)).origin; }
      catch { return; }
      if (event.origin !== expectedOrigin) return;

      const message = event.data;
      if (!message || message.channel !== 'comfyui-mobile-bridge' || !message.requestId) return;
      const pending = bridgePendingRef.current.get(message.requestId);
      if (!pending) return;

      window.clearTimeout(pending.timer);
      bridgePendingRef.current.delete(message.requestId);
      if (message.ok) pending.resolve(message);
      else pending.reject(new Error(message.error || 'ComfyUI Bridge error'));
    }

    window.addEventListener('message', handleBridgeMessage);
    return () => window.removeEventListener('message', handleBridgeMessage);
  }, [url]);

  async function handleBridgeFrameLoad() {
    setBridgeReady(false);
    setBridgeMessage('กำลังตรวจสอบ Download Bridge…');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await new Promise(resolve => window.setTimeout(resolve, 900));
        const result = await bridgeRequest('ping', {}, 5000);
        setBridgeReady(true);
        setRunpodDirectAvailable(Boolean(result.runpodDirect));
        setBridgeMessage(result.runpodDirect
          ? 'Download Bridge พร้อมใช้งาน · RunpodDirect พร้อมดาวน์โหลด'
          : 'Bridge เชื่อมต่อแล้ว แต่ไม่พบ RunpodDirect ใน Pod');
        return;
      } catch (e) {
        if (attempt === 3) {
          setBridgeReady(false);
          setRunpodDirectAvailable(false);
          setBridgeMessage('ยังไม่พบ Bridge ใน ComfyUI · ติดตั้ง ComfyUI Mobile Bridge แล้ว Restart ComfyUI');
        }
      }
    }
  }

  const api = useCallback(async (path, options = {}) => {
    if (!url) throw new Error('กรุณาตั้งค่า ComfyUI URL');

    const response = await fetch(`${cleanUrl(url)}${path}`, options);

    if (!response.ok) {
      throw new Error(`ComfyUI HTTP ${response.status}`);
    }

    return response;
  }, [url]);

  async function connect(target = url) {
    const address = cleanUrl(target);

    if (!address) {
      setError('กรุณาใส่ ComfyUI URL');
      return;
    }

    try {
      new URL(address);
    } catch {
      setError('URL ไม่ถูกต้อง');
      return;
    }

    setLoading(true);
    setError('');
    setConnected(false);

    try {
      const response = await fetch(`${address}/system_stats`);
      if (!response.ok) {
        throw new Error(`ComfyUI HTTP ${response.status}`);
      }

      const data = await response.json();

      localStorage.setItem('comfyui_url', address);
      setUrl(address);
      setServerInfo(data);
      setBridgeReady(false);
      setBridgeMessage('กำลังเชื่อมต่อ Download Bridge…');
      setConnected(true);
    } catch (e) {
      setError(
        e.message.includes('Failed to fetch')
          ? 'เชื่อมต่อไม่ได้ กรุณาตรวจสอบ URL, Pod และ CORS'
          : e.message
      );
    } finally {
      setLoading(false);
    }
  }

  function disconnect() {
    setConnected(false);
    setBridgeReady(false);
    setBridgeMessage('');
    setServerInfo(null);
    setCheckpoints([]);
    setLoras([]);
    setQueue({ running: [], pending: [] });
  }

  const loadModels = useCallback(async () => {
    if (!connected) return;

    setModelsLoading(true);
    setError('');

    try {
      const [checkpointResponse, loraResponse] = await Promise.all([
        api('/models/checkpoints'),
        api('/models/loras')
      ]);

      const checkpointData = await checkpointResponse.json();
      const loraData = await loraResponse.json();

      setCheckpoints(Array.isArray(checkpointData) ? checkpointData : []);
      setLoras(Array.isArray(loraData) ? loraData : []);

      if (checkpointData?.length && !checkpoint) {
        setCheckpoint(checkpointData[0]);
      }
    } catch (e) {
      setError(`ดึงรายการโมเดลไม่สำเร็จ: ${e.message}`);
    } finally {
      setModelsLoading(false);
    }
  }, [connected, api, checkpoint]);

  const loadQueue = useCallback(async () => {
    if (!connected) return;

    try {
      const response = await api('/queue');
      const data = await response.json();

      setQueue({
        running: data.queue_running || [],
        pending: data.queue_pending || []
      });
    } catch (e) {
      console.log('Queue:', e.message);
    }
  }, [connected, api]);

  useEffect(() => {
    if (SAVED_URL) connect(SAVED_URL);
  }, []);

  useEffect(() => {
    if (connected) loadModels();
  }, [connected]);

  useEffect(() => {
    if (!connected || tab !== 'Queue') return;

    loadQueue();
    const timer = setInterval(loadQueue, 3000);
    return () => clearInterval(timer);
  }, [connected, tab, loadQueue]);

  function makeWorkflow() {
    const workflow = {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: { ckpt_name: checkpoint }
      },
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: { text: prompt, clip: ['1', 1] }
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: { text: negativePrompt, clip: ['1', 1] }
      },
      '4': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width: Number(width),
          height: Number(height),
          batch_size: 1
        }
      },
      '5': {
        class_type: 'KSampler',
        inputs: {
          seed: Number(seed) < 0 ? Math.floor(Math.random() * 999999999999999) : Number(seed),
          steps: Number(steps),
          cfg: Number(cfg),
          sampler_name: 'euler',
          scheduler: 'normal',
          denoise: 1,
          model: selectedLora ? ['6', 0] : ['1', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['4', 0]
        }
      },
      '7': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['5', 0],
          vae: ['1', 2]
        }
      },
      '8': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ComfyUI-Mobile',
          images: ['7', 0]
        }
      }
    };

    if (selectedLora) {
      workflow['6'] = {
        class_type: 'LoraLoader',
        inputs: {
          lora_name: selectedLora,
          strength_model: Number(loraStrength),
          strength_clip: Number(loraStrength),
          model: ['1', 0],
          clip: ['1', 1]
        }
      };
      workflow['2'].inputs.clip = ['6', 1];
      workflow['3'].inputs.clip = ['6', 1];
    }

    return workflow;
  }

  async function generateImage(workflowOverride = null) {
    if (!connected) {
      setError('กรุณา Connect ComfyUI ก่อน');
      setTab('Settings');
      return;
    }

    if (!workflowOverride && !checkpoint) {
      setError('ไม่พบ Checkpoint กรุณาตรวจสอบโมเดลใน Pod');
      setTab('Workflow');
      return;
    }

    if (!workflowOverride && !prompt.trim()) {
      setError('กรุณาใส่ Prompt ก่อนสร้างภาพ');
      setTab('Workflow');
      return;
    }

    setGenerating(true);
    setError('');
    setGenerationMessage('กำลังส่ง Workflow ไปยัง ComfyUI...');

    try {
      const response = await api('/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: workflowOverride || makeWorkflow(),
          client_id: 'comfyui-mobile'
        })
      });

      const result = await response.json();

      if (!result.prompt_id) {
        throw new Error(
          result.error?.message || 'ComfyUI ไม่ได้ส่ง Prompt ID กลับมา'
        );
      }

      setGenerationMessage('ส่งงานแล้ว กำลังรอภาพ...');
      await waitForImage(result.prompt_id);
    } catch (e) {
      setError(`สร้างภาพไม่สำเร็จ: ${e.message}`);
      setGenerationMessage('');
    } finally {
      setGenerating(false);
      loadQueue();
    }
  }

  async function waitForImage(promptId) {
    const base = cleanUrl(url);

    for (let attempt = 0; attempt < 240; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1500));

      const response = await fetch(`${base}/history/${promptId}`);
      if (!response.ok) continue;

      const history = await response.json();
      const job = history[promptId];

      if (job?.outputs) {
        const images = [];

        Object.values(job.outputs).forEach(output => {
          (output.images || []).forEach(image => {
            images.push({
              ...image,
              promptId,
              url: `${base}/view?filename=${encodeURIComponent(image.filename)}&subfolder=${encodeURIComponent(image.subfolder || '')}&type=${encodeURIComponent(image.type || 'output')}`
            });
          });
        });

        if (images.length) {
          setGallery(old => [...images, ...old]);
          setGenerationMessage('สร้างภาพสำเร็จแล้ว!');
          setTab('Workflow');
          return;
        }
      }

      setGenerationMessage(`กำลังสร้างภาพ... (${Math.round((attempt + 1) * 1.5)} วินาที)`);
    }

    throw new Error('หมดเวลารอภาพ กรุณาตรวจสอบ Queue ใน ComfyUI');
  }

  const selectedTemplateInfo = TEMPLATE_CATALOG.find(item => item.id === selectedTemplate);

  async function checkTemplateModels(template = selectedTemplateInfo) {
    if (!connected || !template) return;
    if (!bridgeReady) {
      setError('ยังไม่เชื่อมต่อ ComfyUI Mobile Bridge กรุณาติดตั้ง Bridge และ Restart ComfyUI');
      return;
    }
    setTemplateCheckLoading(true);
    setError('');
    try {
      const result = await bridgeRequest('check-models', { models: template.models });
      setTemplateCheck(result.models || []);
    } catch (e) {
      setError('ตรวจสอบโมเดลไม่สำเร็จ: ' + e.message);
    } finally {
      setTemplateCheckLoading(false);
    }
  }

  async function downloadTemplateModels(models) {
    if (!bridgeReady) {
      setError('ยังไม่พบ ComfyUI Mobile Bridge กรุณาติดตั้งและ Restart ComfyUI ก่อน');
      return;
    }
    if (!runpodDirectAvailable) {
      setError('ไม่พบ ComfyUI-RunpodDirect ใน Pod กรุณาติดตั้งส่วนขยายนี้ก่อน');
      return;
    }

    try {
      const result = await bridgeRequest('start-download', {
        models: models.map(model => ({
          file: model.file,
          folder: model.folder,
          url: model.url
        }))
      });
      const results = result.results || [];
      const failed = results.filter(item => !item.success)
        .map(item => `${item.file}: ${item.error || 'ไม่สามารถเริ่มดาวน์โหลด'}`);
      setDownloadStates(previous => {
        const next = { ...previous };
        results.forEach(item => {
          next[item.file] = {
            status: item.success ? 'queued' : 'error',
            download_id: item.download_id,
            error: item.error,
            progress: 0
          };
        });
        return next;
      });
      if (failed.length) setError(failed.join(' · '));
    } catch (e) {
      setError('เริ่มดาวน์โหลดไม่สำเร็จ: ' + e.message);
    }
  }

  const activeDownloads = Object.values(downloadStates).some(item =>
    ['queued', 'downloading', 'paused'].includes(item.status)
  );

  useEffect(() => {
    if (!connected || !bridgeReady || !activeDownloads) return undefined;
    let polling = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const result = await bridgeRequest('status', {}, 8000);
        const live = result.downloads || {};
        setDownloadStates(previous => {
          const next = { ...previous };
          Object.entries(previous).forEach(([file, item]) => {
            if (item.download_id && live[item.download_id]) {
              next[file] = { ...item, ...live[item.download_id] };
            }
          });
          return next;
        });
      } catch {
        // A transient polling error should not interrupt the download itself.
      } finally {
        polling = false;
      }
    };
    poll();
    const timer = window.setInterval(poll, 1800);
    return () => window.clearInterval(timer);
  }, [connected, bridgeReady, activeDownloads, bridgeRequest]);


  const nav = [
    ['Home', Home],
    ['Templates', Workflow],
    ['Workflow', Workflow],
    ['Queue', Activity],
    ['Settings', Settings]
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon"><Box /></div>
          <div>
            <b>ComfyUI Mobile</b>
            <small>RunPod GPU Workspace</small>
          </div>
        </div>
        <span className="connected">
          <i />
          {connected ? 'Connected' : 'Disconnected'}
        </span>
      </header>

      <main>
        {error && (
          <div className="error">
            <AlertCircle size={16} /> {error}
            <button onClick={() => setError('')}>ปิด</button>
          </div>
        )}

        {tab === 'Home' && (
          <section>
            <div className="hero">
              <div>
                <span className="eyebrow">YOUR AI WORKSPACE</span>
                <h1>สร้างภาพได้<br />จากทุกที่</h1>
                <p>เชื่อมต่อ ComfyUI บน RunPod ผ่านมือถือ</p>
              </div>
              <div className="hero-icon"><Cloud size={42} /></div>
            </div>

            <div className="section-heading">
              <h2>Connection Status</h2>
              <button className="small-btn" onClick={() => connect()} disabled={loading}>
                <RefreshCw size={14} />
                {loading ? 'กำลังตรวจสอบ…' : 'ตรวจสอบ'}
              </button>
            </div>

            <div className="stats">
              <div className="stat">
                {connected ? <Wifi /> : <WifiOff />}
                <b>{connected ? 'Online' : 'Offline'}</b>
                <small>ComfyUI</small>
              </div>
              <div className="stat">
                <Server />
                <b>{serverInfo ? 'Ready' : 'Waiting'}</b>
                <small>GPU Server</small>
              </div>
              <div className="stat">
                <Activity />
                <b>{connected ? 'API OK' : 'No API'}</b>
                <small>Connection</small>
              </div>
            </div>

            <div className="panel">
              <b>ComfyUI Server</b>
              <p className="hint">{url || 'ยังไม่ได้กำหนด URL'}</p>
              {connected ? (
                <button className="danger full" onClick={disconnect}>Disconnect</button>
              ) : (
                <button className="primary full" onClick={() => setTab('Settings')}>
                  ตั้งค่าการเชื่อมต่อ
                </button>
              )}
            </div>

            {connected && (
              <div className="panel">
                <b>Server Information</b>
                <p className="hint">ComfyUI API พร้อมใช้งาน</p>
                {serverInfo?.system?.devices?.map((device, index) => (
                  <p className="hint" key={index}>
                    GPU: {device.name || 'Unknown'}
                  </p>
                ))}
              </div>
            )}

          </section>
        )}

        {tab === 'Templates' && (
          <section className="templates-page">
            <div className="section-heading">
              <div>
                <h1>Workflow Templates</h1>
                <p className="hint">เลือก Workflow ก่อนเข้าไปแก้ไขใน Workflow Editor</p>
              </div>
              <Workflow size={24} />
            </div>
            {!connected && <div className="panel">เชื่อมต่อ ComfyUI ก่อนตรวจสอบโมเดลและใช้งาน Template</div>}
            {connected && (
              <div className={`bridge-status ${bridgeReady && runpodDirectAvailable ? 'ready' : 'warning'}`}>
                <b>{bridgeReady ? (runpodDirectAvailable ? 'Download Bridge พร้อมใช้งาน' : 'Bridge เชื่อมต่อแล้ว') : 'Download Bridge'}</b>
                <span>{bridgeMessage || 'กำลังตรวจสอบสถานะ…'}</span>
                {bridgeReady && !runpodDirectAvailable && <small>ต้องติดตั้ง ComfyUI-RunpodDirect เพิ่มเติมเพื่อดาวน์โหลดโมเดล</small>}
              </div>
            )}
            {TEMPLATE_CATALOG.map(item => (
              <div className="panel template-card" key={item.id}>
                <div className="row">
                  <div>
                    <b>{item.name}</b>
                    <p className="hint">{item.category} · {item.description}</p>
                  </div>
                  <span className="hint">Official</span>
                </div>
                <p className="hint">โมเดลที่ต้องใช้</p>
                <div className="template-model-list">
                  {item.models.map(model => {
                    const status = selectedTemplate === item.id ? templateCheck?.find(entry => entry.file === model.file) : null;
                    return (
                      <div className="template-model-row" key={model.file}>
                        <span>{model.file}<small>models/{model.folder}</small></span>
                        <b className={status ? (status.available ? 'model-present' : 'model-missing') : ''}>
                          {status ? (status.available ? 'พบใน Pod' : 'ไม่พบ') : 'ยังไม่ตรวจสอบ'}
                        </b>
                        {status && !status.available && (
                          <button
                            className="small-btn"
                            disabled={!bridgeReady || !runpodDirectAvailable || ['queued', 'downloading', 'completed'].includes(downloadStates[model.file]?.status)}
                            onClick={() => downloadTemplateModels([model])}
                          >
                            <Download size={13} /> {downloadLabel(downloadStates[model.file])}
                          </button>
                        )}
                        {downloadStates[model.file]?.status === 'error' && (
                          <small className="model-download-error">{downloadStates[model.file].error}</small>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="workflow-add-row">
                  <button className="small-btn" onClick={() => { setSelectedTemplate(item.id); setTemplateCheck(null); checkTemplateModels(item); }} disabled={!connected || templateCheckLoading}>
                    <RefreshCw size={13} /> {templateCheckLoading ? 'กำลังตรวจสอบ…' : 'ตรวจสอบโมเดล'}
                  </button>
                  <a className="small-btn" href={item.source} target="_blank" rel="noreferrer">ต้นฉบับ</a>
                  <button className="primary" onClick={() => {
                    setSelectedTemplate(item.id);
                    setSelectedTemplateWorkflow(makeTemplateWorkflow(item.id));
                    setTab('Workflow');
                  }}>ใช้ Template นี้</button>
                </div>
                {selectedTemplate === item.id && templateCheck && (
                  <div className="template-download-footer">
                    <p className="hint">
                      {bridgeReady
                        ? (runpodDirectAvailable ? 'Bridge พร้อมใช้งาน · ดาวน์โหลดตรงลงโฟลเดอร์โมเดลใน Pod' : 'ไม่พบ RunpodDirect ใน Pod กรุณาติดตั้งส่วนขยาย RunpodDirect')
                        : (bridgeMessage || 'กำลังเชื่อมต่อ Bridge…')}
                    </p>
                    {templateCheck.some(model => !model.available) && (
                      <button
                        className="primary full"
                        disabled={!bridgeReady || !runpodDirectAvailable}
                        onClick={() => downloadTemplateModels(templateCheck.filter(model => !model.available))}
                      >
                        <Download size={14} /> Download missing models to Pod ({templateCheck.filter(model => !model.available).length})
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </section>
        )}

        {tab === 'Workflow' && (
          <WorkflowEditor
            connected={connected}
            api={api}
            initialWorkflow={selectedTemplateWorkflow || makeWorkflow()}
            onRun={generateImage}
          />
        )}

        {tab === 'Queue' && (
          <section>
            <div className="section-heading">
              <h1>คิวงาน</h1>
              <button className="small-btn" onClick={loadQueue}>
                <RefreshCw size={14} /> Refresh
              </button>
            </div>

            {!connected && <div className="panel">กรุณา Connect ComfyUI ก่อน</div>}

            <div className="panel">
              <b><Activity size={16} /> Running ({queue.running.length})</b>
              {queue.running.length ? queue.running.map((job, i) => (
                <p className="hint" key={i}>Prompt ID: {job[1] || 'กำลังทำงาน'}</p>
              )) : <p className="hint">ไม่มีงานที่กำลังทำ</p>}
            </div>

            <div className="panel">
              <b><Clock size={16} /> Pending ({queue.pending.length})</b>
              {queue.pending.length ? queue.pending.map((job, i) => (
                <p className="hint" key={i}>Prompt ID: {job[1] || 'รอทำงาน'}</p>
              )) : <p className="hint">ไม่มีงานรอคิว</p>}
            </div>
          </section>
        )}

        {tab === 'Settings' && (
          <section>
            <h1>การตั้งค่า</h1>
            <div className="panel">
              <b>เชื่อมต่อ ComfyUI</b>
              <p className="hint">เปิด Pod บน RunPod ให้ ComfyUI ทำงานก่อน จากนั้นวาง URL ของพอร์ต 8188 ที่นี่</p>
              <label>ComfyUI URL</label>
              <input
                type="url"
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder="https://YOUR-POD-ID-8188.proxy.runpod.net"
              />
              <div className="connection-actions">
                <button className="primary full" onClick={() => connect()} disabled={loading}>
                  {loading ? 'กำลังตรวจสอบ…' : 'เชื่อมต่อ / ตรวจสอบ'}
                </button>
                {connected && <button className="small-btn full" onClick={disconnect}>ตัดการเชื่อมต่อ</button>}
              </div>
              <p className="hint">
                ใช้ URL HTTPS ของ RunPod พอร์ต 8188 ไม่ต้องใช้ RunPod API Key และไม่ต้องมี Backend Hosting
              </p>
              {connected && <p className="hint"><CheckCircle size={14} /> เชื่อมต่อสำเร็จ</p>}
            </div>

            <div className="panel">
              <b>วิธีใช้งาน</b>
              <ol className="setup-steps">
                <li>สร้างและเปิด GPU Pod บน RunPod ด้วยตัวเอง</li>
                <li>รอจน ComfyUI พร้อมใช้งาน แล้วคัดลอก HTTP URL ของพอร์ต 8188</li>
                <li>วาง URL ด้านบนแล้วกดเชื่อมต่อ</li>
                <li>กลับไปหน้า Workflow เพื่อเลือกเทมเพลตและส่งงาน</li>
                <li>ติดตั้ง ComfyUI Mobile Bridge จาก ComfyUI Manager → Install via Git URL โดยใช้ https://github.com/mistermo1989/Comfyui-mobile.git แล้ว Restart ComfyUI</li>
              </ol>
            </div>

            <div className="panel">
              <b>Storage Policy</b>
              <p className="hint">
                ใช้ Container Disk ชั่วคราวบน RunPod
                ควรดาวน์โหลดภาพก่อน Terminate Pod
              </p>
            </div>
          </section>
        )}
      </main>

      
      {connected && url && (
        <iframe
          ref={bridgeFrameRef}
          className="comfyui-bridge-frame"
          src={`${cleanUrl(url)}/`}
          title="ComfyUI Download Bridge"
          aria-hidden="true"
          tabIndex={-1}
          onLoad={handleBridgeFrameLoad}
          onError={() => {
            setBridgeReady(false);
            setBridgeMessage('เปิดหน้า ComfyUI สำหรับ Bridge ไม่สำเร็จ');
          }}
        />
      )}

      <nav className="bottom-nav">
        {nav.map(([name, Icon]) => (
          <button
            className={tab === name ? 'active' : ''}
            key={name}
            onClick={() => setTab(name)}
          >
            <Icon size={19} />
            <small>{name}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

       
