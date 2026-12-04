import { aiProvider, canonicalUrl, companionRequest, DEFAULT_MODEL, generateLocal, ollamaRequest, upsertJob, validateScore } from "./core.js";
import { applicationFields, readJobPage, resumeFileFields } from "./page.js";
import { buildResumeDocument, splitResumeDraft } from "./resume.js";
import { createResumePdf } from "./resume-pdf.js";
import { clearResumes, deleteResume, getResume, listResumes, resumeKey, saveResume } from "./resume-library.js";

const $ = id => document.getElementById(id);
let profile = {};
let jobs = [];
let preview = null;
let draftType = "draft";
let aiBusy = false;
let revision = 0;
let companionToken = "";
let attachment = null;
let reviewedPdfVersion = "";
let savedPdf = null;
let savedPdfUrl = "";
let savingPdf = false;
const pdfLinks = () => ({ linkedin: profile.linkedin, github: profile.github, portfolio: profile.portfolio });
const showProvider = () => {
  $("companion-settings").hidden = $("provider").value !== "vscode";
  $("ollama-settings").hidden = $("provider").value !== "ollama";
};
const contactProfile = () => Object.fromEntries(
  ["firstName", "lastName", "email", "phone", "linkedin", "portfolio"]
    .map(key => [key, profile[key] || ""])
);
const notice = (message, error = false) => {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
  for (const id of ["resume-file-notice", "library-notice"]) {
    $(id).textContent = message;
    $(id).classList.toggle("error", error);
    $(id).hidden = false;
  }
  if (!$("profile").hidden) {
    $("profile-notice").textContent = message;
    $("profile-notice").classList.toggle("error", error);
    $("profile-notice").hidden = false;
    $("profile-notice").scrollIntoView({ block: "nearest" });
  }
};
const on = (id, event, handler) => $(id).addEventListener(event, async e => {
  try { await handler(e); } catch (error) { notice(error.message, true); }
});
const currentJob = () => ({
  title: $("job-title").value.trim(), company: $("job-company").value.trim(),
  url: $("job-url").value.trim(), description: $("job-description").value.trim()
});

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) throw new Error("No accessible tab. Select the application tab, then click the JobFitPilot icon in Chrome/Edge's top toolbar, beside the address bar, and retry. Clicking the webpage or side panel does not grant access.");
  canonicalUrl(tab.url);
  return tab;
}

async function execute(tabId, func, args = []) {
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  } catch (error) {
    throw new Error(`Cannot access this page: ${error.message}. Select the application tab, then click the JobFitPilot icon in Chrome/Edge's top toolbar, beside the address bar, and retry. Browser-internal pages and embedded cross-origin forms are unsupported.`);
  }
  if (!results.length || results[0].result === undefined) throw new Error("The page did not return a result.");
  return results[0].result;
}

async function generate(task) {
  if (aiBusy) return;
  if ($("provider").value !== aiProvider(profile)) {
    throw new Error("AI provider changed. Save Profile before generating so your chosen provider is used.");
  }
  const job = currentJob();
  const startedAtRevision = revision;
  aiBusy = true;
  document.querySelectorAll(".ai").forEach(button => { button.disabled = true; });
  $("paste-resume").disabled = true;
  $("save-tailored-pdf").disabled = true;
  const provider = aiProvider(profile);
  notice(provider === "vscode" ? "Requesting the model selected in VS Code... Copilot account limits apply." :
    "Working locally... the first request can take a few minutes while the model loads.");
  try {
    // Panel-owned requests survive the service worker's short fetch lifetime.
    let data;
    if (provider === "vscode") {
      if (!profile.resume?.trim() || !job.description) throw new Error("Save your resume in Profile and read or paste a job description first.");
      const response = await companionRequest("/generate", companionToken, { task, resume: profile.resume, job });
      data = task === "score" ? validateScore(response.result) : response.result;
      if (task !== "score" && (typeof data !== "string" || !data.trim())) throw new Error("The companion returned an empty draft.");
    } else {
      data = await generateLocal(task, profile.resume, job, profile.model || DEFAULT_MODEL);
    }
    if (revision !== startedAtRevision) {
      throw new Error("Job or profile changed while AI was running. The outdated result was discarded; run it again.");
    }
    if (task === "score") {
      $("score-value").textContent = data.score;
      $("score-summary").textContent = data.summary;
      for (const key of ["strengths", "gaps"]) {
        $(key).replaceChildren(...data[key].map(value => {
          const li = document.createElement("li");
          li.textContent = value;
          return li;
        }));
      }
      $("match").hidden = false;
    } else {
      const parts = task === "resume" ? splitResumeDraft(data) : { resume: data, notes: "" };
      if (!parts.resume.trim()) throw new Error("The model returned no resume text. Try again or paste an existing resume draft.");
      draftType = task === "resume" ? "tailored-resume" : "cover-letter";
      $("draft-label").textContent = `${draftType.replaceAll("-", " ")} - review every claim`;
      $("draft").value = parts.resume;
      $("draft-notes").textContent = parts.notes;
      $("draft-notes-area").hidden = !parts.notes;
      $("preview-resume").hidden = task !== "resume";
      $("save-tailored-pdf").hidden = task !== "resume";
      $("draft-area").hidden = false;
      $("paste-resume").hidden = true;
      if (task === "resume") {
        if (job.title && job.url) {
          await saveTailoredDraft();
          notice("AI finished and a PDF was saved for this job. Review the saved PDF before attaching; AI can make mistakes.");
        } else {
          notice("Resume drafted, but no PDF was saved: enter the job title and URL, then use Save PDF for this job.", true);
        }
        return;
      }
    }
    notice("AI finished. Review the result; AI can make mistakes.");
  } finally {
    aiBusy = false;
    document.querySelectorAll(".ai").forEach(button => { button.disabled = false; });
    $("paste-resume").disabled = false;
    $("save-tailored-pdf").disabled = savingPdf;
  }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function saveJobs(next) {
  await chrome.storage.local.set({ jobs: next });
  jobs = next;
  renderJobs();
}

function renderJobs() {
  $("jobs").replaceChildren();
  if (!jobs.length) {
    $("jobs").textContent = "No saved jobs yet. Save one from This job.";
    return;
  }
  for (const job of jobs) {
    const card = document.createElement("article");
    card.className = "job-card";
    const link = document.createElement("a");
    link.href = canonicalUrl(job.url);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = job.title;
    const company = document.createElement("p");
    company.textContent = job.company || "Company not specified";
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Application status for ${job.title}`);
    for (const status of ["Saved", "Preparing", "Applied", "Interview", "Rejected"]) {
      select.add(new Option(status, status, false, status === job.status));
    }
    select.addEventListener("change", async () => {
      try {
        await saveJobs(upsertJob(jobs, job, select.value));
        notice("Application status saved.");
      } catch (error) { select.value = job.status; notice(error.message, true); }
    });
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      try { await saveJobs(jobs.filter(item => item.url !== job.url)); }
      catch (error) { notice(error.message, true); }
    });
    card.append(link, company, select, remove);
    $("jobs").append(card);
  }
}

function clearPreview() {
  preview = null;
  $("fill-preview").hidden = true;
  $("fill-fields").replaceChildren();
}

function clearAttachment() {
  attachment = null;
  $("resume-attachment-review").hidden = true;
  $("resume-upload-field").replaceChildren();
  $("approve-resume-file").checked = false;
}

function describeResume(record) {
  return `${record.kind === "original" ? "Original" : "Tailored"}: ${record.name}${
    record.job ? ` - ${record.job.title} | ${record.job.company || "Company unspecified"} | ${record.job.url}` : ""
  } - saved ${new Date(record.savedAt).toLocaleString()}`;
}

async function showSavedPdf(record) {
  if (!record) throw new Error("This PDF is no longer saved. Refresh the library.");
  if (savedPdfUrl) URL.revokeObjectURL(savedPdfUrl);
  savedPdf = record;
  savedPdfUrl = URL.createObjectURL(record.blob);
  $("saved-pdf-description").textContent = describeResume(record);
  $("saved-pdf-frame").src = savedPdfUrl;
  reviewedPdfVersion = record.version;
  $("saved-pdf-preview").showModal();
}

async function refreshResumes() {
  const records = (await listResumes()).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const selected = $("resume-choice").value;
  clearAttachment();
  $("resume-choice").replaceChildren(new Option("Choose a saved PDF", ""));
  $("resume-library").replaceChildren();
  for (const record of records) {
    $("resume-choice").add(new Option(describeResume(record), record.id));
    const card = document.createElement("article");
    const title = document.createElement("p");
    title.textContent = describeResume(record);
    const actions = document.createElement("div");
    actions.className = "draft-actions";
    for (const [label, action] of [
      ["Review PDF", async () => showSavedPdf(await getResume(record.id))],
      ["Download PDF", async () => {
        const latest = await getResume(record.id);
        if (!latest) throw new Error("This PDF is no longer saved.");
        download(latest.name, latest.blob, "application/pdf");
      }],
      ["Delete PDF", async () => {
        if (!confirm(`Delete this saved PDF? ${describeResume(record)}`)) return;
        await deleteResume(record.id);
        reviewedPdfVersion = "";
        await refreshResumes();
        notice("Saved PDF deleted. Copies already uploaded or downloaded are not removed.");
      }]
    ]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.addEventListener("click", async () => {
        try { await action(); } catch (error) { notice(error.message, true); }
      });
      actions.append(button);
    }
    card.append(title, actions);
    $("resume-library").append(card);
  }
  if (records.some(record => record.id === selected)) $("resume-choice").value = selected;
  if (!records.length) $("resume-library").textContent = "No saved PDFs. Import your original once, or tailor a resume for a job.";
}

async function saveTailoredDraft() {
  if (savingPdf) throw new Error("A PDF is already being saved. Wait for it to finish.");
  const job = currentJob();
  resumeKey("tailored", job);
  const startedAtRevision = revision;
  const text = $("draft").value;
  savingPdf = true;
  $("save-tailored-pdf").disabled = true;
  try {
    const blob = await createResumePdf(text, pdfLinks());
    if (revision !== startedAtRevision || $("draft").value !== text) {
      throw new Error("The job, profile or draft changed while generating the PDF. Save it again.");
    }
    await saveResume({ kind: "tailored", job, blob, name: `tailored-${job.title}.pdf`, source: "generated" });
    reviewedPdfVersion = "";
    await refreshResumes();
  } finally {
    savingPdf = false;
    $("save-tailored-pdf").disabled = false;
  }
}

async function pdfPayload(record) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(record.blob);
  });
  if (typeof data !== "string" || !data.includes(",")) throw new Error("Could not read the saved PDF.");
  return { name: record.name, type: "application/pdf", base64: data.slice(data.indexOf(",") + 1) };
}

function setupEvents() {
  document.querySelectorAll("[data-tab]").forEach(button => {
    button.addEventListener("click", () => {
      for (const id of ["job", "profile", "tracker", "resumes"]) $(id).hidden = button.dataset.tab !== id;
      document.querySelectorAll("[data-tab]").forEach(item =>
        item.setAttribute("aria-pressed", String(item === button)));
    });
  });
  on("profile-form", "submit", async event => {
    event.preventDefault();
    const { companionToken: enteredToken, ...next } = Object.fromEntries(new FormData(event.target));
    if (next.provider === "vscode" && !/^[a-f0-9]{64}$/.test(enteredToken.trim())) {
      throw new Error("Paste the current 64-character pairing token from VS Code before saving.");
    }
    await chrome.storage.session.set({ companionToken: enteredToken.trim() });
    await chrome.storage.local.set({ profile: next });
    companionToken = enteredToken.trim();
    profile = next;
    revision++;
    clearPreview();
    clearAttachment();
    notice("Profile saved on this browser only.");
  });
  on("provider", "change", showProvider);
  on("read-job", "click", async () => {
    const tab = await activeTab();
    const job = await execute(tab.id, readJobPage);
    revision++;
    $("job-title").value = job.title;
    $("job-company").value = job.company;
    $("job-url").value = canonicalUrl(job.url);
    $("job-description").value = job.description;
    $("match").hidden = true;
    $("draft-area").hidden = true;
    $("paste-resume").hidden = false;
    $("resume-choice").value = "";
    reviewedPdfVersion = "";
    clearAttachment();
    $("resume-choice").value = "";
    reviewedPdfVersion = "";
    clearAttachment();
    clearPreview();
    notice(job.description ? "Job text extracted. Check it is the selected job before scoring." :
      "No job description found. Paste it into the description field.", !job.description);
  });
  for (const id of ["job-title", "job-company", "job-description", "job-url"]) {
    on(id, "input", () => {
      revision++;
      $("match").hidden = true;
      $("draft-area").hidden = true;
      $("paste-resume").hidden = false;
    });
  }
  on("score", "click", () => generate("score"));
  on("tailor", "click", () => generate("resume"));
  on("letter", "click", () => generate("letter"));
  on("paste-resume", "click", () => {
    draftType = "tailored-resume";
    $("draft-label").textContent = "Resume draft - paste or edit, then preview";
    $("draft").value = "";
    $("draft-notes").textContent = "";
    $("draft-notes-area").hidden = true;
    $("preview-resume").hidden = false;
    $("save-tailored-pdf").hidden = false;
    $("draft-area").hidden = false;
    $("paste-resume").hidden = true;
    $("draft").focus();
    notice("Paste your existing resume draft, then click Preview resume. No AI request is needed.");
  });
  on("save-tailored-pdf", "click", async () => {
    await saveTailoredDraft();
    notice("PDF saved for this job. Review the saved PDF before attaching it.");
  });
  on("draft", "input", () => {
    clearAttachment();
    if (draftType === "tailored-resume") notice("Draft edited. Click Save PDF for this job to update the saved attachment.");
  });
  on("download-draft", "click", () => {
    const text = draftType === "tailored-resume" ? splitResumeDraft($("draft").value).resume : $("draft").value.trim();
    if (!text) throw new Error("The draft is empty. Generate or enter text before downloading.");
    download(`${draftType}.txt`, text, "text/plain");
  });
  on("preview-resume", "click", () => {
    const parts = splitResumeDraft($("draft").value);
    const html = buildResumeDocument(parts.resume, {
      linkedin: profile.linkedin, github: profile.github, portfolio: profile.portfolio
    });
    if (parts.notes) {
      $("draft-notes").textContent = parts.notes;
      $("draft-notes-area").hidden = false;
    }
    $("print-resume").disabled = true;
    $("resume-preview-status").textContent = "Loading preview...";
    $("resume-frame").srcdoc = html;
    $("resume-preview").showModal();
    notice("Resume preview ready. Close it to edit the draft, or print to save as PDF.");
  });
  on("resume-frame", "load", () => {
    if (!$("resume-preview").open || !$("resume-frame").hasAttribute("srcdoc")) return;
    $("print-resume").disabled = false;
    $("resume-preview-status").textContent = "Preview only - check every claim and remove any remaining review commentary before printing.";
  });
  on("close-resume-preview", "click", () => $("resume-preview").close());
  on("resume-preview", "close", () => {
    $("resume-frame").removeAttribute("srcdoc");
    $("print-resume").disabled = true;
  });
  on("print-resume", "click", () => {
    if ($("print-resume").disabled) return;
    try {
      $("resume-frame").contentWindow.focus();
      $("resume-frame").contentWindow.print();
    } catch (error) {
      $("resume-preview-status").textContent = `Could not open the print dialog: ${error.message}`;
      throw error;
    }
  });
  for (const [id, kind] of [["original-pdf", "original"], ["import-tailored-pdf", "tailored"]]) {
    on(id, "change", async () => {
      const file = $(id).files[0];
      if (!file) return;
      const job = currentJob();
      const key = resumeKey(kind, job);
      if (await getResume(key) && !confirm("Replace the saved PDF for this selection?")) {
        $(id).value = "";
        return;
      }
      await saveResume({ kind, job, blob: file, name: file.name });
      $(id).value = "";
      reviewedPdfVersion = "";
      await refreshResumes();
      notice("PDF saved locally. Nothing was shared with a website.");
    });
  }
  on("refresh-resume-library", "click", refreshResumes);
  on("close-saved-pdf", "click", () => $("saved-pdf-preview").close());
  on("saved-pdf-preview", "close", () => {
    $("saved-pdf-frame").removeAttribute("src");
    if (savedPdfUrl) URL.revokeObjectURL(savedPdfUrl);
    savedPdfUrl = "";
    savedPdf = null;
  });
  on("download-saved-pdf", "click", () => {
    if (!savedPdf) throw new Error("Choose a saved PDF first.");
    download(savedPdf.name, savedPdf.blob, "application/pdf");
  });
  on("resume-choice", "change", () => { reviewedPdfVersion = ""; clearAttachment(); });
  on("review-resume-file", "click", async () => {
    if (!$("resume-choice").value) throw new Error("Choose an Original or Tailored PDF first.");
    await showSavedPdf(await getResume($("resume-choice").value));
  });
  on("prepare-resume-attachment", "click", async () => {
    clearAttachment();
    const record = await getResume($("resume-choice").value);
    if (!record) throw new Error("Choose a saved Original or Tailored PDF first.");
    if (reviewedPdfVersion !== record.version) throw new Error("Click Review selected PDF first, then return here to find upload fields.");
    const tab = await activeTab();
    const fields = await execute(tab.id, resumeFileFields, ["preview"]);
    if (!fields.length) throw new Error("No supported empty resume/CV PDF field found. Embedded frames, shadow roots, ambiguous fields and existing files are unsupported. Download the saved PDF and upload manually.");
    attachment = { tabId: tab.id, url: tab.url, id: record.id, version: record.version, fields };
    for (const field of fields) $("resume-upload-field").add(new Option(`${field.label} (${field.accept || "any file type"})`, field.token));
    $("resume-attachment-summary").textContent = `Share ${describeResume(record)} (${Math.ceil(record.blob.size / 1024)} KB) with ${tab.url}. ${
      record.job ? "Check that this application is for the job shown above; external application URLs are not automatically matched." : ""
    } The site can upload the PDF immediately after attachment.`;
    $("resume-attachment-review").hidden = false;
    notice("Review the selected saved PDF, destination and upload field below. Nothing has been attached yet.");
  });
  on("attach-resume-file", "click", async () => {
    if (!attachment || !$("approve-resume-file").checked) throw new Error("Review the PDF and target website, then check the approval box.");
    const approved = attachment;
    const field = approved.fields.find(item => item.token === $("resume-upload-field").value);
    clearAttachment();
    reviewedPdfVersion = "";
    if (!field) throw new Error("Choose an upload field and review again.");
    $("attach-resume-file").disabled = true;
    try {
      const record = await getResume(approved.id);
      if (!record || record.version !== approved.version) throw new Error("The saved PDF changed. Review it again before attaching.");
      const payload = await pdfPayload(record);
      const tab = await activeTab();
      if (tab.id !== approved.tabId || tab.url !== approved.url) throw new Error("The active page changed. Review the attachment again.");
      const result = await execute(tab.id, resumeFileFields, ["attach", field, payload, approved.url]);
      notice(`Attached ${result.name} to "${result.label}". The website may upload it immediately. Review the page and submit it yourself.`);
    } finally { $("attach-resume-file").disabled = false; }
  });
  on("test-ai", "click", async () => {
    const button = $("test-ai");
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "Checking connection...";
    try {
      if ($("provider").value === "vscode") {
        notice("Connecting to the VS Code companion...");
        const token = $("profile-form").elements.namedItem("companionToken").value.trim();
        const status = await companionRequest("/status", token);
        if (!status.model?.name) throw new Error("The companion returned an invalid model status.");
        notice(`Connected to VS Code: ${status.model.name}. ${status.busy ? "A request is in progress." : "Save your profile to use it."}`);
        return;
      }
      notice("Connecting to Ollama on localhost...");
      const data = await ollamaRequest("/api/tags");
      if (!Array.isArray(data.models)) throw new Error("Ollama returned an invalid model list.");
      const models = data.models.map(model => model.name);
      const selected = $("profile-form").elements.namedItem("model").value.trim();
      if (!models.includes(selected)) {
        throw new Error(`Connected, but "${selected}" is not installed. Available: ${models.join(", ") || "none"}. Run ollama pull ${selected || DEFAULT_MODEL}.`);
      }
      notice(`Connected. Model ${selected} is installed.`);
    } finally {
      button.disabled = false;
      button.textContent = "Check AI connection";
    }
  });
  on("save-job", "click", async () => {
    const job = currentJob();
    const existing = jobs.find(item => item.url === canonicalUrl(job.url));
    await saveJobs(upsertJob(jobs, job, existing?.status || "Saved"));
    notice("Job saved in your local tracker.");
  });
  on("preview", "click", async () => {
    clearPreview();
    const tab = await activeTab();
    const fields = await execute(tab.id, applicationFields, ["preview", contactProfile()]);
    if (!fields.length) throw new Error("No supported empty contact fields found. Save contact details first and open the application form. Fill other fields manually.");
    preview = { tabId: tab.id, url: tab.url, fields };
    for (const field of fields) {
      const label = document.createElement("label");
      label.className = "check";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = true;
      label.append(check, document.createTextNode(`${field.label}: ${field.value}`));
      $("fill-fields").append(label);
    }
    $("fill-preview").hidden = false;
    notice("Review the selected values before filling. Nothing has been entered yet.");
  });
  on("fill", "click", async () => {
    if (!preview) throw new Error("Preview the form first.");
    const tab = await activeTab();
    if (tab.id !== preview.tabId || tab.url !== preview.url) {
      clearPreview();
      throw new Error("The active page changed. Preview the form again.");
    }
    const checks = [...$("fill-fields").querySelectorAll("input")];
    const selected = preview.fields.filter((_, index) => checks[index].checked);
    const result = await execute(tab.id, applicationFields, ["fill", contactProfile(), selected]);
    clearPreview();
    notice(`Filled ${result.filled} of ${selected.length} selected fields. Changed or nonempty fields were skipped. Review the website and submit it yourself.`);
  });
  on("export", "click", () => download("job-tracker.json", JSON.stringify(jobs, null, 2), "application/json"));
  on("delete-data", "click", async () => {
    if (!confirm("Delete your saved profile, tracked jobs and all saved PDFs? This cannot be undone.")) return;
    await clearResumes();
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    profile = {};
    companionToken = "";
    revision++;
    jobs = [];
    $("profile-form").reset();
    $("profile-form").elements.namedItem("model").value = DEFAULT_MODEL;
    showProvider();
    $("match").hidden = true;
    $("draft-area").hidden = true;
    $("paste-resume").hidden = false;
    $("draft").value = "";
    $("draft-notes").textContent = "";
    $("draft-notes-area").hidden = true;
    if ($("resume-preview").open) $("resume-preview").close();
    clearPreview();
    clearAttachment();
    reviewedPdfVersion = "";
    renderJobs();
    await refreshResumes();
    notice("All saved Copilot data deleted from this browser. Downloaded files are not deleted.");
  });
}

async function init() {
  // Never expose the profile to content scripts added in future versions.
  await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  const [saved, session] = await Promise.all([
    chrome.storage.local.get(["profile", "jobs"]),
    chrome.storage.session.get("companionToken")
  ]);
  companionToken = session.companionToken || "";
  profile = saved.profile || {};
  jobs = saved.jobs || [];
  for (const [key, value] of Object.entries(profile)) {
    const field = $("profile-form").elements.namedItem(key);
    if (field) field.value = value;
  }
  $("profile-form").elements.namedItem("model").value = profile.model || DEFAULT_MODEL;
  $("profile-form").elements.namedItem("companionToken").value = companionToken;
  $("provider").value = aiProvider(profile);
  showProvider();
  $("extension-origin").textContent = `Your browser extension ID: ${chrome.runtime.id}`;
  renderJobs();
  setupEvents();
  await refreshResumes();
  if (profile.resume) notice("Ready. Open a job page and click Read current page.");
}

init().catch(error => notice(`Could not load local data: ${error.message}`, true));
