/**
 * Browser side of an upload: straight to private storage with a short-lived ticket, then recorded on
 * the server (registerUpload), which checks the file is really there and allowed.
 */
import { upload } from "@vercel/blob/client";
import { registerUpload } from "@/lib/actions/orders";
import { baseType, uploadPath, type BlobEnv, type FileKindName, type UploadedFile } from "@/lib/files";

export async function uploadFile(o: { env: BlobEnv; kind: FileKindName; file: Blob; fileName: string; visitId?: string; onProgress?: (pct: number) => void }): Promise<{ ok: true; file: UploadedFile } | { ok: false; message: string }> {
  try {
    const blob = await upload(uploadPath(o.env, o.kind, o.fileName), o.file, {
      access: "private",
      handleUploadUrl: "/api/files/upload",
      contentType: baseType(o.file.type),
      clientPayload: o.visitId ? JSON.stringify({ visitId: o.visitId }) : undefined,
      onUploadProgress: (p) => o.onProgress?.(Math.round(p.percentage)),
    });
    const saved = await registerUpload({ pathname: blob.pathname, fileName: o.fileName, kind: o.kind, visitId: o.visitId ?? null });
    return saved.ok ? { ok: true, file: saved.data } : { ok: false, message: saved.message };
  } catch (e) {
    console.error(e);
    return { ok: false, message: "It didn't send. Please check your internet and try again." };
  }
}

/** A phone photo made smaller (longest side 1600 px, JPEG) so it sends quickly on a weak signal. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return out ?? file;
  } catch {
    return file;
  }
}
