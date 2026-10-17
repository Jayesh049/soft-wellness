# Children's report fixtures (synthetic)

Synthetic lab reports for the age-aware analysis tests (`tests/test-child-safety.ts`).
No real patient: every name is a placeholder and every value was written for the test.
Each report prints the lab's own age-specific reference interval, as paediatric labs do.

| File | Age | What it checks |
|---|---|---|
| `newborn-jaundice.txt` | 5 days | Bilirubin 11.8 inside the printed day-5 interval and newborn TSH 9.5 inside its printed interval: no liver or thyroid finding, no adult medicines, tummy time instead of yoga; the mother's age line is not read as the baby's |
| `infant-anaemia-8-months.txt` | 8 months | Hb 9.8 below the WHO 2024 cut-off for 6 to 23 months (10.5) and below the printed range: anaemia, with ferritin under 12 (under 5 years) and MCV under the printed limit as evidence |
| `child-ldl-6-years.txt` | 6 years | LDL 135: a watch band at most, never "heart disease" |
| `toddler-alt-18-months.txt` | 18 months | ALT 45 inside its printed range: no liver finding |
| `adolescent-diabetes-15-years.txt` | 15 years | HbA1c 7.0: diabetes (ADA criteria apply to youth), with a child's care plan: no medicines, a paediatric medication note |
