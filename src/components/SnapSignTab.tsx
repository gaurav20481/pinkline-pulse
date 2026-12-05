import React, {useRef, useState} from 'react';
import {Camera, Loader2, Sparkles, Upload, Volume2} from 'lucide-react';
import {ALL_STATION_LIST} from '../data/puneMetroData';

const SAMPLE_BOARDS = [
  {
    id: 'interchange-sign',
    title: 'District Court Overhead Signboard',
    subtitle: 'Pink Line Ph 3 & Purple Line arrows',
    src: '/src/assets/images/sample_interchange_sign_1796450454641.jpg',
    mimeType: 'image/jpeg',
  },
  {
    id: 'network-map',
    title: 'Concourse Network Map Board',
    subtitle: '3-line Pune Metro wall map',
    src: '/src/assets/images/sample_station_map_1796450453145.jpg',
    mimeType: 'image/jpeg',
  },
];

interface SnapSignResponse {
  nextStep: string;
  detectedSignText: string;
  caution: string;
}

interface SnapSignTabProps {
  defaultDestinationName: string;
  isOnline: boolean;
}

export const SnapSignTab: React.FC<SnapSignTabProps> = ({
  defaultDestinationName,
  isOnline,
}) => {
  const [destinationName, setDestinationName] = useState<string>(defaultDestinationName);
  const [previewUrl, setPreviewUrl] = useState<string>(SAMPLE_BOARDS[0].src);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SnapSignResponse | null>(null);

  const [selectedSourceLabel, setSelectedSourceLabel] = useState<string>(
    SAMPLE_BOARDS[0].title
  );

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const readAndOptimizeImageFile = (file: File): Promise<{dataUrl: string; mime: string}> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        try {
          const maxDim = 1600;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
          const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

          // Always re-encode large phone images (>1.2MB or >1600px) to compact JPEG
          if (scale < 1 || file.size > 1_200_000 || file.type === 'image/png') {
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, targetW, targetH);
              const outMime = 'image/jpeg';
              const dataUrl = canvas.toDataURL(outMime, 0.85);
              URL.revokeObjectURL(objectUrl);
              resolve({dataUrl, mime: outMime});
              return;
            }
          }
          URL.revokeObjectURL(objectUrl);
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              dataUrl: String(reader.result ?? ''),
              mime: file.type || 'image/jpeg',
            });
          reader.onerror = () => reject(new Error('Could not read selected image file.'));
          reader.readAsDataURL(file);
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        const reader = new FileReader();
        reader.onload = () =>
          resolve({
            dataUrl: String(reader.result ?? ''),
            mime: file.type || 'image/jpeg',
          });
        reader.onerror = () => reject(new Error('Unsupported or unreadable image format.'));
        reader.readAsDataURL(file);
      };

      img.src = objectUrl;
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset value immediately so selecting the same photo again triggers onChange
    e.target.value = '';
    if (!file) return;

    setResult(null);
    setError(null);

    try {
      const {dataUrl, mime} = await readAndOptimizeImageFile(file);
      if (!dataUrl) {
        throw new Error('Could not load selected image.');
      }
      setMimeType(mime);
      setPreviewUrl(dataUrl);
      setSelectedSourceLabel(file.name || 'Uploaded sign photo');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) {
        setImageBase64(dataUrl.slice(commaIdx + 1));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read image. Try a JPEG or PNG photo.'
      );
    }
  };

  const handleSelectSample = (sample: (typeof SAMPLE_BOARDS)[number]) => {
    setPreviewUrl(sample.src);
    setSelectedSourceLabel(sample.title);
    setImageBase64(null); // Will fetch bytes when user taps Read Sign
    setMimeType(sample.mimeType);
    setResult(null);
    setError(null);
  };

  const resolveBase64Payload = async (): Promise<{base64: string; mime: string}> => {
    if (imageBase64) {
      return {base64: imageBase64, mime: mimeType};
    }
    const res = await fetch(previewUrl);
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result ?? ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const commaIdx = dataUrl.indexOf(',');
    return {
      base64: commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mime: blob.type || mimeType,
    };
  };

  const handleAnalyzeSign = async () => {
    if (!isOnline) {
      setError(
        'Snap-a-Sign Gemini Vision needs an active connection. Use Offline Pack for saved maps.'
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const {base64, mime} = await resolveBase64Payload();
      const response = await fetch('/api/snap-sign', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: mime,
          destinationName,
        }),
      });
      const payload = (await response.json()) as SnapSignResponse & {error?: string};
      if (!response.ok) {
        throw new Error(payload.error || 'Could not read station sign.');
      }
      setResult(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze station photo.');
    } finally {
      setLoading(false);
    }
  };

  const handleSpeakInstruction = () => {
    if (!result?.nextStep || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(result.nextStep);
    utter.lang = 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Photo Capture & Sample Boards */}
      <section className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Snap-a-Sign
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Snap a photo of any station board or concourse map. Gemini Vision returns one clear next-step instruction.
          </p>
        </div>

        <div>
          <label
            htmlFor="snap-destination-select"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Where are you heading? (Optional context)
          </label>
          <select
            id="snap-destination-select"
            value={destinationName}
            onChange={(e) => setDestinationName(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600"
          >
            {ALL_STATION_LIST.map((st) => (
              <option key={st.id} value={st.name}>
                {st.name}
              </option>
            ))}
          </select>
        </div>

        {/* Separate Camera Capture vs Gallery/File Upload Inputs */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2.5">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="sr-only"
              id="sign-camera-input"
            />
            <label
              htmlFor="sign-camera-input"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  cameraInputRef.current?.click();
                }
              }}
              data-testid="snap-camera-btn"
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-900 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4 text-pink-600 shrink-0" />
              Take Photo
            </label>

            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
              id="sign-upload-input"
            />
            <label
              htmlFor="sign-upload-input"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  uploadInputRef.current?.click();
                }
              }}
              data-testid="snap-upload-btn"
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-900 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4 text-slate-700 shrink-0" />
              Upload Image
            </label>
          </div>
          <p className="text-xs text-slate-500 truncate">
            Active photo: {selectedSourceLabel}
          </p>
        </div>

        {/* Sample Station Boards */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-700">
            Or test with a station board photo
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SAMPLE_BOARDS.map((sample) => {
              const selected = previewUrl === sample.src;
              return (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => handleSelectSample(sample)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'border-pink-600 bg-pink-50/60'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900">{sample.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{sample.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={handleAnalyzeSign}
          disabled={loading}
          className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Reading Station Sign...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Read Sign &amp; Get Next Step
            </>
          )}
        </button>
      </section>

      {/* Right: Preview & Single Clear Next-Step Instruction */}
      <div className="lg:col-span-6 space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 overflow-hidden">
          <div className="aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-100 flex items-center justify-center">
            <img
              src={previewUrl}
              alt="Selected metro station signboard or network map"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900"
          >
            {error}
          </div>
        )}

        {result && (
          <section
            data-testid="snap-sign-result"
            className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-pink-400">
                Clear Next Step
              </span>
              <button
                type="button"
                onClick={handleSpeakInstruction}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Speak
              </button>
            </div>

            <p className="text-xl sm:text-2xl font-display font-bold leading-snug text-white">
              {result.nextStep}
            </p>

            {result.detectedSignText && (
              <p className="text-xs text-slate-300">
                Read from sign: {result.detectedSignText}
              </p>
            )}

            {result.caution && (
              <p className="text-xs text-amber-300 pt-2 border-t border-slate-800">
                {result.caution}
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
