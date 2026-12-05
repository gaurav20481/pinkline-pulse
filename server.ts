import {GoogleGenAI, ThinkingLevel} from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({limit: '12mb'}));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface GroundingSource {
  title: string;
  uri: string;
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  const r = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: {uri?: string; title?: string};
        }>;
      };
    }>;
  };
  const chunks = r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        title: chunk.web?.title || uri,
        uri,
      });
    }
  }
  return sources.slice(0, 5);
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseGeminiError(err: unknown): {status: number; message: string} {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  let code = 502;
  let parsedMessage = raw;

  try {
    const obj = JSON.parse(raw) as {error?: {code?: number; status?: string; message?: string}};
    if (obj?.error) {
      if (typeof obj.error.code === 'number') code = obj.error.code;
      if (obj.error.status === 'RESOURCE_EXHAUSTED' || code === 429) {
        return {
          status: 429,
          message:
            'Gemini API quota reached (429). Please select a billing-enabled key in Settings > Secrets to run live checks; offline route, parking, and timetable guidance below remains active.',
        };
      }
      if (code === 400 || code === 403 || obj.error.status === 'PERMISSION_DENIED') {
        return {
          status: code,
          message:
            'Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
        };
      }
      if (obj.error.message) parsedMessage = obj.error.message;
    }
  } catch {
    if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
      return {
        status: 429,
        message:
          'Gemini API quota reached (429). Please select a billing-enabled key in Settings > Secrets to run live checks; offline route, parking, and timetable guidance below remains active.',
      };
    }
  }

  return {status: code >= 400 && code < 600 ? code : 502, message: parsedMessage};
}

app.get('/api/health', (_req, res) => {
  res.json({ok: true, service: 'pinkline-pulse'});
});

app.post('/api/plan', async (req, res) => {
  const {originName, originLine, destinationName, destinationLine, vehicleType, requiresTwoQR} =
    req.body ?? {};

  if (!originName || !destinationName || !vehicleType) {
    res.status(400).json({error: 'originName, destinationName, and vehicleType are required.'});
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'Live Gemini Search Grounding is unavailable because GEMINI_API_KEY is not configured in the server environment.',
    });
    return;
  }

  const prompt = [
    `You are a live Pune Metro transit and parking advisor (December 2026).`,
    `Trip details:`,
    `- Origin: ${originName} (${originLine} Line)`,
    `- Destination: ${destinationName} (${destinationLine} Line)`,
    `- Commuter vehicle at origin: ${vehicleType}`,
    `- Crosses District Court (Interchange) between Pink Line and Purple/Aqua Line: ${requiresTwoQR ? 'Yes' : 'No'}`,
    `- Pink Line December 2026 context: 19 stations from Maan to District Court (Interchange) are Operational; 4 stations are currently Skipped / Under Construction (Baner Gaon, Baner-Pashan Link Road, Bhosalenagar-RBI, Shivaji Nagar (Pink Line)).`,
    ``,
    `Use Google Search to verify live December 2026 operational updates for Pune Metro Purple Line (PCMC-Swargate), Aqua Line (Vanaz-Ramwadi), and Line 3 Pink Line (Maan-District Court), specifically verifying whether ${originName} and ${destinationName} stations are operational or skipped/under construction, and check realistic 2W/4W parking availability at ${originName} Metro Station.`,
    ``,
    `Respond ONLY with a single JSON object (no extra prose outside JSON) using these exact keys:`,
    `{`,
    `  "operationalSummary": "2-sentence summary of live operational status for origin, destination, and interchange stations.",`,
    `  "originStationStatus": "Operational" | "Skipped / Under Construction" | "Check Local Notice",`,
    `  "destinationStationStatus": "Operational" | "Skipped / Under Construction" | "Check Local Notice",`,
    `  "parkingHeadline": "Clear 1-line parking verdict for ${vehicleType} at ${originName}",`,
    `  "parkingAdvice": "2-sentence realistic guidance on ${vehicleType} parking fees/slots at ${originName}, plus specific feeder (PMPML bus/auto) or nearby park-and-ride metro station alternative if parking is scarce.",`,
    `  "interchangeNote": "Concise reminder about District Court interchange (explicitly warning about the two separate QR tickets when transferring between MahaMetro Purple/Aqua and PMRDA Line 3 Pink Line if applicable)."`,
    `}`,
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        tools: [{googleSearch: {}}],
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
      },
    });

    const rawText = response.text ?? '';
    const parsed = extractJsonObject(rawText);
    const sources = extractGroundingSources(response);

    if (!parsed) {
      res.json({
        operationalSummary: rawText.slice(0, 360) || 'Live check completed.',
        originStationStatus: 'Check Local Notice',
        destinationStationStatus: 'Check Local Notice',
        parkingHeadline: `Parking advisory for ${vehicleType} at ${originName}`,
        parkingAdvice:
          'Check on-site MahaMetro/PMRDA lot capacity or use PMPML feeder shuttle / auto from nearby arterial road.',
        interchangeNote: requiresTwoQR
          ? 'District Court interchange between Pink Line and Purple/Aqua Line requires two separate QR tickets.'
          : 'Single operator journey or MahaMetro Purple/Aqua interchange.',
        sources,
      });
      return;
    }

    res.json({
      operationalSummary: String(parsed.operationalSummary ?? ''),
      originStationStatus: String(parsed.originStationStatus ?? 'Check Local Notice'),
      destinationStationStatus: String(parsed.destinationStationStatus ?? 'Check Local Notice'),
      parkingHeadline: String(parsed.parkingHeadline ?? ''),
      parkingAdvice: String(parsed.parkingAdvice ?? ''),
      interchangeNote: String(parsed.interchangeNote ?? ''),
      sources,
    });
  } catch (err) {
    const {status, message} = parseGeminiError(err);
    res.status(status).json({error: message});
  }
});

app.post('/api/snap-sign', async (req, res) => {
  const {imageBase64, mimeType, destinationName} = req.body ?? {};

  if (!imageBase64 || !mimeType) {
    res.status(400).json({error: 'imageBase64 and mimeType are required.'});
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'Snap-a-Sign Vision is unavailable because GEMINI_API_KEY is not configured in the server environment.',
    });
    return;
  }

  const destinationContext = destinationName
    ? `The commuter wants to reach or transfer toward: ${destinationName}.`
    : 'The commuter is inside a Pune Metro station looking for immediate wayfinding.';

  const prompt = [
    `You are Snap-a-Sign, a high-contrast transit wayfinding assistant reading a photo of a metro station signboard or network map.`,
    destinationContext,
    `Examine the image carefully (arrows, platform numbers, line colors like Pink/Magenta, Purple, Aqua, exit gates, or District Court interchange labels).`,
    `Return ONLY a single JSON object with these exact keys:`,
    `{`,
    `  "nextStep": "ONE short, crystal-clear actionable instruction sentence (under 20 words) telling the commuter exactly what to do right now (e.g., 'Take the stairs on your left to Platform 1 for the Pink Line toward Hinjewadi Phase 3.').",`,
    `  "detectedSignText": "Key words/platforms/gates read from the sign in 1 short phrase.",`,
    `  "caution": "Optional 1-sentence note if an exit/re-entry QR gate or concourse transfer applies, or empty string."`,
    `}`,
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: String(mimeType),
              data: String(imageBase64),
            },
          },
          {text: prompt},
        ],
      },
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
      },
    });

    const rawText = response.text ?? '';
    const parsed = extractJsonObject(rawText);

    if (!parsed) {
      res.json({
        nextStep: rawText.trim().split('\n')[0] || 'Follow the overhead platform arrow matching your line color.',
        detectedSignText: 'Station signage analyzed',
        caution: '',
      });
      return;
    }

    res.json({
      nextStep: String(parsed.nextStep ?? 'Follow the overhead platform indicator for your destination line.'),
      detectedSignText: String(parsed.detectedSignText ?? ''),
      caution: String(parsed.caution ?? ''),
    });
  } catch (err) {
    const {status, message} = parseGeminiError(err);
    res.status(status).json({error: message});
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : {server: httpServer},
        ws: {server: httpServer},
      },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`PinkLine Pulse server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
