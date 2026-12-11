"""Fingerprint figures and tables referenced by the current manuscript.

This is an inventory, not a regeneration tool.  An entry marked ``unresolved``
records that the image is retained but a deterministic source array/run manifest
has not been located in the evidence package.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
STAGE1_ROOT = Path(r"C:\dev\wildfire_v2")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def record(path: Path) -> dict:
    item = {"path": str(path.resolve()), "exists": path.exists()}
    if path.exists():
        item.update({"bytes": path.stat().st_size, "sha256": sha256(path)})
    return item


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "output_v1" / "paper_evidence_ledger")
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)

    tex = ROOT / "wildfire_ieee_paper.tex"
    source = tex.read_text(encoding="utf-8")
    figure_names = re.findall(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", source)
    generator_map = {
        "fig_date_conditional_sampling_diagram.png": STAGE1_ROOT / "scripts" / "generate_missing_figures.py",
        "fig_stacking_confusion_matrix.png": STAGE1_ROOT / "scripts" / "generate_evidence_checked_stage1_figures.py",
        "fig_stacking_test_roc_calibration.png": STAGE1_ROOT / "scripts" / "generate_evidence_checked_stage1_figures.py",
        "fig_stage1_temporal_calibration_audit.png": STAGE1_ROOT / "scripts" / "evaluate_saved_stage1_predictions.py",
        "fig_spatial_cv_comparison.png": STAGE1_ROOT / "scripts" / "run_spatial_blocked_cv.py",
        "fig_stage2_traceability_audit.png": ROOT / "scripts" / "audit_stage2_traceability.py",
    }
    evidence_map = {
        "fig_stacking_confusion_matrix.png": STAGE1_ROOT / "outputs" / "evidence_ledger" / "stacking_prediction_diagnostics.json",
        "fig_stacking_test_roc_calibration.png": STAGE1_ROOT / "outputs" / "evidence_ledger" / "stacking_test_predictions.csv.gz",
        "fig_stage1_temporal_calibration_audit.png": STAGE1_ROOT / "outputs" / "evidence_ledger" / "stacking_temporal_metrics.csv",
        "fig_spatial_cv_comparison.png": STAGE1_ROOT / "outputs" / "spatial_cv_results.csv",
        "fig_stage2_traceability_audit.png": ROOT / "output_v1" / "stage2_evidence_ledger" / "stage2_traceability_readiness.json",
    }
    figures = []
    for reference in figure_names:
        path = (ROOT / reference).resolve()
        name = path.name
        figures.append({
            "manuscript_reference": reference,
            "image": record(path),
            "generator": record(generator_map[name]) if name in generator_map else {"status": "unresolved"},
            "primary_evidence": record(evidence_map[name]) if name in evidence_map else {"status": "unresolved"},
            "interpretation": "Reproducible from named retained evidence" if name in evidence_map else "Image is retained, but this manifest does not establish a source-array or run record.",
        })

    tables = [
        {"label": "tab:benchmark", "scope": "Saved Stacking benchmark", "evidence": record(STAGE1_ROOT / "outputs" / "evidence_ledger" / "stacking_prediction_diagnostics.json")},
        {"label": "tab:model_comp", "scope": "Base-model comparison", "evidence": record(STAGE1_ROOT / "outputs" / "all_models_extended_metrics.csv")},
        {"label": "tab:thresholds", "scope": "Default saved-model operating point", "evidence": record(STAGE1_ROOT / "outputs" / "evidence_ledger" / "stacking_prediction_diagnostics.json")},
        {"label": "tab:kukrail_scores", "scope": "Heuristic-score specification", "evidence": record(ROOT / "backend" / "services" / "encroachment.py")},
    ]
    final_pdf = ROOT / "output_v1" / "Wildfire_Paper_Final_Professor_Review.pdf"
    if not final_pdf.exists():
        final_pdf = ROOT / "output_v1" / "Wildfire_Paper_Evidence_Checked_Revision_Part3.pdf"
    manifest = {
        "manuscript_source": record(tex),
        "current_pdf": record(final_pdf),
        "figures": figures,
        "tables": tables,
        "limitations": [
            "A file hash identifies the retained file; it does not prove that the displayed statistic was independently validated.",
            "Entries marked unresolved must remain qualified or be regenerated from an available source ledger before a stronger claim is made.",
        ],
    }
    path = output / "paper_figure_table_provenance_manifest.json"
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps({"manifest": str(path), "figures": len(figures), "tables": len(tables)}, indent=2))


if __name__ == "__main__":
    main()
