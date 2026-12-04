import { canonicalUrl } from "./core.js";

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const database = "local-job-copilot-resumes";

export function resumeKey(kind, job) {
  if (kind === "original") return "original";
  if (kind !== "tailored") throw new Error("Unknown resume type.");
  if (!job?.title?.trim() || !job.url?.trim()) throw new Error("Enter the job title and URL before saving a tailored PDF.");
  return `tailored:${canonicalUrl(job.url)}`;
}

export async function validatePdf(blob) {
  if (!(blob instanceof Blob) || !blob.size || blob.size > MAX_PDF_BYTES) {
    throw new Error("Choose a nonempty PDF no larger than 5 MB.");
  }
  if (await blob.slice(0, 5).text() !== "%PDF-") throw new Error("The selected file is not a PDF.");
}

async function transaction(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Resume storage is blocked. Close other Copilot panels and retry."));
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("files", mode);
      const request = operation(tx.objectStore("files"));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error || new Error("Resume storage failed."));
      tx.onabort = () => reject(tx.error || new Error("Resume storage was aborted."));
    });
  } finally { db.close(); }
}

export const listResumes = () => transaction("readonly", store => store.getAll());
export const getResume = id => transaction("readonly", store => store.get(id));
export const deleteResume = id => transaction("readwrite", store => store.delete(id));
export const clearResumes = () => transaction("readwrite", store => store.clear());

export async function saveResume({ kind, job, blob, name, source = "imported" }) {
  const id = resumeKey(kind, job);
  await validatePdf(blob);
  const safeName = (name || "resume.pdf").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 160);
  const record = {
    id, kind, blob: new Blob([blob], { type: "application/pdf" }),
    name: /\.pdf$/i.test(safeName) ? safeName : `${safeName}.pdf`,
    job: kind === "tailored" ? { title: job.title.trim(), company: job.company || "", url: canonicalUrl(job.url) } : null,
    source, savedAt: new Date().toISOString(), version: crypto.randomUUID()
  };
  await transaction("readwrite", store => store.put(record));
  return record;
}
