import { Buffer } from "node:buffer";

const MAX_RESUME_BYTES = 8 * 1024 * 1024;

export const assertAllowedResume = (file: File) => {
  const lowerName = file.name.toLowerCase();
  const allowed =
    file.type === "application/pdf" ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    file.type.startsWith("text/") ||
    lowerName.endsWith(".pdf") ||
    lowerName.endsWith(".docx") ||
    lowerName.endsWith(".txt") ||
    lowerName.endsWith(".md");

  if (!allowed) {
    throw new Error("Upload a PDF, DOCX, TXT, or Markdown resume.");
  }

  if (file.size > MAX_RESUME_BYTES) {
    throw new Error("Resume file is too large. Keep uploads under 8 MB for this prototype.");
  }
};

export const extractResumeText = async (file: File): Promise<string> => {
  assertAllowedResume(file);

  const lowerName = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (file.type === "application/pdf" || lowerName.endsWith(".pdf")) {
    const { default: pdfParse } = await import("pdf-parse");
    const result = await pdfParse(buffer);
    return result.text.trim();
  }

  if (
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx")
  ) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    return result.value.trim();
  }

  return buffer.toString("utf8").trim();
};

export const safeResumeFileName = (name: string) =>
  name
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120) || "resume";
