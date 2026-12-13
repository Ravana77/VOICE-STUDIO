# Voice Studio — Testing

Results are recorded per checkpoint. "Cloud" means the Linux development computer
(no GPU); "Laptop" means the owner's Windows RTX 3050 laptop.

## How to run the tests

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest -q
cd ../frontend && npm ci && npm run build   # type-check + production build
```

## Milestone 2 results (13 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend unit and API tests (`pytest`) | 16 passed |
| Frontend type-check and production build | Passed |
| App started with `python -m voice_studio`, pages and API answered over HTTP | Passed |
| Settings and collections persist after an app restart | Passed (tests) |
| Requests with a foreign Host header are refused (400) | Passed |
| UI looked at in a real browser | **Not done**: no browser available on the cloud computer |
| `setup.ps1` / `start.ps1` on Windows | **Not tested**: needs the laptop |
| Real speech generation | **Not built yet** (Milestone 4) |
