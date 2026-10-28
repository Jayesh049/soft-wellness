# Disclaimer

Soft Wellness is a portfolio and education project. Read this page before you use it, or anything built from it.

## Not a medical device, not a diagnosis

- It gives educational support only. It is not a medical device, and no regulator has cleared or approved it.
- It does not diagnose, treat or prevent any disease. Its output is not medical advice.
- Do not start, stop or change a medicine, a diet or a treatment because of anything it shows. Talk to a qualified doctor.
- A result that finds nothing does not mean you are well. A result that finds something does not mean you are ill.

## What the results mean

- Imaging results are model scores, not probabilities. A score runs from 0 to 1 and is compared with that model's threshold. A score of 0.8 does not mean an 80% chance of disease.
- A held-out result describes one held-out set from one public dataset, and several of those datasets come from one hospital or one institution. It does not tell you how a model does on your image, your scanner or people like you.
- A negative answer can be wrong. On its hold-out, the wrist-fracture model missed 12% of fractures ([CHANGELOG.md](CHANGELOG.md), Phase 4c).
- Seven of the eight rule-based disease checks implement published scores or guidelines. The eighth, for Parkinson's, is a voice-feature heuristic that has not been validated (`src/diseases/registry.ts`). They are tested for a correct implementation, not for accuracy on patients.
- The lab-report analyzer was tested on synthetic reports only. It can misread a value, especially from a scan or an unusual layout. Always compare what it shows with the printed report.
- The chat can be wrong. A language model can state a wrong thing with confidence.

The measured numbers, with their sources, are in [README.md](README.md) and the [model cards](docs/model-cards/README.md).

## Datasets and their licences

The imaging models were trained and tested on public datasets. Each has its own licence, recorded in `ml/datasets/<slug>.json`. Some do not allow commercial use, so this project is non-commercial. If you reuse a model or its data, read that licence first and credit the source.

| Dataset | Used for | Licence as recorded |
|---|---|---|
| BUS-BRA (Zenodo, doi 10.5281/zenodo.8231412) | breast-cancer, answering | CC BY 4.0 |
| MedOtter/BraTS-TCGA (Hugging Face) | brain-tumor, answering | CC BY 3.0 |
| LungHist700 (Hugging Face mirror of a figshare record) | lung-cancer, answering | CC BY 4.0 (upstream figshare record) |
| GRAZPEDWRI-DX (figshare 14825193, version 2) | bone-fracture, answering | CC BY 4.0. The dataset's paper also forbids attempts to re-identify patients. |
| Hemg/Melanoma-Cancer-Image-Dataset (Hugging Face) | skin-cancer, the older model that answers | Not recorded in this repository (`ml/scripts/imaging_disease_config.json`) |
| HAM10000 (Harvard Dataverse, doi 10.7910/DVN/DBW86T) | skin-cancer replacement, not trained yet | CC BY-NC 4.0, non-commercial |
| ODIR-5K (bumbledeep/odir on Hugging Face) | cataract, not served | Unspecified at source |
| Hillel Yaffe Glaucoma Dataset 1.1.0 (PhysioNet) | glaucoma, not served | ODC-By 1.0 |
| DeepDRiD | diabetic-retinopathy, not served | CC BY-SA 4.0 |
| RSNA Pneumonia Detection Challenge 2018, with NIH ChestX-ray14 metadata | pneumonia, not trained yet | RSNA terms of use (its description lists a non-commercial purpose) and NIH attribution |
| TBX11K | tuberculosis, not trained yet | CC BY 4.0 per the dataset page; the annotation files inside the archive name CC BY-NC-SA 2.0 |
| OASIS-1 | alzheimers, nothing downloaded | OASIS data use agreement: non-commercial, academic research only, no sharing |

The older models of the slugs that do not answer were trained on other Hugging Face datasets, listed in `ml/scripts/imaging_disease_config.json`.

## In an emergency

- Do not use this app in an emergency.
- If someone may be in danger now (chest pain, signs of a stroke, severe breathlessness, collapse, unconsciousness or a seizure, heavy bleeding, vomiting or coughing blood, bleeding in pregnancy, poisoning or an overdose), call 112 in India, or your local emergency number. In India, 108 is the ambulance number.
- If you are thinking about harming yourself and you are in immediate danger, call 112. In India, Tele-MANAS (14416) offers free mental health support at any hour, in many Indian languages.
- These are the numbers the chat's own emergency answer gives (`src/safety/redFlags.ts`).

## Privacy

- Upload de-identified reports. Before you upload, remove or black out the name, date of birth, address, phone number, patient or lab ID, barcode and QR code. Or paste only the test names, values, units and ranges.
- Upload images with no name, date or ID burned into them.
- Never type a password, a card number or a government ID number into the chat.
- What leaves the server depends on its settings. When a language model key is set, chat questions go to that provider (Anthropic, Groq, Gemini, OpenAI or OpenRouter). When you attach a PDF in the chat, up to 2,000 characters of its text go to that provider with your question (`src/api/patientChat.ts`). A question about the wider world may be sent to Wikipedia as a search; a patient's own history and an uploaded report's text are not ([CHANGELOG.md](CHANGELOG.md), Phase 3c). The report analyzer sends lab values to a language model only when `MEDICAL_LLM_ENRICH=1` is set, to reword its explanations.
- A report job's PDF is dropped when the job ends, and its result is kept in server memory for 30 minutes by default (`REPORT_JOB_RETENTION_MS`). Chat answers and results you save to your account are stored in the database of whoever runs the server.
- If you run your own copy, keep `USE_PRODUCTION_DB=0` while you develop, and never load real patient data into a development or test database.
