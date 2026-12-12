# I. ABSTRACT

Wildfires are becoming a serious environmental and economic problem across India. Rising temperatures, longer dry spells, tricky terrain, and very different types of vegetation from region to region all combine to make fire risk swing wildly depending on where and when you look.

Most existing systems only tell us about a fire after it's already started (like satellite hotspot detection), but what forest departments actually need is something that can warn them in advance — ideally a day or more before ignition — so they can move resources and act preventively instead of just reacting.

In this work, we build a machine learning model that estimates wildfire occurrence across India. We combine eight years (2018-2025) of data: fire detections from **NASA FIRMS** (VIIRS S-NPP), weather from **ERA5**, vegetation from **MODIS** and elevation from **SRTM**.

This gives 1,870,690 labelled samples, half fire and half matched non-fire. We split them strictly by time: training on 2018-2022, model selection and calibration on 2023, and a single final test on 2024-2025 data the models had never seen.

We compared Logistic Regression, Random Forest, LightGBM, CatBoost, XGBoost and a stacked combination. The dashboard serves the XGBoost model, which reaches a ROC-AUC of 91.09% and a recall of 91.95% on the 2024-2025 test set.

**Keywords**: Wildfire Prediction, Machine Learning, XGBoost, NASA FIRMS, India, Remote Sensing, Gradient Boosting

---

## II. INTRODUCTION

Roughly a quarter of India's land is covered by forests and natural vegetation — these areas matter a lot, both as carbon sinks and as places millions of people depend on for their livelihoods.

Unfortunately, more and more of this land is getting hit by wildfires, driven by a mix of things: climate change, longer droughts, agricultural burning practices, and terrain that makes it hard to actually put fires out once they start.

Existing fire detection systems, like NASA's FIRMS (Fire Information for Resource Management System), can tell us where fires are actively burning, but that's reactive — the damage is already happening. What's needed is a system that can predict where fires are likely to occur before ignition, giving forest departments and disaster management teams time to position resources and take preventive action.

India's geographic diversity makes this particularly challenging. The dry deciduous forests of central India, the humid Western Ghats, the alpine ecosystems of the Himalayas, and the grasslands of the Northeast all have completely different fire regimes, fuel types, and seasonal patterns. A single statistical model that works everywhere is a hard problem.

## III. RELATED WORK

Fire prediction has been studied using both physical models and data-driven approaches. Physical models like the Canadian Forest Fire Weather Index (FWI) and the U.S. National Fire Danger Rating System (NFDRS) use weather variables and fuel moisture codes to estimate fire danger. These work well in the regions they were designed for, but they don't transfer well to India's diverse ecosystems without significant recalibration.

On the machine learning side, researchers have applied Random Forests, Support Vector Machines, and neural networks to fire prediction with varying success. Most prior work uses random train-test splits, which can give overly optimistic results because fires are strongly seasonal — a model that learns seasonal patterns can look good on a random split without actually understanding fire dynamics.

Relatively few studies have tackled India specifically. The ones that do typically focus on a single state or forest type. 

## IV. METHODOLOGY

1. **Data integration**: fire labels are joined with weather, vegetation and elevation on a 0.1 degree grid.
2. **Model training**: a strict time split with date-matched negative sampling.
3. **Dashboard**: the XGBoost model is served by a FastAPI backend with live weather from Open-Meteo.

## V. DATASET

| Source | Variables | Resolution | Period |
|--------|-----------|------------|--------|
| NASA FIRMS VIIRS S-NPP | Fire detections | 375 m | 2018-2025 |
| ERA5 reanalysis | Temperature, humidity, wind (previous day, 12 UTC) | 0.25 deg | 2018-2025 |
| MODIS MOD13A3 | EVI (previous month) | 1 km monthly | 2018-2025 |
| SRTM | Elevation | resampled to the grid | Static |

**Target**: whether a grid cell had a VIIRS detection (nominal or high confidence, at least 1 MW) on a given day.

**Negative sampling**: for each fire sample, a non-fire cell from the same date is drawn, excluding cells next to any detection.

## VI. FEATURES

The served model uses 9 inputs: month (sine and cosine), temperature, relative humidity, wind speed, vapour pressure deficit (VPD), VPD x wind, EVI and elevation.

## VII. MODELS

Test set 2024-2025, 510,308 samples (V2 study domain):

| Model | Accuracy | Precision | Recall | F1 Score | ROC-AUC |
|-------|----------|-----------|--------|----------|---------|
| Forward Stack | 83.36% | 78.55% | 91.77% | 84.65% | 91.32% |
| Random Forest | 83.14% | 78.28% | 91.73% | 84.47% | 91.15% |
| XGBoost (served) | 83.10% | 78.12% | 91.95% | 84.47% | 91.09% |
| LightGBM | 83.07% | 78.35% | 91.39% | 84.37% | 91.04% |
| CatBoost | 82.33% | 76.65% | 92.98% | 84.03% | 90.52% |
| Logistic Regression | 75.75% | 68.56% | 95.13% | 79.69% | 81.07% |

XGBoost settings: 300 trees, maximum depth 6, learning rate 0.1, subsample 0.8, column sample 0.8.

## VIII. TRAINING PROCEDURE

| Stage | Period | Samples |
|-------|--------|---------|
| Training | Feb 2018 - Dec 2022 | 1,111,276 |
| Validation (model selection) | Jan - Sep 2023 | 193,792 |
| Calibration and thresholds | Oct - Dec 2023 | 55,314 |
| Untouched test | 2024 - 2025 | 510,308 |

## IX. RESULTS

### Feature importance of the served model

Elevation 30.6%, temperature 27.1%, humidity 10.8%, EVI 9.3%, month (sine) 6.1%, month (cosine) 5.4%, VPD 4.2%, VPD x wind 4.1%, wind 2.4%.

### Transfer to unseen regions

Each region was left out of training and then tested. Performance varies a lot, so scores should not be assumed to hold equally everywhere.

| Region left out | ROC-AUC |
|-----------------|---------|
| Western Himalaya | 85.51% |
| Indo-Gangetic Plains | 79.67% |
| Peninsular Coast and Ghats | 78.46% |
| Rajasthan Arid | 72.16% |
| Central Dry Deciduous | 62.35% |
| North-East Moist | 53.33% |

## X. EVALUATION

| Metric (XGBoost, 2024-2025) | Value |
|--------|-------|
| ROC-AUC | 0.9109 |
| Accuracy | 0.8310 |
| Precision | 0.7812 |
| Recall | 0.9195 |
| F1 Score | 0.8447 |
| Brier Score | 0.1168 |

The test set is balanced (half fire, half non-fire). Real fires are much rarer, so a risk percentage is a score for ranking places, not the true chance of a fire.

## XI. EXPLAINABILITY

The region analysis page lists the live weather readings behind each score in plain language. These are descriptions of the conditions, not per-prediction model attributions.

## XII. LIMITATIONS

Several limitations should be acknowledged:

1. **Resolution**: The 0.1° grid (~11km) is coarse relative to the scale at which fires actually spread. Sub-grid processes like local wind patterns and micro-topography are not captured.

2. **Anthropogenic Factors**: The model does not account for human-caused ignitions (agricultural burning, campfires, arson), which are the primary cause of wildfires in many parts of India.

3. **Data Gaps**: The land cover data is from 2020 and does not capture recent land-use changes. MODIS EVI has gaps during heavy monsoon cloud cover.

4. **Temporal Scope**: Trained on 5 years of data, the model may not capture multi-decadal climate trends or rare extreme events.

5. **Island Territories**: Andaman & Nicobar and Lakshadweep are not included in the current prediction grid.

## XIII. FUTURE WORK

Several directions for improvement are planned:

1. **Higher Resolution**: Moving to 0.05° or finer grid resolution to better capture local fire dynamics.
2. **Real-time Weather**: Integrating live weather station data and short-term forecasts instead of reanalysis.
3. **Fire Spread Modeling**: Adding a spread simulation component that predicts fire movement after ignition.
4. **Ensemble Forecasting**: Running the model with multiple weather forecast scenarios to produce probabilistic risk ranges.
5. **Mobile Deployment**: Optimizing the model for edge deployment on mobile devices for field use by forest rangers.

## XIV. CONCLUSION

We presented an XGBoost model for wildfire occurrence across India, trained on data from 2018-2022 and tested on 2024-2025, where it reaches 91.09% ROC-AUC and 91.95% recall. Transfer to some unseen regions is much weaker, which is the main open problem.

---

## REFERENCES

[1] Giglio, L., Schroeder, W., & Justice, C. O. (2016). The collection 6 MODIS active fire detection algorithm and fire products. *Remote Sensing of Environment*, 178, 31–41.

[2] Hersbach, H., et al. (2020). The ERA5 global reanalysis. *Quarterly Journal of the Royal Meteorological Society*, 146(730), 1999–2049.

[3] Chen, T., & Guestrin, C. (2016). XGBoost: A scalable tree boosting system. *Proceedings of the 22nd ACM SIGKDD*, 785–794.

[4] Lundberg, S. M., & Lee, S. I. (2017). A unified approach to interpreting model predictions. *Advances in Neural Information Processing Systems*, 30.

[5] Van Wagner, C. E. (1987). Development and structure of the Canadian Forest Fire Weather Index System. *Canadian Forestry Service*, Technical Report 35.

[6] Jain, P., et al. (2020). A review of machine learning applications in wildfire science and management. *Environmental Reviews*, 28(4), 478–505.

[7] Didan, K. (2015). MOD13A3 MODIS/Terra vegetation indices monthly L3 global 1km SIN grid. *NASA LP DAAC*.

[8] Zanaga, D., et al. (2021). ESA WorldCover 10m 2020 v100. *Zenodo*.

[9] Farr, T. G., et al. (2007). The Shuttle Radar Topography Mission. *Reviews of Geophysics*, 45(2).

[10] Ke, G., et al. (2017). LightGBM: A highly efficient gradient boosting decision tree. *Advances in Neural Information Processing Systems*, 30.
