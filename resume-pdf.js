import { PDFDocument, PDFString, StandardFonts } from "./vendor/pdf-lib.js";
import { contactParts, parseResume } from "./resume.js";

export async function createResumePdf(text, links = {}) {
  const blocks = parseResume(text);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const supported = new Set(regular.getCharacterSet());
  for (const character of new Set(JSON.stringify(blocks))) {
    if (/\s/.test(character) || supported.has(character.codePointAt(0))) continue;
    throw new Error(`The PDF font cannot encode "${character}". Use browser Print / Save as PDF and import that PDF instead; no file was saved.`);
  }
  const width = 595.28, height = 841.89, left = 54, top = 46.8, bottom = 46.8;
  const contentWidth = width - left * 2;
  let page, y;
  const newPage = () => { page = pdf.addPage([width, height]); y = height - top; };
  newPage();
  const ensure = space => { if (y - space < bottom) newPage(); };
  const wrap = (runs, available, size) => {
    const lines = [];
    let line = [], used = 0;
    const flush = () => { if (line.length) lines.push(line); line = []; used = 0; };
    for (const run of runs) {
      for (const word of run.text.match(/\s+|\S+/gu) || []) {
        const pieces = run.font.widthOfTextAtSize(word, size) > available ? [...word] : [word];
        for (const text of pieces) {
          const length = run.font.widthOfTextAtSize(text, size);
          if (used + length > available && line.length) flush();
          if (!line.length && /^\s+$/.test(text)) continue;
          line.push({ ...run, text, length });
          used += length;
        }
      }
    }
    flush();
    return lines;
  };
  const drawLine = (line, x, size) => {
    for (const run of line) {
      page.drawText(run.text, { x, y: y - size, size, font: run.font });
      if (run.url) {
        page.node.addAnnot(pdf.context.register(pdf.context.obj({
          Type: "Annot", Subtype: "Link", Rect: [x, y - size - 2, x + run.length, y + 2],
          Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(run.url) }
        })));
      }
      x += run.length;
    }
  };
  const write = (runs, { size = 11, leading = 13.6, indent = 0, center = false, bullet = false } = {}) => {
    const lines = wrap(runs, contentWidth - indent, size);
    for (let index = 0; index < lines.length; index++) {
      ensure(leading);
      const line = lines[index];
      const lineWidth = line.reduce((sum, run) => sum + run.length, 0);
      if (bullet && index === 0) page.drawText("\u2022", { x: left + 2, y: y - size, font: regular, size });
      drawLine(line, center ? left + (contentWidth - lineWidth) / 2 : left + indent, size);
      y -= leading;
    }
  };
  const pair = (first, last, font) => {
    const rightWidth = Math.min(contentWidth * .42, Math.max(font.widthOfTextAtSize(last, 11), 1));
    const a = wrap([{ text: first, font }], contentWidth - rightWidth - 12, 11);
    const b = wrap([{ text: last, font }], rightWidth, 11);
    const count = Math.max(a.length, b.length);
    for (let index = 0; index < count; index++) {
      ensure(13.6);
      if (a[index]) drawLine(a[index], left, 11);
      if (b[index]) {
        const length = b[index].reduce((sum, run) => sum + run.length, 0);
        drawLine(b[index], left + contentWidth - length, 11);
      }
      y -= 13.6;
    }
  };
  for (const block of blocks) {
    switch (block.type) {
      case "header":
        write([{ text: block.name, font: bold }], { size: 21, leading: 25, center: true });
        for (let index = 0; index < block.lines.length; index++) {
          y -= index === 0 ? 6 : index === 1 ? 5 : 3;
          write(contactParts(block.lines[index], links).map(part => ({ ...part, font: regular })), {
            size: index === 0 ? 11 : 10, leading: index === 0 ? 14 : 12, center: true
          });
        }
        y -= 8;
        break;
      case "section":
        ensure(54);
        y -= 8;
        write([{ text: block.text, font: bold }]);
        page.drawLine({ start: { x: left, y: y - 1 }, end: { x: width - left, y: y - 1 }, thickness: .5 });
        y -= 5;
        break;
      case "paragraph":
        write([{ text: block.text, font: regular }]);
        break;
      case "skill":
        write([{ text: `${block.label}: `, font: bold }, { text: block.text, font: regular }]);
        y -= 1;
        break;
      case "list":
        y -= 2;
        for (const item of block.items) {
          write([{ text: item, font: regular }], { indent: 14.3, bullet: true });
          y -= 2;
        }
        break;
      case "role":
        if (block.pageBreak && y < height - top) newPage();
        ensure(54);
        y -= 3;
        pair(block.title, block.date, bold);
        if (block.department || block.location) pair(block.department, block.location, italic);
        y -= 2;
        break;
      default: throw new Error("Unsupported resume section.");
    }
  }
  pdf.setTitle("Resume");
  pdf.setProducer("Local Job Copilot / pdf-lib");
  return new Blob([await pdf.save()], { type: "application/pdf" });
}
