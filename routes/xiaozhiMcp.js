/**
 * CropMind Built-in Node.js XiaoZhi MCP Client
 * Connects directly to wss://api.xiaozhi.me/mcp/?token=... when MCP_ENDPOINT is set,
 * so XiaoZhi works 24/7 on Render without needing a separate Python process.
 */

const WebSocket = require('ws');

const DISEASE_GUIDE = {
  apple_scab: { disease: 'Apple Scab (Apple)', pesticides_fungicides: 'Captan, Mancozeb, or Myclobutanil every 7-10 days.', fertilizers: 'Balanced NPK (10-10-10) + Boron foliar spray (0.3 g/L).', prevention: 'Plant resistant varieties and remove fallen leaves.' },
  corn_gray_leaf_spot: { disease: 'Gray Leaf Spot (Maize)', pesticides_fungicides: 'Azoxystrobin or Trifloxystrobin + Propiconazole at tasseling.', fertilizers: 'Nitrogen (120-150 kg/ha) + Potassium (60 kg/ha).', prevention: 'Use resistant hybrids, rotate crops, avoid overhead irrigation.' },
  corn_common_rust: { disease: 'Common Rust (Maize)', pesticides_fungicides: 'Mancozeb or Propiconazole when pustules appear.', fertilizers: 'Balanced NPK with Potassium.', prevention: 'Plant rust-resistant hybrids early.' },
  grape_black_rot: { disease: 'Black Rot (Grape)', pesticides_fungicides: 'Myclobutanil, Captan, or Mancozeb from budbreak.', fertilizers: 'Potassium Sulfate and Magnesium; avoid excess Nitrogen.', prevention: 'Remove mummified berries and prune for airflow.' },
  potato_early_blight: { disease: 'Early Blight (Potato)', pesticides_fungicides: 'Chlorothalonil, Mancozeb, or Azoxystrobin every 7-14 days.', fertilizers: 'NPK 12-24-12 (Phosphorus & Potassium).', prevention: '3-year crop rotation and remove infected lower foliage.' },
  potato_late_blight: { disease: 'Late Blight (Potato)', pesticides_fungicides: 'Metalaxyl + Mancozeb or Copper sprays before wet weather.', fertilizers: 'Potassium Sulfate (100 kg/ha); avoid excess Nitrogen.', prevention: 'Use certified disease-free seed tubers.' },
  tomato_bacterial_spot: { disease: 'Bacterial Spot (Tomato)', pesticides_fungicides: 'Copper Hydroxide + Mancozeb every 7-10 days.', fertilizers: 'Calcium Nitrate; avoid excess Nitrogen.', prevention: 'Certified seed, drip irrigation, avoid wet-field work.' },
  tomato_early_blight: { disease: 'Early Blight (Tomato)', pesticides_fungicides: 'Chlorothalonil, Mancozeb, or Azoxystrobin at first sign.', fertilizers: 'Balanced NPK (10-10-10) + Calcium & Boron.', prevention: 'Mulch soil, stake plants, use drip irrigation.' },
  tomato_late_blight: { disease: 'Late Blight (Tomato)', pesticides_fungicides: 'Metalaxyl + Mancozeb or Copper sprays preventively.', fertilizers: 'Potassium Sulfate (120 kg/ha) + Calcium sprays.', prevention: 'Avoid overhead watering and remove infected plants.' },
  tomato_leaf_mold: { disease: 'Leaf Mold (Tomato)', pesticides_fungicides: 'Chlorothalonil or Copper Oxychloride.', fertilizers: 'Potassium-rich NPK (10-10-20).', prevention: 'Keep humidity below 85% with ventilation.' },
  tomato_septoria_leaf_spot: { disease: 'Septoria Leaf Spot (Tomato)', pesticides_fungicides: 'Chlorothalonil, Mancozeb, or Copper every 7-10 days.', fertilizers: 'Balanced NPK with Potassium.', prevention: 'Remove lower infected leaves and stake for airflow.' },
  tomato_yellow_leaf_curl_virus: { disease: 'Yellow Leaf Curl Virus (Tomato)', pesticides_fungicides: 'Control whiteflies with Imidacloprid, Thiamethoxam, or Neem Oil.', fertilizers: 'Foliar Zinc & Boron + Potassium Silicate.', prevention: 'Insect-proof netting and yellow sticky traps.' },
  tomato_mosaic_virus: { disease: 'Tomato Mosaic Virus (Tomato)', pesticides_fungicides: 'Neem Oil for aphids; sanitize tools.', fertilizers: 'Balanced NPK with micronutrients.', prevention: 'Wash hands/tools and remove infected plants.' },
};

function calcWater(soil, rain, rainChance24h) {
  if (String(rain).toUpperCase() === 'RAIN') return { water_required_pct: 0, should_water_today: false, reason: 'Live rain sensor detects active rainfall.' };
  if (rainChance24h >= 65) return { water_required_pct: 0, should_water_today: false, reason: `Heavy rain forecast (${rainChance24h}% in 24h).` };
  if (soil >= 75) return { water_required_pct: 0, should_water_today: false, reason: `Soil moisture is already high (${soil}%).` };
  const deficit = Math.max(0, 70 - soil);
  const discount = rainChance24h >= 25 ? rainChance24h * 0.4 : 0;
  const pct = Math.round(Math.max(0, Math.min(100, deficit - discount)));
  return { water_required_pct: pct, should_water_today: pct >= 15, reason: `Soil is ${soil}% (target 70%) with ${rainChance24h}% 24h rain chance.` };
}

const TOOLS = [
  { name: 'get_current_field_status', description: 'Get live IoT sensors, irrigation water %, suitable crop, and disease risk.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_irrigation_status', description: 'Check if farmer needs to water today and exact water percentage required.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_crop_recommendation', description: 'Get suitable crop to grow right now based on live sensors.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_latest_image_analysis', description: 'Get latest plant leaf disease detected on the website and how to prevent/treat it.', inputSchema: { type: 'object', properties: {} } },
  { name: 'search_pesticide_guidance', description: 'Recommend fertilizers and pesticides/fungicides to prevent crop disease.', inputSchema: { type: 'object', properties: { crop_or_disease: { type: 'string' } } } },
  { name: 'search_current_product_prices', description: 'Compare crop prices on CropMind Marketplace and outside Mandis.', inputSchema: { type: 'object', properties: { crop_name: { type: 'string' } } } },
  { name: 'get_dashboard_summary', description: 'Get farmer marketplace dashboard stats (listings, stock, orders, revenue).', inputSchema: { type: 'object', properties: {} } },
  { name: 'search_weather', description: 'Get 24h rain chance and 5-day weather forecast.', inputSchema: { type: 'object', properties: {} } },
];

async function runTool(name, args, apiBase) {
  const getJson = async (p) => (await fetch(`${apiBase}${p}`)).json();

  if (name === 'get_current_field_status' || name === 'get_irrigation_status' || name === 'get_crop_recommendation') {
    const d = await getJson('/latest');
    const soil = Number(d.soil || 0);
    const rainChance = Number(d.rain_chance || 0);
    const w = calcWater(soil, d.rain, rainChance);
    return {
      temperature_c: d.temperature, humidity_pct: d.humidity, soil_moisture_pct: soil,
      rain_status: d.rain, rain_chance_24h_pct: rainChance,
      should_water_today: w.should_water_today, water_required_pct: w.water_required_pct,
      watering_advice: d.recommendation, suitable_crop: d.crop, disease_risk: d.disease,
    };
  }
  if (name === 'get_latest_image_analysis') {
    const d = await getJson('/disease/latest');
    if (!d.has_scan) return { has_scan: false, message: d.message || 'No leaf image scanned yet.' };
    const info = d.disease_info || {};
    return {
      has_scan: true, crop: d.crop, disease_detected: d.display_name, confidence_pct: d.confidence,
      severity: d.severity, symptoms: info.symptoms, causes: info.causes,
      how_to_prevent: info.prevention, treatment: info.treatment, recommended_fertilizers: info.fertilizers,
    };
  }
  if (name === 'search_pesticide_guidance') {
    const q = (args?.crop_or_disease || '').toLowerCase().trim();
    const words = q ? q.split(/\s+/) : [];
    const matches = words.length
      ? Object.entries(DISEASE_GUIDE).filter(([k, v]) => words.every(w => `${k} ${v.disease}`.toLowerCase().includes(w))).map(([, v]) => v).slice(0, 3)
      : [];
    const d = await getJson('/latest');
    return { live_disease_risk: d.disease, humidity_pct: d.humidity, recommendations: matches };
  }
  if (name === 'search_current_product_prices') {
    const q = (args?.crop_name || '').trim();
    const prod = await getJson(`/products${q ? `?search=${encodeURIComponent(q)}` : ''}`);
    const mandi = await getJson('/market-prices');
    const mandiList = (mandi.prices || []).filter(m => !q || (m.crop_name || '').toLowerCase().includes(q.toLowerCase())).slice(0, 8);
    return { cropmind_marketplace: (prod.products || []).slice(0, 8), outside_mandi_prices: mandiList };
  }
  if (name === 'get_dashboard_summary') {
    const o = await getJson('/farmer/overview');
    return o.stats || {};
  }
  if (name === 'search_weather') {
    const d = await getJson('/latest');
    return { rain_status_sensor: d.rain, rain_chance_24h_pct: d.rain_chance, five_day_forecast: d.five_day_forecast || [] };
  }
  return { error: `Unknown tool: ${name}` };
}

function startXiaoZhiMcp(port) {
  const endpoint = (process.env.MCP_ENDPOINT || '').trim();
  if (!endpoint) {
    console.log('ℹ️ MCP_ENDPOINT not set; skipping built-in XiaoZhi MCP client.');
    return;
  }
  const apiBase = `http://127.0.0.1:${port}/api`;
  let backoff = 2000;

  const connect = () => {
    console.log('🎙️ [XiaoZhi MCP] Connecting to XiaoZhi...');
    const ws = new WebSocket(endpoint);

    ws.on('open', () => {
      backoff = 2000;
      console.log('✅ [XiaoZhi MCP] Connected 24/7!');
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.id === undefined) return; // notification

        if (msg.method === 'initialize') {
          ws.send(JSON.stringify({
            jsonrpc: '2.0', id: msg.id,
            result: {
              protocolVersion: msg.params?.protocolVersion || '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'CropMind Farm Assistant', version: '1.0.0' },
            },
          }));
        } else if (msg.method === 'tools/list') {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } }));
        } else if (msg.method === 'tools/call') {
          const result = await runTool(msg.params?.name, msg.params?.arguments || {}, apiBase);
          ws.send(JSON.stringify({
            jsonrpc: '2.0', id: msg.id,
            result: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false },
          }));
        } else {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
        }
      } catch (err) {
        console.error('[XiaoZhi MCP] Message error:', err.message);
      }
    });

    ws.on('close', () => {
      console.log(`⚠️ [XiaoZhi MCP] Disconnected. Reconnecting in ${backoff / 1000}s...`);
      setTimeout(connect, backoff);
      backoff = Math.min(30000, backoff * 2);
    });

    ws.on('error', (err) => console.error('[XiaoZhi MCP] WS error:', err.message));
  };

  connect();
}

module.exports = { startXiaoZhiMcp };
