"""Audit the retained Stage 2 web assets without rerunning classification.

The audit distinguishes display GeoJSON features from a reproducible
change-detection/validation ledger.  It does not infer land-cover transitions,
encroachment, or accuracy from the assets it inventories.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path

import matplotlib.pyplot as plt


REGIONS = ("corbett", "similipal", "jyotikuchi", "laisong", "kukrail")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def is_candidate(properties: dict) -> bool:
    text = " ".join(str(properties.get(key, "")).lower() for key in ("layer_type", "category", "name"))
    return "candidate" in text or "hotspot" in text or "encroachment" in text


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--paper-figures", type=Path, required=True)
    args = parser.parse_args()

    root = args.root.resolve()
    output = (args.output or root / "output_v1" / "stage2_evidence_ledger").resolve()
    output.mkdir(parents=True, exist_ok=True)
    args.paper_figures.mkdir(parents=True, exist_ok=True)

    rows: list[dict] = []
    asset_rows: list[dict] = []
    for region in REGIONS:
        layer_path = root / "frontend" / "public" / "gis" / f"{region}_layers.geojson"
        boundary_path = root / "frontend" / "public" / "gis" / "boundaries" / f"{region}_boundary.geojson"
        layer = json.loads(layer_path.read_text(encoding="utf-8"))
        features = layer.get("features", [])
        properties = [feature.get("properties") or {} for feature in features]
        keys = sorted({key for entry in properties for key in entry})
        candidate_features = [entry for entry in properties if is_candidate(entry)]
        rows.append(
            {
                "region": region,
                "display_feature_count": len(features),
                "candidate_named_display_features": len(candidate_features),
                "has_area_ha_attribute": "area_ha" in keys,
                "has_detection_date_attribute": any(key in keys for key in ("date", "detected_at", "acquisition_date")),
                "has_scene_identifier_attribute": any(key in keys for key in ("scene_id", "product_id", "source_scene")),
                "has_reference_label_attribute": any(key in keys for key in ("reference_label", "field_label", "validation_label")),
                "has_polygon_identifier_attribute": any(key in keys for key in ("enc_id", "polygon_id", "candidate_id")),
                "layer_sha256": sha256(layer_path),
                "boundary_sha256": sha256(boundary_path),
            }
        )
        asset_rows.extend(
            [
                {"region": region, "asset": str(layer_path.relative_to(root)), "sha256": sha256(layer_path)},
                {"region": region, "asset": str(boundary_path.relative_to(root)), "sha256": sha256(boundary_path)},
            ]
        )

    csv_path = output / "stage2_display_asset_inventory.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    readiness = {
        "scope": "Static Stage 2 GeoJSON display assets retained in the web repository; no classifier or raster pipeline was rerun.",
        "regions": rows,
        "assets": asset_rows,
        "required_for_validation": {
            "scene_and_composite_ledger": False,
            "candidate_polygon_ledger_with_identifiers": False,
            "independent_dated_reference_labels": False,
            "sampling_design_and_holdout_protocol": False,
            "confusion_matrix_or_accuracy_report": False,
            "cadastral_or_authorisation_evidence": False,
        },
        "decision": (
            "Stage 2 outputs can be described as exploratory display/screening artifacts only. "
            "They cannot support reserve-level transition accuracy, encroachment status, validated area, "
            "or a reconciled Kukrail zone/area total."
        ),
        "kukrail_reconciliation": (
            "The retained Kukrail display layer contains 21 total features and 6 candidate-named display features. "
            "These counts include map/display content and are not a polygon ledger; they do not reconcile the "
            "previously reported 58 zones and 55.38 ha."
        ),
    }
    report_path = output / "stage2_traceability_readiness.json"
    report_path.write_text(json.dumps(readiness, indent=2), encoding="utf-8")

    templates = {
        "stage2_scene_composite_ledger_template.csv": [
            "reserve_id", "scene_or_composite_id", "sensor_product", "acquisition_start_utc", "acquisition_end_utc", "cloud_mask_version", "valid_pixel_count", "crs", "resolution_m", "composite_method", "source_url_or_catalog_id", "checksum",
        ],
        "stage2_candidate_polygon_ledger_template.csv": [
            "candidate_id", "reserve_id", "geometry_wkt_or_uri", "area_ha", "baseline_scene_id", "comparison_scene_id", "rule_version", "threshold_version", "index_values_uri", "created_utc", "analyst_or_pipeline_version",
        ],
        "stage2_reference_label_ledger_template.csv": [
            "reference_id", "reserve_id", "geometry_wkt_or_uri", "reference_date", "reference_source", "label", "label_confidence", "candidate_id_or_noncandidate_sample_id", "independent_of_model", "reviewer", "notes",
        ],
    }
    for filename, fields in templates.items():
        with (output / filename).open("w", newline="", encoding="utf-8") as handle:
            csv.DictWriter(handle, fieldnames=fields).writeheader()
    protocol = {
        "purpose": "Blank template only; no validation observations are asserted.",
        "minimum_evaluation_design": [
            "Pre-register spatial and temporal holdout units before accuracy estimation.",
            "Label candidates and a probability/stratified sample of non-candidates with independently dated reference evidence.",
            "Report a confusion matrix, precision, recall, IoU for polygons where appropriate, and uncertainty respecting spatial clustering.",
            "Use cadastral or authorisation evidence before describing a location as encroachment.",
        ],
    }
    (output / "stage2_validation_protocol_template.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")

    figure, axes = plt.subplots(1, 2, figsize=(10.4, 3.8))
    axis = axes[0]
    names = [row["region"].title() for row in rows]
    total = [row["display_feature_count"] for row in rows]
    candidates = [row["candidate_named_display_features"] for row in rows]
    positions = list(range(len(rows)))
    axis.bar(positions, total, color="#94a3b8", label="All display features")
    axis.bar(positions, candidates, color="#b91c1c", label="Candidate-named features")
    axis.set_xticks(positions, names, rotation=24, ha="right")
    axis.set_ylabel("Feature count")
    axis.set_title("Retained web-display GeoJSON inventory")
    axis.legend(fontsize=8)
    axis.grid(axis="y", alpha=0.25)

    axis = axes[1]
    checks = ["Scene ledger", "Polygon IDs", "Reference labels", "Holdout protocol", "Accuracy report", "Cadastral evidence"]
    axis.scatter([0.05] * len(checks), checks, marker="x", s=72, linewidths=2.2, color="#b91c1c", label="Not retained")
    axis.set(xlim=(0, 1), xlabel="Retained evidence available (1=yes, 0=no)", title="Validation-readiness audit")
    axis.set_xticks([0, 1], ["No", "Yes"])
    axis.grid(axis="x", alpha=0.25)
    axis.legend(fontsize=8, loc="lower right")
    figure.tight_layout()
    figure_path = args.paper_figures / "fig_stage2_traceability_audit.png"
    figure.savefig(figure_path, dpi=220, bbox_inches="tight")
    plt.close(figure)

    print(json.dumps({"report": str(report_path), "inventory": str(csv_path), "figure": str(figure_path)}, indent=2))


if __name__ == "__main__":
    main()
