import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import QrScanner from "qr-scanner";
import { Button } from "@/components/ui/button";
import { PartCollector, SIGNING_PART_SIZE, toParts } from "@/lib/wallet/vault/qr-parts";

/** Cycling HMQR2 QR, byte-compatible with HME Vault's reader. */
export function VaultAnimatedQr({ text }: { text: string }) {
  const parts = useMemo(() => toParts(text, SIGNING_PART_SIZE), [text]);
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => { setFrame(0); }, [parts]);
  useEffect(() => {
    if (parts.length <= 1 || paused) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % parts.length), 1000);
    return () => clearInterval(t);
  }, [parts, paused]);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(parts[frame] ?? "", { margin: 4, width: 320, errorCorrectionLevel: "M" }).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [parts, frame]);
  return (
    <div className="flex flex-col items-center gap-2">
      {url && <img src={url} alt={`Vault request QR part ${frame + 1}`} className="h-72 w-72 rounded bg-background" />}
      {parts.length > 1 && (
        <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <Button type="button" size="sm" variant="outline" onClick={() => { setPaused(true); setFrame((f) => (f - 1 + parts.length) % parts.length); }}>‹</Button>
          <span>Part {frame + 1}/{parts.length}{paused ? " · paused" : ""}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => setPaused((p) => !p)}>{paused ? "Play" : "Pause"}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { setPaused(true); setFrame((f) => (f + 1) % parts.length); }}>›</Button>
        </div>
      )}
    </div>
  );
}

/** Camera reader that assembles single or multi-part (HMQR2) codes. */
export function VaultQrReader({ onText, hint }: { onText: (text: string) => void; hint: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!videoRef.current) return;
    const collector = new PartCollector();
    let done = false;
    const scanner = new QrScanner(videoRef.current, (r) => {
      if (done) return;
      try {
        const text = collector.add(r.data);
        if (text === null) { const p = collector.progress; setProgress(`Got ${p.have} of ${p.total} parts…`); return; }
        done = true;
        cb.current(text);
      } catch (e) { setError((e as Error).message); }
    }, { preferredCamera: "environment", highlightScanRegion: true, maxScansPerSecond: 10 });
    scanner.start().catch((e: DOMException) => setError(e?.name === "NotAllowedError" ? "Camera permission denied. Allow camera access, then retry." : e?.message || "Could not open the camera."));
    return () => { scanner.stop(); scanner.destroy(); };
  }, []);
  return (
    <div className="space-y-2">
      <div className="relative aspect-square w-full overflow-hidden rounded border border-border bg-muted">
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline autoPlay />
      </div>
      <p className="font-mono text-xs text-muted-foreground">{progress || hint}</p>
      {error && <p className="font-mono text-xs text-destructive">{error}</p>}
    </div>
  );
}
