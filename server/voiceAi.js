// Voice Transcription, Automatic Language Detection, and Emergency Translation Service
// Supports: Cebuano, Surigaonon, Filipino (Tagalog), and English

const SUPPORTED_LANGUAGES = ['Surigaonon', 'Cebuano', 'Filipino (Tagalog)', 'English'];

// Surigaonon-specific dialect terms that distinguish Surigaonon from Cebuano
const SURIGAONON_MARKERS = [
  'karajaw', 'marajaw', 'waya', 'sija', 'ija', 'ila', 'kuman', 'uno', 'hain',
  'dirihon', 'ngadto', 'kalajo', 'nahuyog', 'nadagpa', 'tagbunal', 'tagtigbas',
  'tag-away', 'yag', 'yaon', 'an', 'san', 'sin', 'kay', 'sa guwas', 'sa suod',
  'tabangi', 'nakuyapan', 'nasunog', 'nagdugo', 'masakit',
];

const CEBUANO_MARKERS = [
  'unsa', 'naa', 'wala', 'siya', 'iya', 'ila', 'karon', 'asa', 'diri', 'didto',
  'maayo', 'kalayo', 'nahulog', 'natumba', 'nakuyapan', 'samad', 'dugo', 'tabang',
  'tabangi', 'sunog', 'gubot', 'nag-away', 'nabangga', 'palihug', 'dali', 'ang',
  'ug', 'sa', 'nga', 'kay', 'nako', 'nami', 'namo', 'niya', 'sila',
];

const TAGALOG_MARKERS = [
  'tulong', 'tulungan', 'saklolo', 'meron', 'mayroon', 'wala', 'siya', 'niya',
  'dito', 'doon', 'ngayon', 'saan', 'masakit', 'sugat', 'dugo', 'nahimatay',
  'nadulas', 'nahulog', 'nasunog', 'sunog', 'usok', 'away', 'gulo', 'nabangga',
  'aksidente', 'pakiusap', 'bilis', 'bilisan', 'ako', 'kami', 'namin', 'nasa',
  'ang', 'ng', 'mga', 'sa', 'po', 'opo', 'kailangan', 'ambulansya',
];

const ENGLISH_MARKERS = [
  'help', 'emergency', 'please', 'hurt', 'injured', 'bleeding', 'blood', 'fire',
  'smoke', 'fainted', 'unconscious', 'fell', 'accident', 'fight', 'threat',
  'building', 'floor', 'room', 'need', 'medical', 'someone', 'student', 'fast',
  'quickly', 'here', 'there', 'is', 'are', 'the', 'and', 'in', 'at',
];

/**
 * Automatically detect whether text is Surigaonon, Cebuano, Filipino (Tagalog), or English.
 */
function detectEmergencyLanguage(text) {
  const lower = ` ${String(text || '').toLowerCase()} `;
  const tokens = lower.replace(/[^\w\s-]/g, ' ').split(/\s+/).filter(Boolean);

  let surigaoScore = 0;
  let cebuanoScore = 0;
  let tagalogScore = 0;
  let englishScore = 0;

  for (const tok of tokens) {
    if (SURIGAONON_MARKERS.includes(tok)) {
      // Exclusive Surigaonon phonetic markers (j instead of y/l, waya, sija, kuman, uno, hain)
      if (['karajaw', 'marajaw', 'waya', 'sija', 'ija', 'kuman', 'uno', 'hain', 'dirihon', 'kalajo', 'nahuyog', 'nadagpa', 'tagbunal', 'yaon'].includes(tok)) {
        surigaoScore += 3;
      } else {
        surigaoScore += 1;
      }
    }
    if (CEBUANO_MARKERS.includes(tok)) cebuanoScore += 1.5;
    if (TAGALOG_MARKERS.includes(tok)) tagalogScore += 1.5;
    if (ENGLISH_MARKERS.includes(tok)) englishScore += 1.5;
  }

  // Check multi-word phrases
  if (lower.includes('sa guwas') || lower.includes('sa suod') || lower.includes('uno ini')) surigaoScore += 3;
  if (lower.includes('nasa ') || lower.includes('may ') || lower.includes('tulong po')) tagalogScore += 2.5;

  const scores = [
    { lang: 'Surigaonon', score: surigaoScore },
    { lang: 'Cebuano', score: cebuanoScore },
    { lang: 'Filipino (Tagalog)', score: tagalogScore },
    { lang: 'English', score: englishScore },
  ].sort((a, b) => b.score - a.score);

  if (scores[0].score === 0) return 'English';
  return scores[0].lang;
}

/**
 * Normalize distinctive Surigaonon words into Cebuano equivalents so standard
 * machine translators (like Google Translate) translate Surigaonon accurately.
 */
function normalizeSurigaononForTranslation(text) {
  const map = {
    karajaw: 'kaayo',
    marajaw: 'maayo',
    waya: 'wala',
    sija: 'siya',
    ija: 'iya',
    ila: 'ila',
    kuman: 'karon',
    uno: 'unsa',
    hain: 'asa',
    dirihon: 'diri',
    kalajo: 'kalayo',
    nahuyog: 'nahulog',
    nadagpa: 'nadagma',
    guwas: 'gawas',
    suod: 'sulod',
    an: 'ang',
    san: 'sa',
    yaon: 'naa',
    tagbunal: 'gibunalan',
    tagtigbas: 'gitigbas',
  };
  return String(text || '').replace(/\b([a-zA-Z-]+)\b/g, (m) => {
    const rep = map[m.toLowerCase()];
    return rep || m;
  });
}

// Built-in offline emergency lexicon fallback when no internet translation API is reachable
const EMERGENCY_LEXICON = {
  tabang: 'help',
  tabangi: 'help',
  tulong: 'help',
  tulungan: 'help',
  saklolo: 'help',
  dali: 'quickly',
  bilis: 'quickly',
  bilisan: 'hurry',
  palihug: 'please',
  palihog: 'please',
  pakiusap: 'please',
  nakuyapan: 'fainted',
  nahimatay: 'fainted',
  nalipong: 'got dizzy',
  nadagpa: 'fell down',
  natumba: 'fell down',
  nadulas: 'slipped',
  nahulog: 'fell',
  nahuyog: 'fell',
  nagdugo: 'is bleeding',
  nagdudugo: 'is bleeding',
  dugo: 'bleeding',
  samad: 'injured/wounded',
  sugat: 'wounded',
  masakit: 'in pain',
  sakit: 'pain',
  nasaktan: 'injured',
  sunog: 'fire',
  nasunog: 'on fire',
  kalayo: 'fire',
  kalajo: 'fire',
  aso: 'smoke',
  usok: 'smoke',
  away: 'fight',
  gubot: 'commotion/fight',
  gulo: 'commotion/fight',
  nabangga: 'crashed/collided',
  aksidente: 'accident',
  disgrasya: 'accident',
  sija: 'someone/they',
  siya: 'someone/they',
  naa: 'there is',
  yaon: 'there is',
  may: 'there is',
  meron: 'there is',
  diri: 'here',
  dirihon: 'here',
  dito: 'here',
  didto: 'there',
  doon: 'there',
    ngadto: 'there',
  kuman: 'now',
  karon: 'now',
  ngayon: 'now',
  sulod: 'inside',
  suod: 'inside',
  loob: 'inside',
  gawas: 'outside',
  guwas: 'outside',
  labas: 'outside',
  ulo: 'head',
  tiil: 'leg/foot',
  paa: 'foot',
  kamot: 'hand',
  dughan: 'chest',
  dibdib: 'chest',
  ginhawa: 'breathing',
  hininga: 'breathing',
  ambulansya: 'ambulance',
  klinik: 'clinic',
  doktor: 'doctor',
  gwardya: 'security guard',
  estudyante: 'student',
  klasmeyt: 'classmate',
};

function offlineLexiconTranslate(text, detectedLanguage) {
  if (detectedLanguage === 'English') return text;
  const words = String(text || '').split(/(\s+)/);
  const translated = words.map((part) => {
    const clean = part.toLowerCase().replace(/[^a-z-]/g, '');
    if (EMERGENCY_LEXICON[clean]) {
      return part.replace(/[a-zA-Z-]+/, EMERGENCY_LEXICON[clean]);
    }
    return part;
  });
  return translated.join('');
}

function normalizeLanguageLabel(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('surigao')) return 'Surigaonon';
  if (s.includes('cebuano') || s.includes('bisaya') || s.includes('visayan')) return 'Cebuano';
  if (s.includes('tagalog') || s.includes('filipino')) return 'Filipino (Tagalog)';
  if (s.includes('english')) return 'English';
  return SUPPORTED_LANGUAGES.includes(raw) ? raw : 'English';
}

const FAST_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
];

function safeJsonParse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

function extractGeminiPartText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const mainPart = parts.find((p) => !p?.thought && typeof p?.text === 'string') || parts[parts.length - 1];
  return typeof mainPart?.text === 'string' ? mainPart.text : '';
}

async function fetchWithTimeout(url, options, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiJson({ parts, timeoutMs = 8500 }) {
  if (!process.env.GEMINI_API_KEY) return null;

  for (const modelName of FAST_GEMINI_MODELS) {
    for (const useMinimalThinking of [true, false]) {
      try {
        const generationConfig = {
          temperature: 0,
          responseMimeType: 'application/json',
          ...(useMinimalThinking ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}),
        };

        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig,
            }),
          },
          timeoutMs
        );

        if (resp.ok) {
          const data = await resp.json();
          const raw = extractGeminiPartText(data);
          if (!raw) {
            console.warn(`[voiceAi] ${modelName} returned empty text part`);
            break;
          }
          const parsed = safeJsonParse(raw);
          if (parsed && typeof parsed === 'object') {
            return { parsed, modelName };
          }
          break;
        }

        const errBody = await resp.text().catch(() => '');
        console.warn(`[voiceAi] ${modelName} HTTP ${resp.status}:`, errBody.slice(0, 180));
        // Only retry same model without thinkingConfig if 400 (unsupported param)
        if (resp.status !== 400) break;
      } catch (err) {
        console.warn(`[voiceAi] ${modelName} error:`, err.name === 'AbortError' ? `timeout ${timeoutMs}ms` : err.message);
        break;
      }
    }
  }
  return null;
}

/**
 * Translate text using Google Translate GTX or offline lexicon when LLMs didn't translate it.
 */
async function translateViaGtxOrLexicon(originalText, detectedLanguage) {
  const lang = detectedLanguage || detectEmergencyLanguage(originalText);
  if (lang !== 'English') {
    try {
      const normalized =
        lang === 'Surigaonon' ? normalizeSurigaononForTranslation(originalText) : originalText;
      const sl = lang === 'Filipino (Tagalog)' ? 'tl' : 'ceb';
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=en&dt=t&q=${encodeURIComponent(normalized)}`;
      const resp = await fetchWithTimeout(url, {}, 3000);
      if (resp.ok) {
        const json = await resp.json();
        const translated = Array.isArray(json?.[0])
          ? json[0].map((seg) => seg?.[0] || '').join('').trim()
          : '';
        if (translated) {
          return { detectedLanguage: lang, originalText, translatedText: translated, provider: 'gtx' };
        }
      }
    } catch (err) {
      console.warn('[voiceAi] GTX translation fallback:', err.message);
    }
  }
  return {
    detectedLanguage: lang,
    originalText,
    translatedText: lang === 'English' ? originalText : offlineLexiconTranslate(originalText, lang),
    provider: 'lexicon',
  };
}

/**
 * Translate already-transcribed text using Gemini / OpenAI / Groq / Google Translate GTX / offline fallback.
 */
async function detectAndTranslateText(text) {
  const originalText = String(text || '').trim();
  if (!originalText) {
    return {
      detectedLanguage: 'English',
      originalText: '',
      translatedText: '',
      provider: 'none',
    };
  }

  const heuristicLang = detectEmergencyLanguage(originalText);

  // 1. Gemini Fast Text Translation & Dialect Identification
  if (process.env.GEMINI_API_KEY) {
    const prompt = [
      'You are an emergency dispatch translator for Surigao del Norte State University (Philippines).',
      '1. Detect the language strictly as one of: "Surigaonon", "Cebuano", "Filipino (Tagalog)", or "English".',
      '2. ALWAYS translate non-English reports into clear, concise English in translatedText (never leave Surigaonon, Cebuano, or Tagalog untranslated). If already English, keep clear English.',
      'Examples:',
      '- "Tabang gari, nahuyog sija sa hagdan" -> {"detectedLanguage":"Surigaonon","translatedText":"Help please, someone fell down the stairs."}',
      '- "Naay nasamad diri sa library" -> {"detectedLanguage":"Cebuano","translatedText":"Someone is injured here at the library."}',
      '- "May nahimatay dito sa gym" -> {"detectedLanguage":"Filipino (Tagalog)","translatedText":"Someone fainted here at the gym."}',
      'Return ONLY raw JSON with keys: detectedLanguage, translatedText.',
      `Report: """${originalText}"""`,
    ].join('\n');

    const gem = await callGeminiJson({ parts: [{ text: prompt }], timeoutMs: 7000 });
    if (gem?.parsed) {
      const detectedLanguage = normalizeLanguageLabel(gem.parsed.detectedLanguage || heuristicLang);
      let translatedText = String(gem.parsed.translatedText || '').trim();
      if (!translatedText || (detectedLanguage !== 'English' && translatedText.toLowerCase() === originalText.toLowerCase())) {
        const gtx = await translateViaGtxOrLexicon(originalText, detectedLanguage);
        translatedText = gtx.translatedText;
      }
      if (translatedText) {
        return {
          detectedLanguage,
          originalText,
          translatedText,
          provider: gem.modelName,
        };
      }
    }
  }

  // 2. OpenAI / Groq Chat Translation
  const chatKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
  if (chatKey) {
    try {
      const isGroq = !process.env.OPENAI_API_KEY && Boolean(process.env.GROQ_API_KEY);
      const endpoint = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      const model = isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';

      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${chatKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  'Detect whether the campus emergency message is Surigaonon, Cebuano, Filipino (Tagalog), or English, and translate it accurately to English. Reply in JSON with keys: detectedLanguage, translatedText.',
              },
              { role: 'user', content: originalText },
            ],
          }),
        },
        7000
      );

      if (resp.ok) {
        const data = await resp.json();
        const parsed = safeJsonParse(data?.choices?.[0]?.message?.content);
        if (parsed?.translatedText) {
          return {
            detectedLanguage: normalizeLanguageLabel(parsed.detectedLanguage || heuristicLang),
            originalText,
            translatedText: String(parsed.translatedText).trim(),
            provider: isGroq ? 'groq' : 'openai',
          };
        }
      }
    } catch (err) {
      console.warn('[voiceAi] LLM text translation fallback:', err.message);
    }
  }

  // 3. Google Translate GTX & Offline Lexicon Fallback
  return translateViaGtxOrLexicon(originalText, heuristicLang);
}

/**
 * Transcribe recorded emergency audio and automatically detect language + translate.
 */
async function processVoiceAudio({ audioBase64, mimeType = 'audio/mp4', fallbackText = '', purpose = 'emergency' }) {
  const cleanBase64 = String(audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  const isLocationMode = purpose === 'location';

  // 1. Gemini Fast Multimodal Audio Transcription + Dialect Detection + Translation
  if (cleanBase64 && process.env.GEMINI_API_KEY) {
    const prompt = isLocationMode
      ? [
          'Listen carefully to this spoken location message from a user at Surigao del Norte State University (Surigao City, Philippines).',
          'The speaker may speak Surigaonon, Cebuano, Filipino (Tagalog), or English to describe their current physical location (building, floor, room, gate, office, or landmark).',
          'If the recording is silent, contains only background noise/static, or has no clear spoken words, return {"noSpeech":true,"detectedLanguage":"English","originalText":"","translatedText":""}.',
          'Otherwise:',
          '1. Transcribe the exact spoken words cleanly into originalText in the original language/dialect (omit filler sounds like "uh", "um", "ah").',
          '2. Identify detectedLanguage strictly as one of: "Surigaonon", "Cebuano", "Filipino (Tagalog)", or "English".',
          '3. Format the described location cleanly and concisely for campus responders in translatedText (e.g. "Science Building, 2nd Floor near stairs" or "Outside Library Gate"). NEVER leave Surigaonon/Cebuano/Tagalog untranslated.',
          'Example: {"noSpeech":false,"detectedLanguage":"Surigaonon","originalText":"Yaon ako kuman diri sa Science Building ikaduha na floor","translatedText":"Science Building, 2nd Floor"}',
          'Return ONLY raw JSON.',
        ].join('\n')
      : [
          'Listen carefully to this campus emergency voice recording from Surigao del Norte, Philippines.',
          'The speaker may speak Surigaonon, Cebuano, Filipino (Tagalog), or English.',
          'If the recording is silent, contains only background noise/static, or has no clear spoken words, return {"noSpeech":true,"detectedLanguage":"English","originalText":"","translatedText":""}.',
          'Otherwise:',
          '1. Transcribe the exact spoken words cleanly into originalText in the original language/dialect (omit filler sounds like "uh", "um", "ah").',
          '2. Identify detectedLanguage strictly as one of: "Surigaonon", "Cebuano", "Filipino (Tagalog)", or "English".',
          '3. ALWAYS translate originalText into clear, concise, responder-ready English in translatedText (NEVER leave Surigaonon/Cebuano/Tagalog untranslated; if already English, write clear English).',
          'Example: {"noSpeech":false,"detectedLanguage":"Surigaonon","originalText":"Tabang gari nagdugo an ija ulo","translatedText":"Help please, their head is bleeding."}',
          'Return ONLY raw JSON.',
        ].join('\n');

    const gem = await callGeminiJson({
      parts: [
        { text: prompt },
        {
          inlineData: {
            mimeType: mimeType || 'audio/mp4',
            data: cleanBase64,
          },
        },
      ],
      timeoutMs: 9500,
    });

    if (gem?.parsed) {
      const originalText = String(gem.parsed.originalText || '').trim();
      if (gem.parsed.noSpeech || !originalText) {
        return {
          sttConfigured: true,
          noSpeech: true,
          detectedLanguage: null,
          originalText: '',
          translatedText: '',
          provider: gem.modelName,
        };
      }

      const detectedLanguage = normalizeLanguageLabel(
        gem.parsed.detectedLanguage || detectEmergencyLanguage(originalText)
      );
      let translatedText = String(gem.parsed.translatedText || '').trim();

      // Guard against Gemini echoing original dialect back without translating
      if (
        !translatedText ||
        (detectedLanguage !== 'English' &&
          translatedText.toLowerCase() === originalText.toLowerCase())
      ) {
        const translated = await detectAndTranslateText(originalText);
        translatedText = translated.translatedText;
      }

      return {
        sttConfigured: true,
        noSpeech: false,
        detectedLanguage,
        originalText,
        translatedText: translatedText || originalText,
        provider: gem.modelName,
      };
    }
  }

  // 2. OpenAI / Groq Whisper Audio Transcription + Automatic Translation
  const sttKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
  if (cleanBase64 && sttKey) {
    try {
      const isGroq = !process.env.OPENAI_API_KEY && Boolean(process.env.GROQ_API_KEY);
      const endpoint = isGroq
        ? 'https://api.groq.com/openai/v1/audio/transcriptions'
        : 'https://api.openai.com/v1/audio/transcriptions';
      const model = isGroq ? 'whisper-large-v3' : 'whisper-1';

      const buffer = Buffer.from(cleanBase64, 'base64');
      const ext = mimeType.includes('3gp') ? '3gp' : mimeType.includes('wav') ? 'wav' : mimeType.includes('webm') ? 'webm' : 'm4a';
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType || 'audio/mp4' }), `sos.${ext}`);
      form.append('model', model);
      form.append(
        'prompt',
        'Campus emergency SOS report in Surigaonon, Cebuano, Filipino Tagalog, or English.'
      );

      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${sttKey}` },
          body: form,
        },
        9500
      );

      if (resp.ok) {
        const data = await resp.json();
        const originalText = String(data?.text || '').trim();
        if (originalText) {
          const translated = await detectAndTranslateText(originalText);
          return {
            sttConfigured: true,
            noSpeech: false,
            ...translated,
            provider: isGroq ? 'groq-whisper' : 'openai-whisper',
          };
        }
      }
    } catch (err) {
      console.warn('[voiceAi] Whisper audio error:', err.message);
    }
  }

  // 3. If fallbackText was provided (e.g. via Android keyboard voice typing), detect & translate it
  if (String(fallbackText || '').trim()) {
    const translated = await detectAndTranslateText(fallbackText);
    return {
      sttConfigured: true,
      noSpeech: false,
      ...translated,
    };
  }

  // 4. All cloud STT providers failed/timed out or no key configured
  return {
    sttConfigured: Boolean(process.env.GEMINI_API_KEY || sttKey),
    noSpeech: false,
    detectedLanguage: null,
    originalText: '',
    translatedText: '',
    message: process.env.GEMINI_API_KEY || sttKey
      ? 'Could not transcribe audio right now. Please tap Re-record or type your emergency below.'
      : 'Audio recorded! Add GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) on the server for direct audio-to-text, or type below.',
  };
}

module.exports = {
  SUPPORTED_LANGUAGES,
  detectEmergencyLanguage,
  detectAndTranslateText,
  processVoiceAudio,
};
