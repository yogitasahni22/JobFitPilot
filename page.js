// These functions are serialized into the active tab; keep them self-contained.
export function readJobPage() {
  const text = selector => document.querySelector(selector)?.innerText?.trim() || "";
  const description =
    text(".jobs-description__content") ||
    text(".jobs-box__html-content") ||
    text("[data-testid='job-description']") ||
    text("#jobDescriptionText") ||
    text(".job-description") ||
    text("main") || "";
  return {
    title: text(".job-details-jobs-unified-top-card__job-title") || text("h1") || document.title,
    company: text(".job-details-jobs-unified-top-card__company-name") ||
      text("[data-testid='company-name']"),
    url: location.href,
    description: description.slice(0, 24000)
  };
}

export function applicationFields(action, profile, approved = []) {
  const values = {
    firstname: profile.firstName, givenname: profile.firstName,
    lastname: profile.lastName, familyname: profile.lastName, surname: profile.lastName,
    name: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    fullname: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    email: profile.email, emailaddress: profile.email,
    phone: profile.phone, phonenumber: profile.phone, telephone: profile.phone,
    linkedin: profile.linkedin, linkedinurl: profile.linkedin,
    linkedinprofile: profile.linkedin, linkedinprofileurl: profile.linkedin,
    portfolio: profile.portfolio, portfoliourl: profile.portfolio,
    website: profile.portfolio, personalwebsite: profile.portfolio
  };
  const normalize = value => value.toLowerCase().replace(/[^a-z]/g, "");
  const controls = [...document.querySelectorAll("input")];
  const occurrences = new Map();
  const candidates = [];
  for (const element of controls) {
    if (!["text", "email", "tel", "url"].includes(element.type) ||
        element.disabled || element.readOnly ||
        !element.getClientRects().length ||
        element.getAttribute("aria-hidden") === "true" ||
        element.closest("[hidden], [inert], [aria-hidden='true']")) continue;
    const labelled = (element.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
    const label = [...(element.labels || [])].map(item => item.textContent).join(" ").trim() ||
      element.getAttribute("aria-label") || labelled || element.placeholder ||
      element.name || element.id;
    // Visible wording wins over technical names. Do not guess screening answers.
    const key = normalize(label || "");
    const value = Object.hasOwn(values, key) ? values[key] : "";
    if (!value) continue;
    const fingerprint = JSON.stringify([element.id, element.name, element.type, label]);
    const occurrence = occurrences.get(fingerprint) || 0;
    occurrences.set(fingerprint, occurrence + 1);
    if (element.value.trim()) continue;
    const token = `${fingerprint}:${occurrence}`;
    candidates.push({ token, label, value, element });
  }
  if (action === "preview") return candidates.map(({ token, label, value }) => ({ token, label, value }));
  if (action !== "fill") throw new Error("Unknown form action.");
  let filled = 0;
  for (const candidate of candidates) {
    if (!approved.some(item => item.token === candidate.token && item.value === candidate.value)) continue;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(candidate.element, candidate.value);
    candidate.element.dispatchEvent(new Event("input", { bubbles: true }));
    candidate.element.dispatchEvent(new Event("change", { bubbles: true }));
    filled++;
  }
  return { filled };
}

export function resumeFileFields(action, approved, file, expectedUrl) {
  const candidates = () => [...document.querySelectorAll('input[type="file"]')].flatMap(element => {
    if (element.matches(":disabled") || element.multiple || element.webkitdirectory ||
        element.closest("[inert], [aria-hidden='true']")) return [];
    const isVisible = target => target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const labels = [...(element.labels || [])].filter(isVisible);
    const visible = isVisible(element);
    if (!visible && !labels.length) return [];
    const labelled = (element.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
    const label = labels.map(item => item.textContent).join(" ").trim() ||
      (visible ? element.getAttribute("aria-label") || labelled : "");
    if (!/\b(?:resume|cv|curriculum vitae)\b/i.test(label) ||
        /\b(?:cover letter|passport|photo|certificate|identity)\b/i.test(label)) return [];
    const accept = element.accept.toLowerCase().split(",").map(value => value.trim()).filter(Boolean);
    if (accept.length && !accept.some(value => [".pdf", "application/pdf", "application/*", "*/*"].includes(value))) return [];
    return [{ element, label, accept: element.accept }];
  });
  if (action === "preview") {
    const fields = candidates().filter(item => !item.element.files.length).map(item => ({
      ...item, token: crypto.randomUUID()
    }));
    globalThis.__localJobCopilotFileReview = { url: location.href, fields };
    return fields.map(({ token, label, accept }) => ({ token, label, accept }));
  }
  if (action !== "attach") throw new Error("Unknown resume attachment action.");
  const review = globalThis.__localJobCopilotFileReview;
  globalThis.__localJobCopilotFileReview = null;
  if (!review || location.href !== expectedUrl || review.url !== expectedUrl) {
    throw new Error("The page changed. Review the attachment again.");
  }
  const previous = review.fields.find(item => item.token === approved?.token);
  const target = previous && candidates().find(item =>
    item.element === previous.element && item.label === previous.label && item.accept === previous.accept);
  if (!target || target.element.files.length) throw new Error("The upload field changed or already has a file. Review again; nothing was replaced.");
  if (file?.type !== "application/pdf" || !/\.pdf$/i.test(file.name || "") ||
      typeof file.base64 !== "string" || file.base64.length > 7 * 1024 * 1024) {
    throw new Error("Invalid PDF attachment.");
  }
  const bytes = Uint8Array.from(atob(file.base64), character => character.charCodeAt(0));
  if (!bytes.length || bytes.length > 5 * 1024 * 1024 ||
      String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error("Invalid PDF attachment.");
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], file.name, { type: "application/pdf" }));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "files").set.call(target.element, transfer.files);
  target.element.dispatchEvent(new Event("input", { bubbles: true }));
  target.element.dispatchEvent(new Event("change", { bubbles: true }));
  if (target.element.files.length !== 1 || target.element.files[0].name !== file.name ||
      target.element.files[0].size !== bytes.length) {
    throw new Error("The website changed the field after receiving the PDF. It may already have uploaded it. Check the page before retrying.");
  }
  return { name: file.name, label: target.label };
}
