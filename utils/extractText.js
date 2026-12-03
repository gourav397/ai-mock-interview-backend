
const fs = require("fs");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const path = require("path");

function estimatePages(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 500));
}

async function extractTextWithMetadata(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === ".pdf") {
    const buffer = fs.readFileSync(filePath);
    const data = await pdfParse(buffer);

    return {
      text: data.text || "",
      pageCount: Math.max(1, Number(data.numpages) || 1),
    };
  }

  if (ext === ".docx") {
    const result = await mammoth.extractRawText({ path: filePath });
    const text = result.value || "";

    return {
      text,
      pageCount: estimatePages(text),
    };
  }

  if (ext === ".txt") {
    const text = fs.readFileSync(filePath, "utf8");

    return {
      text,
      pageCount: estimatePages(text),
    };
  }

  throw new Error("Unsupported File Type");
}

// Existing imports that expect a string continue working.
async function extractText(filePath) {
  const result = await extractTextWithMetadata(filePath);
  return result.text;
}

extractText.withMetadata = extractTextWithMetadata;

module.exports = extractText;
