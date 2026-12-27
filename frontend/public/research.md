# I. ABSTRACT

This study asks a simple question: using the weather of the day before, the greenness of the vegetation and the height of the land, can a computer model tell which parts of India will show a satellite-detected fire on a given day?

We built a dataset of **1,833,154 grid-cell-days** over **mainland India** from **2018 to 2025**. Half of the rows are cells where NASA's VIIRS satellite saw a fire (916,577 rows). The other half are cells from the **same date** that had no fire and were not next to one. We call this way of choosing non-fire cells **date-conditional negative sampling (DCNS)**.

Six models were trained on 2018–2022 and tested on 2024–2025, years that were not used to train, adjust or choose them. The best model, a **Forward Stack** (a combination of five models), reaches a **ROC-AUC of 0.8403** (95% range 0.8206–0.8570). It is only slightly better than LightGBM (+0.0011).

Three findings matter most:

1. **Where you pick non-fire cells changes the score a lot.** An earlier version picked them from a rectangular box around India, and 64.4% of them fell outside India (cold, high mountains). That made the task look easier: the Forward Stack scored 0.9132 there, against 0.8403 on the corrected India area.
2. **Picking non-fire cells from the same date (DCNS) keeps one alarm level working in every season.** With randomly picked non-fire cells, the model caught only 2.4% of July–September fires at the usual cut-off; with DCNS it caught 77.1%, but it also raised more false alarms in those months (28.3% of non-fire cells against 0.2%).
3. **The model is weaker in regions it has never seen.** When a whole zone is hidden during training, the score drops in all six zones.

**Keywords:** satellite fire detection, India, NASA FIRMS, VIIRS, machine learning, negative sampling, temporal validation, spatial validation

---

# II. WHAT THE STUDY DOES AND DOES NOT CLAIM

The target is **satellite-detected fire activity**, not confirmed forest fires. VIIRS records every hot spot: forest fires, scrub burning and crop-residue burning. A cell with no detection may still have had a fire hidden by cloud, smoke or tree cover.

**What the study offers**

- A benchmark on a checked India boundary, with a record of how every non-fire cell was chosen, date by date.
- A fair comparison of two ways of choosing non-fire cells (DCNS and random).
- Testing in time order, with error ranges and a check of how well scores match real fire shares.
- A test of whether the model works in regions it has not seen (leave-one-zone-out).

**What it does not claim**

- It is **not** a live forecast. It uses past weather records (ERA5), not forecasts.
- A non-fire cell is **not** proof that no fire happened.
- It does not show that the model works equally well everywhere in India.

---

# III. DATA

## 3.1 Study area

India is split into 0.25° grid cells (about 28 km wide). A cell is kept if its centre lies inside, or within one cell of, the **Natural Earth 1:10m outline of mainland India**, and if it is not permanent water. Of 11,411 cells in the old rectangular box, **4,744 cells** remain. Islands such as the Andamans are not included.

## 3.2 Data sources

| Source | What it gives | How it is joined |
|--------|---------------|------------------|
| NASA FIRMS VIIRS (Suomi-NPP) | Fire detections, 375 m | Fire on day D (nominal or high confidence, at least 1 MW) |
| ERA5 reanalysis | Temperature, humidity, wind | Day before (D−1), 12:00 UTC |
| MODIS MOD13A3 | Vegetation greenness (EVI) | Month before (M−1), nearest pixel |
| SRTM | Elevation | Fixed, pixel at the cell centre |
| ESA WorldCover 2021 | Land cover | Water mask and one extra model only |

## 3.3 Choosing the non-fire cells (DCNS)

For every fire cell on a date, exactly **one** non-fire cell is picked from the **same date**. It must be inside the study area, have all its data, and be **more than one cell away from any detection** that day (even weak ones). So every date, and every part of the data, is exactly 50% fire and 50% non-fire.

Of 2,891 calendar days, 2,851 have data. 39 of the 40 missing days have no usable satellite data. One day (27 March 2021) was dropped because there were not enough non-fire cells for a 1:1 match; this rule was fixed before any model was trained.

## 3.4 The nine inputs

Month (as sine and cosine), temperature, humidity, wind speed, **air dryness (VPD)**, VPD × wind, vegetation greenness (EVI) and elevation. Latitude and longitude are **not** used, so the model cannot simply memorise places.

---

# IV. HOW THE MODELS WERE TESTED

## 4.1 Time-ordered split

| Stage | Dates | Rows |
|-------|-------|------|
| Training | Feb 2018 – Dec 2022 | 1,087,416 |
| Choosing the best model | Jan – Sep 2023 | 190,260 |
| Adjusting scores and cut-offs | Oct – Dec 2023 | 54,416 |
| Final test | Jan 2024 – Dec 2025 | 501,062 |

The models: Logistic Regression, Random Forest, XGBoost, LightGBM, CatBoost and the **Forward Stack**, which combines the first five. The Forward Stack was picked because it had the best score on the 2023 validation data (0.8346), before the test was run.

## 4.2 Error ranges

Ranges are 95% intervals from a bootstrap that resamples whole months of the 24 test months (2,000 repeats). With only 24 months, they should be read as approximate.

---

# V. RESULTS

## 5.1 Main test, 2024–2025

| Model | ROC-AUC | Recall | False alarms |
|-------|---------|--------|--------------|
| **Forward Stack** | **0.8403** | 0.8824 | 0.3912 |
| LightGBM | 0.8392 | 0.9080 | 0.4375 |
| XGBoost | 0.8326 | 0.8799 | 0.4005 |
| Random Forest | 0.8317 | 0.8882 | 0.4187 |
| CatBoost | 0.8213 | 0.8950 | 0.4468 |
| Logistic Regression | 0.6783 | 0.9846 | 0.8198 |

At its chosen cut-off (0.3821), the Forward Stack caught **221,075** fires, missed **29,456**, raised **98,011** false alarms and correctly left **152,520** non-fire cells quiet. Precision was 0.6928 and F1 0.7762. This precision holds only for the test sample, where half of the cells are fires. Weighted to the real share of fires, it falls to **0.1887**.

With a stricter cut-off (0.7644), 84.8% of alarms were real fires, but only 47.5% of fires were caught.

The tree models are close to each other: the Forward Stack beats LightGBM by only **+0.0011** ROC-AUC. The gain from combining models is small.

## 5.2 Do the scores match real fire shares?

After adjusting on late-2023 data, the average gap between predicted and actual fire share fell from 0.0220 to 0.0119. This only holds for the 50/50 test sample. **In real life fires are much rarer**, so a score of 70% is not a 70% chance of fire.

Month by month, ROC-AUC ranged from 0.7725 (June 2025) to 0.8997 (March 2025).

## 5.3 Same-date versus random non-fire cells

The same XGBoost was trained twice, once with DCNS non-fire cells and once with randomly chosen ones.

| | DCNS | Random |
|---|---|---|
| ROC-AUC, all months | 0.8349 | 0.7993 |
| False alarms, all months | 0.2921 | 0.3947 |
| Fires caught, July–September | 0.7709 | 0.0236 |
| False alarms, July–September | 0.2826 | 0.0015 |
| ROC-AUC, July–September | 0.8167 | 0.8346 |

The random-cell model hardly raises any alarm in the monsoon at the usual cut-off, so it misses almost all monsoon fires. But it still **ranks** monsoon cells slightly better. The fair conclusion: DCNS keeps **one cut-off usable all year**; it does not rank fires better inside the monsoon.

## 5.4 Which inputs matter

Replacing an input group with its average shows how much the model leans on it (reference ROC-AUC 0.8328):

| Input group | Drop when replaced by its average | Drop when removed and retrained |
|-------------|---------------------|---------------------------------|
| Weather (temperature, humidity, wind, VPD) | −0.2718 | −0.0637 |
| Elevation | −0.1384 | −0.0454 |
| Month | −0.0459 | −0.0247 |
| Vegetation greenness (EVI) | −0.0354 | −0.0213 |

SHAP ranks **temperature**, **greenness** and **elevation** highest. These show what the model pays attention to, not what causes fires.

## 5.5 Regions the model has not seen

India was split into six large rectangles, named after the main landscape in each. They overlap and are not exact ecological zones. Each zone was hidden during training and then tested.

| Zone | Zone seen | Zone hidden |
|------|-----------|-------------|
| Western Himalaya | 0.8807 | 0.8168 |
| Peninsular Coast and Ghats | 0.8257 | 0.7405 |
| Rajasthan Arid | 0.8261 | 0.6741 |
| North East Moist | 0.8209 | 0.6515 |
| Indo-Gangetic Plains | 0.8145 | 0.6265 |
| Central Dry Deciduous | 0.7526 | 0.6063 |

The score drops in **every** zone, by 0.064 to 0.188. A good score over time does not mean the model works in a new region. It should be checked locally first.

## 5.6 Results near the reserves

At three of the five reserves, more than half of the non-fire cells raised a false alarm: Corbett (0.626), Similipal (0.559) and Kukrail (0.521). It was lower at Laisong (0.399) and Jyotikuchi (0.265). At Kukrail (only 2 grid cells), recall was 0.782 but about half of the alarms were false. These are small samples and should not be read as reserve-level accuracy.

## 5.7 Why the earlier, higher score was misleading

The first version picked non-fire cells from a rectangular box. 64.4% of them were outside India, with an average temperature of 6.6 °C and an average height of 3,173 m, against 30.3 °C and 384 m for fire cells. Telling those apart is easy. The old XGBoost scored 0.9111 on its own test, but only **0.8190** on the corrected India test. Retrained on the corrected data, it scores 0.8328. The inputs of the shared fire rows are identical in both versions, so the lower score comes from removing the easy non-fire cells, not from a worse pipeline.

---

# VI. KUKRAIL CASE STUDY (EXPLORATORY)

A separate check at Kukrail Reserve Forest (Lucknow) used Sentinel-2 and Dynamic World images from May to August of 2021–2026. Simple rules flagged **55.51 ha** of possible vegetation loss in a study area of 1,380.41 ha; 88 connected patches (52.68 ha) are listed for inspection. The study outline is not an official boundary, and nothing has been checked on the ground, so this is **not** a measure of forest loss or encroachment.

---

# VII. LIMITATIONS

1. Satellite detections include all kinds of burning, and a non-fire cell is not a verified absence of fire.
2. The data is 50% fire; real fire days are far rarer, so scores need adjusting before real-world use.
3. ERA5 is past weather, so this is a look-back study, not a live forecast.
4. Islands are not covered, and one date was dropped by the 1:1 rule.
5. EVI quality flags were not used to filter data, and vegetation and height come from one pixel per cell.
6. The test years had been looked at before, in the earlier box version.
7. The sampling and region tests use unadjusted scores, a fixed 0.5 cut-off and overlapping zones.
8. Each model was trained once with one random seed.
9. The Kukrail check has no ground validation.

---

# VIII. CONCLUSION

On a checked mainland-India area with 1,833,154 balanced cell-days, the Forward Stack reaches a 2024–2025 ROC-AUC of **0.8403** (95% range 0.8206–0.8570), just above LightGBM, with a false-alarm rate of 0.3912 at its chosen cut-off. Choosing non-fire cells from the same date keeps one cut-off useful across seasons but does not improve ranking within the monsoon. The model is weaker in every region it has not seen, so it should not be assumed to work everywhere.

**Next steps:** season-wise and land-cover-matched sampling, quality-filtered vegetation data, testing at real fire rarity, local checks for new regions, and field checks of the Kukrail screening.

---

# IX. HOW THIS WEBSITE RELATES TO THE PAPER

- The **Model Metrics** page shows the paper's full result tables.
- The **Fire Risk Map** currently uses the **earlier XGBoost model** from the box-shaped version (ROC-AUC 0.8190 on the corrected India test), fed with the previous day's 5:30 PM (12:00 UTC) weather from Open-Meteo. Its scores rank places by risk; they are not the chance of a fire.
