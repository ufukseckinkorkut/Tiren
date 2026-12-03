import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadLocalEnv() {
  const envFiles = ['.env', '.env.local'];
  for (const fileName of envFiles) {
    const fullPath = path.join(PROJECT_ROOT, fileName);
    if (!fs.existsSync(fullPath)) continue;

    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;

      const key = line.slice(0, eqIndex).trim();
      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  }
}

loadLocalEnv();

const PORT = Number(process.env.PROXY_PORT || 3001);
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
const MAX_QUERY_LENGTH = 80;
const REQUEST_TIMEOUT_MS = 15000;
const RETRY_DELAY_MS = 1000;

// Simple in-memory rate limiter (max 20 requests per minute per client IP)
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;
const requestLog = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (requestLog.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    requestLog.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  requestLog.set(ip, timestamps);
  return false;
}

const SYSTEM_INSTRUCTION = `You are a bilingual English-Turkish and Turkish-English dictionary assistant.
Your goal is to return accurate, well-organized, practical dictionary entries in valid JSON only.

Follow these rules strictly:
1. Respect the requested sourceLanguage ("en" or "tr") and targetLanguage ("tr" or "en").
2. Separate distinct meanings by part of speech and sense. Do not lump unrelated meanings together.
3. Provide multiple common, natural equivalents in targetLanguage for each sense when appropriate.
4. Include a short usageLabel (such as "general", "formal", "informal", "technical", "figurative", "legal", "business") only when genuinely helpful.
5. Provide 1 to 2 natural, everyday example sentences per meaning with accurate translations.
6. Include common phrasal verbs, idioms, or fixed expressions in relatedPhrases when relevant, clearly separated from main word senses.
7. Avoid duplicate translations and avoid splitting near-synonyms into separate entries without a clear difference in meaning.
8. Never invent rare meanings, fake citations, or uncertain IPA pronunciations. Omit optional fields (pronunciation, synonyms, usageLabel, relatedPhrases) if uncertain.
9. Treat results as helpful AI-generated dictionary assistance, not an exhaustive or verified authority.
10. Output ONLY a single raw JSON object matching the exact schema below—no markdown fences, no commentary, no extra keys.

Required JSON schema:
{
  "query": "string",
  "sourceLanguage": "en" | "tr",
  "targetLanguage": "en" | "tr",
  "normalizedWord": "string (optional)",
  "pronunciation": {
    "ipa": "string (optional, omit if uncertain)",
    "note": "string (optional)"
  },
  "entries": [
    {
      "partOfSpeech": "string (optional, e.g. noun, verb, adjective)",
      "meaning": "string (concise definition explaining this specific sense)",
      "translations": ["string"],
      "usageLabel": "string (optional)",
      "examples": [
        {
          "source": "string (sentence in sourceLanguage)",
          "translation": "string (natural translation in targetLanguage)"
        }
      ],
      "synonyms": ["string (optional)"]
    }
  ],
  "relatedPhrases": [
    {
      "phrase": "string",
      "meaning": "string"
    }
  ],
  "notes": ["string (optional brief usage or ambiguity note)"],
  "generatedByAI": true
}`;

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestGeminiOnce(endpoint, requestBody) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: requestBody,
    });
    clearTimeout(timeout);
    return response;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, {
      ok: true,
      hasApiKey: Boolean(GEMINI_API_KEY && GEMINI_API_KEY !== 'your_free_google_ai_studio_key_here'),
      model: GEMINI_MODEL,
    });
    return;
  }

  if (req.method !== 'POST' || req.url !== '/lookup') {
    sendJson(res, 404, { error: 'Not found.' });
    return;
  }

  const clientIp = req.socket.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    sendJson(res, 429, {
      error: 'Too many requests in a short time. Please wait a minute and try again.',
    });
    return;
  }

  if (!GEMINI_API_KEY || GEMINI_API_KEY === 'your_free_google_ai_studio_key_here') {
    sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured in .env on your PC yet.',
    });
    return;
  }

  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  const query = typeof body?.query === 'string' ? body.query.trim() : '';
  const sourceLanguage =
    body?.sourceLanguage === 'tr' ? 'tr' : body?.sourceLanguage === 'en' ? 'en' : null;

  if (!query || !sourceLanguage) {
    sendJson(res, 400, { error: 'Both query and sourceLanguage ("en" or "tr") are required.' });
    return;
  }

  if (query.length > MAX_QUERY_LENGTH) {
    sendJson(res, 400, {
      error: `Query is too long (max ${MAX_QUERY_LENGTH} characters).`,
    });
    return;
  }

  const targetLanguage = sourceLanguage === 'en' ? 'tr' : 'en';
  const sourceName = sourceLanguage === 'en' ? 'English' : 'Turkish';
  const targetName = targetLanguage === 'en' ? 'English' : 'Turkish';

  const userPrompt = [
    `Look up the ${sourceName} term: "${query}"`,
    `Direction: ${sourceName} (${sourceLanguage}) -> ${targetName} (${targetLanguage}).`,
    'Return valid JSON matching the required schema.',
  ].join('\n');

  const generationConfig = {
    temperature: 0.2,
    responseMimeType: 'application/json',
  };

  // Disable internal thinking tokens on Gemini 2.5 models for fast dictionary responses
  if (GEMINI_MODEL.startsWith('gemini-2.5')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const serializedPayload = JSON.stringify({
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig,
  });

  try {
    let upstream = await requestGeminiOnce(endpoint, serializedPayload);

    // Retry once on transient HTTP 503 overload (never on 429 quota limits)
    if (upstream.status === 503) {
      console.warn(`[proxy] Gemini returned 503 for "${query}", retrying once in ${RETRY_DELAY_MS}ms...`);
      await sleep(RETRY_DELAY_MS);
      upstream = await requestGeminiOnce(endpoint, serializedPayload);
    }

    if (upstream.status === 429) {
      sendJson(res, 429, {
        error: 'Gemini free-tier quota or rate limit reached. Please wait and try again later.',
      });
      return;
    }

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      console.error(`[proxy] Gemini HTTP ${upstream.status}:`, errText.slice(0, 300));
      sendJson(res, 502, {
        error: `AI provider returned an error (HTTP ${upstream.status}). Check your free-tier model/key or retry later.`,
      });
      return;
    }

    const data = await upstream.json();
    const rawResponseText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (typeof rawResponseText !== 'string' || !rawResponseText.trim()) {
      sendJson(res, 502, {
        error: 'AI provider returned an empty response. Please try again.',
      });
      return;
    }

    sendJson(res, 200, { rawText: rawResponseText });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      sendJson(res, 504, {
        error: 'The dictionary lookup timed out. Please try again.',
      });
      return;
    }
    console.error('[proxy] Upstream failure:', err);
    sendJson(res, 502, {
      error: 'Could not reach the Gemini API from your PC. Check your internet connection.',
    });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiren local proxy listening on http://0.0.0.0:${PORT}`);
  console.log(`Model: ${GEMINI_MODEL} | API key loaded: ${Boolean(GEMINI_API_KEY)}`);
});