# Methodology

> **Status: placeholder.** This is the write-up for the hackathon submission (English). It is filled in during milestone M4.

## Outline

1. **Problem:** what a VALORANT coach needs to know about an opponent before a match.
2. **Data:** the GRID hackathon data (event feeds, ability supplements, metadata tables), how it is loaded (`STL_DATA_DIR`), and its license. The data is not part of this repository.
3. **Pipeline:** the steps from GRID events to aggregates (`pipeline/`).
4. **Metrics and definitions:** each number shown in the app, how it is computed, and its sample size.
5. **Insights:** what the app tells a coach, and how each insight was checked.
6. **Limitations:** data coverage, small samples, known caveats.
7. **Reproducing the results:** how to run the pipeline against a local copy of the data.
8. **JetBrains tools:** the explanation of each tool we used (see [jetbrains-log.md](jetbrains-log.md)).
