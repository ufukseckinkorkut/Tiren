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

const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();
const GROQ_MODEL = (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim();

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_PRIMARY_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const GEMINI_FALLBACK_MODELS = [GEMINI_PRIMARY_MODEL, 'gemini-3.6-flash'].filter(
  (model, index, list) => Boolean(model) && list.indexOf(model) === index
);

const MAX_QUERY_LENGTH = 80;
const REQUEST_TIMEOUT_MS = 12000;

// Simple in-memory rate limiter (max 30 requests per minute per client IP)
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;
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

const LOOKUP_SYSTEM_INSTRUCTION = `You are a fast, concise bilingual English-Turkish and Turkish-English dictionary.
Return ONLY valid JSON matching the schema below—no markdown fences, no commentary.

Rules:
1. Respect sourceLanguage ("en" or "tr") and targetLanguage ("tr" or "en").
2. Order entries from most common everyday meaning to other distinct meanings (max 5 senses).
3. Group translations by partOfSpeech and distinct sense. Provide 2-5 natural, accurate equivalents in targetLanguage per sense.
4. Keep "meaning" ultra-short (1-4 words context hint in targetLanguage, e.g. "genel", "ticaret", "mecaz") ONLY when needed to distinguish senses; otherwise omit it.
5. Do NOT include example sentences, synonyms, notes, or long definitions.
6. Include up to 3 very common idioms/phrasal verbs in relatedPhrases ONLY if iconic for this word; otherwise omit.
7. Never invent rare meanings or uncertain IPA pronunciations. Output IPA without slashes (e.g. "rʌn").

Schema:
{
  "query": "string",
  "sourceLanguage": "en" | "tr",
  "targetLanguage": "en" | "tr",
  "normalizedWord": "string",
  "pronunciation": { "ipa": "string (optional)" },
  "entries": [
    {
      "partOfSpeech": "noun | verb | adjective | adverb | phrase",
      "meaning": "string (optional 1-4 word sense hint)",
      "translations": ["string"],
      "usageLabel": "string (optional)"
    }
  ],
  "relatedPhrases": [
    { "phrase": "string", "meaning": "string" }
  ],
  "generatedByAI": true
}`;

const EXAMPLES_SYSTEM_INSTRUCTION = `You are a bilingual English-Turkish dictionary assistant.
Return ONLY valid JSON containing 2 to 3 natural, everyday example sentences demonstrating the given word/phrase in context.

Rules:
1. "source" must be a natural sentence in sourceLanguage using the queried term.
2. "translation" must be its natural, accurate translation in targetLanguage.
3. Cover the most common meanings cleanly. Keep sentences practical and concise.
4. Output ONLY raw JSON matching this schema:
{
  "examples": [
    {
      "source": "string",
      "translation": "string"
    }
  ]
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

function hasValidGroqKey() {
  return Boolean(GROQ_API_KEY && GROQ_API_KEY !== 'your_free_groq_api_key_here');
}

function hasValidGeminiKey() {
  return Boolean(GEMINI_API_KEY && GEMINI_API_KEY !== 'your_free_google_ai_studio_key_here');
}

async function lookupWithGroq(systemInstruction, userPrompt) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.1,
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return { ok: false, status: response.status, detail: errText.slice(0, 250) };
    }

    const data = await response.json();
    const rawText = data?.choices?.[0]?.message?.content;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return { ok: false, status: 502, detail: 'Empty Groq response' };
    }

    return { ok: true, rawText };
  } catch (err) {
    clearTimeout(timeout);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      detail: isTimeout ? 'Groq request timed out' : String(err),
    };
  }
}

function buildGeminiPayload(modelName, systemInstruction, userPrompt) {
  const generationConfig = {
    temperature: 0.1,
    responseMimeType: 'application/json',
  };

  if (
    modelName.startsWith('gemini-3.5') ||
    modelName.startsWith('gemini-3.6') ||
    modelName.startsWith('gemini-3.1')
  ) {
    generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  }

  return JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig,
  });
}

async function lookupWithGemini(systemInstruction, userPrompt, query) {
  let lastStatus = 502;

  for (let i = 0; i < GEMINI_FALLBACK_MODELS.length; i++) {
    const modelName = GEMINI_FALLBACK_MODELS[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: buildGeminiPayload(modelName, systemInstruction, userPrompt),
      });
      clearTimeout(timeout);
      lastStatus = response.status;

      if (response.status === 503 && i < GEMINI_FALLBACK_MODELS.length - 1) {
        console.warn(`[proxy] Gemini ${modelName} 503 for "${query}", trying next model...`);
        continue;
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        console.error(`[proxy] Gemini HTTP ${response.status}:`, errText.slice(0, 250));
        return { ok: false, status: response.status };
      }

      const data = await response.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        return { ok: false, status: 502 };
      }

      return { ok: true, rawText };
    } catch (err) {
      clearTimeout(timeout);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return { ok: false, status: isTimeout ? 504 : 502 };
    }
  }

  return { ok: false, status: lastStatus };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, {
      ok: true,
      groqConfigured: hasValidGroqKey(),
      groqModel: GROQ_MODEL,
      geminiConfigured: hasValidGeminiKey(),
      geminiModels: GEMINI_FALLBACK_MODELS,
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

  if (!hasValidGroqKey() && !hasValidGeminiKey()) {
    sendJson(res, 503, {
      error: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured in .env on your PC.',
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
  const mode = body?.mode === 'examples' ? 'examples' : 'lookup';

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
  const systemInstruction =
    mode === 'examples' ? EXAMPLES_SYSTEM_INSTRUCTION : LOOKUP_SYSTEM_INSTRUCTION;
  const userPrompt =
    mode === 'examples'
      ? `Give 2-3 natural example sentences for "${query}" (${sourceLanguage} -> ${targetLanguage}).`
      : `"${query}" (${sourceLanguage} -> ${targetLanguage})`;

  const startedAt = Date.now();

  if (hasValidGroqKey()) {
    const groqOutcome = await lookupWithGroq(systemInstruction, userPrompt);
    if (groqOutcome.ok) {
      console.log(
        `[proxy] Groq (${GROQ_MODEL}) [${mode}] "${query}" -> ${Date.now() - startedAt}ms`
      );
      sendJson(res, 200, { rawText: groqOutcome.rawText });
      return;
    }

    console.warn(
      `[proxy] Groq failed for "${query}" (HTTP ${groqOutcome.status}): ${groqOutcome.detail}`
    );

    if (!hasValidGeminiKey()) {
      sendJson(res, groqOutcome.status === 429 ? 429 : 502, {
        error:
          groqOutcome.status === 429
            ? 'Groq free-tier rate limit reached. Please wait a moment and retry.'
            : `Groq returned an error (HTTP ${groqOutcome.status}). Please retry.`,
      });
      return;
    }
  }

  const geminiOutcome = await lookupWithGemini(systemInstruction, userPrompt, query);
  if (geminiOutcome.ok) {
    console.log(`[proxy] Gemini fallback [${mode}] "${query}" -> ${Date.now() - startedAt}ms`);
    sendJson(res, 200, { rawText: geminiOutcome.rawText });
    return;
  }

  if (geminiOutcome.status === 429) {
    sendJson(res, 429, {
      error: 'Free-tier rate limit reached. Please wait a moment and retry.',
    });
    return;
  }

  if (geminiOutcome.status === 503) {
    sendJson(res, 503, {
      error: 'AI servers are temporarily busy. Tap Retry in a moment.',
    });
    return;
  }

  sendJson(res, 502, {
    error: `AI provider returned an error (HTTP ${geminiOutcome.status}). Please retry.`,
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiren local proxy listening on http://0.0.0.0:${PORT}`);
  console.log(
    `Primary: ${hasValidGroqKey() ? `Groq (${GROQ_MODEL})` : 'Disabled'} | Fallback: ${
      hasValidGeminiKey() ? `Gemini (${GEMINI_FALLBACK_MODELS.join(' -> ')})` : 'Disabled'
    }`
  );
});