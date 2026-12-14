# shared

TypeScript used by both the desktop web app (`frontend/`) and the mobile app (`mobile/`):
API data types, languages and read-aloud sentences, limits, formatting helpers, the `.vsvoice`
voice-file format and the phone-link pairing code and frame format. No dependencies, so either
app's bundler can compile it directly.

`test-vectors/` holds values written by the Python backend that the JavaScript tests must decrypt
and read, so both sides of the phone link stay compatible.
