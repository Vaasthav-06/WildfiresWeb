# Part 2 Evaluation Audit

## Scope

This part strengthens the Stage 1 evaluation without model retraining, retuning, or recalibration. Every result is reconstructed from `C:\dev\wildfire_v2\outputs\evidence_ledger\stacking_test_predictions.csv.gz`.

## Added reproducible outputs

- `stacking_temporal_metrics.csv`: metrics for each of the 22 saved 2024--2025 calendar months.
- `stacking_sampled_calibration_bins.csv`: equal-row ten-bin score reliability on the sampled benchmark.
- `stacking_prediction_diagnostics.json`: aggregate metrics, confusion matrix, and interpretation limits.
- `stage1_asof_readiness.json`: availability-readiness findings.
- `paper_figures\fig_stage1_temporal_calibration_audit.png`: the manuscript figure generated from the two tabular diagnostics.

## Findings carried into the manuscript

- Monthly sampled ROC-AUC ranges from 0.8925 to 0.9472.
- PR-AUC and reliability are descriptive only because the benchmark is case-control sampled and monthly positive fractions vary.
- No formal confidence interval is claimed: the retained prediction table has spatial and temporal dependence but no dependency-aware resampling ledger.
- Archived forecast issue times, source-availability manifests, and historical as-of joins are absent. The evaluation therefore remains retrospective and cannot substantiate an as-issued day-ahead claim.

## Professor-review alignment

This resolves the paper's unsupported configuration-comparison and post-calibration claims by replacing them with a directly reproducible temporal and sampled-calibration audit. It does not close requirements that need unavailable data or a new evaluation protocol: population calibration, as-of/forecast-time evaluation, dependency-aware uncertainty, and external Stage 2 validation.
