"""Copy the research paper's model results into data/v2/model_metrics.json (read by /api/v1/model-info).

Source: the corrected India-domain V2 experiment in the parent repo
(experiments/v2_india_corrected/artifacts/results) and the paper's numbers.tex. Nothing is fitted
or estimated here; every value is read from those files.

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe scripts/data/build_model_metrics.py
"""
from __future__ import annotations

import csv
import json
import re
from datetime import date
from pathlib import Path

WEB = Path(__file__).resolve().parents[2]
REPO = WEB.parent
RES = REPO / "experiments" / "v2_india_corrected" / "artifacts" / "results"
PAPER = REPO / "Research Paper Draft" / "manuscript" / "revised"
OUT = WEB / "data" / "v2" / "model_metrics.json"

MAIN_MODELS = ["Forward Stack", "LightGBM", "XGBoost", "Random Forest", "CatBoost", "Logistic Regression"]
SENSITIVITY = {
    "XGBoost (WorldCover-20, 100% India)": "Adds 11 land-cover classes (ESA WorldCover 2021). Kept out of the main model because the 2021 map is newer than the 2018-2020 training fires.",
    "XGBoost (Web-14 Baseline)": "Uses latitude and longitude plus weather indices, without EVI or elevation. A check only, not a main model: its score is not comparable to the nine-feature models.",
}


def rows(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def num(v: str) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def macros() -> dict[str, str]:
    text = (PAPER / "numbers.tex").read_text(encoding="utf-8")
    return {m[1]: m[2].replace("{,}", ",") for m in re.finditer(r"\\newcommand\{\\(\w+)\}\{(.*)\}\s*$", text, re.M)}


def paper_title() -> str:
    """Title of the submitted paper (its numbers are those of numbers.tex)."""
    tex = (PAPER.parent / "jrs_final" / "source" / "manuscript.tex").read_text(encoding="utf-8")
    m = re.search(r"\\title\{(.+?)\}\s*$", tex, re.M)
    return m[1] if m else ""


def main() -> None:
    mac = macros()
    ci = {r["model"]: r for r in rows(RES / "stats" / "model_metrics_ci.csv")}
    cmp_ = {r["model"]: r for r in rows(RES / "tables" / "model_comparison_2024_2025.csv")}

    def model_row(name: str) -> dict:
        c, t = ci[name], cmp_[name]
        return {
            "model": name,
            "roc": num(c["roc_auc"]), "roc_lo": num(c["roc_auc_lo"]), "roc_hi": num(c["roc_auc_hi"]),
            "ap": num(c["average_precision"]), "ap_lo": num(c["average_precision_lo"]), "ap_hi": num(c["average_precision_hi"]),
            "f1": num(c["f1"]), "f1_lo": num(c["f1_lo"]), "f1_hi": num(c["f1_hi"]),
            "precision": num(c["precision"]), "recall": num(c["recall"]), "fpr": num(c["fpr"]),
            "brier": num(c["brier"]), "accuracy": num(t["accuracy"]),
            "threshold": num(t["threshold"]), "val_roc": num(t["val_roc_auc"]),
            "tp": int(t["tp"]), "fp": int(t["fp"]), "fn": int(t["fn"]), "tn": int(t["tn"]),
            "selected": name == "Forward Stack",
        }

    benchmarks = [model_row(m) for m in MAIN_MODELS]
    sensitivity = [{**model_row(m), "selected": False, "note": note} for m, note in SENSITIVITY.items()]

    lozo = [{
        "zone": r["zone"].replace("_", " "),
        "n_rows": int(r["n_rows"]),
        "lozo_auc": num(r["lozo_roc_auc"]), "lozo_auc_lo": num(r["lozo_roc_auc_lo"]), "lozo_auc_hi": num(r["lozo_roc_auc_hi"]),
        "temporal_auc": num(r["temporal_roc_auc"]),
        "recall": num(r["lozo_recall"]), "fpr": num(r["lozo_fpr"]),
    } for r in rows(RES / "stats" / "lozo_ci.csv")]

    sampling = [{
        "strategy": r["strategy"], "roc": num(r["roc_auc"]), "recall": num(r["recall"]), "fpr": num(r["fpr"]), "precision": num(r["precision"]),
    } for r in rows(RES / "tables" / "sampling_comparison_overall.csv")]

    ablation = []
    for r in rows(RES / "stats" / "ablation_ci.csv"):
        kind, _, group = r["variant"].partition("::")
        if not group:
            continue
        ablation.append({"group": group, "kind": "replaced" if kind == "pert" else "removed and retrained",
                         "delta": num(r["auc_delta_vs_reference"]), "delta_lo": num(r["delta_lo"]), "delta_hi": num(r["delta_hi"])})

    shap = [{"feature": r["feature"], "mean_abs_shap": num(r["mean_abs_shap"])} for r in rows(RES / "tables" / "feature_shap_importance.csv")]
    monthly = [{"month": r["month"], "roc": num(r["roc_auc"]), "positives": int(r["positives"])} for r in rows(RES / "tables" / "monthly_test_metrics.csv")]

    out = {
        "source": "experiments/v2_india_corrected/artifacts/results (stats/model_metrics_ci.csv, tables/*.csv) and the revised paper's numbers.tex",
        "built": date.today().isoformat(),
        "paper_title": paper_title(),
        "test_set": f"2024-2025 hold-out, {mac['rowsTest']} rows ({mac['posTest']} fires, the same number of non-fire cells), verified mainland-India domain",
        "dataset": {"rows": mac["nRows"], "fires": mac["nPos"], "domain_cells": mac["nDomainCells"], "dates": mac["nDates"],
                    "train_rows": mac["rowsTrain"], "val_rows": mac["rowsVal"], "cal_rows": mac["rowsCal"], "test_rows": mac["rowsTest"]},
        "ci_note": f"95% intervals from a bootstrap over the 24 test months ({mac['bootB']} repeats).",
        "principal_model": "Forward Stack",
        # precision at the balanced cut-off when fires are as rare as in the whole area, not half of the rows
        "thresholds": {"balanced": num(mac["thrBal"]), "balanced_weighted_precision": num(mac["fsWPrec"]), "high_precision": num(mac["thrHP"]),
                       "high_precision_precision": num(mac["fsHPPrec"]), "high_precision_recall": num(mac["fsHPRec"])},
        "calibration": {"ece_raw": num(mac["eceRaw"]), "ece_cal": num(mac["eceCal"])},
        "ablation_reference_auc": num(mac["ablRefAUC"]),
        "benchmarks": benchmarks,
        "sensitivity": sensitivity,
        "served_model": {
            "name": "XGBoost, 9 features (earlier V2 run on the latitude-longitude box)",
            "box_test_auc": num(mac["diagOldOld"]),
            "corrected_test_auc": num(mac["diagOldNew"]),
            "retrained_auc": num(mac["diagNewNew"]),
            "controls_outside_pct": num(mac["legCtrlOutPct"]),
        },
        "lozo": lozo,
        "sampling": sampling,
        "ablation": ablation,
        "shap": shap,
        "monthly": monthly,
    }
    OUT.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"Wrote {OUT} ({len(benchmarks)} models, {len(lozo)} zones)")


if __name__ == "__main__":
    main()
