"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useDropzone } from "react-dropzone";
import { api } from "@/lib/trpc/client";
import { toast } from "@/components/ui/toaster";
import { Upload, Image, FileText, AlertCircle, Loader2, ArrowLeft, PenSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ParsedReceipt } from "@/lib/receipt-parser";

type UploadStep = "idle" | "uploading" | "processing" | "done" | "error";

export default function NewReceiptPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const router = useRouter();
  const [step, setStep] = useState<UploadStep>("idle");
  const [error, setError] = useState<string | null>(null);

  const saveOcr = api.receipts.saveOcrResult.useMutation();

  async function processFile(file: File) {
    setStep("uploading");
    setError(null);

    const formData = new FormData();
    formData.append("file", file);

    let uploadRes: {
      imageUrl: string;
      ocrStatus: string;
      rawText: string;
      parsed: ParsedReceipt | null;
      errorMessage?: string;
    };

    try {
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Upload failed");
      }
      uploadRes = await res.json();
    } catch (err) {
      setStep("error");
      setError(err instanceof Error ? err.message : "Upload failed. Please try again.");
      return;
    }

    setStep("processing");

    try {
      const { parsed, rawText, ocrStatus, imageUrl } = uploadRes;

      const result = await saveOcr.mutateAsync({
        groupId,
        imageUrl,
        ocrRawText: rawText,
        ocrStatus: ocrStatus as "SUCCESS" | "OCR_UNAVAILABLE" | "OCR_FAILED" | "LOW_CONFIDENCE",
        storeName: parsed?.storeName ?? undefined,
        receiptDate: parsed?.receiptDate ?? undefined,
        subtotalCents: parsed?.subtotalCents ?? undefined,
        taxCents: parsed?.taxCents ?? undefined,
        tipCents: parsed?.tipCents ?? undefined,
        discountCents: parsed?.discountCents ?? undefined,
        grandTotalCents: parsed?.grandTotalCents ?? undefined,
        lineItems: parsed?.lineItems.map((li) => ({
          name: li.name,
          quantity: li.quantity,
          unitPriceCents: li.unitPriceCents,
          lineTotalCents: li.lineTotalCents,
          categorySlug: li.categorySlug,
          confidence: li.confidence,
        })) ?? [],
      });

      setStep("done");
      router.push(`/groups/${groupId}/receipts/${result.receiptId}/review`);
    } catch (err) {
      setStep("error");
      setError("Failed to save receipt. Please try again.");
    }
  }

  const onDrop = useCallback(
    (accepted: File[]) => {
      if (accepted[0]) processFile(accepted[0]);
    },
    [groupId]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "image/*": [".jpg", ".jpeg", ".png", ".webp", ".heic"],
      "application/pdf": [".pdf"],
    },
    maxFiles: 1,
    disabled: step !== "idle" && step !== "error",
  });

  const isProcessing = step === "uploading" || step === "processing";

  return (
    <div className="p-8 max-w-2xl">
      <Link
        href={`/groups/${groupId}`}
        className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <h1 className="text-2xl font-bold text-white mb-2">Upload a receipt</h1>
      <p className="text-slate-400 mb-8">
        Drop a photo or PDF. OCR will extract the line items automatically.
      </p>

      {/* Drop zone */}
      <div
        {...getRootProps()}
        className={cn(
          "relative border-2 border-dashed rounded-2xl p-12 text-center transition-all cursor-pointer",
          isDragActive
            ? "border-purple-400 bg-purple-500/10"
            : isProcessing
            ? "border-white/10 bg-white/3 cursor-not-allowed"
            : step === "error"
            ? "border-red-500/50 hover:border-red-400 hover:bg-red-500/5"
            : "border-white/20 hover:border-purple-400 hover:bg-purple-500/5"
        )}
      >
        <input {...getInputProps()} />

        {isProcessing ? (
          <div className="space-y-4">
            <Loader2 className="w-12 h-12 text-purple-400 mx-auto animate-spin" />
            <div>
              <p className="text-white font-medium">
                {step === "uploading" ? "Scanning receipt…" : "Saving…"}
              </p>
              <p className="text-slate-500 text-sm mt-1">
                {step === "uploading"
                  ? "OCR is reading your receipt — first run may take ~20s"
                  : "Storing parsed data"}
              </p>
            </div>
          </div>
        ) : step === "error" ? (
          <div className="space-y-3">
            <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
            <p className="text-red-400 font-medium">{error}</p>
            <p className="text-slate-500 text-sm">Click or drop a file to try again</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-center gap-4 text-slate-500">
              <Image className="w-10 h-10" />
              <FileText className="w-10 h-10" />
            </div>
            <div>
              <p className="text-white font-medium text-lg">
                {isDragActive ? "Drop it here!" : "Drop your receipt here"}
              </p>
              <p className="text-slate-500 text-sm mt-1">or click to browse</p>
            </div>
            <p className="text-slate-600 text-xs">
              JPEG · PNG · WebP · HEIC · PDF — max 10 MB
            </p>
          </div>
        )}
      </div>

      {/* Manual entry bypass — prominent, not hidden */}
      <div className="mt-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-amber-300 text-sm font-medium">OCR doesn't work for your receipt?</p>
            <p className="text-amber-400/70 text-xs mt-0.5 mb-3">
              Crumpled, blurry, or foreign receipts can be tricky. Enter items manually — same split tools, no OCR required.
            </p>
            <Link
              href={`/groups/${groupId}/receipts/manual`}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-sm font-medium rounded-lg transition-colors"
            >
              <PenSquare className="w-4 h-4" />
              Enter manually
            </Link>
          </div>
        </div>
      </div>

      {/* Tips */}
      <div className="mt-6">
        <p className="text-xs text-slate-600 font-medium uppercase tracking-wider mb-3">
          Tips for better OCR results
        </p>
        <ul className="space-y-1.5 text-sm text-slate-500">
          {[
            "Lay receipt flat and capture straight-on",
            "Make sure all edges are visible in the frame",
            "Ensure adequate lighting — avoid harsh shadows",
            "Use the highest quality your camera allows",
          ].map((tip) => (
            <li key={tip} className="flex items-center gap-2">
              <span className="w-1 h-1 rounded-full bg-slate-600 shrink-0" />
              {tip}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
