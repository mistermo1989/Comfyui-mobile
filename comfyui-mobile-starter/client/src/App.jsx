import { useEffect, useState, useCallback } from 'react';
import {
  Activity, Box, Cloud, Home,
  Settings, Wifi, WifiOff, RefreshCw, Server,
  Play, Clock, CheckCircle, AlertCircle, Workflow
} from 'lucide-react';
import WorkflowEditor from './components/WorkflowEditor.jsx';

const SAVED_URL = localStorage.getItem('comfyui_url') || '';
const CLIENT_ID = localStorage.getItem('comfyui_mobile_client_id') || (() => {
  const id = `comfyui-mobile-${Math.random().toString(36).slice(2)}`;
  localStorage.setItem('comfyui_mobile_client_id', id);
  return id;
})();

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

export default function App() {
  const [tab, setTab] = useState('Home');
  const [url, setUrl] = useState(SAVED_URL);
  const [connected, setConnected] = useState(false);
  const [socketStatus, setSocketStatus] = useState('Disconnected');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [serverInfo, setServerInfo] = useState(null);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedTemplateWorkflow, setSelectedTemplateWorkflow] = useState(null);
  const [templateCheck, setTemplateCheck] = useState(null);
  const [templateCheckLoading, setTemplateCheckLoading] = useState(false);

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
    if (!connected || !url) {
      setSocketStatus('Disconnected');
      return undefined;
    }

    let socket;
    let retryTimer;
    let stopped = false;
    const socketUrl = `${cleanUrl(url).replace(/^http/i, 'ws')}/ws?clientId=${encodeURIComponent(CLIENT_ID)}`;

    const openSocket = () => {
      if (stopped) return;
      try {
        socket = new WebSocket(socketUrl);
        socket.onopen = () => setSocketStatus('Live');
        socket.onmessage = event => {
          let message;
          try { message = JSON.parse(event.data); } catch { return; }
          const data = message.data || {};
          if (message.type === 'progress' && data.max) {
            setGenerationMessage(`กำลังสร้างภาพ… ${Math.round((data.value / data.max) * 100)}%`);
          } else if (message.type === 'execution_error') {
            setError(data.exception_message || 'ComfyUI execution error');
            setGenerationMessage('');
          } else if (message.type === 'executing' && data.node == null) {
            loadQueue();
          } else if (message.type === 'status') {
            setSocketStatus('Live');
          }
        };
        socket.onerror = () => setSocketStatus('Reconnecting');
        socket.onclose = () => {
          setSocketStatus('Reconnecting');
          if (!stopped) retryTimer = window.setTimeout(openSocket, 2500);
        };
      } catch {
        setSocketStatus('Unavailable');
      }
    };

    openSocket();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [connected, url, loadQueue]);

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
          client_id: CLIENT_ID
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
    setTemplateCheckLoading(true);
    setError('');
    try {
      const folders = [...new Set(template.models.map(model => model.folder))];
      const entries = await Promise.all(folders.map(async folder => {
        const response = await api(`/models/${encodeURIComponent(folder)}`);
        return [folder, await response.json()];
      }));
      const availableByFolder = Object.fromEntries(entries);
      const results = template.models.map(model => {
        const files = availableByFolder[model.folder] || [];
        const available = Array.isArray(files) && files.some(name =>
          String(name).split('/').pop().toLowerCase() === model.file.toLowerCase()
        );
        return { ...model, available };
      });
      setTemplateCheck(results);
    } catch (e) {
      setError('ตรวจสอบโมเดลไม่สำเร็จ: ' + e.message);
    } finally {
      setTemplateCheckLoading(false);
    }
  }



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
                <small>HTTP API · {socketStatus} WS</small>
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
                {selectedTemplate === item.id && templateCheck?.some(model => !model.available) && (
                  <p className="hint">โมเดลบางรายการยังไม่มีใน Pod ตอนนี้แอปตรวจสอบผ่าน ComfyUI API ได้โดยตรง ส่วนการดาวน์โหลดไฟล์โมเดลจะทำใน Model Manager รุ่นถัดไป โดยไม่ใช้ Bridge</p>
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

       
