import { useMemo, useState } from 'react';
import {
  Braces, Download, FileUp, Plus, RefreshCw, Search, Workflow as WorkflowIcon,
  Play, ZoomIn, ZoomOut, Maximize2, Trash2, Link2, Unlink, MousePointer2
} from 'lucide-react';

const NODE_W = 244;
const NODE_TOP = 48;
const NODE_ROW = 54;

const TEMPLATE_CATALOG = [{
  id: 'z-image-turbo', name: 'Z-Image Turbo', category: 'Text to Image',
  description: 'Comfy-Org official workflow · 8 steps · BF16',
  source: 'https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_z_image_turbo.json',
  models: [
    { node: 'UNETLoader', input: 'unet_name', file: 'z_image_turbo_bf16.safetensors', folder: 'diffusion_models' },
    { node: 'CLIPLoader', input: 'clip_name', file: 'qwen_3_4b.safetensors', folder: 'text_encoders' },
    { node: 'VAELoader', input: 'vae_name', file: 'ae.safetensors', folder: 'vae' }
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

function defaultValue(type, config = {}) {
  if (Object.prototype.hasOwnProperty.call(config, 'default')) return config.default;
  if (Array.isArray(type)) return type[0] ?? '';
  if (type === 'INT' || type === 'FLOAT') return config.min ?? 0;
  if (type === 'BOOLEAN') return false;
  if (type === 'STRING') return '';
  return null;
}

function makeNode(className, info, id) {
  const inputs = {};
  for (const group of [info?.input?.required || {}, info?.input?.optional || {}]) {
    for (const [name, definition] of Object.entries(group)) {
      const [type, config = {}] = definition;
      inputs[name] = defaultValue(type, config);
    }
  }
  return { [String(id)]: { class_type: className, inputs } };
}

function nodeHeight(node) {
  return NODE_TOP + Math.max(1, Object.keys(node?.inputs || {}).length) * NODE_ROW + 14;
}

function initialPositions(graph) {
  const result = {};
  Object.keys(graph || {}).forEach((id, index) => {
    result[id] = { x: 34 + (index % 3) * 290, y: 34 + Math.floor(index / 3) * 280 };
  });
  return result;
}

export default function WorkflowEditor({ connected, api, initialWorkflow, onRun }) {
  const [source, setSource] = useState(() => JSON.stringify(initialWorkflow || {}, null, 2));
  const [catalog, setCatalog] = useState({});
  const [search, setSearch] = useState('');
  const [selectedNode, setSelectedNode] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [positions, setPositions] = useState(() => initialPositions(initialWorkflow || {}));
  const [zoom, setZoom] = useState(0.82);
  const [activeNode, setActiveNode] = useState('');
  const [linkSource, setLinkSource] = useState(null);
  const [showLibrary, setShowLibrary] = useState(true);
  const [selectedTemplate, setSelectedTemplate] = useState('');

  const graph = useMemo(() => {
    try {
      const parsed = JSON.parse(source);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }, [source]);

  const nodeNames = useMemo(() => Object.keys(catalog).filter(name =>
    name.toLowerCase().includes(search.toLowerCase())
  ).slice(0, 150), [catalog, search]);

  const selectedTemplateInfo = TEMPLATE_CATALOG.find(item => item.id === selectedTemplate);
  const templateModelStatus = useMemo(() => {
    if (!selectedTemplateInfo) return null;
    if (!Object.keys(catalog).length) return 'unknown';
    return selectedTemplateInfo.models.map(model => {
      const choices = catalog?.[model.node]?.input?.required?.[model.input]?.[0];
      const available = Array.isArray(choices) && choices.includes(model.file);
      return { ...model, available };
    });
  }, [catalog, selectedTemplateInfo]);

  const edges = useMemo(() => {
    if (!graph) return [];
    const found = [];
    for (const [targetId, node] of Object.entries(graph)) {
      for (const [inputName, value] of Object.entries(node.inputs || {})) {
        if (Array.isArray(value) && value.length >= 2 && graph[String(value[0])]) {
          found.push({ from: String(value[0]), to: targetId, input: inputName, output: Number(value[1]) || 0 });
        }
      }
    }
    return found;
  }, [graph]);

  function setGraph(next) {
    setSource(JSON.stringify(next, null, 2));
    setError('');
  }

  function validate() {
    if (!graph || !Object.keys(graph).length) {
      setError('Workflow ต้องเป็น API JSON object ที่มี Node อย่างน้อย 1 ตัว');
      return null;
    }
    for (const [id, node] of Object.entries(graph)) {
      if (!node?.class_type || !node?.inputs || typeof node.inputs !== 'object') {
        setError(`Node ${id} ต้องมี class_type และ inputs`);
        return null;
      }
      for (const [key, value] of Object.entries(node.inputs)) {
        if (Array.isArray(value) && value.length >= 2 && !graph[String(value[0])]) {
          setError(`Node ${id}: input ${key} อ้างถึง Node ${value[0]} ที่ไม่มีอยู่`);
          return null;
        }
      }
    }
    setError('');
    setMessage(`ตรวจสอบผ่าน · ${Object.keys(graph).length} Nodes · ${edges.length} Connections`);
    return graph;
  }

  async function loadNodeCatalog() {
    if (!connected) return;
    setLoading(true);
    setError('');
    try {
      const response = await api('/object_info');
      const data = await response.json();
      setCatalog(data && typeof data === 'object' ? data : {});
      setMessage(`โหลด Node สำเร็จ ${Object.keys(data || {}).length} รายการ รวม Custom Nodes ที่ติดตั้ง`);
    } catch (e) {
      setError(`โหลด Node ไม่สำเร็จ: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  function addNode() {
    if (!selectedNode || !catalog[selectedNode]) return;
    if (!graph) { setError('กรุณาแก้ JSON ให้ถูกต้องก่อนเพิ่ม Node'); return; }
    const ids = Object.keys(graph).map(Number).filter(Number.isFinite);
    const id = String(Math.max(0, ...ids) + 1);
    const node = makeNode(selectedNode, catalog[selectedNode], id);
    setGraph({ ...graph, ...node });
    setPositions(prev => ({ ...prev, [id]: { x: 60 + (ids.length % 3) * 290, y: 60 + Math.floor(ids.length / 3) * 280 } }));
    setActiveNode(id);
    setMessage(`เพิ่ม ${selectedNode} แล้ว ลาก Node และเชื่อมจุด Output → Input ได้เลย`);
  }

  function moveNode(id, dx, dy) {
    setPositions(prev => ({
      ...prev,
      [id]: { x: Math.max(0, (prev[id]?.x || 0) + dx / zoom), y: Math.max(0, (prev[id]?.y || 0) + dy / zoom) }
    }));
  }

  function connectNodes(targetId, inputName) {
    if (!linkSource) return;
    const next = {
      ...graph,
      [targetId]: {
        ...graph[targetId],
        inputs: { ...graph[targetId].inputs, [inputName]: [linkSource.nodeId, linkSource.output] }
      }
    };
    setGraph(next);
    setMessage(`เชื่อม ${linkSource.nodeId} → ${targetId} · ${inputName}`);
    setLinkSource(null);
  }

  function updateInput(nodeId, inputName, raw, previous) {
    let value = raw;
    if (typeof previous === 'number') {
      value = raw.trim() === '' ? 0 : Number(raw);
      if (!Number.isFinite(value)) return;
    } else if (typeof previous === 'boolean') value = raw === 'true';
    else if (previous === null || Array.isArray(previous) || typeof previous === 'object') {
      try { value = JSON.parse(raw); } catch { value = raw; }
    }
    setGraph({ ...graph, [nodeId]: {
      ...graph[nodeId], inputs: { ...graph[nodeId].inputs, [inputName]: value }
    }});
  }

  function deleteNode(id) {
    const next = { ...graph };
    delete next[id];
    for (const [otherId, node] of Object.entries(next)) {
      const inputs = { ...node.inputs };
      for (const [key, value] of Object.entries(inputs)) {
        if (Array.isArray(value) && String(value[0]) === id) inputs[key] = '';
      }
      next[otherId] = { ...node, inputs };
    }
    setGraph(next);
    setPositions(prev => { const copy = { ...prev }; delete copy[id]; return copy; });
    if (activeNode === id) setActiveNode('');
  }

  async function importWorkflow(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
      setGraph(parsed);
      setPositions(initialPositions(parsed));
      setMessage(`นำเข้า ${file.name} แล้ว · API-format JSON`);
    } catch (e) { setError(`นำเข้าไม่สำเร็จ: ${e.message}`); }
    event.target.value = '';
  }

  function exportWorkflow() {
    const valid = validate();
    if (!valid) return;
    const blob = new Blob([JSON.stringify(valid, null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'comfyui-workflow-api.json';
    link.click();
    URL.revokeObjectURL(href);
  }

  function run() {
    const valid = validate();
    if (valid) onRun(valid);
  }

  const canvasWidth = Math.max(1100, ...Object.values(positions).map(p => p.x + NODE_W + 100));
  const canvasHeight = Math.max(760, ...Object.values(positions).map((p, i) => p.y + 430));

  return (
    <section className="workflow-page">
      <div className="section-heading">
        <div>
          <h1>Visual Workflow</h1>
          <p className="hint">ลาก Node · เชื่อมสาย · ปรับค่า · ส่งเข้า ComfyUI</p>
        </div>
        <WorkflowIcon size={24} />
      </div>

      {!connected && <div className="panel">เชื่อมต่อ ComfyUI ก่อน เพื่อโหลด Node และส่ง Workflow</div>}
      <div className="panel workflow-template-picker">
        <div className="row"><b>Workflow Templates</b><span className="hint">Official ComfyUI</span></div>
        <p className="hint">เลือกเทมเพลตเพื่อโหลดกราฟพร้อมใช้งานลงใน Workflow Editor</p>
        <div className="workflow-add-row">
          <select value={selectedTemplate} onChange={e => {
            const id = e.target.value;
            setSelectedTemplate(id);
            if (!id) return;
            const next = makeTemplateWorkflow(id);
            setGraph(next);
            setPositions(initialPositions(next));
            setActiveNode('');
            setLinkSource(null);
            setMessage('โหลด Z-Image Turbo template แล้ว · ตรวจสอบรายการโมเดลก่อนส่งงาน');
          }}>
            <option value="">เลือก Template…</option>
            {TEMPLATE_CATALOG.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <a className="small-btn" href={TEMPLATE_CATALOG.find(item => item.id === selectedTemplate)?.source || 'https://github.com/Comfy-Org/workflow_templates'} target="_blank" rel="noreferrer">ต้นฉบับ</a>
        </div>
        {selectedTemplate && <div className="template-model-list">
          <b>{selectedTemplateInfo?.description}</b>
          <div className="row">
            <p className="hint">ตรวจสอบไฟล์โมเดลใน Pod</p>
            <button className="small-btn" onClick={loadNodeCatalog} disabled={!connected || loading}>
              <RefreshCw size={13} /> {loading ? 'กำลังตรวจสอบ…' : 'ตรวจสอบ'}
            </button>
          </div>
          {templateModelStatus === 'unknown' && <p className="hint">ยังไม่ได้ตรวจสอบ — กดปุ่มตรวจสอบเพื่ออ่านรายการโมเดลจาก ComfyUI</p>}
          {Array.isArray(templateModelStatus) && templateModelStatus.map(model => (
            <div className="template-model-row" key={model.file}>
              <span>{model.file}<small>models/{model.folder}</small></span>
              <b className={model.available ? 'model-present' : 'model-missing'}>{model.available ? 'พบใน Pod' : 'ไม่พบ'}</b>
            </div>
          ))}
        </div>}
      </div>

      <div className="workflow-toolbar">
        <button className="small-btn" onClick={() => setShowLibrary(v => !v)}><Search size={14} /> Node Library</button>
        <button className="small-btn" onClick={() => setZoom(z => Math.min(1.35, z + 0.1))}><ZoomIn size={14} /></button>
        <button className="small-btn" onClick={() => setZoom(z => Math.max(0.45, z - 0.1))}><ZoomOut size={14} /></button>
        <button className="small-btn" onClick={() => setZoom(0.82)}><Maximize2 size={14} /> Fit</button>
        <span className="workflow-zoom">{Math.round(zoom * 100)}%</span>
      </div>

      {showLibrary && <div className="panel workflow-library">
        <div className="row">
          <b>Node Library</b>
          <button className="small-btn" onClick={loadNodeCatalog} disabled={!connected || loading}>
            <RefreshCw size={14} /> {loading ? 'กำลังโหลด…' : 'โหลด Nodes'}
          </button>
        </div>
        <p className="hint">ดึงข้อมูล Node และ Custom Node จาก ComfyUI /object_info</p>
        <div className="workflow-search">
          <Search size={16} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="ค้นหา KSampler, LoRA, ControlNet…" />
        </div>
        <div className="workflow-add-row">
          <select value={selectedNode} onChange={e => setSelectedNode(e.target.value)}>
            <option value="">เลือก Node ที่ต้องการเพิ่ม</option>
            {nodeNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <button className="small-btn" onClick={addNode} disabled={!selectedNode}><Plus size={15} /> เพิ่ม</button>
        </div>
        <p className="hint">{Object.keys(catalog).length ? `พบ ${Object.keys(catalog).length} Nodes · แสดงสูงสุด 150 รายการ` : 'กดโหลด Nodes เพื่อเริ่มต้น'}</p>
      </div>}

      <div className="workflow-canvas-shell">
        <div className="workflow-canvas-hint"><MousePointer2 size={13} /> ลากหัว Node เพื่อย้าย · แตะจุดวงกลมด้านขวา แล้วแตะ Input ด้านซ้ายเพื่อเชื่อม</div>
        <div className="workflow-canvas-scroll">
          <div className="workflow-canvas" style={{ width: canvasWidth * zoom, height: canvasHeight * zoom }}>
            <div className="workflow-canvas-world" style={{ width: canvasWidth, height: canvasHeight, transform: `scale(${zoom})` }}>
              <svg className="workflow-wires" width={canvasWidth} height={canvasHeight}>
                {edges.map((edge, index) => {
                  const from = positions[edge.from] || { x: 20, y: 20 };
                  const to = positions[edge.to] || { x: 20, y: 20 };
                  const targetInputs = Object.keys(graph[edge.to]?.inputs || {});
                  const inputIndex = targetInputs.indexOf(edge.input);
                  const x1 = from.x + NODE_W;
                  const y1 = from.y + NODE_TOP + 16 + Object.keys(graph[edge.from]?.inputs || {}).length * NODE_ROW + 15;
                  const x2 = to.x;
                  const y2 = to.y + NODE_TOP + 18 + Math.max(0, inputIndex) * NODE_ROW;
                  const bend = Math.max(40, Math.abs(x2 - x1) * 0.45);
                  return <path key={index} d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`} className="workflow-wire" />;
                })}
              </svg>
              {graph && Object.entries(graph).map(([id, node]) => {
                const pos = positions[id] || { x: 30, y: 30 };
                const info = catalog[node.class_type];
                const outputCount = info?.output?.length || 1;
                return <article
                  key={id}
                  className={`workflow-canvas-node ${activeNode === id ? 'selected' : ''}`}
                  style={{ left: pos.x, top: pos.y, width: NODE_W }}
                  onPointerDown={e => { if (e.target.closest('button,input,select')) return; setActiveNode(id); }}
                >
                  <header
                    className="workflow-node-header"
                    onPointerDown={e => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      setActiveNode(id);
                      const header = e.currentTarget;
                      const startX = e.clientX;
                      const startY = e.clientY;
                      const origin = positions[id] || { x: 0, y: 0 };
                      header.setPointerCapture(e.pointerId);
                      const move = ev => setPositions(prev => ({ ...prev, [id]: {
                        x: Math.max(0, origin.x + (ev.clientX - startX) / zoom),
                        y: Math.max(0, origin.y + (ev.clientY - startY) / zoom)
                      }}));
                      const stop = ev => {
                        header.removeEventListener('pointermove', move);
                        header.removeEventListener('pointerup', stop);
                      };
                      header.addEventListener('pointermove', move);
                      header.addEventListener('pointerup', stop);
                    }}
                  >
                    <span>{node.class_type}</span>
                    <button title="ลบ Node" onClick={() => deleteNode(id)}><Trash2 size={13} /></button>
                  </header>
                  <div className="workflow-node-body">
                    <div className="workflow-node-id">Node #{id}</div>
                    {Object.entries(node.inputs || {}).map(([inputName, value], inputIndex) => {
                      const linked = Array.isArray(value) && value.length >= 2 && graph[String(value[0])];
                      return <div className="workflow-canvas-input" key={inputName}>
                        <button
                          className={`workflow-socket input-socket ${linked ? 'linked' : ''} ${linkSource ? 'connect-target' : ''}`}
                          title={linkSource ? `เชื่อมเข้ากับ ${inputName}` : linked ? 'แตะเพื่อตัดการเชื่อมต่อ' : 'Input'}
                          onClick={() => linkSource ? connectNodes(id, inputName) : linked ? updateInput(id, inputName, '', value) : null}
                        />
                        <label>
                          <span>{inputName}{linked ? ` ← #${value[0]}` : ''}</span>
                          {!linked && <input
                            value={typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')}
                            onChange={e => updateInput(id, inputName, e.target.value, value)}
                          />}
                          {linked && <small>เชื่อมจาก Node #{value[0]}</small>}
                        </label>
                      </div>;
                    })}
                    <div className="workflow-node-output">
                      <span>{(info?.output_name || []).join(', ') || 'Output'}</span>
                      {Array.from({ length: outputCount }, (_, output) => <button
                        key={output}
                        className={`workflow-socket output-socket ${linkSource?.nodeId === id && linkSource.output === output ? 'armed' : ''}`}
                        title="เลือก Output เพื่อเชื่อม"
                        onClick={() => setLinkSource({ nodeId: id, output })}
                      />)}
                    </div>
                  </div>
                </article>;
              })}
              {!graph && <div className="workflow-canvas-empty">Workflow JSON ไม่ถูกต้อง กรุณาตรวจสอบในโหมด JSON</div>}
            </div>
          </div>
        </div>
        {linkSource && <div className="workflow-link-status">
          <Link2 size={14} /> เลือก Input ปลายทางสำหรับ Output จาก Node #{linkSource.nodeId}
          <button onClick={() => setLinkSource(null)}><Unlink size={13} /> ยกเลิก</button>
        </div>}
        {!Object.keys(graph || {}).length && <p className="hint">Workflow ว่าง — โหลด Node จาก Library หรือ Import API JSON</p>}
      </div>

      <div className="panel">
        <div className="row">
          <b><Braces size={16} /> Workflow File</b>
          <label className="file-import"><FileUp size={15} /> Import API JSON
            <input type="file" accept=".json,application/json" onChange={importWorkflow} />
          </label>
        </div>
        <details className="workflow-advanced">
          <summary>โหมดขั้นสูง: ดู / แก้ไข API JSON</summary>
          <textarea className="workflow-json" spellCheck="false" value={source} onChange={e => setSource(e.target.value)} />
        </details>
        <div className="workflow-actions">
          <button className="small-btn" onClick={validate}>ตรวจสอบ Workflow</button>
          <button className="small-btn" onClick={exportWorkflow}><Download size={14} /> Export API JSON</button>
        </div>
        {error && <p className="workflow-error">{error}</p>}
        {message && <p className="workflow-message">{message}</p>}
      </div>

      <button className="primary full workflow-run" onClick={run} disabled={!connected || !Object.keys(graph || {}).length}>
        <Play size={17} /> ส่ง Workflow ไปสร้างภาพ
      </button>
      <p className="hint workflow-note">Template ที่เลือกจะถูกแปลงเป็น ComfyUI API Prompt สำหรับส่งงานโดยตรง · รองรับการ Import / Export API JSON</p>
    </section>
  );
}
