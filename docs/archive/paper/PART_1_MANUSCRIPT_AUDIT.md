# Part 1 manuscript correction audit

## Scope and completion rule

Part 1 corrects manuscript claims, tables, figures, and provenance statements against the retained code and generated artifacts. It does not retrain a model, reconstruct missing raw observation masks, create field labels, or invent author and repository information. A status of **manuscript corrected** means that the paper now states the supported scope; it does not mean the underlying empirical gap has been closed.

## Evidence used

- `C:\dev\wildfire_v2\outputs\evidence_ledger\manifest.json`
- `C:\dev\wildfire_v2\outputs\evidence_ledger\stacking_test_prediction_manifest.json`
- `C:\dev\wildfire_v2\outputs\spatial_cv_results.csv`
- `C:\dev\wildfire_v2\outputs\all_models_extended_metrics.csv`
- `C:\dev\wildfire_v2\outputs\evidence_ledger\fwi_input_readiness.json`
- `C:\dev\wildfire_v2\outputs\evidence_ledger\baseline_metric_eligibility.json`

## Professor-review disposition

| Review item | Part 1 disposition | Evidence or manuscript action |
|---|---|---|
| 1. Counting unit and denominator | Manuscript corrected; raw-pipeline closure pending | Replaced “cell-day” claims with sampled records; no prevalence is inferred from the case-control corpus. |
| 2. Detection target and controls | Manuscript corrected; observation-mask evidence pending | Uses “VIIRS-detected thermal activity” and “sampled non-detection control”; does not call controls confirmed absence. |
| 3. Information availability | Manuscript corrected; as-of replay pending | States that the retrospective D-1 join is not an operational forecast replay. |
| 4. DCNS interpretation | Manuscript corrected | Describes matched sampled dates, not causal deconfounding or shortcut prevention. |
| 5. 20-feature benchmark versus web service | Manuscript corrected | Separates the Stacking benchmark from the 14-variable web artifact. |
| 6. Feature interpretation | Manuscript corrected; boundary/unit tests pending | Calls FDI, moisture stress, and drying power engineered inputs rather than physical states. |
| 7. Stacking reconstruction | Partially evidenced | Saved-model prediction audit is supplied; chronological out-of-fold and tuning records remain unavailable. |
| 8. FWI arithmetic | Closed by withholding | The invalid FWI row and all score claims are removed; the archive fails the documented-daily-precipitation gate. |
| 9. Calibration and prevalence | Manuscript corrected; representative calibration pending | Calibration is restricted to the sampled benchmark; no population probability is claimed. |
| 10. Threshold policy | Manuscript corrected | Retains only the saved-model default decision point; alternative threshold claims are withheld. |
| 11. LOZO reconciliation | Closed for reported values | Text and figure values use `spatial_cv_results.csv`; they are explicitly XGBoost/500,000-row-fold results. |
| 12. LOZO protocol detail | Partially documented | Estimator and subsampling are stated; zone masks, overlap tests, and fold artifacts remain needed for a full reproducibility package. |
| 13. Significance and ablation certainty | Manuscript corrected | Does not present the large DeLong statistic as confirmatory evidence; ablations are sensitivity descriptions. |
| 14. SHAP interpretation | Manuscript corrected | Describes conditional attributions and a bivariate visualization, not causal interaction effects. |
| 15. Temperature clamp | Manuscript corrected | Treats it as an unvalidated administrative service rule, not a universal no-fire condition. |
| 16. Stage 2 image timing | Manuscript corrected; scene manifest pending | States the optical windows are not seasonally matched and results are candidate screening. |
| 17. Stage 2 mapping/validation | Manuscript corrected; reference labels pending | Does not claim transition accuracy or independent validation. |
| 18. Heuristic tiers | Manuscript corrected | Labels tiers as heuristic score bands without asserting built-up conversion or persistence. |
| 19. Area denominators | Manuscript corrected; polygon ledger pending | Retains Kukrail totals as screening totals only, not validated mapped area. |
| 20. Encroachment claims | Manuscript corrected | Removes legal, causal, and accuracy claims; retains inspection-priority language. |
| 21. Runtime and stage hand-off | Manuscript corrected | Distinguishes conceptual workflow from evaluated results and keeps model-only latency separate. |
| 22. Abstract and claim scope | Manuscript corrected | Uses retrospective benchmark language and thermal-activity labels. |
| 23. Figure captions and object scope | Manuscript corrected | Regenerated Stacking evidence figures; DCNS caption is schematic; Stage 2 captions state their limits. |
| 24. Authorship and release record | Pending author input | The source has no author/corresponding-author details and no versioned public/reviewer-access link. These cannot be completed without user-provided information. |

## Part 1 outputs

- Revised manuscript source: `wildfire_ieee_paper.tex`
- Evidence-checked replacement PDF: `output_v1/Wildfire_Paper_Evidence_Checked_Revision_Part1.pdf`
- Regenerated Stage 1 figures: `paper_figures/fig_stacking_confusion_matrix.png`, `paper_figures/fig_stacking_test_roc_calibration.png`, and `paper_figures/fig_date_conditional_sampling_diagram.png`

## Blocking inputs before submission

1. Author names, affiliations, corresponding author, and the intended public repository or reviewer-access URL.
2. Raw-to-label ledger with observation coverage/no-data masks, static-source treatment, and land-cover-specific counts.
3. Archived forecast/as-of evaluation if the paper is to claim operational day-ahead forecasting.
4. Stage 2 scene/polygon ledger and independent dated reference labels if the paper is to claim accuracy, encroachment, or conversion.
