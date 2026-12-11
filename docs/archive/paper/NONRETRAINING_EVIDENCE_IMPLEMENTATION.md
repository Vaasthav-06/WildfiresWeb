# Nonretraining Evidence Implementation

## Implemented order

1. **Feature schema and tests**
   - `C:\dev\wildfire_v2\scripts\build_stage1_provenance_package.py` writes a versioned 20-feature schema and executes deterministic checks for cyclical month encoding and the retained `vpd_wind` calculation.
   - The checks do not test unretained upstream ERA5 units/availability, MODIS QA/scaling, or raster-resampling provenance.

2. **Raw detection-to-label readiness**
   - The evidence package fingerprints the processed corpus and inventories retained FIRMS-like source files.
   - It records the absence of a persistent detection ID, filtering log, observation/cloud mask, static-source screening log, and eligible-negative-population ledger. It therefore does not claim raw-to-label reconstruction.

3. **Model/run and LOZO provenance**
   - The package fingerprints the saved Stacking model, prediction audit, training code, configured feature order, and LOZO script/results.
   - Historical OOF predictions, tuning trials, calibrator row IDs, fold row IDs, per-row LOZO predictions, and dependency-aware uncertainty outputs are recorded as unavailable.

4. **Paper figure/table provenance**
   - `scripts\build_paper_provenance_manifest.py` fingerprints the current manuscript, final Part 3 PDF, 10 referenced figures, and four evidence-linked tables.
   - It distinguishes directly linked evidence from figures whose source arrays/run records remain unresolved.

5. **Stage 2 scene/polygon ledger preparation**
   - The Stage 2 audit now writes blank scene/composite, candidate-polygon, and reference-label ledger templates plus a validation-protocol template.
   - No rows are populated and no Stage 2 accuracy, area, conversion, or encroachment claim is created.

6. **Forecast-time and population-calibration readiness**
   - The package consolidates the existing as-of and sampled-calibration readiness records.
   - It confirms that archived forecast issue/valid times, an availability manifest, an as-of join test, an eligible population denominator, and representative calibration are not retained. No operational forecasting claim is added.

## Re-run commands

```powershell
Set-Location C:\dev\wildfire_v2
& .\venv\Scripts\python.exe scripts\build_stage1_provenance_package.py

Set-Location C:\Users\vaast\Desktop\WILDFIRE_WEB
& .\venv\Scripts\python.exe scripts\build_paper_provenance_manifest.py
& .\venv\Scripts\python.exe scripts\audit_stage2_traceability.py --paper-figures paper_figures
```

## Result

The added artifacts close provenance gaps that can be documented from retained files. They deliberately leave unsupported empirical claims withdrawn until the missing raw ledgers, archived forecasts, or independent Stage 2 labels are supplied.
