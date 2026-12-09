const CHANNEL = "comfyui-mobile-bridge";
const ALLOWED_APP_ORIGINS = new Set([
    "https://appassets.androidplatform.net",
    "http://localhost:5173",
    "http://localhost:4173",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:4173",
]);
const MODEL_DIRECTORIES = new Set([
    "checkpoints", "diffusion_models", "unet", "vae", "text_encoders",
    "clip", "clip_vision", "loras", "controlnet", "upscale_models",
    "latent_upscale_models", "embeddings", "hypernetworks", "style_models",
    "gligen", "audio_encoders", "model_patches", "diffusers", "photomaker",
]);
const MODEL_EXTENSIONS = [".safetensors", ".sft", ".ckpt", ".pth", ".pt"];

function safeFilename(value) {
    return typeof value === "string"
        && value.length > 0
        && value.length <= 240
        && !value.includes("..")
        && !value.includes("/")
        && !value.includes("\\")
        && MODEL_EXTENSIONS.some((extension) => value.toLowerCase().endsWith(extension));
}

function safeModelUrl(value) {
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:"
            && ["huggingface.co", "hf.co"].includes(parsed.hostname)
            && !parsed.username
            && !parsed.password;
    } catch {
        return false;
    }
}

async function getRunpodDirectFolders() {
    const response = await fetch("/server_download/folder_paths", { credentials: "same-origin" });
    if (!response.ok) throw new Error("ไม่พบ RunpodDirect: อ่าน folder_paths ไม่สำเร็จ");
    const folders = await response.json();
    if (!folders || typeof folders !== "object" || Array.isArray(folders)) {
        throw new Error("RunpodDirect ส่งข้อมูล folder_paths ไม่ถูกต้อง");
    }
    return folders;
}

async function checkModels(models) {
    const response = await fetch("/object_info", { credentials: "same-origin" });
    if (!response.ok) throw new Error("ComfyUI อ่าน object_info ไม่สำเร็จ");
    const objectInfo = await response.json();

    return models.map((model) => {
        const choices = objectInfo?.[model.node]?.input?.required?.[model.input]?.[0];
        return {
            ...model,
            available: Array.isArray(choices) && choices.includes(model.file),
        };
    });
}

async function startDownloads(models) {
    const folders = await getRunpodDirectFolders();
    const results = [];

    for (const model of models) {
        if (!safeFilename(model?.file)) {
            results.push({ file: model?.file || "", success: false, error: "ชื่อไฟล์โมเดลไม่ปลอดภัยหรือไม่รองรับ" });
            continue;
        }
        if (!safeModelUrl(model?.url)) {
            results.push({ file: model.file, success: false, error: "อนุญาตเฉพาะ URL HTTPS จาก Hugging Face เท่านั้น" });
            continue;
        }
        if (!MODEL_DIRECTORIES.has(model?.folder) || !Object.prototype.hasOwnProperty.call(folders, model.folder)) {
            results.push({ file: model.file, success: false, error: "ไม่พบโฟลเดอร์โมเดลปลายทางใน ComfyUI" });
            continue;
        }

        try {
            const response = await fetch("/server_download/start", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    url: model.url,
                    save_path: model.folder,
                    filename: model.file,
                }),
            });
            const result = await response.json().catch(() => ({}));
            results.push({
                file: model.file,
                success: response.ok && result.success === true,
                download_id: result.download_id || `${model.folder}/${model.file}`,
                status: response.ok ? "queued" : "error",
                error: response.ok ? undefined : (result.error || `HTTP ${response.status}`),
            });
        } catch (error) {
            results.push({ file: model.file, success: false, error: error.message });
        }
    }

    return results;
}

async function getDownloadStatus() {
    const response = await fetch("/server_download/status", { credentials: "same-origin" });
    if (!response.ok) throw new Error("อ่านสถานะการดาวน์โหลดไม่สำเร็จ");
    return response.json();
}

window.addEventListener("message", async (event) => {
    const message = event.data;
    if (event.source !== window.parent || !ALLOWED_APP_ORIGINS.has(event.origin)) return;
    if (!message || message.channel !== CHANNEL || !message.requestId) return;

    const reply = (payload) => {
        event.source.postMessage({
            channel: CHANNEL,
            requestId: message.requestId,
            ...payload,
        }, event.origin);
    };

    try {
        if (message.action === "ping") {
            let runpodDirect = false;
            let folders = {};
            try {
                folders = await getRunpodDirectFolders();
                runpodDirect = true;
            } catch {
                runpodDirect = false;
            }
            reply({ ok: true, action: "pong", bridge: true, runpodDirect, folders: Object.keys(folders) });
            return;
        }

        if (message.action === "check-models") {
            if (!Array.isArray(message.models) || message.models.length > 100) {
                throw new Error("รายการโมเดลไม่ถูกต้อง");
            }
            const models = await checkModels(message.models);
            reply({ ok: true, action: "models-checked", models });
            return;
        }

        if (message.action === "start-download") {
            if (!Array.isArray(message.models) || message.models.length < 1 || message.models.length > 20) {
                throw new Error("รายการดาวน์โหลดไม่ถูกต้อง");
            }
            const results = await startDownloads(message.models);
            reply({ ok: true, action: "downloads-started", results });
            return;
        }

        if (message.action === "status") {
            const downloads = await getDownloadStatus();
            reply({ ok: true, action: "download-status", downloads });
            return;
        }

        throw new Error("ไม่รู้จักคำสั่ง Bridge");
    } catch (error) {
        reply({ ok: false, error: error.message || "Bridge error" });
    }
});

console.info("[ComfyUI Mobile Bridge] ready");
