import json
from pathlib import Path
from fastapi import APIRouter

from backend.services.ttl_cache import TTLCache

router = APIRouter(prefix="/api/v1", tags=["model"])
ENGINE_DIR = Path(__file__).resolve().parent.parent.parent


_cache = TTLCache(ttl_seconds=600, max_items=1)  # built from files that change only with a new release


@router.get("/model-info")
def model_info():
    info = _cache.get("info")
    if info is None:
        info = _model_info()
        if info["feature_importance"]:  # the model is loaded: nothing will change any more
            _cache.set("info", info)
    return info


def _model_info():
    from wildfire_engine.config import FEATURE_COLS_DEFAULT, RISK_TIERS, RISK_COLOURS

    # Features
    features = []
    for f in FEATURE_COLS_DEFAULT:
        cat, label = "Weather", f.replace("_", " ").title()
        if f in ["temp", "humidity", "wind", "vpd"]: cat = "Weather"
        elif f in ["month_sin", "month_cos"]: cat = "Temporal"
        elif f in ["evi"]: cat = "Vegetation"
        elif f == "elevation_m": cat = "Terrain"
        elif f.startswith("lc_"): cat = "Land Cover"; label = f[3:].replace("_", " ").title()
        elif f == "vpd_wind": cat = "Composite"
        features.append({"name": f, "label": label, "category": cat})

    risk_tiers = [
        {"name": name.replace("_", " "), "range": f"{lo*100:.0f}–{min(hi, 1.0)*100:.0f}%", "color": RISK_COLOURS[name]}
        for name, (lo, hi) in RISK_TIERS.items()
    ]

    pipeline = [
        {"stage": "Weather", "desc": "Open-Meteo gives the temperature, humidity and wind speed of 5:30 PM (12:00 UTC) the day before for each 0.5° map cell (about 1,100 places). The model was trained on that same hour"},
        {"stage": "Inputs", "desc": "The month (sine/cosine) comes from the date; VPD and VPD x wind are worked out from the weather; elevation and vegetation (EVI) come from the nearest research grid cell. EVI is the average of the month before over 2018-2025 (NASA MODIS)"},
        {"stage": "Model score", "desc": "The XGBoost model gives a fire-risk score from 0 to 100% for each cell"},
        {"stage": "Risk bands", "desc": "Each score is put in one of 8 bands, from Very Low (under 20%) to Extreme (90% and over)"},
    ]

    model_files = list(ENGINE_DIR.glob("*.pkl")) + list(ENGINE_DIR.glob("models/*.pkl")) + list(ENGINE_DIR.glob("models/v2/*.pkl"))
    has_model = len(model_files) > 0

    # Test-set results of the research paper (scripts/data/build_model_metrics.py), and importances read from the served model itself
    saved = {}
    metrics_file = ENGINE_DIR / "data" / "v2" / "model_metrics.json"
    if metrics_file.exists():
        saved = json.loads(metrics_file.read_text(encoding="utf-8"))
    benchmarks = saved.get("benchmarks", [])
    principal = next((b for b in benchmarks if b["selected"]), None)  # the paper's main model
    metrics = {k: principal[k] for k in ("accuracy", "precision", "recall", "f1", "roc")} if principal else None
    metrics_available = principal is not None

    # SHAP
    shap_available = False
    shap_dir = ENGINE_DIR / "outputs" / "shap_analysis"
    if shap_dir.exists() and list(shap_dir.glob("*")):
        shap_available = True

    # RAG Stats
    rag_stats = {}
    knowledge_dir = ENGINE_DIR / "backend" / "knowledge"
    if knowledge_dir.exists():
        docs = []
        for kf in sorted(knowledge_dir.glob("*.json")):
            try:
                data = json.loads(kf.read_text(encoding="utf-8"))
                docs.extend(data if isinstance(data, list) else [data])
            except Exception:
                pass
        categories = {}
        for d in docs:
            cat = d.get("category", "General")
            categories[cat] = categories.get(cat, 0) + 1
        rag_stats = {
            "total_documents": len(docs),
            "categories": categories,
            "knowledge_files": [kf.name for kf in sorted(knowledge_dir.glob("*.json"))],
        }
        index_dir = ENGINE_DIR / "backend" / "rag" / "index"
        if (index_dir / "faiss.index").exists():
            try:
                import faiss
                idx = faiss.read_index(str(index_dir / "faiss.index"))
                rag_stats["faiss_dimension"] = idx.d
                rag_stats["faiss_total_vectors"] = idx.ntotal
            except Exception:
                pass


    feature_importance = []
    try:
        from wildfire_engine.inference.predictor import predictor
        model = predictor.model
        names = predictor._bundle["features"]
        total = float(sum(model.feature_importances_))
        labels = {f["name"]: f for f in features}
        feature_importance = sorted(
            ({**labels.get(n, {"name": n, "label": n, "category": ""}), "importance": round(float(v) / total, 3)}
             for n, v in zip(names, model.feature_importances_)),
            key=lambda x: x["importance"], reverse=True)
        features = [labels.get(n, {"name": n, "label": n, "category": ""}) for n in names]
    except Exception:
        pass  # no model loaded: the page shows no importances

    # Research archive
    research = []
    docs_dir = ENGINE_DIR / "backend" / "knowledge"
    if docs_dir.exists():
        for df in sorted(docs_dir.glob("*.json")):
            try:
                data = json.loads(df.read_text(encoding="utf-8"))
                items = data if isinstance(data, list) else [data]
                research.append({
                    "file": df.name,
                    "title": df.stem.replace("_", " ").title(),
                    "entries": len(items),
                    "categories": sorted(set(d.get("category", "General") for d in items)),
                })
            except Exception:
                pass

    return {
        "target": "Does a 0.25° grid cell have a satellite-detected fire on a given day (yes/no)",
        "benchmarks": benchmarks,
        "test_set": saved.get("test_set", ""),
        "paper": {k: saved.get(k) for k in ("paper_title", "dataset", "ci_note", "principal_model", "thresholds", "calibration", "ablation_reference_auc", "source", "built")},
        "sensitivity": saved.get("sensitivity", []),
        "served_model": saved.get("served_model"),
        "lozo": saved.get("lozo", []),
        "sampling": saved.get("sampling", []),
        "ablation": saved.get("ablation", []),
        "shap": saved.get("shap", []),
        "monthly": saved.get("monthly", []),
        "model_loaded": has_model,
        "features": features,
        "risk_tiers": risk_tiers,
        "pipeline": pipeline,
        "metrics_available": metrics_available,
        "metrics": metrics,
        "shap_available": shap_available,
        "has_model_file": has_model,
        "rag_stats": rag_stats,
        "feature_importance": feature_importance,
        "research": research,
    }
