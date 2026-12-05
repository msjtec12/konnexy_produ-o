"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";

interface BarcodeResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<BarcodeResult[]>;
}

interface QrScannerModalProps {
  onDetected: (value: string) => void;
  onClose: () => void;
}

export function QrScannerModal({ onDetected, onClose }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState("Iniciando câmera traseira...");
  const [error, setError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const detectedRef = useRef(onDetected);
  useEffect(() => { detectedRef.current = onDetected; }, [onDetected]);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    async function start() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setError(
          "Câmera não disponível neste dispositivo/contexto (HTTPS obrigatório em produção). Use o leitor USB/Bluetooth ou digite o código da OP."
        );
        return;
      }

      try {
        const win = window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        };
        if (!win.BarcodeDetector) {
          setError("Leitura por câmera indisponível neste navegador. Digite o código ou use um leitor externo.");
          return;
        }
        const detector = new win.BarcodeDetector({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        setStatus("Aponte a câmera para o QR Code da Ordem de Produção...");

        const tick = async () => {
          if (!active || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const found = codes.find((c) => c.rawValue)?.rawValue;
            if (!active) return;
            if (found) {
              active = false;
              stream?.getTracks().forEach((t) => t.stop());
              detectedRef.current(found);
              return;
            }
          } catch {
            // Ignora frames em transição
          }
          if (active) rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        stream?.getTracks().forEach((t) => t.stop());
        if (!active) return;
        setError(
          err instanceof Error
            ? `Permissão de câmera negada ou indisponível: ${err.message}`
            : "Não foi possível abrir a câmera."
        );
      }
    }

    start();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-label="Scanner de ordem de produção" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <Camera className="h-5 w-5 text-amber-400" />
            Scanner QR Code (Câmera)
          </div>
          <button
            onClick={onClose}
            className="rounded-xl bg-slate-800 p-2 text-slate-300 hover:bg-slate-700"
            aria-label="Fechar scanner"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {error ? (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-950 p-4 text-xs font-semibold text-rose-200">
              {error}
            </div>
          ) : (
            <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-8 rounded-2xl border-4 border-amber-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            </div>
          )}
          {!error && <p role="status" className="text-center text-xs text-slate-300">{status}</p>}
          <form onSubmit={(event) => {
            event.preventDefault();
            const code = manualCode.trim();
            if (code) onDetected(code);
          }} className="space-y-2 border-t border-slate-700 pt-3">
            <label htmlFor="manual-op-code" className="block text-sm font-semibold">Código da ordem (alternativa à câmera)</label>
            <input id="manual-op-code" value={manualCode} onChange={(event) => setManualCode(event.target.value)} maxLength={256} placeholder="OP-2026-0001" className="w-full rounded-xl border border-slate-600 bg-slate-950 p-3 text-white" />
            <button type="submit" disabled={!manualCode.trim()} className="w-full rounded-xl bg-amber-500 p-3 font-bold text-slate-950 disabled:opacity-50">Localizar ordem</button>
          </form>
        </div>
      </div>
    </div>
  );
}
