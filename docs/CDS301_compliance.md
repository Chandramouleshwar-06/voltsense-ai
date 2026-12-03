# CDS301 Assessment Compliance Audit — 29 November 2026

This audit is intentionally conservative. A working local prototype is not the same as a fully completed academic submission.

| Assessment component | Marks | Evidence currently available | Status / remaining work |
|---|---:|---|---|
| Problem identification and market analysis | 5 | Project concept; problem statement; target users; qualitative competitor scan; IEA context; references in report and `market_research.md`. | **Partially complete.** Validate customer demand through interviews; document local market evidence and pilot feedback. |
| Deep Learning model development | 10 | PyTorch LSTM and autoencoder; saved weights; chronological splits; training configuration; MAE/RMSE and persistence comparison; threshold. | **Complete.** Trained and evaluated on real UCI data (chronological split) with persistence and seasonal-naive baselines; LSTM MAE 0.422 vs 0.512 kWh/hour (17.6% better). Remaining: independent test set from another household. |
| Frontend design and development | 7 | Responsive dashboard, upload workflow, charts, forecast, anomaly list, bill estimate, history and error/loading states. | **Prototype complete.** No authentication or user settings; frontend is static HTML/CSS/JS rather than Next.js. |
| Backend development and model integration | 8 | FastAPI endpoints, CSV validation, saved model loading, inference, SQLite history, bill endpoint, Swagger docs. | **Prototype complete.** Add authentication, rate limits, restricted CORS, multi-tenant data access and production DB before public use. |
| Deployment and testing | 8 | Local TestClient tests, Dockerfile, requirements, local inference test, API docs. | **Partially complete.** Public deployment not done or verified; add hosted end-to-end test and reliability/security checks. |
| Commercialization and business plan | 8 | Market research, competitor scan, value proposition, customer segments, pricing hypotheses, cost assumptions, BMC and go-to-market. | **Partially complete.** Pricing and cost figures are assumptions; validate via customer discovery and real vendor quotes. |
| Final presentation and live demonstration | 4 | 12-slide deck; local upload-to-inference workflow; sample CSV. | **Partially complete.** Rehearse on target machine; verify public deployment; prepare team-specific explanations and a clearly labelled offline fallback. |

## Test evidence

Run from repository root:

```bash
pytest -q
```

Tests cover model readiness, real saved-checkpoint inference through the API, invalid file rejection and bill arithmetic. These are local integration tests, not a complete production QA suite.

## Required pre-submission actions

1. Done: UCI dataset downloaded, attributed (CC BY 4.0) and used for training.
2. Done: report and presentation rebuilt with real evaluation results.
3. Next: validate on an independent household dataset.
4. Deploy frontend/API/model and verify the public URL from a separate browser/network.
5. Add team member names and actual contribution evidence; do not invent work.
6. Conduct a live demo rehearsal and retain screenshots/logs as evidence.
