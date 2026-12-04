import test from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDocument, decodePDFRawStream } from "pdf-lib";
import { createResumePdf } from "../resume-pdf.js";
import { resumeKey, validatePdf } from "../resume-library.js";
import { resumeFileFields } from "../page.js";

test("generated PDF preserves selectable text, excludes review notes and paginates without truncation", async () => {
  const text = "SAMPLE PERSON\nSoftware Engineer\nSample City | sample@example.com\nGitHub\n\nTECHNICAL SKILLS\nBackend: C#, .NET, SQL\n\nPROFESSIONAL EXPERIENCE\nExample Co | Engineer II | Sep 2026 - Present\nCloud Services | Sample City\n" +
    Array.from({ length: 85 }, (_, index) => `- Achievement ${index + 1}: Designed reliable services with diagnostic tooling, deployment validation and focused tests.`).join("\n") +
    "\n\nExample Co | Engineer | Nov 2024 - Aug 2026\nCloud Services | Sample City\n- FINAL SUPPORTED ACHIEVEMENT.\n\nGAPS TO REVIEW\nDO NOT INCLUDE PRIVATE NOTES";
  const blob = await createResumePdf(text, { github: "https://github.com/sample" });
  await validatePdf(blob);
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  assert.ok(pdf.getPageCount() >= 3);
  let content = "";
  let annotations = 0;
  for (const page of pdf.getPages()) {
    assert.ok(Math.abs(page.getWidth() - 595.28) < .1);
    assert.ok(Math.abs(page.getHeight() - 841.89) < .1);
    annotations += page.node.Annots()?.size() || 0;
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    for (const reference of streams) {
      const source = Buffer.from(decodePDFRawStream(pdf.context.lookup(reference)).decode()).toString("latin1");
      for (const match of source.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        content += Buffer.from(match[1], "hex").toString("latin1");
      }
    }
  }
  assert.match(content, /SAMPLE PERSON/);
  assert.match(content, /Backend: C#, .NET, SQL/);
  assert.match(content, /Achievement 85:/);
  assert.match(content, /FINAL SUPPORTED ACHIEVEMENT/);
  assert.doesNotMatch(content, /PRIVATE NOTES|GAPS TO REVIEW/);
  assert.ok(annotations >= 2);
});

test("PDF generation explicitly rejects unsupported glyphs rather than dropping resume facts", async () => {
  await assert.rejects(createResumePdf("SAMPLE\nEngineer\n\nSUMMARY\nBuilt services \u{1f680}"), /font cannot encode/);
});

test("resume storage keys isolate each job and imported files must contain PDF bytes", async () => {
  assert.equal(resumeKey("original"), "original");
  assert.equal(resumeKey("tailored", { title: "Engineer", url: "https://example.com/job/1?utm_source=x" }),
    "tailored:https://example.com/job/1");
  assert.notEqual(resumeKey("tailored", { title: "Engineer", url: "https://example.com/job/1" }),
    resumeKey("tailored", { title: "Engineer", url: "https://example.com/job/2" }));
  assert.throws(() => resumeKey("tailored", { title: "Engineer" }), /title and URL/);
  await assert.rejects(validatePdf(new Blob(["not a PDF"], { type: "application/pdf" })), /not a PDF/);
  await assert.rejects(validatePdf(new Blob()), /5 MB/);
});

class Upload {
  constructor(label, accept = ".pdf") {
    this.labels = [{ textContent: label, checkVisibility: () => true }];
    this.accept = accept;
    this.files = [];
    this.events = [];
    this.visible = true;
  }
  get files() { return this.selected; }
  set files(value) { this.selected = value; }
  matches() { return Boolean(this.disabled); }
  closest() { return null; }
  getAttribute() { return ""; }
  checkVisibility() { return this.visible; }
  dispatchEvent(event) { this.events.push(event.type); }
}

function withUploads(inputs, action) {
  const keys = ["document", "location", "HTMLInputElement", "DataTransfer", "__localJobCopilotFileReview"];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  let controls = inputs;
  Object.assign(globalThis, {
    document: { querySelectorAll: () => controls, getElementById: () => null },
    location: { href: "https://apply.example/job/1" },
    HTMLInputElement: Upload,
    DataTransfer: class {
      constructor() {
        this.files = [];
        this.items = { add: file => this.files.push(file) };
      }
    }
  });
  try { action(next => { controls = next; }); }
  finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
}

const attachmentPdf = {
  name: "approved.pdf", type: "application/pdf",
  base64: Buffer.from("%PDF-1.7\nsynthetic fixture").toString("base64")
};

test("attachment discovers only empty resume PDF fields and requires a one-use reviewed token", () => {
  const resume = new Upload("Upload resume");
  const cover = new Upload("Cover letter");
  const existing = new Upload("CV");
  existing.files = [new File(["existing"], "existing.pdf")];
  const wrongType = new Upload("Resume", ".docx");
  withUploads([resume, cover, existing, wrongType], () => {
    const fields = resumeFileFields("preview");
    assert.equal(fields.length, 1);
    assert.equal(resume.files.length, 0);
    assert.deepEqual(resumeFileFields("attach", fields[0], attachmentPdf, location.href), {
      name: "approved.pdf", label: "Upload resume"
    });
    assert.equal(resume.files[0].name, "approved.pdf");
    assert.deepEqual(resume.events, ["input", "change"]);
    assert.equal(existing.files[0].name, "existing.pdf");
    assert.equal(cover.files.length, 0);
    assert.throws(() => resumeFileFields("attach", fields[0], attachmentPdf, location.href), /Review/);
  });
});

test("attachment rejects replaced elements, changed pages and changed file restrictions", () => {
  const resume = new Upload("Resume");
  withUploads([resume], replace => {
    let fields = resumeFileFields("preview");
    replace([new Upload("Resume")]);
    assert.throws(() => resumeFileFields("attach", fields[0], attachmentPdf, location.href), /field changed/);
    replace([resume]);
    fields = resumeFileFields("preview");
    location.href = "https://apply.example/other";
    assert.throws(() => resumeFileFields("attach", fields[0], attachmentPdf, "https://apply.example/job/1"), /page changed/);
    fields = resumeFileFields("preview");
    resume.accept = ".docx";
    assert.throws(() => resumeFileFields("attach", fields[0], attachmentPdf, location.href), /field changed/);
    assert.equal(resume.files.length, 0);
  });
});
