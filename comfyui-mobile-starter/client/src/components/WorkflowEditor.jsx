import { useMemo, useState } from 'react';
import { Braces, Download, FileUp, Plus, RefreshCw, Search, Workflow as WorkflowIcon, Play } from 'lucide-react';

function defaultValue(type, config = {}) {
  if (Object.prototype.hasOwnProperty.call(config, 'default')) return config.default;
  if (Array.isArray(type)) return type[0] ?? '';
  if (type === 'INT') return config.min ?? 0;
  if (type === 'FLOAT') return config.min ?? 0;
  if (type === 'BOOLEAN') return false;
  if (type === 'STRING') return '';
  return null;
}

function makeNode(className, info, id) {
  const inputs = {};
  const groups = [info?.input?.required || {}, info?.input?.optional || {}];
  for (const group of groups) {
    for (const [name, definition] of Object.entries(group)) {
      const [type, config = {}] = definition;
      inputs[name] = defaultValue(type, config);
    }
  }
  return { [String(id)]: { class_type: className, inputs } };
}

export default function WorkflowEditor({ connected, api, initialWorkflow, onRun }) {
  const [source, setSource] = useState(() => JSON.stringify(initialWorkflow || {}, null, 2));
  const [catalog, setCatalog] = useState({});
  const [search, setSearch] = useState('');
  const [selectedNode, setSelectedNode] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const nodeNames = useMemo(() => Object.keys(catalog).filter(name =>
    name.toLowerCase().includes(search.toLowerCase())
  ).slice(0, 100), [catalog, search]);
  const parsedGraph = useMemo(() => {
    try { return JSON.parse(source); } catch { return null; }
  }, [source]);

  function updateNodeInput(nodeId, inputName, rawValue, previousValue) {
    let value = rawValue;
    if (typeof previousValue === 'number') {
      value = rawValue.trim() === '' ? 0 : Number(rawValue);
      if (!Number.isFinite(value)) return;
    } else if (typeof previousValue === 'boolean') {
      value = rawValue === 'true';
    } else if (previousValue === null || Array.isArray(previousValue) || typeof previousValue === 'object') {
      try { value = JSON.parse(rawValue); } catch { value = rawValue; }
    }
    const next = { ...parsedGraph, [nodeId]: {
      ...parsedGraph[nodeId],
      inputs: { ...parsedGraph[nodeId].inputs, [inputName]: value }
    }};
    setSource(JSON.stringify(next, null, 2));
    setError('');
  }

  async function loadNodeCatalog() {
    if (!connected) return;
    setLoading(true);
    setError('');
    try {
      const response = await api('/object_info');
      const data = await response.json();
      setCatalog(data && typeof data === 'object' ? data : {});
      setMessage(`โหลด Node สำเร็จ ${Object.keys(data || {}).length} รายการ`);
    } catch (e) {
      setError(`โหลด Node ไม่สำเร็จ: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  function addNode() {
    if (!selectedNode || !catalog[selectedNode]) return;
    try {
      const graph = JSON.parse(source);
      const ids = Object.keys(graph).map(Number).filter(Number.isFinite);
      const nextId = String(Math.max(0, ...ids) + 1);
      const node = makeNode(selectedNode, catalog[selectedNode], nextId);
      setSource(JSON.stringify({ ...graph, ...node }, null, 2));
      setMessage(`เพิ่ม ${selectedNode} แล้ว — อย่าลืมเชื่อม input กับ output ของ Node อื่น`);
      setError('');
    } catch (e) {
      setError(`JSON ปัจจุบันไม่ถูกต้อง: ${e.message}`);
    }
  }

  function validate() {
    try {
      const graph = JSON.parse(source);
      if (!graph || typeof graph !== 'object' || Array.isArray(graph) || !Object.keys(graph).length) {
        throw new Error('Workflow ต้องเป็น JSON object ที่มี Node อย่างน้อย 1 ตัว');
      }
      for (const [id, node] of Object.entries(graph)) {
        if (!node?.class_type || !node?.inputs || typeof node.inputs !== 'object') {
          throw new Error(`Node ${id} ต้องมี class_type และ inputs`);
        }
      }
      setError('');
      setMessage(`ตรวจสอบโครงสร้างผ่าน: ${Object.keys(graph).length} Nodes (ยังไม่ยืนยันการเชื่อม Link หรือความเข้ากันได้ของ Custom Nodes)`);
      return graph;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }

  async function importWorkflow(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setSource(JSON.stringify(parsed, null, 2));
      setMessage(`นำเข้า ${file.name} สำเร็จ`);
      setError('');
    } catch (e) {
      setError(`นำเข้าไฟล์ไม่สำเร็จ: ${e.message}`);
    }
    event.target.value = '';
  }

  function exportWorkflow() {
    const graph = validate();
    if (!graph) return;
    const blob = new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'comfyui-workflow-api.json';
    link.click();
    URL.revokeObjectURL(href);
  }

  function run() {
    const graph = validate();
    if (graph) onRun(graph);
  }

  return (
    <section className="workflow-page">
      <div className="section-heading">
        <div>
          <h1>Workflow Editor</h1>
          <p className="hint">แก้ไข ComfyUI API Workflow และเพิ่ม Node จากเซิร์ฟเวอร์</p>
        </div>
        <WorkflowIcon size={24} />
      </div>

      {!connected && <div className="panel">ต้องเชื่อมต่อ ComfyUI ก่อนจึงจะโหลด Node และส่ง Workflow ได้</div>}

      <div className="panel">
        <div className="row">
          <b>Node Library</b>
          <button className="small-btn" onClick={loadNodeCatalog} disabled={!connected || loading}>
            <RefreshCw size={14} /> {loading ? 'กำลังโหลด…' : 'โหลด Node'}
          </button>
        </div>
        <p className="hint">อ่านรายการ Node จาก /object_info รวมถึง Custom Nodes ที่ติดตั้งบน ComfyUI</p>
        <div className="workflow-search">
          <Search size={16} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="ค้นหาชื่อ Node เช่น KSampler, LoRA…" />
        </div>
        <select value={selectedNode} onChange={e => setSelectedNode(e.target.value)}>
          <option value="">เลือก Node เพื่อเพิ่ม</option>
          {nodeNames.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <button className="small-btn full" onClick={addNode} disabled={!selectedNode}>
          <Plus size={15} /> เพิ่ม Node ลง Workflow
        </button>
        <p className="hint">{Object.keys(catalog).length ? `พบ ${Object.keys(catalog).length} Node · แสดงผลค้นหาไม่เกิน 100 รายการ` : 'ยังไม่ได้โหลด Node Library'}</p>
      </div>

      <div className="panel">
        <div className="row">
          <b><Braces size={16} /> API Workflow JSON</b>
          <label className="file-import">
            <FileUp size={15} /> Import
            <input type="file" accept=".json,application/json" onChange={importWorkflow} />
          </label>
        </div>
        <p className="hint">แก้ค่าของแต่ละ Node ได้จากการ์ดด้านล่าง หรือแก้ JSON โดยตรงในโหมดขั้นสูง</p>
        {parsedGraph && Object.entries(parsedGraph).map(([nodeId, node]) => (
          <div className="workflow-node-card" key={nodeId}>
            <div className="row">
              <b>{node.class_type || 'Unknown Node'}</b>
              <span className="pill">#{nodeId}</span>
            </div>
            {Object.entries(node.inputs || {}).map(([inputName, value]) => (
              <label className="workflow-input" key={inputName}>
                <span>{inputName}</span>
                <input
                  value={typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')}
                  onChange={e => updateNodeInput(nodeId, inputName, e.target.value, value)}
                  placeholder={'ค่า หรือ Link เช่น ["1", 0]'}
                />
              </label>
            ))}
          </div>
        ))}
        {!parsedGraph && <p className="workflow-error">JSON ยังไม่ถูกต้อง จึงแสดง Node Editor ไม่ได้</p>}
        <details className="workflow-advanced">
          <summary>โหมดขั้นสูง: แก้ไข JSON โดยตรง</summary>
          <textarea className="workflow-json" spellCheck="false" value={source} onChange={e => setSource(e.target.value)} />
        </details>
        <div className="workflow-actions">
          <button className="small-btn" onClick={validate}>ตรวจสอบ JSON</button>
          <button className="small-btn" onClick={exportWorkflow}><Download size={14} /> Export</button>
        </div>
        {error && <p className="workflow-error">{error}</p>}
        {message && <p className="workflow-message">{message}</p>}
      </div>

      <button className="primary full workflow-run" onClick={run} disabled={!connected}>
        <Play size={17} /> ส่ง Workflow ไปสร้างภาพ
      </button>
      <p className="hint workflow-note">หมายเหตุ: รุ่นนี้เป็นตัวแก้ไข API JSON พร้อม Node Browser ขั้นถัดไปจะพัฒนาเป็น Canvas แบบลากวางและเชื่อมสาย Node</p>
    </section>
  );
}
