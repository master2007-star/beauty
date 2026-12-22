import type { IScannerControls } from '@zxing/browser';
import { Camera, CheckCircle2, ScanBarcode, Search, ShieldCheck, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '../hooks/useCatalogue';
import { findProductByBarcode } from '../lib/matching';
import { parseGtinInput } from '../lib/validation';
import type { Product } from '../types';
import { generateProductSlug } from '../utils/slug';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function stopMediaTracks(videoEl: HTMLVideoElement | null) {
  const stream = videoEl?.srcObject as MediaStream | null | undefined;
  if (stream && typeof stream.getTracks === 'function') {
    stream.getTracks().forEach((track) => track.stop());
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

function BarcodeScannerModalContent({ onClose }: { onClose: () => void }) {
  const { products } = useCatalogue();
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const scanHandledRef = useRef(false);
  const cameraGenerationRef = useRef(0);

  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [isLoadingCamera, setIsLoadingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [searchName, setSearchName] = useState('');

  const stopCamera = () => {
    cameraGenerationRef.current += 1;
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopMediaTracks(videoRef.current);
    setCameraActive(false);
    setIsLoadingCamera(false);
  };

  useEffect(() => {
    const videoEl = videoRef.current;
    return () => {
      controlsRef.current?.stop();
      controlsRef.current = null;
      stopMediaTracks(videoEl);
    };
  }, []);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const lookupCode = (code: string) => {
    const cleaned = parseGtinInput(code);
    if (!cleaned) {
      setMatchedProduct(null);
      setNotFoundCode(null);
      setScannedCode(null);
      setValidationError('Enter a valid EAN-8, UPC-A, EAN-13, or GTIN-14 with a correct check digit.');
      return;
    }

    setValidationError(null);
    setScannedCode(cleaned);
    const match = findProductByBarcode(products, cleaned);
    if (match) {
      setMatchedProduct(match);
      setNotFoundCode(null);
    } else {
      setMatchedProduct(null);
      setNotFoundCode(cleaned);
    }
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (isLoadingCamera || cameraActive) return;
    if (!navigator.mediaDevices?.getUserMedia || !videoRef.current) {
      setCameraError('Camera access is not supported in this browser environment.');
      return;
    }

    try {
      const generation = cameraGenerationRef.current;
      scanHandledRef.current = false;
      setIsLoadingCamera(true);
      const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatOneDReader();
      setCameraActive(true);
      const controls = await reader.decodeFromVideoDevice(
        undefined,
        videoRef.current,
        (result) => {
          if (!result || scanHandledRef.current) return;
          scanHandledRef.current = true;
          const text = result.getText();
          lookupCode(text);
          stopCamera();
        }
      );
      if (generation !== cameraGenerationRef.current) {
        controls.stop();
        stopMediaTracks(videoRef.current);
        return;
      }
      controlsRef.current = controls;
    } catch (err) {
      stopCamera();
      setCameraError(
        err instanceof Error
          ? `Camera permission or hardware error: ${err.message}`
          : 'Unable to access camera. Check browser permissions or enter barcode manually below.'
      );
    } finally {
      setIsLoadingCamera(false);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    lookupCode(manualCode);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-olive-950/65 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="On-Device Barcode & GTIN Scanner"
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-olive-200 bg-ivory p-6 shadow-2xl space-y-5"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close barcode scanner"
          className="absolute right-4 top-4 rounded-full p-2 text-olive-700 hover:bg-ivory-200"
        >
          <X className="h-4 w-4" />
        </button>

        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-olive-700 uppercase">
            <ScanBarcode className="h-4 w-4 text-terracotta-500" />
            ZXing On-Device Scanner
          </div>
          <h2 className="font-editorial mt-1 text-2xl font-bold text-olive-950">
            Scan Product Barcode / GTIN
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-olive-700">
            <ShieldCheck className="h-3.5 w-3.5 text-olive-700" />
            100% local processing — camera frames and barcodes never leave your device.
          </p>
        </div>

        {/* Camera Viewport (video stays mounted so ref is ready immediately before stream starts) */}
        <div className="overflow-hidden rounded-2xl border border-olive-200 bg-olive-950/90 text-ivory">
          <div className={cameraActive ? 'relative aspect-video' : 'hidden'}>
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
            <button
              type="button"
              onClick={stopCamera}
              className="absolute bottom-3 right-3 rounded-xl bg-ivory px-3 py-1.5 text-xs font-semibold text-olive-950"
            >
              Stop Camera
            </button>
          </div>
          {!cameraActive && (
            <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-7 w-7 text-terracotta-300" />
              <p className="text-xs text-ivory-200">
                Use your device camera to scan an EAN-13, UPC-A, or GTIN barcode.
              </p>
              <button
                type="button"
                disabled={isLoadingCamera}
                onClick={() => void handleStartCamera()}
                className="rounded-xl bg-terracotta-500 px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-600 disabled:opacity-60"
              >
                {isLoadingCamera ? 'Loading Scanner...' : 'Start Camera Scan'}
              </button>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="rounded-xl border border-terracotta-300 bg-terracotta-50 p-3 text-xs text-terracotta-900">
            {cameraError}
          </div>
        )}

        {/* Manual Barcode Entry */}
        <form onSubmit={handleManualSubmit} className="space-y-2">
          <label className="block text-xs font-semibold text-olive-800">
            Or enter barcode manually
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={manualCode}
              onChange={(e) => {
                setManualCode(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Enter barcode digits"
              className="price-numeric flex-1 rounded-xl border border-olive-200 bg-white px-3.5 py-2.5 text-xs text-olive-950 focus:border-olive-700 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-olive-800 px-4 py-2.5 text-xs font-semibold text-ivory hover:bg-olive-950"
            >
              <Search className="h-3.5 w-3.5" />
              Match
            </button>
          </div>
          {validationError && (
            <p role="alert" className="text-[11px] font-medium text-terracotta-700">
              {validationError}
            </p>
          )}
        </form>

        {/* Result */}
        {matchedProduct && (
          <div className="rounded-2xl border border-olive-400 bg-olive-50 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-olive-800">
              <CheckCircle2 className="h-4 w-4 text-olive-700" />
              Matched GTIN <span className="price-numeric">{scannedCode}</span>
            </div>
            <p className="font-editorial mt-1.5 text-lg font-bold text-olive-950">
              {matchedProduct.brand} {matchedProduct.name}
            </p>
            <p className="price-numeric mt-0.5 text-xs text-olive-700">
              {matchedProduct.quantity} · Catalogue baseline {matchedProduct.price.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
            </p>
            <p className="mt-1 text-[11px] text-olive-700">Not a live retailer quote. Check the comparison page for source and freshness details.</p>
            <Link
              to={`/product/${matchedProduct.slug || generateProductSlug(matchedProduct)}`}
              onClick={handleClose}
              className="mt-3 inline-flex rounded-xl bg-olive-800 px-4 py-2 text-xs font-semibold text-ivory hover:bg-olive-950"
            >
              Open Price Comparison
            </Link>
          </div>
        )}

        {notFoundCode && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-terracotta-300 bg-terracotta-50 p-4 text-xs text-terracotta-900">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-terracotta-600" />
            <div>
              <p className="font-bold">Product not found in local catalogue</p>
              <p className="mt-0.5">
                Barcode <span className="price-numeric">{notFoundCode}</span> has no matching
                verified GTIN in your local IndexedDB catalogue.
              </p>
              <label className="mt-3 block font-semibold" htmlFor="barcode-search-name">Search the catalogue by product name</label>
              <div className="mt-1 flex gap-2">
                <input id="barcode-search-name" value={searchName} onChange={(event) => setSearchName(event.target.value)} placeholder="Brand or product name" className="min-w-0 flex-1 rounded-lg border border-terracotta-300 bg-white px-3 py-2 text-olive-950" />
                <Link to={`/search?q=${encodeURIComponent(searchName)}`} onClick={handleClose} aria-disabled={!searchName.trim()} className={`rounded-lg bg-olive-800 px-3 py-2 font-semibold text-white ${searchName.trim() ? '' : 'pointer-events-none opacity-50'}`}>Search</Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function BarcodeScannerModal({ isOpen, onClose }: BarcodeScannerModalProps) {
  if (!isOpen) return null;
  return <BarcodeScannerModalContent onClose={onClose} />;
}
