import { Router } from 'express';
import { z } from 'zod';
import { runpod } from '../services/runpod.js';

const router = Router();
const idSchema = z.string().min(1).max(128);
const createPodSchema = z.object({
  gpuId: z.string().min(1).max(128),
  gpuCount: z.coerce.number().int().min(1).max(8).default(1),
  diskGb: z.coerce.number().int().min(20).max(2000).optional(),
  cloud: z.enum(['SECURE', 'COMMUNITY']).default('COMMUNITY'),
  image: z.string().trim().min(1).max(512).optional(),
  templateId: z.string().trim().min(1).max(128).optional()
}).strict().refine(
  (value) => Boolean(value.image) !== Boolean(value.templateId),
  { message: 'Provide exactly one of image or templateId', path: ['image'] }
);

router.get('/gpus', async (_req, res, next) => {
  try { res.json(await runpod.listGpus()); } catch (e) { next(e); }
});

router.get('/pods', async (_req, res, next) => {
  try { res.json(await runpod.listPods()); } catch (e) { next(e); }
});

router.post('/pods', async (req, res, next) => {
  try {
    const input = createPodSchema.parse(req.body);
    const pod = await runpod.createPod(input);
    res.status(201).json(pod);
  } catch (e) { next(e); }
});

router.get('/pods/:id/readiness', async (req, res, next) => {
  try {
    const id = idSchema.parse(req.params.id);
    res.json(await runpod.checkComfyUI(id));
  } catch (e) { next(e); }
});

router.get('/pods/:id', async (req, res, next) => {
  try {
    const id = idSchema.parse(req.params.id);
    res.json(await runpod.getPod(id));
  } catch (e) { next(e); }
});

router.post('/pods/:id/start', async (req, res, next) => {
  try {
    const id = idSchema.parse(req.params.id);
    res.json(await runpod.startPod(id));
  } catch (e) { next(e); }
});

router.post('/pods/:id/stop', async (req, res, next) => {
  try {
    const id = idSchema.parse(req.params.id);
    res.json(await runpod.stopPod(id));
  } catch (e) { next(e); }
});

router.delete('/pods/:id', async (req, res, next) => {
  try {
    const id = idSchema.parse(req.params.id);
    res.json(await runpod.terminatePod(id));
  } catch (e) { next(e); }
});

export default router;
