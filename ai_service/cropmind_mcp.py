"""
CropMind XiaoZhi MCP Server
Low-latency Model Context Protocol (MCP) bridge connecting XiaoZhi Voice Assistant
to live CropMind IoT sensors, weather forecasts, AI leaf disease detection,
fertilizer/pesticide advisory, marketplace listings, and outside Mandi rates.
"""

import os
import requests

try:
    from mcp.server.mcpserver import MCPServer
    mcp = MCPServer("CropMind Farm Assistant")
except ImportError:
    from mcp.server.fastmcp import FastMCP
    mcp = FastMCP("CropMind Farm Assistant")

BASE_URL = os.environ.get("CROPMIND_API_URL", "http://127.0.0.1:4001/api")

# Persistent HTTP session for keep-alive connection reuse (<5 ms local calls)
_http = requests.Session()


def _get_json(path: str, params: dict | None = None, timeout: float = 4.0) -> dict | list:
    r = _http.get(f"{BASE_URL}{path}", params=params, timeout=timeout)
    r.raise_for_status()
    return r.json()


# Preventive fertilizer, pesticide & cost advisory knowledge base
DISEASE_GUIDE = {
    "apple_scab": {
        "disease": "Apple Scab (Apple)",
        "pesticides_fungicides": "Captan, Mancozeb, or Myclobutanil starting at green tip, every 7-10 days.",
        "fertilizers": "Balanced NPK (10-10-10) and Boron foliar spray (0.3 g/L).",
        "prevention": "Remove fallen leaves and prune canopy for airflow.",
        "est_cost_inr_per_acre": (850, 1600),
    },
    "corn_gray_leaf_spot": {
        "disease": "Gray Leaf Spot (Maize / Corn)",
        "pesticides_fungicides": "Azoxystrobin or Trifloxystrobin + Propiconazole foliar spray at tasseling.",
        "fertilizers": "Nitrogen (120-150 kg/ha) and Potassium (60 kg/ha) for leaf resistance.",
        "prevention": "Use resistant hybrids, rotate crops, and avoid overhead irrigation.",
        "est_cost_inr_per_acre": (900, 1750),
    },
    "corn_common_rust": {
        "disease": "Common Rust (Maize / Corn)",
        "pesticides_fungicides": "Mancozeb or Propiconazole when pustules appear on upper leaves.",
        "fertilizers": "Balanced NPK with Potassium (K2O) to strengthen leaf cuticle.",
        "prevention": "Plant rust-resistant hybrids early in the season.",
        "est_cost_inr_per_acre": (700, 1400),
    },
    "grape_black_rot": {
        "disease": "Black Rot (Grape)",
        "pesticides_fungicides": "Myclobutanil, Captan, or Mancozeb from budbreak through early berry growth.",
        "fertilizers": "Potassium Sulfate and Magnesium; avoid excess Nitrogen.",
        "prevention": "Remove mummified berries and prune canes for ventilation.",
        "est_cost_inr_per_acre": (1100, 2100),
    },
    "potato_early_blight": {
        "disease": "Early Blight (Potato)",
        "pesticides_fungicides": "Chlorothalonil, Mancozeb, or Azoxystrobin every 7-14 days.",
        "fertilizers": "Phosphorus and Potassium (NPK 12-24-12); avoid Nitrogen deficiency.",
        "prevention": "3-year crop rotation and remove lower infected foliage.",
        "est_cost_inr_per_acre": (800, 1550),
    },
    "potato_late_blight": {
        "disease": "Late Blight (Potato)",
        "pesticides_fungicides": "Metalaxyl + Mancozeb (systemic + contact) or Copper sprays before wet weather.",
        "fertilizers": "Potassium Sulfate (100 kg/ha) to strengthen cell walls; avoid excess Nitrogen.",
        "prevention": "Use certified disease-free seed tubers and destroy volunteer plants.",
        "est_cost_inr_per_acre": (1050, 1950),
    },
    "tomato_bacterial_spot": {
        "disease": "Bacterial Spot (Tomato)",
        "pesticides_fungicides": "Copper Hydroxide + Mancozeb spray every 7-10 days.",
        "fertilizers": "Calcium Nitrate (15-0-0 + 19% Ca); avoid excess Nitrogen.",
        "prevention": "Use certified pathogen-free seeds, drip irrigation, and avoid working in wet fields.",
        "est_cost_inr_per_acre": (750, 1450),
    },
    "tomato_early_blight": {
        "disease": "Early Blight (Tomato)",
        "pesticides_fungicides": "Chlorothalonil, Mancozeb, or Azoxystrobin at first sign of spots.",
        "fertilizers": "Balanced NPK (10-10-10) plus Calcium & Boron.",
        "prevention": "Mulch soil, stake plants, and water at the base (drip irrigation).",
        "est_cost_inr_per_acre": (800, 1500),
    },
    "tomato_late_blight": {
        "disease": "Late Blight (Tomato)",
        "pesticides_fungicides": "Metalaxyl + Mancozeb or Cymoxanil + Famoxadone; Copper sprays preventively.",
        "fertilizers": "Potassium Sulfate (120 kg/ha) and Calcium sprays at fruiting.",
        "prevention": "Avoid overhead watering and remove infected plants immediately.",
        "est_cost_inr_per_acre": (1100, 2100),
    },
    "tomato_leaf_mold": {
        "disease": "Leaf Mold (Tomato)",
        "pesticides_fungicides": "Chlorothalonil or Copper Oxychloride spray.",
        "fertilizers": "Potassium-rich NPK (10-10-20) for leaf durability.",
        "prevention": "Keep humidity below 85% with proper ventilation.",
        "est_cost_inr_per_acre": (700, 1350),
    },
    "tomato_septoria_leaf_spot": {
        "disease": "Septoria Leaf Spot (Tomato)",
        "pesticides_fungicides": "Chlorothalonil, Mancozeb, or Copper-based fungicide every 7-10 days.",
        "fertilizers": "Balanced NPK with Potassium; avoid excess Nitrogen.",
        "prevention": "Remove lower infected leaves, mulch base, and stake for airflow.",
        "est_cost_inr_per_acre": (750, 1450),
    },
    "tomato_yellow_leaf_curl_virus": {
        "disease": "Yellow Leaf Curl Virus (Tomato)",
        "pesticides_fungicides": "Control whiteflies with Imidacloprid, Thiamethoxam, or Neem Oil (Azadirachtin).",
        "fertilizers": "Foliar Zinc & Boron + Potassium Silicate for plant vigor.",
        "prevention": "Use insect-proof netting, yellow sticky traps, and resistant varieties.",
        "est_cost_inr_per_acre": (650, 1300),
    },
    "tomato_mosaic_virus": {
        "disease": "Tomato Mosaic Virus (Tomato)",
        "pesticides_fungicides": "No chemical cure; use Neem Oil/insecticidal soap for aphids and sanitize tools.",
        "fertilizers": "Balanced NPK with micronutrients (Zinc, Boron).",
        "prevention": "Wash hands/tools before handling plants and remove infected plants.",
        "est_cost_inr_per_acre": (500, 1000),
    },
}


def _calculate_water_requirement(soil: float, rain: str, rain_chance_24h: float) -> dict:
    """Compute required irrigation water percentage (0-100%) from soil moisture and weather."""
    target_moisture = 70.0
    if str(rain).upper() == "RAIN":
        return {"water_required_pct": 0, "should_water_today": False, "reason": "Live rain sensor detects active rainfall."}
    if rain_chance_24h >= 65:
        return {"water_required_pct": 0, "should_water_today": False, "reason": f"Heavy rain forecast ({rain_chance_24h}% in 24h)."}
    if soil >= 75:
        return {"water_required_pct": 0, "should_water_today": False, "reason": f"Soil moisture is already high ({soil}%)."}

    base_deficit = max(0.0, target_moisture - soil)
    weather_discount = (rain_chance_24h * 0.4) if rain_chance_24h >= 25 else 0.0
    required_pct = round(max(0.0, min(100.0, base_deficit - weather_discount)))
    return {
        "water_required_pct": required_pct,
        "should_water_today": required_pct >= 15,
        "reason": f"Soil is {soil}% (target {int(target_moisture)}%) with {rain_chance_24h}% 24h rain chance."
    }


def _match_disease_guides(query: str) -> list:
    q = (query or "").strip().lower()
    if not q:
        return []
    words = q.split()
    exact = [v for k, v in DISEASE_GUIDE.items() if all(w in f"{k} {v['disease']}".lower() for w in words)]
    if exact:
        return exact[:4]
    partial = [v for k, v in DISEASE_GUIDE.items() if any(w in f"{k} {v['disease']}".lower() for w in words)]
    return partial[:4]


# ---------------- LIVE FIELD, SENSOR & DEVICE TOOLS ----------------

@mcp.tool()
def get_current_field_status() -> dict:
    """Get complete live field status: sensors, environment, irrigation water %, suitable crop, and disease risk."""
    d = _get_json("/latest")
    soil = float(d.get("soil", 0))
    rain = d.get("rain", "NO RAIN")
    rain_chance = float(d.get("rain_chance", 0) or 0)
    water = _calculate_water_requirement(soil, rain, rain_chance)
    return {
        "temperature_c": d.get("temperature"),
        "humidity_pct": d.get("humidity"),
        "soil_moisture_pct": soil,
        "rain_status": rain,
        "rain_chance_24h_pct": rain_chance,
        "should_water_today": water["should_water_today"],
        "water_required_pct": water["water_required_pct"],
        "watering_advice": d.get("recommendation"),
        "suitable_crop": d.get("crop"),
        "disease_risk": d.get("disease"),
        "timestamp": d.get("ts"),
    }


@mcp.tool()
def get_latest_observation() -> dict:
    """Get the latest raw IoT sensor observation (temperature, humidity, soil moisture, rain, timestamp)."""
    d = _get_json("/latest")
    return {
        "temperature_c": d.get("temperature"),
        "humidity_pct": d.get("humidity"),
        "soil_moisture_pct": d.get("soil"),
        "rain_status": d.get("rain"),
        "timestamp": d.get("ts"),
    }


@mcp.tool()
def get_observation_history(limit: int = 10) -> list:
    """Get recent historical IoT sensor readings (default 10 readings)."""
    rows = _get_json("/history", params={"n": max(1, min(50, int(limit)))})
    return rows if isinstance(rows, list) else []


@mcp.tool()
def get_device_status() -> dict:
    """Check live health of the CropMind IoT telemetry feed and AI Plant Disease service."""
    latest = _get_json("/latest")
    ai_health = {"status": "offline"}
    try:
        ai_health = _get_json("/disease/health")
    except Exception:
        pass
    return {
        "iot_sensor_node": "ESP8266 + ThingSpeak Sync",
        "latest_reading_timestamp": latest.get("ts"),
        "latest_temperature_c": latest.get("temperature"),
        "ai_disease_service": ai_health,
    }


@mcp.tool()
def get_crop_recommendation() -> dict:
    """Get the recommended crop to grow right now based on live temperature, humidity, and soil moisture."""
    d = _get_json("/latest")
    return {
        "suitable_crop": d.get("crop"),
        "temperature_c": d.get("temperature"),
        "humidity_pct": d.get("humidity"),
        "soil_moisture_pct": d.get("soil"),
    }


@mcp.tool()
def get_environmental_risk() -> dict:
    """Get live environmental disease & heat/moisture stress risk from current field sensors."""
    d = _get_json("/latest")
    return {
        "disease_risk": d.get("disease"),
        "temperature_c": d.get("temperature"),
        "humidity_pct": d.get("humidity"),
        "rain_status": d.get("rain"),
        "rain_chance_24h_pct": d.get("rain_chance"),
    }


@mcp.tool()
def get_irrigation_status() -> dict:
    """Check whether the farmer needs to water today and the exact percentage of water required."""
    d = _get_json("/latest")
    soil = float(d.get("soil", 0))
    rain = d.get("rain", "NO RAIN")
    rain_chance = float(d.get("rain_chance", 0) or 0)
    calc = _calculate_water_requirement(soil, rain, rain_chance)
    calc.update({
        "soil_moisture_pct": soil,
        "rain_status": rain,
        "rain_chance_24h_pct": rain_chance,
        "watering_advice": d.get("recommendation"),
    })
    return calc


# ---------------- DISEASE DETECTION, PREVENTION & BUDGET TOOLS ----------------

@mcp.tool()
def get_latest_image_analysis() -> dict:
    """Get the latest plant leaf disease detected on the CropMind website, including how to prevent and treat it."""
    d = None
    try:
        d = _get_json("/disease/latest")
    except Exception:
        # Fallback to local latest_scan.json if server was on another port
        scan_file = os.path.join(os.path.dirname(__file__), "latest_scan.json")
        if os.path.exists(scan_file):
            import json
            with open(scan_file, "r", encoding="utf-8") as f:
                d = json.load(f)
                d["has_scan"] = True
    if not d or not d.get("has_scan"):
        return {
            "has_scan": False,
            "message": (d or {}).get("message", "No plant leaf image has been scanned yet."),
        }
    info = d.get("disease_info", {})
    return {
        "has_scan": True,
        "crop": d.get("crop"),
        "disease_detected": d.get("display_name"),
        "confidence_pct": d.get("confidence"),
        "severity": d.get("severity"),
        "low_confidence_warning": d.get("warning"),
        "symptoms": info.get("symptoms"),
        "causes": info.get("causes"),
        "how_to_prevent": info.get("prevention"),
        "treatment": info.get("treatment"),
        "recommended_fertilizers": info.get("fertilizers"),
        "scanned_at": d.get("scanned_at"),
    }


@mcp.tool()
def get_disease_status() -> dict:
    """Get combined disease status: both the latest scanned leaf disease and live environmental disease risk."""
    latest_scan = get_latest_image_analysis()
    env_risk = get_environmental_risk()
    return {
        "latest_leaf_scan": latest_scan,
        "live_field_environmental_risk": env_risk,
    }


@mcp.tool()
def get_crop_or_disease_knowledge(query: str = "") -> dict:
    """Look up crop disease prevention, pesticides/fungicides, and fertilizers by crop or disease name."""
    matches = _match_disease_guides(query)
    if matches:
        return {"matched_guides": matches}
    return {
        "supported_classes": [v["disease"] for v in DISEASE_GUIDE.values()],
        "message": "Specify a crop or disease name (e.g., Apple Scab, Tomato Early Blight, Potato Late Blight).",
    }


@mcp.tool()
def search_current_agricultural_guidance(topic: str = "") -> dict:
    """Get live combined agricultural guidance (irrigation, suitable crop, disease prevention) for the farmer."""
    field = get_current_field_status()
    guides = _match_disease_guides(topic) if topic else []
    return {
        "live_field_advisory": field,
        "topic_guides": guides,
    }


@mcp.tool()
def search_pesticide_guidance(crop_or_disease: str = "") -> dict:
    """Recommend pesticides, fungicides, and fertilizers to prevent or treat crop diseases."""
    matches = _match_disease_guides(crop_or_disease)
    live = get_environmental_risk()
    if matches:
        return {"live_field_risk": live, "recommendations": matches}
    hum = float(live.get("humidity_pct") or 60)
    return {
        "live_field_risk": live,
        "preventive_advisory": {
            "pesticides_fungicides": (
                "Preventive Mancozeb (2 g/L) or Copper Oxychloride (2.5 g/L) or Neem Oil (3-5 ml/L)"
                if hum > 75 else "Neem Oil (Azadirachtin 1500 ppm, 3 ml/L) every 10-14 days"
            ),
            "fertilizers": "Potassium Sulfate (K2O) + Calcium & Boron for stronger cell walls; avoid excess Nitrogen.",
        },
    }


@mcp.tool()
def estimate_treatment_budget(crop_or_disease: str = "", area_acres: float = 1.0) -> dict:
    """Estimate approximate advisory input cost (INR) for preventive fungicides/pesticides and fertilizers."""
    acres = max(0.1, float(area_acres))
    matches = _match_disease_guides(crop_or_disease)
    if matches:
        g = matches[0]
        low, high = g["est_cost_inr_per_acre"]
        return {
            "disease": g["disease"],
            "area_acres": acres,
            "estimated_total_inr_range": f"₹{round(low * acres)} – ₹{round(high * acres)}",
            "pesticides_fungicides": g["pesticides_fungicides"],
            "fertilizers": g["fertilizers"],
            "note": "Advisory estimate based on typical local agro-input rates; actual dealer prices vary.",
        }
    return {
        "area_acres": acres,
        "estimated_total_inr_range": f"₹{round(600 * acres)} – ₹{round(1400 * acres)}",
        "note": "General preventive Neem Oil / fungicide + balanced NPK advisory estimate per acre.",
    }


# ---------------- MARKETPLACE, DASHBOARD & WEATHER TOOLS ----------------

@mcp.tool()
def get_field_summary() -> dict:
    """Get a concise summary of current field sensors, water requirement, suitable crop, and weather."""
    return get_current_field_status()


@mcp.tool()
def get_dashboard_summary() -> dict:
    """Get the farmer's CropMind Marketplace dashboard summary (listings, stock, orders, revenue)."""
    overview = _get_json("/farmer/overview")
    return overview.get("stats", {})


@mcp.tool()
def search_current_product_prices(crop_name: str = "") -> dict:
    """Compare crop prices on the CropMind Marketplace and outside AGMARKNET / eNAM Mandis."""
    products_resp = _get_json("/products", params={"search": crop_name} if crop_name else None)
    products = [
        {
            "crop": p.get("crop_name"),
            "variety": p.get("variety"),
            "available_quantity": f"{p.get('quantity')} {p.get('unit')}",
            "price_per_unit": p.get("price_per_unit"),
            "location": p.get("pickup_location"),
            "seller": p.get("seller_name"),
        }
        for p in products_resp.get("products", [])[:8]
    ]

    mandi_resp = _get_json("/market-prices")
    mandi_prices = mandi_resp.get("prices", [])
    if crop_name:
        mandi_prices = [m for m in mandi_prices if crop_name.lower() in m.get("crop_name", "").lower()]

    return {
        "cropmind_marketplace": products,
        "outside_mandi_prices": mandi_prices[:8],
    }


@mcp.tool()
def search_weather() -> dict:
    """Get live 24-hour rain probability and 5-day weather forecast for the farm."""
    d = _get_json("/latest")
    return {
        "rain_status_sensor": d.get("rain"),
        "rain_chance_24h_pct": d.get("rain_chance"),
        "five_day_forecast": d.get("five_day_forecast", []),
    }


if __name__ == "__main__":
    mcp.run(transport="stdio")
