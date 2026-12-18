import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Product } from '../types';
import { readBarcodeFromImage } from '../lib/geminiClient';
import { getStockClassification } from '../config/businessRules';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onOpenProduct: (product: Product) => void;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

export function BarcodeScannerModal({ open, onClose, onOpenProduct }: BarcodeScannerModalProps) {
  const { products, isOnline, authMode } = useApp();

  const [skuInput, setSkuInput] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<string | null>(null);
  const [isAiReading, setIsAiReading] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setSkuInput('');
      setScanError(null);
      setCameraStatus(null);
      setIsAiReading(false);
    }
    return () => {
      stopCamera();
    };
  }, [open, stopCamera]);

  const findExactProduct = useCallback(
    (code: string): Product | null => {
      const normalized = code.trim().toLowerCase();
      if (!normalized) return null;
      return (
        products.find(
          (p) =>
            p.sku_barcode.trim().toLowerCase() === normalized ||
            p.product_id.trim().toLowerCase() === normalized
        ) ?? null
      );
    },
    [products]
  );

  const matchingProducts = useMemo(() => {
    const q = skuInput.trim().toLowerCase();
    const active = products.filter((p) => p.is_active);
    if (!q) return active.slice(0, 6);
    return active.filter(
      (p) =>
        p.sku_barcode.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q)
    );
  }, [products, skuInput]);

  const tryOpenByCode = useCallback(
    (rawCode: string, sourceLabel: string): boolean => {
      const clean = rawCode.trim();
      if (!clean) {
        setScanError('Enter or scan an SKU barcode first.');
        return false;
      }

      const exact = findExactProduct(clean);
      if (exact) {
        stopCamera();
        onOpenProduct(exact);
        onClose();
        return true;
      }

      const partial = products.filter(
        (p) =>
          p.sku_barcode.trim().toLowerCase().includes(clean.toLowerCase()) ||
          p.product_id.trim().toLowerCase().includes(clean.toLowerCase())
      );
      if (partial.length === 1) {
        stopCamera();
        onOpenProduct(partial[0]);
        onClose();
        return true;
      }

      setScanError(`${sourceLabel}: No product matches "${clean}".`);
      return false;
    },
    [findExactProduct, onClose, onOpenProduct, products, stopCamera]
  );

  const startCamera = async () => {
    setScanError(null);
    setCameraStatus(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('Camera access is not available in this browser. Type the SKU below instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      // Attach stream after render
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });

      const DetectorCtor = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
      ).BarcodeDetector;

      if (DetectorCtor) {
        setCameraStatus('Live barcode auto-detection active. Point camera at barcode or tap Capture & Read.');
        const detector = new DetectorCtor({
          formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code', 'upc_a', 'upc_e'],
        });
        scanTimerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          void detector
            .detect(video)
            .then((codes) => {
              const first = codes.find((c) => c.rawValue && c.rawValue.trim().length > 0);
              if (first?.rawValue) {
                const value = first.rawValue.trim();
                setSkuInput(value);
                tryOpenByCode(value, 'Camera scan');
              }
            })
            .catch(() => {
              // ignore transient frame decode failures
            });
        }, 400);
      } else {
        setCameraStatus('Camera active. Tap "Capture & Read with AI" to read the barcode or SKU label.');
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? `Camera permission denied or unavailable (${err.message}). You can still type the SKU below.`
          : 'Unable to open camera. You can still type the SKU below.'
      );
      stopCamera();
    }
  };

  const captureAndReadWithAi = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      setScanError('Camera feed is not ready yet.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] ?? '';
    await handleAiImageScan(base64, 'image/jpeg');
  };

  const handleAiImageScan = async (imageBase64: string, mimeType: string) => {
    if (!imageBase64) return;
    if (!isOnline) {
      setScanError('You are offline. AI barcode reading is disabled offline; type or scan the SKU manually.');
      return;
    }
    if (authMode === 'name') {
      setScanError('Connect Google to use AI photo barcode reading. You can still scan live or type the SKU below.');
      return;
    }
    setIsAiReading(true);
    setScanError(null);
    try {
      const validSkus = products
        .flatMap((p) => [p.sku_barcode, p.product_id])
        .filter(Boolean);
      const res = await readBarcodeFromImage({ imageBase64, mimeType, validSkus });
      if (!res.detectedCode) {
        setScanError(
          res.notes || 'No clear barcode or SKU detected in the image. Try holding steady or typing the SKU.'
        );
        return;
      }
      setSkuInput(res.detectedCode);
      tryOpenByCode(res.detectedCode, 'AI barcode scan');
    } catch (err) {
      setScanError(
        err instanceof Error
          ? `${err.message} You can still type the SKU manually.`
          : 'AI barcode scan failed. Type the SKU manually below.'
      );
    } finally {
      setIsAiReading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.split(',')[1] ?? '';
      void handleAiImageScan(base64, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    tryOpenByCode(skuInput, 'SKU lookup');
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Barcode & SKU Scanner"
    >
      <div
        className="w-full max-w-lg bg-surface rounded-t-[24px] md:rounded-[20px] border border-outline-variant p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-[10px] bg-primary-container text-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                qr_code_scanner
              </span>
            </span>
            <div className="flex flex-col">
              <h2 className="font-title text-[17px] font-semibold text-on-surface">
                Scan Barcode or Enter SKU
              </h2>
              <span className="font-body text-[12px] text-on-surface-variant">
                Opens matching product directly from Google Sheets
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="w-9 h-9 rounded-[10px] bg-surface-container-low flex items-center justify-center hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Manual SKU / Hardware Scanner Entry */}
        <form onSubmit={handleManualSubmit} className="flex flex-col gap-2">
          <label className="font-label text-[13px] font-semibold text-on-surface">
            Type or Scan SKU / Product ID
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              autoFocus
              value={skuInput}
              onChange={(e) => {
                setSkuInput(e.target.value);
                setScanError(null);
              }}
              placeholder="e.g., HM-RIC-005 or P001"
              className="flex-1 rounded-[12px] border border-outline-variant bg-surface-container-low px-3.5 py-2.5 font-mono text-[14px] text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold hover:opacity-90 shrink-0"
            >
              Open Product
            </button>
          </div>
        </form>

        {/* Camera Scanner Controls */}
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-label text-[13px] font-semibold text-on-surface">
              Camera Barcode Scanner
            </span>
            <div className="flex items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    photo_camera
                  </span>
                  <span>Start Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-error-container text-error font-label text-[12px] font-semibold"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    videocam_off
                  </span>
                  <span>Stop Camera</span>
                </button>
              )}

              <button
                type="button"
                disabled={!isOnline || isAiReading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-surface border border-outline-variant text-on-surface font-label text-[12px] font-semibold hover:bg-surface-container disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  upload_file
                </span>
                <span>Photo</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>

          {cameraActive && (
            <div className="flex flex-col gap-2">
              <div className="relative rounded-[12px] overflow-hidden bg-black aspect-video flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-6 border-2 border-accent/80 rounded-[12px]" />
              </div>

              <button
                type="button"
                disabled={!isOnline || isAiReading}
                onClick={() => void captureAndReadWithAi()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-[10px] bg-accent text-on-accent font-label text-[13px] font-semibold hover:opacity-90 disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    isAiReading ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {isAiReading ? 'progress_activity' : 'center_focus_strong'}
                </span>
                <span>
                  {!isOnline
                    ? 'Offline — AI Camera Scan Disabled'
                    : isAiReading
                    ? 'Reading Barcode...'
                    : 'Capture & Read Barcode (AI)'}
                </span>
              </button>
            </div>
          )}

          {cameraStatus && (
            <p className="font-body text-[12px] text-on-surface-variant">{cameraStatus}</p>
          )}
        </div>

        {scanError && (
          <div
            role="alert"
            className="bg-error-container text-on-error-container rounded-[12px] px-3.5 py-2.5 font-label text-[13px] font-medium"
          >
            {scanError}
          </div>
        )}

        {/* Matching SKUs Quick-Open List */}
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-[12px] font-semibold text-on-surface-variant">
            {skuInput.trim()
              ? `Matching Sheet SKUs (${matchingProducts.length})`
              : 'Quick SKU Lookup (from Google Sheet)'}
          </span>
          {matchingProducts.length === 0 ? (
            <p className="font-body text-[13px] text-on-surface-variant py-2">
              No active products match &ldquo;{skuInput}&rdquo;.
            </p>
          ) : (
            <div className="divide-y divide-outline-variant border border-outline-variant rounded-[12px] max-h-52 overflow-y-auto">
              {matchingProducts.slice(0, 8).map((prod) => {
                const cls = getStockClassification(prod.stock_qty);
                return (
                  <button
                    key={prod.product_id}
                    type="button"
                    onClick={() => {
                      stopCamera();
                      onOpenProduct(prod);
                      onClose();
                    }}
                    className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-surface-container-low transition-colors"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-[14px] font-semibold text-on-surface truncate">
                        {prod.name}
                      </span>
                      <span className="font-mono text-[12px] text-on-surface-variant">
                        {prod.sku_barcode} · {prod.product_id} · {prod.region}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full font-label text-[10px] font-bold ${cls.badgeClass}`}
                    >
                      {cls.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
