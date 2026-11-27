# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use **Security → Report a vulnerability** on this repository's GitHub page (private vulnerability reporting). Include the steps to reproduce and the browser you used. You will get a reply as soon as possible.

## How Lumen handles your data

- PDFs are opened locally in your browser and are never uploaded.
- Only the text you select (or the current page, for *Summarize page* and *Key terms*) is sent to the AI provider you chose.
- API keys are stored in your browser only (localStorage, or sessionStorage when "Remember keys on this device" is off) and are sent only to that provider over HTTPS.
- The app has no server, no accounts, no analytics and no tracking.

## Supported versions

Only the latest version on the `main` branch is supported.
