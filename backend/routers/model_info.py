import os
import json
import pickle
from pathlib import Path
from fastapi import APIRouter

router = APIRouter(prefix="/api/v1", tags=["model"])
ENGINE_DIR = Path(__file__).resolve().parent.parent.parent


@router.get("/model-info")
def model_info():
    from wildfire_engine.config import FEATURE_COLS_DEFAULT, RISK_TIERS, RISK_COLOURS, config as engine_config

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
        {"name": name, "range": f"{lo*100:.0f}–{(hi*100 if hi <= 1 else (hi-0.01)*100):.0f}%", "color": RISK_COLOURS[name]}
        for name, (lo, hi) in RISK_TIERS.items()
    ]

    pipeline = [
        {"stage": "Weather Fetching", "desc": "Open-Meteo gives live temperature, humidity and wind speed at the point"},
        {"stage": "Feature Engineering", "desc": "Month (sine/cosine), VPD, VPD x wind, plus EVI and elevation from the nearest grid cell"},
        {"stage": "XGBoost Inference", "desc": "The trained model gives the probability of a fire detection"},
        {"stage": "Risk Mapping", "desc": "Probability mapped to risk tiers (Low/Moderate/High/Very High/Extreme)"},
    ]

    model_files = list(ENGINE_DIR.glob("*.pkl")) + list(ENGINE_DIR.glob("models/*.pkl")) + list(ENGINE_DIR.glob("models/v2/*.pkl"))
    has_model = len(model_files) > 0

    # Test-set results of the research run, and importances read from the served model itself
    saved = {}
    metrics_file = ENGINE_DIR / "data" / "v2" / "model_metrics.json"
    if metrics_file.exists():
        saved = json.loads(metrics_file.read_text(encoding="utf-8"))
    benchmarks = saved.get("benchmarks", [])
    served = next((b for b in benchmarks if b["selected"]), None)
    metrics = {k: served[k] for k in ("accuracy", "precision", "recall", "f1", "roc")} if served else None
    metrics_available = served is not None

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
                data = json.loads(kf.read_text())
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

    experiments = [
        {"name": b["model"], "test_set": saved.get("test_set", ""), "status": "served" if b["selected"] else "compared",
         "metrics": {k: round(b[k], 4) for k in ("accuracy", "f1", "roc")}}
        for b in benchmarks
    ]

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
                data = json.loads(df.read_text())
                items = data if isinstance(data, list) else [data]
                research.append({
                    "file": df.name,
                    "title": df.stem.replace("_", " ").title(),
                    "entries": len(items),
                    "categories": list(set(d.get("category", "General") for d in items)),
                })
            except Exception:
                pass

    return {
        "algorithm": "XGBoost (Gradient Boosted Trees)",
        "framework": "scikit-learn / XGBoost",
        "target": "Binary classification — fire detected (yes/no)",
        "version": "V2",
        "benchmarks": benchmarks,
        "test_set": saved.get("test_set", ""),
        "model_loaded": has_model,
        "model_path": str(engine_config.default_model_path),
        "features": features,
        "risk_tiers": risk_tiers,
        "pipeline": pipeline,
        "config": {
            "grid_resolution": engine_config.grid_resolution,
            "risk_threshold_high": engine_config.risk_threshold_high,
            "risk_threshold_critical": engine_config.risk_threshold_critical,
            "evi_fallback": engine_config.evi_fallback,
            "spread_risk_threshold": engine_config.spread_risk_threshold,
            "random_seed": engine_config.random_seed,
            "test_size": engine_config.test_size,
            "cv_folds": engine_config.cv_folds,
        },
        "metrics_available": metrics_available,
        "metrics": metrics,
        "shap_available": shap_available,
        "has_model_file": has_model,
        "rag_stats": rag_stats,
        "experiments": experiments,
        "feature_importance": feature_importance,
        "research": research,
    }
