# Lumen

*Read anything. Understand everything.*

A fast, free PDF reader that runs in your browser on PC and mobile, with a built-in AI that **translates and explains any text you select the way a medical teacher would**. Made for medical students, and useful for anyone who reads dense textbooks and papers.
  
  
  **[Open the live app](https://assilalili.github.io/Lumen/)**

## Features

**Medical AI**
- **Translate, not word for word.** Natural, textbook-style translation with the standard medical terminology of your language, and the original English/Latin term in parentheses. Drug names, doses, units and numbers stay exact.
- **Explain like a teacher.** Core idea first, then mechanism, causes, presentation, diagnosis, treatment, complications and one high-yield point.
- **Define, Summarize, Summarize page, Key terms.** Quick revision notes in your language.
- **Ask follow-up questions** in the chat panel on the right.
- **Answer in** English, Français, العربية, Español or Deutsch (right-to-left text is supported).
- **Your choice of AI model.** Add your own models, and Lumen automatically tries your other providers if one is busy.

**Reader**
- Opens any PDF in the browser. Your file never leaves your device.
- Highlight, draw and erase, with 5 colors. Annotations are saved in your browser.
- Search, page navigation and zoom, plus Light, Dark and Sepia reading modes.
- Resizable chat panel and adjustable chat text size (A− / A+).
- Installable as an app on phone and desktop (PWA).

**Private by design.** Only the text you select (or the current page, when you press *Summarize page* or *Key terms*) is sent to the AI provider. The whole document is never sent.

## Quick start

1. Open the [live app](https://assilalili.github.io/lumen/) and click **Open** to choose a PDF (or drag one onto the page).
2. Click the **gear icon** (Keys and settings) and paste a free API key from at least one provider (see below).
3. Select text in the PDF. A small toolbar appears: **Translate**, **Explain**, **Define**, **Summarize**, **Copy**, **Read aloud**.
4. The answer opens in the chat panel on the right. Ask follow-up questions in the box at the bottom.
5. Use the **model dropdown** in the top bar to switch models, and **Answer in** (in settings) to change the language.

## Getting a free API key

Lumen needs an API key from at least one AI provider. Free tiers are enough for studying. One key is enough to start; add more for automatic fallback.

| Provider | Where to get the key | Notes |
|---|---|---|
| Groq | <https://console.groq.com/keys> | Very fast. May be blocked on some networks or VPNs. |
| Google Gemini | <https://aistudio.google.com/apikey> | Good free tier, works in most regions. |
| Mistral | <https://console.mistral.ai/api-keys> | Optional. |
| OpenRouter | <https://openrouter.ai/keys> | Optional, has free models. |
| Cerebras | <https://cloud.cerebras.ai> | Optional. |

Paste the key in **Keys and settings**, press **Test** to check it, then **Done**.

**Your keys are stored only in your browser (localStorage) and are sent only to the provider you chose.** They are never part of this repository. Do not paste a key into any file of the project.

## Shortcuts

| Key | Action |
|---|---|
| `/` | Search |
| `t` | Translate selection |
| `e` | Explain selection |
| `←` `→` | Previous / next page |
| `+` `−` | Zoom |
| `?` | Help |
| `Esc` | Leave highlight / draw tool |

## Install as an app

- **Android / PC (Chrome, Edge):** open the live app, then use the *Install* icon in the address bar or menu → *Install app*.
- **iPhone / iPad (Safari):** Share → *Add to Home Screen*.

The reader itself keeps working offline once installed. The AI needs an internet connection.

## Run it locally

No build step, but serve the folder over HTTP instead of opening the file directly (the PDF engine and service worker need it):

```bash
git clone https://github.com/assilalili/lumen.git
cd lumen
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Publish your own copy (GitHub Pages)

1. Fork this repository, or upload all of its files (including the `lib/` folder) to your own repository.
2. Go to **Settings → Pages**.
3. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute or two your app is live at `https://<your-username>.github.io/<repo-name>/`.

## Project structure

```
index.html       page markup and Content-Security-Policy
styles.css       all styles
app.js           application logic (reader, AI, annotations)
sw.js            service worker (offline app shell)
manifest.json    install metadata
icon.svg         app icon
lib/             PDF.js, bundled so no third-party script is loaded
```

## Security

- **Strict Content-Security-Policy:** only scripts from this site can run, no inline scripts, no `eval`, and the app can only contact the five AI providers listed above.
- **No third-party scripts:** PDF.js is bundled in `lib/` instead of being loaded from a CDN.
- **Hardened PDF parsing:** PDFs are checked before opening (valid header, 200 MB limit) and opened with PDF.js `isEvalSupported` and XFA disabled, which also mitigates [CVE-2024-4367](https://nvd.nist.gov/vuln/detail/CVE-2024-4367).
- **API keys:** validated, never logged, sent only over HTTPS to the provider you chose, with no referrer or cookies. Turn off **Remember keys on this device** to keep them for the current session only.
- **No HTML injection:** AI answers and PDF text are always rendered as plain text.
- **Limits of a static site:** GitHub Pages cannot set HTTP headers, so the policy is delivered through a `<meta>` tag. Anyone with access to your browser profile can read keys stored in it, so use a personal device and revoke a key if you lose access to it.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Built with

- Plain HTML, CSS and JavaScript: no framework, no build step
- [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 for PDF rendering, bundled in `lib/` (Apache-2.0)
- Free-tier AI APIs (Groq, Google Gemini, Mistral, OpenRouter, Cerebras)

## Troubleshooting

- **"Add an API key first":** open Keys and settings and paste at least one key.
- **"Key rejected":** the key is wrong, expired or copied with extra spaces. Create a new one and press *Test*.
- **"Model not available":** providers retire models from time to time. Pick another model or add a current one with **+** (format `provider:model-id`, for example `groq:openai/gpt-oss-20b`).
- **"Rate limit reached", "High demand" or "busy":** the free tier is overloaded. Wait a moment, switch model, or add a second provider key.
- **Groq says "Access denied" or cannot connect:** Groq blocks some networks, regions and VPNs. Try another network or use Gemini.
- **I updated the app but still see the old version:** do a hard refresh (`Ctrl + Shift + R`), or on a phone close the app completely and reopen it.
- **Selection toolbar does not appear:** make sure the Highlight and Draw tools are off, then select the text again. Scanned PDFs (images only) have no selectable text.

## Disclaimer

Lumen is a study aid. AI can make mistakes, especially with doses, numbers and rare conditions. Always verify important information against your textbooks, lecture notes or guidelines. It is not medical advice and must not be used for clinical decisions.

## License

MIT. Free to use and modify.
