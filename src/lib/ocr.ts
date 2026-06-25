/**
 * OCR service with two backends:
 *
 * 1. Tesseract.js (default, no config needed) — runs locally in Node.js,
 *    downloads ~15 MB of language data on first use, then caches it.
 *    Good enough for clean printed receipts.
 *
 * 2. Google Cloud Vision (optional, set GOOGLE_VISION_API_KEY) — higher
 *    accuracy for crumpled/thermal/faded receipts. Used automatically when
 *    the env var is present.
 */

import { parseReceiptText } from "./receipt-parser";
import type { ParsedReceipt } from "./receipt-parser";

export type OcrStatus =
  | "SUCCESS"
  | "OCR_UNAVAILABLE"
  | "OCR_FAILED"
  | "LOW_CONFIDENCE";

export interface OcrResult {
  status: OcrStatus;
  rawText: string;
  parsed: ParsedReceipt | null;
  errorMessage?: string;
}

const LOW_CONFIDENCE_THRESHOLD = 0.4;

export async function runOcr(fileBuffer: Buffer, mimeType: string): Promise<OcrResult> {
  const apiKey = process.env.GOOGLE_VISION_API_KEY;
  const hasAdc = !!process.env.GOOGLE_APPLICATION_CREDENTIALS;

  // Google Vision takes priority if configured
  if (apiKey || hasAdc) {
    return runGoogleVision(fileBuffer, mimeType, apiKey ?? null);
  }

  // Fall back to local Tesseract.js (always available)
  return runTesseract(fileBuffer);
}

// ─── Tesseract.js (local, no credentials) ────────────────────────────────────

async function runTesseract(fileBuffer: Buffer): Promise<OcrResult> {
  try {
    const { createWorker } = await import("tesseract.js");

    const worker = await createWorker("eng", 1, {
      logger: () => {}, // suppress verbose download/progress logs
    });

    // Tesseract accepts a Buffer directly
    const { data } = await worker.recognize(fileBuffer);
    await worker.terminate();

    const rawText = data.text?.trim() ?? "";

    if (!rawText) {
      return {
        status: "OCR_FAILED",
        rawText: "",
        parsed: null,
        errorMessage: "No text could be detected in the image.",
      };
    }

    const parsed = parseReceiptText(rawText);

    if (parsed.overallConfidence < LOW_CONFIDENCE_THRESHOLD) {
      return {
        status: "LOW_CONFIDENCE",
        rawText,
        parsed,
        errorMessage: `Low confidence (${Math.round(parsed.overallConfidence * 100)}%). Verify fields before confirming.`,
      };
    }

    return { status: "SUCCESS", rawText, parsed };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: "OCR_FAILED",
      rawText: "",
      parsed: null,
      errorMessage: `OCR failed: ${message}`,
    };
  }
}

// ─── Google Cloud Vision (optional, higher accuracy) ─────────────────────────

async function runGoogleVision(
  fileBuffer: Buffer,
  mimeType: string,
  apiKey: string | null
): Promise<OcrResult> {
  try {
    const base64Content = fileBuffer.toString("base64");
    const endpoint = apiKey
      ? `https://vision.googleapis.com/v1/images:annotate?key=${apiKey}`
      : "https://vision.googleapis.com/v1/images:annotate";

    const headers: Record<string, string> = { "Content-Type": "application/json" };

    if (!apiKey && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      try {
        const { GoogleAuth } = await import("google-auth-library");
        const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-vision"] });
        const client = await auth.getClient();
        const token = await client.getAccessToken();
        if (token.token) headers["Authorization"] = `Bearer ${token.token}`;
      } catch {
        // auth failed — fall through to unauthenticated (will likely 401)
      }
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requests: [{
          image: { content: base64Content },
          features: [{ type: "DOCUMENT_TEXT_DETECTION", maxResults: 1 }],
          imageContext: { languageHints: ["en"] },
        }],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      // If Google Vision fails, fall back to Tesseract
      console.warn(`[OCR] Google Vision failed (${response.status}), falling back to Tesseract`);
      return runTesseract(fileBuffer);
    }

    const data = await response.json() as VisionApiResponse;
    const ocrResult = data.responses?.[0];

    if (!ocrResult || ocrResult.error) {
      console.warn("[OCR] Google Vision returned error, falling back to Tesseract");
      return runTesseract(fileBuffer);
    }

    const rawText = ocrResult.fullTextAnnotation?.text ?? "";
    if (!rawText) return runTesseract(fileBuffer);

    const parsed = parseReceiptText(rawText);

    if (parsed.overallConfidence < LOW_CONFIDENCE_THRESHOLD) {
      return { status: "LOW_CONFIDENCE", rawText, parsed };
    }

    return { status: "SUCCESS", rawText, parsed };
  } catch (err) {
    console.warn("[OCR] Google Vision threw, falling back to Tesseract:", err);
    return runTesseract(fileBuffer);
  }
}

interface VisionApiResponse {
  responses?: Array<{
    fullTextAnnotation?: { text: string };
    error?: { code: number; message: string };
  }>;
}
