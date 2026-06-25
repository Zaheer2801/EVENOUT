/**
 * Receipt image upload endpoint.
 * Local dev: saves to public/uploads/ with a unique filename.
 * Production: swap the saveFile() call for an S3 PutObject.
 *
 * After saving, runs OCR and returns the parsed receipt data so the
 * client can redirect to the review page.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { runOcr } from "@/lib/ocr";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { randomUUID } from "crypto";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = formData.get("file") as File | null;
  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json(
      { error: `Unsupported file type: ${file.type}. Use JPEG, PNG, WebP, HEIC, or PDF.` },
      { status: 400 }
    );
  }

  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: "File too large. Maximum size is 10 MB." },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // Save file locally (swap for S3 in production)
  const ext = file.name.split(".").pop() ?? "jpg";
  const filename = `${randomUUID()}.${ext}`;
  const uploadDir = join(process.cwd(), "public", "uploads");

  try {
    await mkdir(uploadDir, { recursive: true });
    await writeFile(join(uploadDir, filename), buffer);
  } catch (err) {
    console.error("[Upload] File save failed:", err);
    return NextResponse.json({ error: "Failed to save file" }, { status: 500 });
  }

  const imageUrl = `/uploads/${filename}`;

  // Run OCR
  const ocrResult = await runOcr(buffer, file.type);

  return NextResponse.json({
    imageUrl,
    ocrStatus: ocrResult.status,
    rawText: ocrResult.rawText,
    parsed: ocrResult.parsed,
    errorMessage: ocrResult.errorMessage,
  });
}
