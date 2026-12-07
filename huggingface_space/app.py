"""
CropMind AI Inference Service for Hugging Face Spaces (Gradio + FastAPI)
Exposes /health, /classes, /metrics, /predict and a Gradio UI at /.
"""

import io
import os
import time
import torch
import torch.nn as nn
import torchvision.transforms as transforms
import timm
import gradio as gr
from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image

MODEL_PATH = os.environ.get("MODEL_PATH", "highest_accuracy_plant_disease_model.pth")
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

DISEASE_INFO = {
    "Apple___Apple_scab": {
        "display": "Apple Scab", "crop": "Apple",
        "symptoms": "Olive-green to dark-brown lesions on leaves and fruit. Velvety, scab-like spots.",
        "causes": "Fungus Venturia inaequalis in cool wet springs (10-24 C, high humidity).",
        "prevention": "Plant resistant varieties. Remove fallen leaves. Apply protective fungicide.",
        "treatment": "Apply Captan, Mancozeb or Myclobutanil every 7-10 days.",
        "fertilizers": "Balanced NPK (10-10-10). Boron at 0.3 g/L foliar spray."
    },
    "Corn_(maize)___Cercospora_leaf_spot Gray_leaf_spot": {
        "display": "Gray Leaf Spot (Maize)", "crop": "Maize",
        "symptoms": "Rectangular tan-grey lesions bounded by leaf veins.",
        "causes": "Fungus Cercospora zeae-maydis in warm, humid weather.",
        "prevention": "Use resistant hybrids, rotate crops, avoid overhead irrigation.",
        "treatment": "Azoxystrobin, Trifloxystrobin + Propiconazole at tasseling.",
        "fertilizers": "Nitrogen (120-150 kg/ha). Potassium at 60 kg/ha."
    },
    "Corn_(maize)___Common_rust_": {
        "display": "Common Rust (Maize)", "crop": "Maize",
        "symptoms": "Cinnamon-brown powdery pustules on both leaf surfaces.",
        "causes": "Fungus Puccinia sorghi in cool, moist conditions.",
        "prevention": "Plant rust-resistant hybrids early.",
        "treatment": "Mancozeb or Propiconazole when pustules appear.",
        "fertilizers": "Balanced NPK; Potassium strengthens stalks."
    },
    "Grape___Black_rot": {
        "display": "Black Rot (Grape)", "crop": "Grape",
        "symptoms": "Circular reddish-brown leaf lesions; berries shrivel into black mummies.",
        "causes": "Fungus Guignardia bidwellii in warm wet weather.",
        "prevention": "Remove mummified fruit, prune for airflow.",
        "treatment": "Myclobutanil, Captan, or Mancozeb from budbreak.",
        "fertilizers": "Potassium Sulfate and Magnesium; avoid excess Nitrogen."
    },
    "Potato___Early_blight": {
        "display": "Early Blight (Potato)", "crop": "Potato",
        "symptoms": "Dark brown spots with concentric rings on older leaves.",
        "causes": "Fungus Alternaria solani in warm, humid weather.",
        "prevention": "3-year crop rotation, remove infected foliage.",
        "treatment": "Chlorothalonil, Mancozeb, or Azoxystrobin every 7-14 days.",
        "fertilizers": "Phosphorus and Potassium (NPK 12-24-12)."
    },
    "Potato___Late_blight": {
        "display": "Late Blight (Potato)", "crop": "Potato",
        "symptoms": "Water-soaked pale green/black lesions with white mold on underside.",
        "causes": "Phytophthora infestans in cool wet weather.",
        "prevention": "Certified seed tubers, destroy volunteer plants.",
        "treatment": "Metalaxyl + Mancozeb or Copper sprays before wet weather.",
        "fertilizers": "Potassium Sulfate (100 kg/ha); avoid excess Nitrogen."
    },
    "Tomato___Bacterial_spot": {
        "display": "Bacterial Spot (Tomato)", "crop": "Tomato",
        "symptoms": "Small water-soaked circular spots turning dark brown with yellow halo.",
        "causes": "Xanthomonas bacteria in warm, wet, windy weather.",
        "prevention": "Certified seed, drip irrigation, avoid wet-field work.",
        "treatment": "Copper Hydroxide + Mancozeb every 7-10 days.",
        "fertilizers": "Calcium Nitrate (15-0-0 + 19% Ca); avoid excess Nitrogen."
    },
    "Tomato___Early_blight": {
        "display": "Early Blight (Tomato)", "crop": "Tomato",
        "symptoms": "Dark brown concentric target-board spots on lower leaves.",
        "causes": "Fungus Alternaria solani in warm humid weather.",
        "prevention": "Mulch soil, stake plants, use drip irrigation.",
        "treatment": "Chlorothalonil, Mancozeb, or Azoxystrobin.",
        "fertilizers": "Balanced NPK (10-10-10) plus Calcium & Boron."
    },
    "Tomato___Late_blight": {
        "display": "Late Blight (Tomato)", "crop": "Tomato",
        "symptoms": "Greasy dark-green to black water-soaked lesions.",
        "causes": "Phytophthora infestans in cool wet weather.",
        "prevention": "Resistant varieties, Copper protection, avoid overhead watering.",
        "treatment": "Metalaxyl + Mancozeb or Cymoxanil + Famoxadone.",
        "fertilizers": "Potassium Sulfate (120 kg/ha) and Calcium sprays."
    },
    "Tomato___Leaf_Mold": {
        "display": "Leaf Mold (Tomato)", "crop": "Tomato",
        "symptoms": "Pale green/yellow spots on upper leaf; olive-green mold underneath.",
        "causes": "Passalora fulva in high humidity (>85%).",
        "prevention": "Keep humidity <85% with ventilation.",
        "treatment": "Chlorothalonil or Copper Oxychloride.",
        "fertilizers": "Potassium-rich NPK (10-10-20)."
    },
    "Tomato___Septoria_leaf_spot": {
        "display": "Septoria Leaf Spot (Tomato)", "crop": "Tomato",
        "symptoms": "Circular spots (2-4 mm) with dark margins and grey centres.",
        "causes": "Septoria lycopersici in warm wet conditions.",
        "prevention": "Avoid overhead irrigation, remove infected leaves, stake plants.",
        "treatment": "Chlorothalonil, Mancozeb, or Copper every 7-10 days.",
        "fertilizers": "Balanced NPK with Potassium; avoid excess Nitrogen."
    },
    "Tomato___Tomato_Yellow_Leaf_Curl_Virus": {
        "display": "Yellow Leaf Curl Virus (Tomato)", "crop": "Tomato",
        "symptoms": "Upward curling and yellowing of leaves; stunted growth.",
        "causes": "Begomovirus transmitted by silverleaf whitefly.",
        "prevention": "Insect-proof netting, yellow sticky traps, resistant varieties.",
        "treatment": "Control whiteflies with Imidacloprid, Thiamethoxam, or Neem Oil.",
        "fertilizers": "Foliar Zinc & Boron + Potassium Silicate."
    },
    "Tomato___Tomato_mosaic_virus": {
        "display": "Tomato Mosaic Virus (Tomato)", "crop": "Tomato",
        "symptoms": "Light and dark green mottled mosaic pattern on leaves.",
        "causes": "Tomato mosaic virus spread by contact and contaminated tools.",
        "prevention": "Wash hands and sanitize tools; remove infected plants.",
        "treatment": "No chemical cure; control aphids with Neem Oil and rogue infected plants.",
        "fertilizers": "Balanced NPK with micronutrients."
    },
}

checkpoint = torch.load(MODEL_PATH, map_location=DEVICE)
classes = checkpoint["classes"]
norm = checkpoint.get("normalization_parameters", {"mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225]})
transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=norm["mean"], std=norm["std"]),
])

model = timm.create_model("swin_base_patch4_window7_224", pretrained=False, num_classes=len(classes))
state = checkpoint["model_state_dict"]
if any(k.startswith("module.") for k in state.keys()):
    state = {k.replace("module.", ""): v for k, v in state.items()}
model.load_state_dict(state, strict=False)
model.to(DEVICE)
model.eval()


def run_inference(img: Image.Image) -> dict:
    start = time.time()
    tensor = transform(img.convert("RGB")).unsqueeze(0).to(DEVICE)
    with torch.no_grad():
        probs = torch.softmax(model(tensor), dim=1)[0]
    top5_vals, top5_idx = torch.topk(probs, min(5, len(classes)))
    top5 = [{"class": classes[i.item()], "confidence": round(v.item() * 100, 2)} for v, i in zip(top5_vals, top5_idx)]
    predicted_class = top5[0]["class"]
    confidence = top5[0]["confidence"]
    info = DISEASE_INFO.get(predicted_class, {})
    severity = "Severe" if confidence > 80 else ("Moderate" if confidence > 55 else "Mild")
    low_confidence = confidence < 55.0
    return {
        "success": True,
        "predicted_class": predicted_class,
        "display_name": info.get("display", predicted_class.replace("___", " -> ").replace("_", " ")),
        "crop": info.get("crop", predicted_class.split("___")[0].replace("_", " ")),
        "confidence": confidence,
        "low_confidence": low_confidence,
        "warning": (
            f"Low confidence ({confidence}%). This model is trained only on 13 classes across 5 crops "
            "(Apple, Corn, Grape, Potato, Tomato)."
        ) if low_confidence else None,
        "supported_crops": ["Apple", "Corn (Maize)", "Grape", "Potato", "Tomato"],
        "severity": severity,
        "top5": top5,
        "disease_info": {
            "symptoms": info.get("symptoms", ""),
            "causes": info.get("causes", ""),
            "prevention": info.get("prevention", ""),
            "treatment": info.get("treatment", ""),
            "fertilizers": info.get("fertilizers", ""),
        },
        "inference_ms": round((time.time() - start) * 1000, 1),
    }


app = FastAPI(title="CropMind AI Service")


@app.get("/health")
def health():
    return {"status": "ok", "device": str(DEVICE), "num_classes": len(classes), "model_error": None}


@app.get("/classes")
def get_classes():
    return {"classes": classes, "count": len(classes)}


@app.get("/metrics")
def metrics():
    return {
        "success": True,
        "architecture": "Swin Transformer - swin_base_patch4_window7_224",
        "num_classes": len(classes),
        "classes": classes,
        "target_accuracy_pct": 75.23,
        "device": str(DEVICE),
    }


@app.post("/predict")
async def predict(image: UploadFile = File(...)):
    img_bytes = await image.read()
    img = Image.open(io.BytesIO(img_bytes))
    return JSONResponse(run_inference(img))


def gradio_predict(img):
    if img is None:
        return {}
    return run_inference(img)


demo = gr.Interface(
    fn=gradio_predict,
    inputs=gr.Image(type="pil", label="Upload Plant Leaf Image"),
    outputs=gr.JSON(label="CropMind Swin Transformer Prediction"),
    title="CropMind AI Plant Disease Classifier",
)

app = gr.mount_gradio_app(app, demo, path="/")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 7860)))
