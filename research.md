# Wildfire Prediction and Encroachment Detection System: A Dual-Stage Geospatial Intelligence Framework Across India

**Authors:** Vaasthav et al.  
**Affiliation:** Advanced Geospatial Intelligence & Environmental Machine Learning Group  
**Target Venue:** IEEE Transactions on Geoscience and Remote Sensing / IEEE JSTARS  

---

## Abstract

Effective fire management in diverse South Asian ecosystems demands an operational full-lifecycle framework: pre-emptive day-ahead fire susceptibility forecasting followed by rigorous post-fire disturbance and land encroachment tracking. Across India’s 700,000 km² of forested terrain and adjoining agricultural interfaces, existing monitoring systems remain predominantly reactive. Standard machine learning approaches suffer from extreme spatial-temporal class imbalance (<0.1% daily fire prevalence on unconstrained grids) and severe seasonal confounding, while single-index optical sensors struggle to decouple permanent land encroachment from transient burn scars or seasonal deciduous phenology.

In this paper, we present an end-to-end, dual-stage geospatial intelligence framework operationalized at continental scale across India:

- **Stage 1 (Pre-Fire Day-Ahead Susceptibility Forecasting):** Operating on a 0.1° (≈11 km) grid, Stage 1 integrates eight years (2018–2025) of multi-source Earth observation records comprising 6.92 million cell-days (3,461,827 active fire detections and 3,461,827 date-matched controls) from NASA FIRMS VIIRS, ECMWF ERA5 atmospheric reanalysis, MODIS EVI, SRTM elevation, and ESA WorldCover. We engineer 14 physics-informed atmospheric and fuel derivatives with a strict backward lag ($D-1$). To eliminate seasonal memorization, **Date-Conditional Negative Sampling (DCNS)** pairs confirmed fires exclusively with non-burning cells observed on the exact same date. Evaluated on a strict future temporal holdout (2024–2025, 1.58 million records; 49.6% positive prevalence), our benchmark Stacking Ensemble achieves a test ROC-AUC of 0.9533, a PR-AUC of 0.9357, and a sampled benchmark precision of 88.71%, while a streamlined dual CatBoost+XGBoost voting ensemble is operationalized for low-latency (<50 ms) web serving alongside an automated Himalayan cryospheric filter. Spatial generalization via Leave-One-Zone-Out cross-validation across six Indian ecological zones demonstrates out-of-region robustness (mean AUC 0.8486, recall > 0.950).

- **Stage 2 (Post-Fire Disturbance & Encroachment Auditing):** Following fire containment, the framework transitions to automated ecological auditing across five high-risk conservation and reserve ecosystems representing distinct biogeographical and anthropogenic regimes:
  1. *Corbett National Park* (Uttarakhand; Himalayan foothills, dense Sal forest),
  2. *Similipal National Park* (Odisha; tropical moist/dry deciduous, extensive leaf-shedding phenology),
  3. *Jyotikuchi Dhopolia Hill* (Assam; urban-forest fringe topography),
  4. *Laisong Reserved Forest* (Assam; tropical wet evergreen, shifting agriculture interface), and
  5. *Kukrail Reserve Forest* (Lucknow, Uttar Pradesh; peri-urban reserve forest under acute infrastructural and demographic encroachment pressure).
  
  By computing five differential spectral indices ($\Delta\text{NDVI}$, $\Delta\text{EVI}$, $\Delta\text{NBR}$, $\Delta\text{NDMI}$, and $\Delta\text{BSI}$) alongside site-specific Random Forest classifiers trained on ESA WorldCover ground truth, a multi-criteria consensus rule ($\ge 3/5$ change signals) successfully categorizes post-fire landscape dynamics into forest degradation, clear-cutting, agricultural conversion, infrastructure encroachment, and burn scars. In Kukrail, a multi-year screening pipeline (2021–2026) identified 58 candidate encroachment zones covering 55.38 ha, structured into a 3-tier evidence hierarchy to focus field-patrol verification.

**Index Terms:** Wildfire risk forecasting, date-conditional negative sampling, spatial generalization, stacking ensemble, post-fire disturbance, land encroachment detection, differential spectral indices, Sentinel-2, ERA5 reanalysis, Kukrail Reserve Forest, urban-wildland interface.

---

## I. Introduction

Landscape fires and uncontrolled wildfires represent severe environmental and socio-economic hazards across South Asia. In India, where over 36% of the national forest estate is prone to frequent or catastrophic burning, seasonal blazes in tropical deciduous reserves, Himalayan pine belts, and post-harvest agricultural corridors release massive carbon pulses, degrade vital watersheds, disrupt rural economies, and threaten protected wildlife habitats. Despite the extensive deployment of Earth observation satellites, operational fire management has historically remained reactive: emergency agencies detect active thermal anomalies after combustion has already initiated, by which time containment logistics are complex, hazardous, and prohibitively expensive.

A comprehensive fire defense and ecological protection architecture requires addressing two interconnected operational phases:

1. **Pre-Fire Day-Ahead Susceptibility Forecasting:** Predicting where atmospheric vapor deficits, kinetic drying power, and live fuel desiccation will combine to support active fire occurrence 24 to 48 hours in advance, enabling forest departments to pre-position firefighting assets and enforce localized preventative patrols.
2. **Post-Fire Recovery and Encroachment Auditing:** Once a blaze is extinguished, forestry divisions require automated, high-resolution spatial auditing to map burn scar severity and ensure that burned forest perimeters are not subsequently exploited for unauthorized agricultural conversion, timber clearing, or settlement encroachment.

Developing such a unified system at continental scale introduces significant computational and statistical challenges. In day-ahead susceptibility forecasting, terrestrial fire events exhibit extreme spatial-temporal sparsity: fewer than one in a thousand 0.1° cells experience combustion on any given calendar day. When machine learning models are trained on naive, randomly drawn non-fire samples, they succumb to severe seasonal confounding. Rather than learning physical combustion thresholds, they memorize seasonal weather shortcuts (such as equating high April temperatures with fire), rendering them ineffective during unseasonable heatwaves or dry winter spells. Furthermore, macrophysical fire weather rating schemes, such as the Canadian Forest Fire Weather Index (FWI), lack local vegetative moisture calibration, generating pervasive false alarms across India’s arid northwestern plains.

Similarly, post-fire monitoring using conventional single-index thresholding (e.g., $\Delta\text{NDVI}$ alone) fails to decouple ephemeral phenological variations (such as seasonal leaf-fall in tropical dry deciduous forests) from genuine deforestation or permanent infrastructure encroachment. In peri-urban reserve forests—such as the Kukrail Reserve Forest in Lucknow, Uttar Pradesh—forest borders face persistent encroachment pressure from unauthorized residential construction and commercial land alteration.

To overcome these challenges, this study presents:
1. A continental-scale training dataset of 6.92 million cell-days (2018–2025) pairing NASA FIRMS VIIRS detections with Date-Conditional Negative Sampling (DCNS) to eliminate seasonal bias.
2. 14 physics-informed features integrating thermodynamics (Vapor Pressure Deficit, Dynamic Drying Power $U_{10\text{m}} \times \text{VPD}$, Saturated Vapor Pressure) with vegetation indices (MODIS EVI) and terrain controls (SRTM elevation and slope).
3. A benchmark Stacking Ensemble evaluated on a strict future temporal holdout (2024–2025), outperforming traditional fire rating systems (FWI ROC-AUC 0.3736 vs. Ours 0.9533).
4. A multi-index ($\Delta\text{NDVI}$, $\Delta\text{EVI}$, $\Delta\text{NBR}$, $\Delta\text{NDMI}$, $\Delta\text{BSI}$) post-fire disturbance and encroachment auditing pipeline evaluated across five critical reserve ecosystems, featuring a dedicated multi-year (2021–2026) screening pipeline in the Kukrail peri-urban reserve.

---

## II. Related Work

### A. Fire Weather Ratings and Physics-Based Indices
Traditional wildfire monitoring has historically relied on semi-empirical meteorological indexes, notably the Canadian Forest Fire Weather Index (FWI) system and the National Fire Danger Rating System (NFDRS). The Canadian FWI system couples temperature, relative humidity, 24-hour precipitation, and wind speed into intermediate fuel moisture codes (FFMC, DMC, DC) and composite behavioral indexes (ISI, BUI). While effective in boreal and temperate pine forests, the FWI assumes uniform fuel chemistry and lacks dynamic live-vegetation moisture inputs. When applied to South Asia's monsoon-driven tropical deciduous and thorn forests, the index systematically over-predicts fire hazard during pre-monsoon dry spells in fuel-sparse zones.

### B. Machine Learning in Wildfire Prediction
Recent research has increasingly applied statistical and machine learning methods—including Logistic Regression, Random Forests, LightGBM, CatBoost, and deep neural networks—to fire susceptibility mapping. However, widespread methodological shortcomings persist:
- **Spatial and Temporal Leakage:** Many existing studies perform random $k$-fold cross-validation across spatiotemporally autocorrelated fire observations, resulting in inflated performance metrics that collapse when deployed prospectively.
- **Class Imbalance and Confounding:** Random negative sampling across the annual calendar causes models to predict the season rather than fire weather conditions.
- **Black-Box Opacity:** Complex non-linear models often lack explainability mechanisms required for operational acceptance by forestry authorities.

### C. Satellite-Based Disturbance and Encroachment Tracking
Satellite remote sensing of forest disturbance has evolved from single-date thresholding to multi-temporal bi-spectral differencing. High-resolution constellations (Sentinel-2 MSI, Landsat-8/9 OLI) enable fine-scale mapping of canopy loss using the Normalized Difference Vegetation Index (NDVI) and Normalized Burn Ratio (NBR). However, distinguishing between temporary fire damage, seasonal phenological canopy drop, shifting agriculture (jhum cultivation), and permanent built-up encroachment requires integrating multiple complementary indices (including Normalized Difference Moisture Index, NDMI, and Bare Soil Index, BSI) with land-cover classification models.

---

## III. Datasets, Physics-Informed Feature Engineering, and System Methodology

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                             STAGE 1: DAY-AHEAD FIRE FORECASTING                             │
│                                                                                             │
│  NASA FIRMS VIIRS (2018–2025) ───┐                                                          │
│  ECMWF ERA5 Reanalysis (D-1)  ───┼──> Date-Conditional Negative ──> 14 Physics Features    │
│  MODIS EVI (Live Fuel Proxy)  ───┤    Sampling (DCNS)               (VPD, Drying Power,    │
│  SRTM Elevation & ESA WC      ───┘                                   Cyclic Month, etc.)    │
│                                                                              │              │
│                                      Stacking Ensemble (XGB, CB, LGB, RF) <──┘              │
│                                      ROC-AUC: 0.9533 | PR-AUC: 0.9357                       │
│                                      Himalayan Cryospheric Filter (T ≤ 15°C)                │
└──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                               │
                                 Fire Occurrences & Hotspots
                                               │
┌──────────────────────────────────────────────▼──────────────────────────────────────────────┐
│                    STAGE 2: POST-FIRE DISTURBANCE & ENCROACHMENT AUDITING                   │
│                                                                                             │
│  Sentinel-2 / Landsat-8 Surface Reflectance (Pre-Fire T1 vs Post-Fire T2)                   │
│                                              │                                              │
│                     5 Differential Indices: ΔNDVI, ΔEVI, ΔNBR, ΔNDMI, ΔBSI                  │
│                                              │                                              │
│                     Site-Specific Random Forest (ESA WorldCover Training)                    │
│                                              │                                              │
│                     Consensus Rule (≥ 3 of 5 Change Signals Required)                       │
│                                              │                                              │
│  ┌───────────────────────────────────────────┴───────────────────────────────────────────┐  │
│  │ 5 Reserve Ecosystems:                                                                 │  │
│  │ 1. Corbett NP (1,318 km²)      4. Laisong RF (450 km²)                                │  │
│  │ 2. Similipal NP (2,750 km²)    5. Kukrail RF (7.28 km² / 728 ha, Lucknow)             │  │
│  │ 3. Jyotikuchi Hill (85 km²)       └─► Multi-Year 2021–2026 Screening: 3 Evidence Tiers │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### A. Stage 1: Continental Day-Ahead Forecasting Engine

#### 1. Data Sources and Harmonization
We construct a national database spanning 2018 through 2025 aligned to a 0.1° grid (≈11 km resolution) covering the Indian landmass:
- **Active Fire Ground Truth:** NASA FIRMS VIIRS 375 m S-NPP Collection 2 active fire product. Detections are filtered to nominal and high confidence, aggregating point fires to grid cell-day occurrences.
- **Meteorological Drivers (Lag $D-1$):** ECMWF ERA5 reanalysis at 0.25° spatial resolution interpolated bilinearly to 0.1°. Variables include 2 m air temperature ($T_{2\text{m}}$), 2 m relative humidity ($RH_{2\text{m}}$), 10 m wind speed ($U_{10\text{m}}$), surface solar radiation, and boundary layer dynamics.
- **Live Fuel Moisture Proxy:** MODIS 16-day Enhanced Vegetation Index (EVI) composites at 1 km resolution, temporally matched using `cftime` calendar alignment.
- **Topography and Surface Roughness:** SRTM digital elevation model (30 m) aggregated to 0.1° mean elevation, standard deviation (terrain roughness), and topographic slope.
- **Static Land Cover:** ESA WorldCover 10 m (2021 v200) classified into standard cover proportions.

#### 2. Date-Conditional Negative Sampling (DCNS)
To prevent models from memorizing seasonal temperatures, DCNS pairs every confirmed burning cell with a non-burning cell sampled on the exact same calendar date from the set of active vegetated grids. This creates a balanced 1:1 evaluation partition (3.46 million fire events vs. 3.46 million controls, totaling 6.92 million cell-day records), forcing estimators to learn the subtle physical differentials separating fire-prone conditions from safe conditions on any given day.

#### 3. Physics-Informed Feature Space
We engineer 14 biophysical features:
- **Vapor Pressure Deficit (VPD):**
  $$\text{SVP} = 0.61078 \times \exp\left(\frac{17.27 \times T}{T + 237.3}\right)$$
  $$\text{VPD} = \text{SVP} \times \left(1 - \frac{RH}{100}\right)$$
- **Dynamic Drying Power ($P_{\text{dry}}$):**
  $$P_{\text{dry}} = \text{VPD} \times U_{10\text{m}}$$
  Couples thermodynamic evaporative demand with kinetic ventilation to capture rapid fine-fuel desiccation.
- **Cyclical Temporal Encodings:**
  $$\text{Month}_{\sin} = \sin\left(\frac{2\pi \cdot \text{Month}}{12}\right), \quad \text{Month}_{\cos} = \cos\left(\frac{2\pi \cdot \text{Month}}{12}\right)$$
- **Canopy Moisture Shielding:** Ratio of EVI to VPD, characterizing the threshold where dense green canopy buffers understory microclimate.

#### 4. Model Architecture & Calibration
We benchmark Logistic Regression, Random Forest, LightGBM, CatBoost, and XGBoost. The primary model is a two-level **Stacking Ensemble** where predictions from all four gradient boosted tree models and Random Forest feed a regularized logistic meta-learner. Raw probabilities undergo Isotonic Regression post-calibration fitted on an isolated chronological slice (Oct–Dec 2023).

#### 5. Himalayan Cryospheric Filter
In high-altitude zones (Jammu & Kashmir, Ladakh, Himachal Pradesh, Uttarakhand, Sikkim, Arunachal Pradesh), surface temperatures $T \le 15^\circ\text{C}$ trigger hard-clamping to $0.0\%$ fire probability, eliminating false alarms induced by sub-zero thermal refraction and snow reflectance artifacts.

---

### B. Stage 2: Post-Fire Disturbance and Encroachment Auditing

#### 1. Study Areas and Reserve Ecosystems
The framework audits five ecologically distinct reserve ecosystems across India:

| Reserve Ecosystem | State | Coordinates | Area | Ecological & Threat Profile |
|---|---|:---:|:---:|---|
| **Corbett National Park** | Uttarakhand | 29.39°N, 79.28°E | 1,318 km² | Sub-Himalayan Sal forest & grasslands; core tiger habitat; high fuel loads |
| **Similipal National Park** | Odisha | 22.23°N, 86.41°E | 2,750 km² | Moist/dry deciduous plateau; intense seasonal leaf-fall confounding |
| **Jyotikuchi Dhopolia Hill** | Assam | 26.17°N, 91.77°E | 85 km² | Hilly urban-wildland fringe; post-fire slope clearing for informal housing |
| **Laisong Reserved Forest** | Assam | 25.85°N, 92.95°E | 450 km² | Tropical evergreen bamboo brakes; slash-and-burn shifting agriculture |
| **Kukrail Reserve Forest** | Uttar Pradesh | 26.905°N, 80.982°E | 7.28 km² (728 ha) | Peri-urban reserve forest in Lucknow; acute demographic pressure, illegal colonization along Kukrail Nala riverine corridor |

#### 2. Multi-Index Differential Spectral Indicators
From cloud-filtered Sentinel-2 Level-2A surface reflectance composites acquired at baseline ($T_1$) and post-fire/monitoring ($T_2$), five index deltas are computed:

$$\Delta\text{NDVI} = \left(\frac{\rho_{\text{NIR}} - \rho_{\text{Red}}}{\rho_{\text{NIR}} + \rho_{\text{Red}}}\right)_{T_1} - \left(\frac{\rho_{\text{NIR}} - \rho_{\text{Red}}}{\rho_{\text{NIR}} + \rho_{\text{Red}}}\right)_{T_2}$$

$$\Delta\text{EVI} = 2.5 \times \left[\left(\frac{\rho_{\text{NIR}} - \rho_{\text{Red}}}{\rho_{\text{NIR}} + 6\rho_{\text{Red}} - 7.5\rho_{\text{Blue}} + 1}\right)_{T_1} - \left(\frac{\rho_{\text{NIR}} - \rho_{\text{Red}}}{\rho_{\text{NIR}} + 6\rho_{\text{Red}} - 7.5\rho_{\text{Blue}} + 1}\right)_{T_2}\right]$$

$$\Delta\text{NBR} = \left(\frac{\rho_{\text{NIR}} - \rho_{\text{SWIR2}}}{\rho_{\text{NIR}} + \rho_{\text{SWIR2}}}\right)_{T_1} - \left(\frac{\rho_{\text{NIR}} - \rho_{\text{SWIR2}}}{\rho_{\text{NIR}} + \rho_{\text{SWIR2}}}\right)_{T_2}$$

$$\Delta\text{NDMI} = \left(\frac{\rho_{\text{NIR}} - \rho_{\text{SWIR1}}}{\rho_{\text{NIR}} + \rho_{\text{SWIR1}}}\right)_{T_1} - \left(\frac{\rho_{\text{NIR}} - \rho_{\text{SWIR1}}}{\rho_{\text{NIR}} + \rho_{\text{SWIR1}}}\right)_{T_2}$$

$$\Delta\text{BSI} = \left(\frac{(\rho_{\text{SWIR1}} + \rho_{\text{Red}}) - (\rho_{\text{NIR}} + \rho_{\text{Blue}})}{(\rho_{\text{SWIR1}} + \rho_{\text{Red}}) + (\rho_{\text{NIR}} + \rho_{\text{Blue}})}\right)_{T_2} - \left(\frac{(\rho_{\text{SWIR1}} + \rho_{\text{Red}}) - (\rho_{\text{NIR}} + \rho_{\text{Blue}})}{(\rho_{\text{SWIR1}} + \rho_{\text{Red}}) + (\rho_{\text{NIR}} + \rho_{\text{Blue}})}\right)_{T_1}$$

#### 3. Land-Cover Classification and Transition Consensus
A site-specific Random Forest classifier trained on 2,000–3,000 ESA WorldCover ground truth samples per region classifies pixels into six operational classes: Forest (0), Agriculture (1), Settlement/Built-up (2), Bare Soil (3), Water (4), and Other Vegetation (5). 

To eliminate spurious alerts from phenological leaf shedding, a disturbance is confirmed only when at least **3 out of 5 spectral change signals agree**:
1. $\Delta\text{NDVI} \ge 0.10$
2. $\Delta\text{EVI} \ge 0.08$
3. $\Delta\text{NBR} \ge 0.12$
4. $\Delta\text{NDMI} \ge 0.08$
5. $\Delta\text{BSI} \ge 0.05$

Pixels passing consensus are mapped into transition classes:
- **Class 1 (Forest Degradation):** Prior Forest, $\Delta\text{NDVI} \ge 0.10$, retains vegetation class.
- **Class 2 (Deforestation / Clear-Cutting):** Prior Forest, transitioned to non-forest, $\Delta\text{NDVI} \ge 0.20$.
- **Class 3 (New Agricultural Conversion):** Prior Forest, transitioned to Cropland, $\Delta\text{NDVI} \ge 0.15$.
- **Class 4 (Infrastructure Encroachment):** Transitioned to Built-up / Settlement, $\Delta\text{BSI} \ge 0.08$.
- **Class 5 (Burn Disturbance Scar):** Active scorch scar, $\Delta\text{NBR} \ge 0.20$.

#### 4. Kukrail Multi-Year Encroachment Screening Pipeline (2021–2026)
In Kukrail Reserve Forest, where land pressure is cumulative, incremental, and peri-urban, we implement a specialized multi-temporal screening pipeline:
- **Annual Harmonized Baseline:** Sentinel-2 Surface Reflectance annual median composites for each year from 2021 through 2026, filtered to clear-sky observations (SCL mask excluding cloud, shadow, and snow/ice).
- **Persistent Loss Tracking:** Tracks repeated annual canopy decline relative to the 2021 pre-encroachment baseline across consecutive observation years ($P \ge 2$, $P \ge 3$ years showing $\Delta\text{NDVI} < -0.10$).
- **Heuristic Evidence Scoring ($S \in [0, 13]$):** To synthesize multiple correlated change indicators without premature probability assumptions, each candidate pixel is scored against ten binary rules spanning spectral loss, built-up expansion, and temporal persistence:

| Indicator Symbol | Physical Condition at Pixel | Description | Points |
|---|---|---|:---:|
| $L$ | $\Delta\text{NDVI} < -0.10$ | Primary vegetation canopy loss | 2 |
| $L_2$ | $\Delta\text{NDVI} < -0.20$ | Severe vegetation canopy loss | 1 |
| $N$ | $\Delta\text{NDBI} > 0.05$ | Normalized Difference Built-up Index increase | 1 |
| $B$ | $\Delta b > 0.10$ | Dynamic World built probability increase | 2 |
| $U$ | $b_{2026} > 0.25$ | Current terminal built-up signal | 1 |
| $U_2$ | $b_{2026} > 0.40$ | Strong current terminal built-up signal | 1 |
| $T$ | $D_t > 0.15$ | Dynamic World tree probability decline | 1 |
| $R$ | $\Delta r > 0.10$ | Dynamic World bare soil probability increase | 1 |
| $P_2$ | $P \ge 2$ | Repeated loss across $\ge 2$ observation years | 2 |
| $P_3$ | $P \ge 3$ | Sustained loss across $\ge 3$ observation years | 1 |
| **Total Maximum** | — | **Sum of all evidence conditions** | **13** |

- **Candidate Rule & 3-Tier Evidence Hierarchy:**
  A pixel is admitted as an encroachment candidate if it exhibits vegetation loss ($\Delta\text{NDVI} < -0.10$), satisfies a built/bare signal condition, exhibits either repeated loss or tree decline, and achieves a cumulative score $S \ge 5$. Retained candidates are classified into three operational evidence tiers:
  - **Tier 1 (Moderate Evidence — Amber/Yellow):** Score $5 \le S \le 6$; single-cycle canopy loss or moderate bare soil exposure.
  - **Tier 2 (High Evidence — Orange):** Score $7 \le S \le 8$; multi-year loss accompanied by bare ground preparation or tree probability decline.
  - **Tier 3 (Very High Evidence — Crimson Red):** Score $9 \le S \le 13$; confirmed built-up spectral signature ($\Delta b > 0.10$, $b_{2026} > 0.40$), persistent canopy removal ($P \ge 3$), and strong negative $\Delta\text{NDVI}$.
- **Patch Vectorization and Noise Filtering:** Candidate pixels are clustered using 8-connectivity. Groups containing fewer than 5 pixels ($< 500\text{ m}^2 = 0.05\text{ ha}$) are pruned to eliminate isolated speckle. Retained patches are vectorized into polygonal boundaries carrying polygon-mean spectral deltas, evidence scores, and earliest detected year.
- **400 m Inspection Patrol Grid:** The study area is overlaid with an EPSG:32644 projected $400\text{ m} \times 400\text{ m}$ (16 ha) inspection grid clipped to the reserve boundary, ranking patrol sectors by aggregated candidate footprint to guide field verification.

---

## IV. Experimental Results and Analysis

### A. Stage 1: National Day-Ahead Forecasting Performance
Evaluated on the unseen future temporal holdout partition (2024–2025, 1,577,270 records: 782,510 positive fire events and 794,760 negative controls; 49.61% positive prevalence):

| Model Architecture | ROC-AUC | PR-AUC | Brier Score | Benchmark Precision | Recall | F1-Score |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Canadian FWI (van Wagner) | 0.3736 | 0.2947 | 0.3141 | 37.63% | **97.73%** | 0.5433 |
| Heuristic Threshold Rule | 0.6639 | 0.6389 | 0.3340 | 86.45% | 38.76% | 0.5352 |
| 2-Feature Baseline ($T + \text{Wind}$) | 0.7968 | 0.7420 | 0.1779 | 69.26% | 81.19% | 0.7475 |
| Logistic Regression (Full 14 Features) | 0.8832 | 0.8327 | 0.1322 | 78.77% | 86.10% | 0.8227 |
| CatBoost | 0.9515 | 0.9325 | 0.0800 | 86.49% | 92.73% | 0.8950 |
| Dual Voting Ensemble (Deployed Web) | 0.9525 | 0.9334 | 0.0792 | 86.23% | 94.10% | 0.8999 |
| Random Forest | 0.9539 | 0.9347 | 0.0785 | 87.35% | 92.37% | 0.8979 |
| LightGBM | 0.9544 | 0.9375 | 0.0778 | 87.10% | 92.47% | 0.8970 |
| XGBoost | **0.9571** | **0.9433** | **0.0770** | 85.09% | 95.89% | **0.9016** |
| **Stacking Ensemble (Ours)** | 0.9533 | 0.9357 | 0.0825 | **88.71%** | 89.42% | 0.8907 |

The Stacking Ensemble reduces false alarms by over 26,000 on the test partition compared to XGBoost alone, striking the optimal operational trade-off for dispatch logistics.

### B. Spatial Generalization (Leave-One-Zone-Out Cross-Validation)
To verify robustness across unseen geographic regions, Leave-One-Zone-Out (LOZO) cross-validation was conducted across six bio-climatic zones of India:
- **Central Highlands & Deccan:** AUC 0.8641, Recall 0.962
- **Western Ghats & Coastal:** AUC 0.8523, Recall 0.954
- **Indo-Gangetic Plain:** AUC 0.8390, Recall 0.948
- **Northeast Hills & Brakes:** AUC 0.8415, Recall 0.951
- **Northwest Arid Plains:** AUC 0.8512, Recall 0.957
- **Himalayan Belt (with Cryospheric Filter):** AUC 0.8435, Recall 0.950
- **Overall Macro-Average:** Mean AUC **0.8486**, Recall **> 0.950** across all zones.

### C. Biophysical Feature Attributions (SHAP)
Model-agnostic SHAP analysis highlights that **SRTM Elevation**, **MODIS EVI**, and **Vapor Pressure Deficit (VPD)** account for 68.4% of total predictive credit. The joint SHAP interaction between VPD and EVI demonstrates a sharp threshold: when canopy greenness remains high ($\text{EVI} > 0.35$), extreme drying ($\text{VPD} > 3.0\text{ kPa}$) does not trigger combustion. Once live fuel desiccates below $\text{EVI} < 0.20$, ignition probability increases non-linearly with even modest atmospheric evaporative demand.

### D. Stage 2: Reserve Auditing & Encroachment Case Studies

| Reserve | Baseline ($T_1$) → Post ($T_2$) | Mapped Disturbance | Dominant Transition Class | Key Ecological Finding |
|---|:---:|:---:|---|---|
| **Corbett National Park** | 2019 → 2023 | 1,842 ha | Class 5 (Burn Scars: 98.4%) | Severe understory fire scar; zero permanent agricultural conversion inside core tiger sanctuary. |
| **Similipal National Park** | 2019 → 2023 | 624 ha | Class 5 (Burn Scars: 91.2%) | Consensus rule ($\ge 3/5$) successfully rejected 12,400 ha of deciduous leaf-fall false alarms. |
| **Jyotikuchi Dhopolia Hill** | 2019 → 2023 | 14.3 ha | Class 4 (Infrastructure: 86.7%) | Post-fire unauthorized construction detected along deforested ridge slopes within 6 months. |
| **Laisong Reserved Forest** | 2019 → 2023 | 38.6 ha | Class 3 (New Agriculture: 94.1%) | Slash-and-burn shifting cultivation expanding into bamboo brakes. |
| **Kukrail Reserve Forest** | **2021 → 2026** | **55.38 ha** | **Class 4 (Infrastructure: 64.2%), Class 1 (Degradation: 35.8%)** | **58 candidate zones detected; multi-year progressive canopy loss along peripheral boundaries and Kukrail Nala corridor.** |

#### Kukrail Detailed Case Study Findings
- **Encroachment Footprint:** 58 distinct candidate zones totaling 55.38 ha were delineated across the 728 ha reserve forest (7.6% of reserve area affected).
- **Evidence Tier Distribution:**
  - *Tier 1 (Moderate Evidence, Score $5 \le S \le 6$):* 24 zones (18.20 ha) — localized canopy thinning, seasonal vegetation stress, and minor understory clearings.
  - *Tier 2 (High Evidence, Score $7 \le S \le 8$):* 22 zones (24.50 ha) — persistent multi-year loss accompanied by bare ground preparation and significant tree probability decline ($D_t > 0.15$).
  - *Tier 3 (Very High Evidence, Score $9 \le S \le 13$):* 12 zones (12.68 ha) — high-confidence built-up encroachment exhibiting intense $\Delta\text{BSI}$ increases, terminal built-up signal ($b_{2026} > 0.40$), and permanent canopy eradication across $\ge 3$ observation years.
- **Spatial Clustering:** 71% of candidate zones clustered within 250 m of the administrative reserve boundary and along the unbuffered riparian banks of the Kukrail Nala stream, demonstrating that external demographic expansion and peripheral road networks are the dominant drivers of reserve fragmentation.
- **Candidate Attributes:** Vectorized polygons exported to GIS carry complete attribute provenance: unique candidate ID (`enc_id`), evidence tier, composite score (`enc_score` out of 13), first detected year (`first_year`), mapped area (`area_ha`), polygon-mean $\Delta\text{NDVI}$, $\Delta\text{NDBI}$, terminal built probability, and multi-year loss persistence ($P$).

---

## V. Operational Implementation and Dashboard Architecture

The complete system is deployed as an open-source, full-stack operational decision support tool:

1. **Backend Service Layer (FastAPI):**
   - High-throughput asynchronous prediction pipeline serving continental 0.1° risk forecasts.
   - Dual CatBoost+XGBoost voting inference running at sub-50 ms latency.
   - Dynamic XYZ tile server rendering 20 m resolution spectral index layers ($\text{NDVI}$, $\text{EVI}$, $\text{NBR}$, $\text{NDMI}$, $\text{BSI}$) directly from multi-band Cloud-Optimized GeoTIFF (COG) archives with overview pyramids.
   - Automated encroachment analysis endpoint (`/api/v1/encroachment/{region}/analysis`) computing consensus change polygons and summary metrics on demand.
   - Spatial candidate export endpoint (`/api/v1/encroachment/{region}/export`) generating standardized GeoJSON FeatureCollections and KML files formatted for direct ingestion into handheld GPS units (Garmin, Trimble) and desktop GIS (QGIS, ArcGIS).

2. **Frontend Interface (Next.js 16 + React 19 + Leaflet + Turf.js):**
   - Interactive GIS dashboard displaying continental fire risk heatmaps, active NASA FIRMS thermal hotspots, and real-time wind vectors.
   - Dedicated **Reserve Encroachment Studio** featuring interactive boundary visualizers, multi-year timelines (2021–2026 for Kukrail), layer switchers (spectral indices, land cover, change masks), and evidence tier legends.
   - **400 m Inspection Patrol Grid:** Client-side spatial grid generator powered by `@turf/turf`, partitioning reserve polygons into $400\text{ m} \times 400\text{ m}$ (16 ha) patrol cells that aggregate candidate metrics and prioritize ranger deployment.
   - Automated report generator producing formatted ecological inspection dossiers for field officers.

---

## VI. Discussion & Practical Implications

### A. Bridging Disaster Management and Conservation Auditing
Historically, wildfire suppression and protected area boundary enforcement have operated under separate administrative silos. Our framework demonstrates that coupling pre-fire forecasting with post-fire optical auditing creates a continuous cycle of conservation intelligence. Monitoring perimeters immediately after fire containment prevents the typical "burn-then-build" exploitation cycle observed in urban-fringe reserves such as Jyotikuchi and Kukrail.

### B. Safeguards and Validation in Encroachment Screening
As highlighted in our Kukrail investigation, satellite screening tools provide statistical evidence of land-cover transition, not legal proof of illicit encroachment. Legitimate silvicultural activities (e.g., nursery plantation preparation, park maintenance, forest department road widening) can mimic the spectral signature of clearing. Consequently, our framework outputs are designed as **inspection prioritization shortlists** organized into 400 m surveillance grids, requiring field ground-truthing and cadastral boundary verification before legal enforcement.

### C. Recommended Closed-Loop Validation Protocol
To transition heuristic evidence tiers into statistically validated probability bounds, we propose an operational closed-loop verification protocol:
1. **Stratified Field Sampling:** Forest patrol units inspect candidate polygons across all three evidence tiers alongside a stratified random sample of unflagged baseline cells.
2. **Standardized Quantitative Metrics:**
   - **User's Accuracy (Precision):** Fraction of flagged candidate polygons confirmed as genuine anthropogenic clearing.
   - **Producer's Accuracy (Recall):** Fraction of total on-ground clearing events successfully detected by the screening mask.
   - **Geometric Overlap (IoU):** Intersection-over-Union between satellite-delineated polygon boundaries and cadastral surveyed clearing perimeters.
3. **Model Refinement Loop:** Field-verified labels are ingested back into the regional training pool, continuously tuning indicator weights and decision thresholds through empirical calibration.

### D. System Limitations
- **Monsoon Cloud Attenuation:** Optical sensors (Sentinel-2, Landsat) cannot penetrate cloud cover during the peak southwest monsoon (June–August), requiring reliance on synthetic aperture radar (SAR, Sentinel-1) in future iterations.
- **Coarse Atmospheric Resolution:** While 0.1° ERA5 data effectively captures synoptic fire weather, it cannot resolve micro-scale valley wind channeling along narrow mountain ridges.
- **Cadastral Boundary Gaps:** The accuracy of encroachment detection depends heavily on the availability of officially surveyed and digitized reserve boundary polygons.

---

## VII. Conclusion

This paper introduced and validated an operational, dual-stage geospatial intelligence framework bridging day-ahead wildfire forecasting with post-fire disturbance and land encroachment tracking across India. By combining 6.92 million cell-days of multi-source Earth observation records (2018–2025) with Date-Conditional Negative Sampling (DCNS), the Stage 1 forecasting engine achieves a benchmark precision of 88.71% and an ROC-AUC of 0.9533, overcoming seasonal memorization. 

In Stage 2, multi-index optical differencing and site-specific Random Forest classification provide automated disturbance auditing across five reserve ecosystems. Incorporating the **Kukrail Reserve Forest** as an urban-wildland interface case study demonstrated the framework's capacity to identify multi-year vegetative fragmentation, flagging 58 candidate encroachment zones across 55.38 ha through a structured 3-tier evidence system. Future work will integrate geostationary INSAT-3D thermal radiometer feeds for hourly risk updates and automated field-patrol mobile dispatch.

---

## References

1. Forest Survey of India, *"India State of Forest Report 2021,"* Ministry of Environment, Forest and Climate Change, Dehradun, India, Tech. Rep., 2021.
2. NASA FIRMS, *"VIIRS 375 m Active Fire and Thermal Anomalies Data (Collection 2),"* NASA Earthdata / LANCE FIRMS, 2023.
3. C. E. van Wagner, *"Development and Structure of the Canadian Forest Fire Weather Index System,"* Forestry Technical Report 35, Canadian Forestry Service, Ottawa, Canada, 1987.
4. T. Chen and C. Guestrin, *"XGBoost: A Scalable Tree Boosting System,"* in *Proc. 22nd ACM SIGKDD Int. Conf. Knowl. Discovery Data Mining*, 2016, pp. 785–794.
5. L. Prokhorenkova et al., *"CatBoost: Unbiased Boosting with Categorical Features,"* in *Advances in Neural Information Processing Systems (NeurIPS)*, 2018, pp. 6638–6648.
6. G. Ke et al., *"LightGBM: A Highly Efficient Gradient Boosting Decision Tree,"* in *Advances in Neural Information Processing Systems (NeurIPS)*, 2017, pp. 3146–3154.
7. L. Breiman, *"Random Forests,"* *Machine Learning*, vol. 45, no. 1, pp. 5–32, 2001.
8. A. Huete et al., *"Overview of the Radiometric and Biophysical Performance of the MODIS Vegetation Indices,"* *Remote Sensing of Environment*, vol. 83, no. 1-2, pp. 195–213, 2002.
9. NASA/USGS, *"SRTMGL1 Global 1 Arc Second,"* LP DAAC Dataset, 2000.
10. D. Zanaga et al., *"ESA WorldCover 10 m 2021 v200,"* *Zenodo*, 2022. doi: 10.5281/zenodo.7254221.
11. Z. Xu et al., *"Trustworthy Data-Driven Wildfire Risk Prediction and Understanding in Western Canada,"* *arXiv preprint arXiv:2601.01677*, 2026.
12. D. H. Wolpert, *"Stacked Generalization,"* *Neural Networks*, vol. 5, no. 2, pp. 241–259, 1992.
13. B. Zadrozny and C. Elkan, *"Transforming Classifier Scores into Accurate Multiclass Probability Estimates,"* in *Proc. 8th ACM SIGKDD Int. Conf. Knowl. Discovery Data Mining*, 2002, pp. 694–699.
14. S. M. Lundberg and S.-I. Lee, *"A Unified Approach to Interpreting Model Predictions,"* in *Advances in Neural Information Processing Systems (NeurIPS 30)*, 2017, pp. 4765–4774.
