# Part 3 Stage 2 Audit

## Scope

Part 3 strengthens the manuscript's Stage 2 evidence discipline without rerunning the optical workflow or retraining a model. It inventories only the retained repository assets and does not infer a land-cover transition from them.

## Reproducible audit

Run:

```powershell
& .\venv\Scripts\python.exe scripts\audit_stage2_traceability.py --paper-figures paper_figures
```

The audit fingerprints the five web-display layer files and their boundaries, and writes a CSV inventory plus a JSON readiness decision.

It also writes blank scene/composite, candidate-polygon, and independent-reference-label ledger templates. These templates contain headers only and do not constitute Stage 2 validation evidence.

## Findings

- The retained files are web-display GeoJSON assets, not scene/composite or candidate-polygon ledgers.
- No retained scene identifiers, acquisition dates, stable candidate polygon IDs, independent dated labels, holdout protocol, accuracy report, or cadastral/authorisation evidence was found.
- Kukrail's display file contains 21 features, of which 6 are candidate-named display items. They are not a candidate-polygon ledger and cannot reconcile the former 58-zone / 55.38-ha total.

## Manuscript changes

- Replaced the former cross-reserve output figure with a reproducible traceability/readiness figure.
- Withdrew the unreconciled Kukrail zone, area, tier, and buffer-share claims.
- Reframed Stage 2 as a screening implementation specification, not a validated transition or encroachment evaluation.

## What remains required for a Stage 2 validation claim

1. Immutable scene/composite manifest with acquisition windows and cloud-masking version.
2. Polygon ledger with stable IDs, threshold version, geometry, and source-scene lineage.
3. Independently dated field or high-resolution reference labels, including non-candidates.
4. A predefined spatial/temporal holdout design and accuracy metrics with uncertainty.
5. Cadastral/authorisation review before calling any candidate ``encroachment.''
