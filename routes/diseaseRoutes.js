/**
 * CropMind Disease Detection API Routes
 * Proxies requests to the Python AI inference service (Flask on port 5001)
 */

const express = require('express');
const router = express.Router();
const http = require('http');
const https = require('https');
const { URL } = require('url');
const FormData = require('form-data');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const LATEST_SCAN_FILE = path.join(__dirname, '..', 'ai_service', 'latest_scan.json');

// In-memory storage for uploaded images (no disk I/O for temp files)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|bmp|webp/i;
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.test(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, BMP and WebP images are supported.'));
    }
  }
});

const AI_BASE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:5001').replace(/\/+$/, '');
const IS_GRADIO_SPACE = AI_BASE_URL.includes('.hf.space');
const AI_TIMEOUT_MS = 60000;

let latestDiseaseScan = null;

function getAiUrl(endpoint) {
  return new URL(`${AI_BASE_URL}${endpoint}`);
}

function getHttpClient(urlObj) {
  return urlObj.protocol === 'https:' ? https : http;
}

/** Call a Hugging Face Gradio Space via /gradio_api/upload + /gradio_api/call/predict */
async function callGradioSpace(imageBuffer, originalname, mimetype) {
  const authHeaders = process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {};
  const form = new FormData();
  form.append('files', imageBuffer, { filename: originalname, contentType: mimetype });

  const uploadRes = await fetch(`${AI_BASE_URL}/gradio_api/upload`, {
    method: 'POST',
    body: form.getBuffer(),
    headers: { ...form.getHeaders(), ...authHeaders }
  });
  if (!uploadRes.ok) throw new Error(`Gradio upload failed (${uploadRes.status})`);
  const uploadedPaths = await uploadRes.json();
  const filePath = uploadedPaths[0];

  const callRes = await fetch(`${AI_BASE_URL}/gradio_api/call/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({ data: [{ path: filePath, meta: { _type: 'gradio.FileData' } }] })
  });
  if (!callRes.ok) throw new Error(`Gradio call failed (${callRes.status})`);
  const { event_id } = await callRes.json();

  const sseRes = await fetch(`${AI_BASE_URL}/gradio_api/call/predict/${event_id}`, { headers: authHeaders });
  const sseText = await sseRes.text();
  const dataLine = sseText.split('\n').reverse().find(l => l.startsWith('data: '));
  if (!dataLine) throw new Error('No prediction data returned from Gradio Space');
  const parsed = JSON.parse(dataLine.slice(6));
  const result = Array.isArray(parsed) ? parsed[0] : parsed;
  return { status: 200, body: result };
}

/** Forward a Buffer to the Python AI service via multipart/form-data */
function callAiService(endpoint, imageBuffer, originalname, mimetype) {
  if (IS_GRADIO_SPACE) {
    return callGradioSpace(imageBuffer, originalname, mimetype);
  }
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('image', imageBuffer, { filename: originalname, contentType: mimetype });

    const headers = form.getHeaders();
    headers['Content-Length'] = form.getLengthSync();

    const urlObj = getAiUrl(endpoint);
    const client = getHttpClient(urlObj);

    const req = client.request({
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      headers,
      timeout: AI_TIMEOUT_MS
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch {
          reject(new Error('Invalid JSON from AI service'));
        }
      });
    });

    req.on('timeout', () => { req.destroy(); reject(new Error('AI service timeout')); });
    req.on('error', reject);
    form.pipe(req);
  });
}

function proxyGet(endpoint, res, fallbackErrorStatus = 503) {
  const urlObj = getAiUrl(endpoint);
  const client = getHttpClient(urlObj);
  client.get(urlObj, { timeout: AI_TIMEOUT_MS }, (aiRes) => {
    let body = '';
    aiRes.on('data', c => body += c);
    aiRes.on('end', () => {
      try { res.json(JSON.parse(body)); }
      catch { res.status(502).json({ success: false, status: 'error', message: 'Bad response from AI service' }); }
    });
  }).on('error', (err) => {
    res.status(fallbackErrorStatus).json({ success: false, status: 'offline', error: err.message });
  });
}

/** GET /api/disease/health  – check if the AI service is reachable */
router.get('/disease/health', (req, res) => {
  if (IS_GRADIO_SPACE) {
    return fetch(`${AI_BASE_URL}/gradio_api/info`)
      .then(r => res.json({ status: r.ok ? 'ok' : 'offline', device: 'ZeroGPU', num_classes: 13, model_error: null }))
      .catch(err => res.status(503).json({ status: 'offline', error: err.message }));
  }
  proxyGet('/health', res);
});

/** GET /api/disease/classes  – list all supported disease classes */
router.get('/disease/classes', (req, res) => proxyGet('/classes', res));

/** GET /api/disease/metrics  – model metadata and accuracy note */
router.get('/disease/metrics', (req, res) => {
  if (IS_GRADIO_SPACE) {
    return res.json({
      success: true,
      architecture: 'Swin Transformer – swin_base_patch4_window7_224',
      num_classes: 13,
      target_accuracy_pct: 75.23,
      device: 'ZeroGPU (Hugging Face)',
      note: 'target_accuracy reflects the checkpoint metadata, not an independently measured test-set evaluation.'
    });
  }
  proxyGet('/metrics', res);
});

/** POST /api/disease/predict  – classify a plant leaf image */
router.post('/disease/predict', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No image uploaded. Send a file in field "image".' });
  }

  try {
    const { status, body } = await callAiService(
      '/predict',
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );
    if (status === 200 && body && body.success) {
      latestDiseaseScan = {
        ...body,
        filename: req.file.originalname,
        scanned_at: new Date().toISOString()
      };
      try {
        fs.writeFileSync(LATEST_SCAN_FILE, JSON.stringify(latestDiseaseScan, null, 2), 'utf8');
      } catch {}
    }
    res.status(status).json(body);
  } catch (err) {
    if (err.message.includes('ECONNREFUSED') || err.message.includes('unreachable')) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not running. Start the Python inference service with: python ai_service/inference.py'
      });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/disease/detect  – alias for /predict (YOLO note included in response) */
router.post('/disease/detect', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No image file provided.' });
  }
  try {
    const { status, body } = await callAiService(
      '/predict',
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );
    // Add YOLO status note to the response
    if (body.success) {
      body.yolo_status = 'unavailable';
      body.yolo_note = 'YOLO bounding-box detection requires bounding-box annotated training data which is not present in the current dataset. Only image-level classification is available.';
    }
    res.status(status).json(body);
  } catch (err) {
    res.status(503).json({ success: false, error: err.message });
  }
});

/** GET /api/disease/latest  – returns the most recent leaf disease classification */
router.get('/disease/latest', (req, res) => {
  let scan = latestDiseaseScan;
  if (!scan && fs.existsSync(LATEST_SCAN_FILE)) {
    try {
      scan = JSON.parse(fs.readFileSync(LATEST_SCAN_FILE, 'utf8'));
    } catch {}
  }
  if (!scan) {
    return res.json({
      success: true,
      has_scan: false,
      message: 'No plant leaf image has been scanned on the website yet.'
    });
  }
  res.json({
    success: true,
    has_scan: true,
    ...scan
  });
});

module.exports = router;
