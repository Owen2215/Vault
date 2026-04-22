"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { FileTextIcon, Trash2Icon, UploadIcon } from "lucide-react";

interface UploadedFile {
  fileId: string;
  fileName: string;
  modifiedTime: string;
}

export function DrivePanel() {
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function fetchFiles() {
    const res = await fetch("/api/upload/list");
    if (res.ok) setFiles(await res.json());
  }

  useEffect(() => { fetchFiles(); }, []);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length === 0) return;
    setUploading(true);
    setUploadStatus(null);
    const succeeded: string[] = [];
    const failed: string[] = [];
    try {
      await Promise.all(
        selected.map(async (file) => {
          try {
            const form = new FormData();
            form.append("file", file);
            const res = await fetch("/api/upload", { method: "POST", body: form });
            const data = await res.json();
            if (res.ok) {
              succeeded.push(data.fileName);
            } else {
              failed.push(`${file.name}: ${data.error ?? "failed"}`);
            }
          } catch (err) {
            failed.push(`${file.name}: ${err instanceof Error ? err.message : "failed"}`);
          }
        })
      );
      if (failed.length === 0) {
        setUploadStatus({ ok: true, message: `Indexed ${succeeded.length} file${succeeded.length > 1 ? "s" : ""}` });
      } else if (succeeded.length > 0) {
        setUploadStatus({ ok: false, message: `${succeeded.length} succeeded, ${failed.length} failed` });
      } else {
        setUploadStatus({ ok: false, message: failed.join("; ") });
      }
      await fetchFiles();
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDelete(fileId: string) {
    await fetch("/api/upload/delete", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId }),
    });
    setFiles((prev) => prev.filter((f) => f.fileId !== fileId));
  }

  return (
    <div className="flex flex-col gap-2 p-4">
      <span className="text-xs text-muted-foreground font-medium">Local Files</span>
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        multiple
        onChange={handleUpload}
      />
      <Button
        size="sm"
        variant="outline"
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        className="w-full"
      >
        <UploadIcon className="h-4 w-4 mr-2" />
        {uploading ? "Uploading..." : "Upload PDF or Word"}
      </Button>
      {uploadStatus && (
        <p className={`text-xs ${uploadStatus.ok ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>
          {uploadStatus.message}
        </p>
      )}

      {files.length > 0 && (
        <>
          <Separator className="my-1" />
          <span className="text-xs text-muted-foreground font-medium">Uploaded Files</span>
          <div className="flex flex-col gap-1">
            {files.map((f) => (
              <div key={f.fileId} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted group">
                <FileTextIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="text-xs truncate flex-1" title={f.fileName}>{f.fileName}</span>
                <button
                  type="button"
                  onClick={() => handleDelete(f.fileId)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                  title="Remove"
                >
                  <Trash2Icon className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
