# JobFitPilot

**AI Job Matching & Resume Tailoring Assistant**

A personal Chrome/Edge side-panel extension with two AI options:

- **VS Code companion:** use a Copilot model you explicitly select in VS Code.
  No model download or separate OpenAI API key. Requires an eligible account,
  internet, permission and VS Code running. Your account's quotas and any plan
  charges still apply; this is **not unlimited free GPT access**.
- **Ollama:** run a downloaded model on your PC, without a paid AI API.
  Electricity, model downloads, disk space and hardware are still your costs.

There is no project subscription or telemetry. The browser extension bundles
the MIT-licensed pdf-lib library for offline PDF creation, with its dependency
licenses in `vendor`. The companion uses the supported VS Code Language Model
API, not this conversation's session, cookies, credentials or hidden endpoints.
This project is independent of NextRaise and AIHawk, and is not affiliated with
or endorsed by Microsoft or GitHub.

The local folder, package name and internal extension/command IDs retain their
original names for compatibility with existing settings and browser pairing.

## Screenshots

The real interface and resume preview, shown with fictional candidates/jobs and
simulated AI responses. Scores and application statuses are illustrative; no real
application was submitted and no personal resume or pairing token is shown.
Click an image to view it at full size.

| Job matching and evidence | Formatted resume preview |
| --- | --- |
| <a href="docs/images/job-matching.png"><img src="docs/images/job-matching.png" alt="JobFitPilot demo job match with evidence, gaps and preparation actions" width="360"></a> | <a href="docs/images/resume-preview.png"><img src="docs/images/resume-preview.png" alt="Formatted resume preview for fictional candidate Alex Example" width="360"></a> |
| **Local PDF resume library** | **Manual application tracker** |
| <a href="docs/images/resume-library.png"><img src="docs/images/resume-library.png" alt="Original and job-specific tailored demo PDFs stored in the local resume library" width="360"></a> | <a href="docs/images/application-tracker.png"><img src="docs/images/application-tracker.png" alt="Fictional jobs with manually selected Preparing, Interview and Saved statuses" width="360"></a> |

## What works in this first version

- Read the selected job on LinkedIn or common job-description pages. Review the
  extraction; paste text manually on unsupported sites.
- Compare your plain-text resume with a job, showing a 0-100 estimate, evidence,
  and gaps. This is AI advice, not a validated hiring prediction.
- Draft a tailored resume and cover letter, with editable TXT downloads.
  Preview resumes in a single-column Overleaf-style A4 layout, then print or save as PDF
  using the browser's print dialog. Review notes are shown separately.
  Always check facts: local models can hallucinate despite grounding instructions.
- Keep an original PDF and one tailored PDF per job in a local resume library.
  Tailoring automatically creates a selectable-text PDF when the job title and
  URL are set. No download is needed before a reviewed attachment.
- Preview and fill **empty, explicitly labelled contact inputs** in the main page.
  You select values before filling. It never clicks buttons or submits forms.
- Choose Original or Tailored, review the exact saved PDF and destination, then
  approve attachment to an empty, labelled resume/CV PDF upload input.
- Track jobs locally, change status manually, and export the tracker to JSON.

Not included: searching/crawling job boards, bulk applications, PDF/DOCX text extraction,
DOCX export, screening answers, iframe/shadow-DOM forms,
CAPTCHA bypass, automatic submission, or guaranteed support for every ATS.
Review each site's terms and automation rules before using autofill.

## Load the browser extension on Windows

1. In Chrome open `chrome://extensions`, or Edge `edge://extensions`.
2. Enable **Developer mode**, choose **Load unpacked**, and select this folder.
   No `npm install` or build is needed.
   If `vendor/pdf-lib.js` is missing from a source copy, run `npm install` and
   `npm run build:pdf` first to restore the bundled local PDF generator.
3. Pin the extension, select the job/application tab, then click its **JobFitPilot icon in
   Chrome/Edge's top toolbar, beside the address bar**. This opens the side
   panel and grants temporary access to that tab. Clicking the webpage or side
   panel does not grant access. Reclick the toolbar icon if access expires after
   navigating. Use a current Chrome/Edge supporting side panels.

Version 0.2.2 opens the panel from the normal toolbar action event so Chrome can
grant `activeTab` access. If an older version keeps showing **No accessible tab**
even after a toolbar click, save your profile, reload the browser extension, then
click its pinned icon on the job tab again. No additional site permissions or
companion reinstall are required for this browser-only fix. Reloading clears
the session token; paste the current token again before generating with AI.

If upgrading, click **Reload** in the browser's extensions page and approve the
new loopback host permission if prompted. Existing saved Ollama profiles stay
on Ollama until you explicitly select the companion.

For the 0.2.1 pairing fix, also stop the companion, install the updated VSIX in
VS Code, and reload that VS Code window when prompted. Then start the companion
again and copy the new token. Updating just the browser extension will not update
the running bridge.

## Recommended: VS Code companion

1. Install `local-job-copilot-companion.vsix` from this folder in VS Code:
   **Extensions > ... > Install from VSIX**. If it has not been packaged yet,
   run `npm ci` then `npm run package` in this folder with Node.js 20+.
   Generated VSIX installers are not included in the GitHub source repository.
   The npm packages are development/packaging tools, not local AI models.
2. Use a **local, trusted VS Code window** on this PC. Enable/sign in to GitHub
   Copilot. In the Command Palette (`Ctrl+Shift+P`), run
   **JobFitPilot: Start Companion**.
3. Enter your **browser extension's 32-character ID**, from
   `chrome://extensions`, `edge://extensions`, or the browser panel's
   **Profile > VS Code companion setup**. This is not a VS Code extension ID.
4. Read the cloud-processing/usage warning, approve model access if VS Code
   prompts, and pick a model from the list exposed by your account. Available
   models may differ from the models in this chat. No GPT model is hard-coded
   and there is no silent fallback to another model.
5. Run **JobFitPilot: Copy Pairing Token**. In the browser's **Profile**,
   select **VS Code companion (Copilot)** and paste the token.
6. Click **Check AI connection**, paste/save your resume and
   **Save profile locally**. Reading status does not send an AI request.
7. Open a job page, click **Read current page**, verify the extraction, then score
   or draft. Each generation sends the saved resume and current job text through
   VS Code to the selected Copilot service and uses your account allowance.

Keep that VS Code window open. The bridge starts **only** via the Start command;
it does not run on extension installation or VS Code startup. Run
**JobFitPilot: Stop Companion** to disconnect, cancel pending work and
invalidate the old token. Restarting creates a new token. The browser retains
the token only in `chrome.storage.session`, not on disk or in synced storage;
after a browser restart or browser-extension reload, copy/paste the current token
again.

Only one companion may listen on port 43127. Starting another in a different
window fails explicitly; stop the old one first. To change the model or paired
browser, stop and start again. Copilot access, available models, organization
policy and usage limits are controlled by VS Code/GitHub, not this extension.

## Optional: Ollama instead of the companion

1. Install Ollama yourself from <https://ollama.com/download/windows>.
2. In the browser's extensions page, copy this extension's ID.
3. Quit Ollama from its Windows tray icon if already running. In PowerShell:

   ```powershell
   $env:OLLAMA_ORIGINS="chrome-extension://REPLACE_WITH_YOUR_EXTENSION_ID"
   ollama serve
   ```

   Keep this terminal open. This permits just your extension origin rather than
   every website. Do not set `OLLAMA_HOST` to a public/network address; keep the
   default loopback binding. If port 11434 is already occupied, quit the existing
   Ollama tray/server instance before retrying.
4. In another PowerShell terminal:

   ```powershell
   ollama pull qwen2.5:7b
   ```

   This downloads several GB. The suggested model should be practical to try on a
   32 GB RAM PC, but speed depends on CPU/GPU support and other running apps.
   If too slow, try `ollama pull qwen2.5:3b` and change the model in Profile;
   smaller models may produce less reliable results.
5. Select **Ollama (local AI)** in **Profile**, paste your resume and contact
   details, check the AI connection, then **Save profile locally**.
6. Open a job, click **Read current page**, verify the extracted text, then score
   it or generate a draft. Open an application form to preview contact autofill.

The origin setting above applies to that server process only. Repeat step 3
after restarting it; loading the extension from a different path may change its
ID. The model stays downloaded. No Ollama installation/model download is
performed automatically by this project.

## Preview a resume and save as PDF

1. Click **Tailor resume**, or **Paste an existing resume draft** to format text
   you already have without another AI request.
2. Edit the resume text and verify every claim. A standalone **GAPS TO REVIEW**
   heading (also accepting Markdown heading/bold formatting) separates review
   notes from the resume. Those notes are excluded from the preview and TXT
   download; other unrecognized commentary must be removed manually.
3. Click **Preview resume**. The first line is used as the name; the following
   header lines are centered. The template follows the supplied Overleaf style:
   Times New Roman/Times at 11pt, a 21pt name, 0.75-inch side margins,
   0.65-inch top/bottom margins, ruled headings and compact bullets.
   Skill lines such as `Backend: C#, .NET` have bold category labels.
   For aligned experience headings, use:

   ```text
   Example Company | Software Engineer | Nov 2024 - Aug 2026
   Department | City, Country
   - Supported achievement.
   ```

   The earlier format with dates at the end of the department/location line
   also works. Unrecognized text is preserved rather than guessing dates or roles.
   The second recognized role in the experience section starts a new printed
   page, matching the source template's explicit page break. Name and contact
   data are not hard-coded: fill LinkedIn, GitHub and Portfolio URLs in Profile
   to turn matching header labels into links. Actual header URLs/emails are
   also linked. There are no tables, graphics, remote fonts or photos.
4. Click **Print / Save as PDF**, choose **Save as PDF**, use A4 paper and turn
   off browser headers and footers. Check pagination in the browser's print
   preview before saving. Longer resumes span multiple pages; text is not
   truncated to force a fixed page count. Browser fonts and pagination may differ
   from the original LaTeX output; no LaTeX installation is required. This does
   not guarantee ATS acceptance.
5. To revise, close the preview, edit the draft and preview again.

To pick up version 0.3.0, **copy any unsaved generated draft somewhere safe before
reloading** the unpacked browser extension. Saved profiles remain, but temporary
drafts and the pairing token are cleared. Paste your copied draft using the new
button. The preview needs no companion update; reinstall the updated VSIX and
restart the companion only to pick up the revised AI prompt's date context and
more consistent review-note formatting.

## Save and attach Original or Tailored PDFs

1. In **Resumes**, select your original PDF once. Files must be nonempty PDFs
   up to 5 MB. This stores the file, not extracted resume text; AI still uses
   the plain text saved in Profile. You can also import an existing tailored
   PDF for the job currently entered in **This job**.
2. Set the job's title and URL before tailoring. A successful **Tailor resume**
   automatically saves an unreviewed PDF for that job, replacing its earlier
   saved PDF. Draft edits do not silently update a saved attachment: use
   **Save PDF for this job** after editing. Pasted drafts can be saved the same way.
3. On the application page, click the pinned extension icon to grant access.
   Under **Attach a saved resume**, explicitly select Original or the desired
   job-specific Tailored PDF. No resume is selected automatically.
4. Click **Review selected PDF**, inspect it, and close the viewer. If your
   browser cannot display the embedded PDF, use its download fallback to inspect
   the exact file. The generated library PDF, rather than the HTML preview,
   is the attachment source. Both renderers share the resume parser, but font
   metrics and pagination can differ slightly.
5. Click **Find resume upload fields**. Review the saved file's job, time,
   filename, destination URL and upload field. External ATS URLs are not
   automatically matched to job-board URLs: explicitly verify the job yourself.
   Check the approval box and click **Attach selected PDF - do not submit**.
   A website may immediately upload the file on receiving it; approval permits
   that disclosure, not just populating a harmless local field.
6. Review the website and submit it yourself. Tracker status remains manual.

Only single-file, empty, enabled PDF-compatible controls with an English
resume/CV label in the main document are supported. A hidden file input is
supported only when its associated label is visible. Cover-letter/identity/
photo fields, existing files, frames and shadow roots are skipped. The exact
element, label, accepted types, page and stored PDF version are rechecked before
attachment. If the page or file changes, review again. Attachment never clicks
an upload, Next or Submit button. Sites rejecting synthetic file selection
require manual upload of the saved PDF.

The offline PDF generator uses Times standard fonts and keeps real selectable
text, not screenshots. Unsupported characters cause an explicit error rather
than being dropped. In that case, use browser **Print / Save as PDF**, then import
that PDF for the job. Inspect every generated PDF; this is not ATS certification.
Use **Resumes** to review, download or delete individual files. Browser storage
quotas can still be reached and errors are reported. Deleting a tracked job
does not delete its PDF; manage the resume library separately.

Version 0.4.0 adds no browser permissions and needs no companion reinstall.
Copy unsaved drafts before reloading the browser extension. Saved PDFs,
profiles and tracked jobs survive a reload; the session pairing token does not.

## Privacy and permissions

- `activeTab` and `scripting`: read/fill only a tab you explicitly grant access to,
  using the extension icon. There are no always-on content scripts.
- `sidePanel`: display the interface.
- `storage`: store the profile and tracker in **local**, not synced, browser
  storage. It is not encrypted. Anyone with access to the browser profile or
  machine may be able to read it. Use a private, non-shared browser profile.
  Original and tailored PDFs are kept separately in extension-origin IndexedDB,
  also unencrypted and not synced. PDF creation and import make no AI request.
- Host access and extension network CSP allow only `http://localhost:11434`
  (Ollama) and `http://127.0.0.1:43127` (companion). **Companion mode sends
  resume/job content to Copilot's hosted service via VS Code.** Use Ollama with
  a local, not cloud, model if content must stay on this PC.
- The companion binds only to IPv4 loopback, checks Host and the exact paired
  browser origin (or an explicit extension identity header when a privileged
  extension request omits `Origin`), and requires a random 256-bit bearer token on every API
  request (except CORS preflight). It is not a general-purpose AI proxy: only
  scoring/resume/letter tasks are accepted, with bounded text and one request
  at a time. It does not expose filesystem, shell or workspace access.
- The token is a secret: do not share it. The bridge does not log prompts,
  generated text or tokens. The selected model provider has its own data
  handling policies. The browser's session storage is not a protection against
  malware or other users with access to this machine/profile.
- Only the contact values and PDF file you explicitly approve are entered into the website. Websites
  can observe entered data immediately, even before submission.
- The extension saves generated PDFs per job, not editable draft text. Closing
  the panel discards unsaved job text and draft edits.
  Resume previews are rendered locally in a script-disabled frame with no
  external fonts or images; opening a preview makes no AI request and does not
  save a copy to browser storage. Printed/downloaded files remain on your device
  or wherever you explicitly choose to send them.
- **Delete all local JobFitPilot data** clears the profile, tracker and PDF library. Previously
  downloaded files and Ollama's own data must be removed separately. Deletion
  also clears the browser's session token; stop the companion in VS Code to
  disconnect it. It cannot retract data already sent to the model provider.

## Troubleshooting

- **Companion connection failed:** keep VS Code open, run Start Companion and
  use this browser extension's exact ID. Reload the browser extension after
  upgrading. The bridge is at `127.0.0.1:43127`, not Ollama's port.
- **Companion 401:** copy/paste the current pairing token and save Profile.
- **Companion 403 / browser not paired:** use version 0.2.1 or later of both the
  browser extension and companion VSIX. Stop and start the companion with the
  exact 32-character ID shown in **Profile > VS Code companion setup** (not
  NextRaise's ID). The error also displays the browser ID to use. Copy the new
  token after restarting. The bridge supports Chrome extension requests that
  omit the standard `Origin` header; a matching declared identity and token are
  still mandatory in that case. Real, mismatched origins are always rejected.
- **Connection button seems unresponsive:** the button changes to
  **Checking connection...** while the check runs. Its result or error appears
  directly below it, including when you are scrolled down in Profile. Connection
  checks time out after ten seconds. Reload the unpacked browser extension to
  pick up this UI update; that clears its session token, so paste it again.
- **No Copilot models / access denied / quota exceeded:** sign in and check model
  availability, extension consent, your plan and organizational policies in
  VS Code. These errors are surfaced; there is no quota workaround.
- **Provider refuses the task:** model/provider policies may reject non-coding
  requests such as resume writing. Such errors are surfaced; access to a model
  does not guarantee it accepts every task.
- **Port already in use:** stop the companion in the other VS Code window. Do
  not expose the port on a network or change the bind address.
- **Ollama connection failed / 403:** verify Ollama is running with the exact extension
  origin above. A tray instance started before the environment setting will not
  inherit it.
- **Model not found:** run `ollama list`, pull the desired local model, and save
  its exact name in Profile.
- **Request timeout:** model requests have a three-minute timeout. The companion
  cancels the VS Code request on timeout/disconnect; provider-side work may
  already have incurred usage. Reduce resume/job text or change models. Ollama
  may keep computing after a client timeout.
- **Cannot access page:** click the extension icon on that tab again. Browser
  settings pages, the extension store and other protected pages cannot be read.
- **No fields found:** autofill intentionally accepts only unambiguous English
  contact labels and supported empty inputs. Fill other fields manually. It does
  not overwrite existing answers or support embedded cross-origin forms.

## Development

Use Node.js 20+ and install development dependencies before tests and syntax checks:

```powershell
npm ci
npm audit
npm test
npm run check
```

Tests and packaging automatically refresh the bundled PDF generator and licenses.

Packaging-only overrides select patched `glob` and `minimatch` releases until
`@vscode/vsce` updates its dependency ranges. Recheck these overrides when updating
the packaging tool.

The project npm setting omits registry-specific download URLs from the lockfile.
Locked versions and integrity hashes remain; `npm ci` uses your configured
registry without publishing organization-specific feed addresses. This does not
change your global registry or TLS settings. Do not commit registry credentials,
pairing tokens, personal resumes, tracker exports or confidential work material.
Technical checks do not replace your employer's open-source/IP approval process.

Use `npm install`, `npm run build:pdf` and `npm run package` to refresh the bundled
PDF library and build the installable companion VSIX. All browser dependencies
are bundled locally; none load from a CDN. Reload the unpacked browser
extension after editing source files; reinstall a newly packaged VSIX after
companion changes.

Tests exercise the real HTTP bridge on ephemeral loopback ports and use fake
models, including failure, cancellation, authentication and parsing cases. They
do not use paid model requests or real resume data. A signed-in, consenting user
must complete the final live model check in VS Code.

Official API documentation:
<https://code.visualstudio.com/api/extension-guides/ai/language-model>
