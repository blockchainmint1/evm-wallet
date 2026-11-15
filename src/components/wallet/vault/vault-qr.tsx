import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import QrScanner from "qr-scanner";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PartCollector, SIGNING_PART_SIZE, toParts } from "@/lib/wallet/vault/qr-parts";
import { cn } from "@/lib/utils";

const MAX_DOTS = 120;

/** Numbered progress dots for either displaying or collecting a multi-part QR. */
function QrPartDots({
  total,
  received = [],
  active,
  onSelect,
}: {
  total: number;
  received?: number[];
  active?: number;
  onSelect?: (part: number) => void;
}) {
  const got = useMemo(() => new Set(received), [received]);
  const missing = useMemo(() => {
    if (!received.length || total - got.size > 12) return [];
    return Array.from({ length: total }, (_, i) => i + 1).filter((n) => !got.has(n));
  }, [got, received.length, total]);

  if (total <= 1) return null;
  return (
    <div className="w-full space-y-2" aria-live="polite">
      {total <= MAX_DOTS ? (
        <div
          className="flex flex-wrap justify-center gap-1.5"
          aria-label={onSelect ? `QR part ${active ?? 1} of ${total}` : `${got.size} of ${total} parts captured`}
        >
          {Array.from({ length: total }, (_, i) => {
            const part = i + 1;
            const className = cn(
              "h-2.5 w-2.5 rounded-full border transition-colors",
              got.has(part) ? "border-primary bg-primary" : "border-border bg-muted",
              active === part && "border-primary bg-primary ring-2 ring-primary ring-offset-2 ring-offset-background",
              onSelect && "h-3 w-3 cursor-pointer hover:scale-125",
            );
            return onSelect ? (
              <button
                key={part}
                type="button"
                aria-label={`Show QR part ${part}`}
                aria-current={active === part ? "true" : undefined}
                title={`Show part ${part}`}
                className={className}
                onClick={() => onSelect(part)}
              />
            ) : (
              <span key={part} title={got.has(part) ? `Part ${part} captured` : `Part ${part} missing`} className={className} />
            );
          })}
        </div>
      ) : (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={onSelect ? active : got.size}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${((onSelect ? active ?? 1 : got.size) / total) * 100}%` }} />
          </div>
          {onSelect && (
            <select aria-label="QR part" className="h-9 rounded-md border border-input bg-background px-2 font-mono text-xs" value={active} onChange={(e) => onSelect(Number(e.target.value))}>
              {Array.from({ length: total }, (_, i) => <option key={i} value={i + 1}>Part {i + 1}</option>)}
            </select>
          )}
        </div>
      )}
      {missing.length > 0 && <p className="text-center font-mono text-[10px] text-muted-foreground">Still missing: {missing.join(", ")}</p>}
    </div>
  );
}

/** Cycling HMQR2 QR, byte-compatible with HME Vault's reader. */
export function VaultAnimatedQr({ text }: { text: string }) {
  return <QrPlayer key={text} text={text} />;
}

function QrPlayer({ text }: { text: string }) {
  const parts = useMemo(() => toParts(text, SIGNING_PART_SIZE), [text]);
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);
  const [url, setUrl] = useState("");

  useEffect(() => {
    if (parts.length <= 1 || paused) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % parts.length), 700);
    return () => clearInterval(timer);
  }, [parts, paused]);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(parts[frame] ?? "", { margin: 4, width: 320, errorCorrectionLevel: "M" }).then((next) => { if (live) setUrl(next); });
    return () => { live = false; };
  }, [parts, frame]);

  const select = (part: number) => { setPaused(true); setFrame(part - 1); };
  const move = (offset: number) => { setPaused(true); setFrame((f) => (f + offset + parts.length) % parts.length); };

  return (
    <div className="flex flex-col items-center gap-3">
      {url && <img src={url} alt={`Vault request QR part ${frame + 1} of ${parts.length}`} className="h-72 w-72 rounded bg-background" />}
      {parts.length > 1 && (
        <>
          <QrPartDots total={parts.length} active={frame + 1} onSelect={select} />
          <p className="text-center font-mono text-xs text-muted-foreground">Part {frame + 1} of {parts.length}{paused ? " · paused" : " · playing"}</p>
          <div className="flex items-center gap-2">
            <Button type="button" size="icon" variant="outline" aria-label="Previous QR part" title="Previous QR part" onClick={() => move(-1)}><ChevronLeft /></Button>
            <Button type="button" size="icon" variant="outline" aria-label={paused ? "Resume QR playback" : "Pause QR playback"} title={paused ? "Resume QR playback" : "Pause QR playback"} onClick={() => setPaused((p) => !p)}>{paused ? <Play /> : <Pause />}</Button>
            <Button type="button" size="icon" variant="outline" aria-label="Next QR part" title="Next QR part" onClick={() => move(1)}><ChevronRight /></Button>
          </div>
          <p className="text-center text-[11px] text-muted-foreground">Tap any dot to skip straight to that part.</p>
        </>
      )}
    </div>
  );
}

/** Camera reader that assembles single or multi-part (HMQR2) codes. */
export function VaultQrReader({ onText, hint }: { onText: (text: string) => void; hint: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const collector = useRef(new PartCollector());
  const cb = useRef(onText);
  cb.current = onText;
  const [progress, setProgress] = useState({ have: 0, total: 0, received: [] as number[], last: 0 });
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState("");

  const reset = () => {
    collector.current = new PartCollector();
    setProgress({ have: 0, total: 0, received: [], last: 0 });
    setError("");
  };

  useEffect(() => {
    if (!videoRef.current) return;
    let done = false;
    const scanner = new QrScanner(videoRef.current, (result) => {
      if (done) return;
      try {
        const text = collector.current.add(result.data);
        const p = collector.current.progress;
        const received = collector.current.receivedParts;
        setProgress({ ...p, received, last: received[received.length - 1] ?? 0 });
        setError("");
        if (text === null) return;
        done = true;
        cb.current(text);
      } catch (e) { setError((e as Error).message); }
    }, { preferredCamera: "environment", highlightScanRegion: true, maxScansPerSecond: 10 });
    scanner.start().then(() => setStarting(false)).catch((e: DOMException) => {
      setStarting(false);
      setError(e?.name === "NotAllowedError" ? "Camera permission denied. Allow camera access, then retry." : e?.message || "Could not open the camera.");
    });
    return () => { scanner.stop(); scanner.destroy(); };
  }, []);

  return (
    <div className="space-y-3">
      <div className="relative aspect-square w-full overflow-hidden rounded border border-border bg-muted">
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline autoPlay />
        {starting && !error && <div className="absolute inset-0 flex items-center justify-center bg-background/70 font-mono text-xs">Starting camera…</div>}
      </div>
      <div role="status" aria-live="polite" className="text-center font-mono text-xs text-muted-foreground">
        {progress.total > 0 ? `Captured ${progress.have} of ${progress.total} parts · keep scanning` : hint}
      </div>
      <QrPartDots total={progress.total} received={progress.received} active={progress.last} />
      {progress.total > 0 && (
        <Button type="button" size="sm" variant="ghost" className="mx-auto flex font-mono text-xs" onClick={reset}><RotateCcw className="mr-1 h-3 w-3" /> Start this scan over</Button>
      )}
      {error && <p role="alert" className="font-mono text-xs text-destructive">{error}</p>}
    </div>
  );
}
