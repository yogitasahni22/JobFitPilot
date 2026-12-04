export function splitResumeDraft(value) {
  const lines = value.replace(/\r\n?/g, "\n").split("\n")
    .filter(line => !/^```(?:text|plaintext|markdown)?\s*$/i.test(line.trim()));
  const marker = lines.findIndex(line =>
    /^(?:#{1,6}\s*)?(?:\*\*|__)?gaps to review:?(?:\*\*|__)?\s*:?\s*$/i.test(line.trim()));
  return {
    resume: (marker < 0 ? lines : lines.slice(0, marker)).join("\n").trim(),
    notes: marker < 0 ? "" : lines.slice(marker + 1).join("\n").trim()
  };
}

const plainText = value => value.replace(/^#{1,6}\s+/, "")
  .replace(/\*\*(.*?)\*\*/g, "$1").replace(/__(.*?)__/g, "$1");
const escapeHtml = value => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);
const isHeading = line => /^#{1,6}\s+/.test(line.trim()) ||
  /^[A-Z][A-Z &/(),:.-]{2,69}$/.test(plainText(line.trim()));
const hasDateRange = value =>
  /\b(?:19|20)\d{2}\s*(?:--?|[\u2013\u2014])\s*(?:present|current|(?:[A-Za-z]+\s+)?(?:19|20)\d{2})\b/i.test(value);

export function contactParts(value, links = {}) {
  return value.split(/(\b(?:LinkedIn|GitHub|Portfolio)\b|https?:\/\/[^\s|<>]+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi)
    .map((part, index) => {
      if (index % 2 === 0) return { text: part };
      const email = part.includes("@") && !/^https?:/i.test(part);
      const target = /^https?:/i.test(part) ? part : email ? `mailto:${part}` : links[part.toLowerCase()];
      if (!target) return { text: part };
      let url;
      try { url = new URL(target); }
      catch { throw new Error(`Invalid ${part} link. Check the URL in Profile or the draft.`); }
      if (!(email ? ["mailto:"] : ["http:", "https:"]).includes(url.protocol)) {
        throw new Error(`Unsupported ${part} link. Use an http or https URL.`);
      }
      return { text: part, url: url.href };
    });
}

function readRole(lines, index) {
  const title = plainText(lines[index].trim()).split(/\s*\|\s*/);
  if (title.length < 2) return null;
  let date = hasDateRange(title.at(-1)) ? title.pop() : "";
  let details = [];
  let consumed = 0;
  if (!date) {
    const next = plainText((lines[index + 1] || "").trim()).split(/\s*\|\s*/);
    if (hasDateRange(next.at(-1))) {
      date = next.pop();
      details = next;
      consumed++;
    }
  }
  if (!date) return null;
  if (!details.length) {
    const next = (lines[index + consumed + 1] || "").trim();
    if (next.includes("|") && !/^[-*+\u2022]\s/.test(next) && !hasDateRange(next) && !isHeading(next)) {
      details = plainText(next).split(/\s*\|\s*/);
      consumed++;
    }
  }
  const location = details.length > 1 ? details.pop() : "";
  return { title: title.join(" | "), date, department: details.join(" | "), location, consumed };
}

export function parseResume(value) {
  const { resume } = splitResumeDraft(value);
  if (!resume) throw new Error("Generate or paste a resume draft before previewing.");
  const lines = resume.split("\n");
  const name = plainText(lines.shift().trim());
  const firstSection = lines.findIndex(isHeading);
  const header = lines.splice(0, firstSection < 0 ? lines.length : firstSection)
    .map(line => plainText(line.trim())).filter(Boolean);
  const blocks = [{ type: "header", name, lines: header }];
  let section = "";
  let roleCount = 0;
  let paragraph = [];
  let bullets = [];
  let bullet = [];
  const flushParagraph = () => {
    if (paragraph.length) {
      const text = paragraph.join(" ");
      const skill = /SKILLS/i.test(section) && text.match(/^([^:]{1,70}):\s*(.+)$/);
      blocks.push(skill ? { type: "skill", label: skill[1], text: skill[2] } :
        { type: "paragraph", text });
    }
    paragraph = [];
  };
  const flushBullet = () => {
    if (bullet.length) bullets.push(bullet.join(" "));
    bullet = [];
  };
  const flushList = () => {
    flushBullet();
    if (bullets.length) blocks.push({ type: "list", items: bullets });
    bullets = [];
  };
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const line = plainText(raw.trim());
    const item = line.match(/^[-*+\u2022]\s+(.+)/);
    let role;
    if (!line || /^[-*_]{3,}$/.test(line)) {
      flushParagraph();
      flushList();
    } else if (item) {
      flushParagraph();
      flushBullet();
      bullet.push(item[1]);
    } else if (isHeading(raw) && !(/^\s/.test(raw) && (paragraph.length || bullet.length))) {
      flushParagraph();
      flushList();
      section = line;
      roleCount = 0;
      blocks.push({ type: "section", text: line });
    } else if (/(?:EXPERIENCE|EMPLOYMENT|WORK HISTORY)/i.test(section) &&
        (role = readRole(lines, index))) {
      flushParagraph();
      flushList();
      roleCount++;
      blocks.push({ type: "role", ...role, pageBreak: roleCount === 2 });
      index += role.consumed;
    } else if (bullet.length) {
      bullet.push(line);
    } else {
      if (/SKILLS/i.test(section) && /^[^:]{1,70}:\s*\S/.test(line)) flushParagraph();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

export function buildResumeDocument(value, links = {}) {
  const contactLine = line => contactParts(line, links).map(part => part.url ?
    `<a href="${escapeHtml(part.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part.text)}</a>` :
    escapeHtml(part.text)).join("");
  const blocks = parseResume(value).map(block => {
    switch (block.type) {
      case "header": return `<header><h1>${escapeHtml(block.name)}</h1>${block.lines.map((line, index) =>
        `<p class="${index === 0 ? "headline" : "contact"}">${contactLine(line)}</p>`).join("")}</header>`;
      case "section": return `<h2>${escapeHtml(block.text)}</h2>`;
      case "paragraph": return `<p>${escapeHtml(block.text)}</p>`;
      case "skill": return `<p class="skill"><strong>${escapeHtml(block.label)}:</strong> ${escapeHtml(block.text)}</p>`;
      case "list": return `<ul>${block.items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
      case "role": return `<div class="role${block.pageBreak ? " page-break" : ""}"><div class="role-row"><strong>${escapeHtml(block.title)}</strong><strong>${escapeHtml(block.date)}</strong></div>${
        block.department || block.location ? `<div class="role-row role-meta"><span>${escapeHtml(block.department)}</span><span>${escapeHtml(block.location)}</span></div>` : ""}</div>`;
      default: throw new Error("Unsupported resume section.");
    }
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Resume</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; padding: 20px; background: #e8edf3; color: black; font: 11pt/13.6pt "Times New Roman", Times, serif; }
main { max-width: 210mm; margin: auto; padding: 16.51mm 19.05mm; background: white; overflow-wrap: anywhere; }
header { text-align: center; margin-bottom: 8pt; }
h1 { margin: 0; font-size: 21pt; line-height: 25pt; }
.headline { margin-top: 6pt; font-size: 11pt; line-height: 14pt; }
.contact { margin-top: 3pt; font-size: 10pt; line-height: 12pt; }
.headline + .contact { margin-top: 5pt; }
h2 { margin: 8pt 0 4pt; padding-bottom: 1pt; border-bottom: .5pt solid black; font-size: 11pt; line-height: 13.6pt; break-after: avoid; }
p { margin: 0; }
.skill { margin-bottom: 1pt; }
.role { margin-top: 3pt; margin-bottom: 2pt; break-inside: avoid; break-after: avoid; }
.role-row { display: flex; justify-content: space-between; gap: 12pt; }
.role-row > :first-child { min-width: 0; }
.role-row > :last-child { flex-shrink: 0; text-align: right; }
.role-meta { font-style: italic; }
ul { padding-left: 1.3em; margin: 2pt 0; }
li { margin-bottom: 2pt; break-inside: avoid; }
a { color: inherit; text-decoration: none; }
@media screen and (max-width: 600px) {
  body { padding: 8px; }
  main { padding: 18px; }
  .role-row { flex-wrap: wrap; gap: 0 8pt; }
  .role-row > :last-child { flex-shrink: 1; margin-left: auto; }
}
@page { size: A4; margin: 16.51mm 19.05mm; }
@media print {
  body { padding: 0; background: white; color: black; }
  main { max-width: none; margin: 0; padding: 0; }
  .page-break { break-before: page; }
}
</style></head><body><main>${blocks.join("\n")}</main></body></html>`;
}
