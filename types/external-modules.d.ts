declare module "pdf-parse" {
  import type { Buffer } from "node:buffer";

  export interface PdfParseResult {
    numpages?: number;
    text: string;
    info?: unknown;
    metadata?: unknown;
  }

  export default function pdfParse(
    dataBuffer: Buffer | Uint8Array | ArrayBuffer,
    options?: Record<string, unknown>
  ): Promise<PdfParseResult>;
}

declare module "mammoth" {
  import type { Buffer } from "node:buffer";

  export interface MammothResult {
    value: string;
    messages: unknown[];
  }

  export function extractRawText(input: { buffer: Buffer }): Promise<MammothResult>;
}
