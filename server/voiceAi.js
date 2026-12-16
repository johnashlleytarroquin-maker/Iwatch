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

function safeJsonParse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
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

  // 1. Gemini Text Translation & Dialect Identification
  if (process.env.GEMINI_API_KEY) {
    const prompt = [
      'You are an emergency dispatch translator for Surigao del Norte State University (Philippines).',
      'Identify the language of this emergency report strictly as one of: "Surigaonon", "Cebuano", "Filipino (Tagalog)", or "English".',
      'Translate the emergency report accurately into clear, concise English for campus safety responders.',
      'If the text is already in English, keep translatedText in clear English.',
      'Return ONLY raw JSON with keys: detectedLanguage, translatedText.',
      `Report: """${originalText}"""`,
    ].join('\n');

    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest']) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
            }),
          }
        );

        if (resp.ok) {
          const data = await resp.json();
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          const parsed = safeJsonParse(raw);
          if (parsed?.translatedText) {
            return {
              detectedLanguage: normalizeLanguageLabel(parsed.detectedLanguage || heuristicLang),
              originalText,
              translatedText: String(parsed.translatedText).trim(),
              provider: modelName,
            };
          }
        }
      } catch (err) {
        console.warn(`[voiceAi] ${modelName} text translation fallback:`, err.message);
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

      const resp = await fetch(endpoint, {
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
      });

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

  // 3. Free Google Translate GTX fallback (with Surigaonon normalization)
  if (heuristicLang !== 'English') {
    try {
      const normalized =
        heuristicLang === 'Surigaonon'
          ? normalizeSurigaononForTranslation(originalText)
          : originalText;
      const sl = heuristicLang === 'Filipino (Tagalog)' ? 'tl' : 'ceb';
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=en&dt=t&q=${encodeURIComponent(normalized)}`;
      const resp = await Promise.race([
        fetch(url),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
      ]);
      if (resp.ok) {
        const json = await resp.json();
        const translated = Array.isArray(json?.[0])
          ? json[0].map((seg) => seg?.[0] || '').join('').trim()
          : '';
        if (translated) {
          return {
            detectedLanguage: heuristicLang,
            originalText,
            translatedText: translated,
            provider: 'gtx',
          };
        }
      }
    } catch (err) {
      console.warn('[voiceAi] GTX translation fallback:', err.message);
    }
  }

  // 4. Deterministic Offline Lexicon Fallback
  return {
    detectedLanguage: heuristicLang,
    originalText,
    translatedText:
      heuristicLang === 'English'
        ? originalText
        : offlineLexiconTranslate(originalText, heuristicLang),
    provider: 'lexicon',
  };
}

/**
 * Transcribe recorded emergency audio and automatically detect language + translate.
 */
async function processVoiceAudio({ audioBase64, mimeType = 'audio/mp4', fallbackText = '' }) {
  const cleanBase64 = String(audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();

  // 1. Gemini Native Multimodal Audio Transcription + Dialect Detection + Translation
  if (cleanBase64 && process.env.GEMINI_API_KEY) {
    const prompt = [
      'Listen carefully to this campus emergency voice recording from Surigao del Norte, Philippines.',
      'The speaker may be speaking in Surigaonon, Cebuano, Filipino (Tagalog), or English.',
      'Tasks:',
      '1. Transcribe the spoken emergency clearly in originalText using the original spoken language/dialect (omit filler sounds like "uh", "um", "ah").',
      '2. Identify the spoken language strictly as one of: "Surigaonon", "Cebuano", "Filipino (Tagalog)", or "English".',
      '3. Translate originalText into clear, concise, responder-ready English in translatedText (if already English, keep clear English).',
      'Return ONLY raw JSON with keys: detectedLanguage, originalText, translatedText.',
    ].join('\n');

    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest']) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    {
                      inlineData: {
                        mimeType: mimeType || 'audio/mp4',
                        data: cleanBase64,
                      },
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
            }),
          }
        );

        if (resp.ok) {
          const data = await resp.json();
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          const parsed = safeJsonParse(raw);
          if (parsed?.originalText) {
            const originalText = String(parsed.originalText).trim();
            const detectedLanguage = normalizeLanguageLabel(
              parsed.detectedLanguage || detectEmergencyLanguage(originalText)
            );
            const translatedText = parsed.translatedText
              ? String(parsed.translatedText).trim()
              : (await detectAndTranslateText(originalText)).translatedText;
            return {
              sttConfigured: true,
              detectedLanguage,
              originalText,
              translatedText,
              provider: modelName,
            };
          }
        } else {
          const errBody = await resp.text().catch(() => '');
          console.warn(`[voiceAi] ${modelName} audio HTTP error:`, resp.status, errBody.slice(0, 200));
        }
      } catch (err) {
        console.warn(`[voiceAi] ${modelName} audio error:`, err.message);
      }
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
      const ext = mimeType.includes('3gp') ? '3gp' : mimeType.includes('wav') ? 'wav' : 'm4a';
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType || 'audio/mp4' }), `sos.${ext}`);
      form.append('model', model);
      form.append(
        'prompt',
        'Campus emergency SOS report in Surigaonon, Cebuano, Filipino Tagalog, or English.'
      );

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sttKey}` },
        body: form,
      });

      if (resp.ok) {
        const data = await resp.json();
        const originalText = String(data?.text || '').trim();
        if (originalText) {
          const translated = await detectAndTranslateText(originalText);
          return {
            sttConfigured: true,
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
      ...translated,
    };
  }

  // 4. No cloud Speech-to-Text API key configured yet
  return {
    sttConfigured: false,
    detectedLanguage: null,
    originalText: '',
    translatedText: '',
    message:
      'Audio recorded! Add GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) on the server for direct audio-to-text, or use your phone keyboard mic / type below to auto-detect and translate.',
  };
}

module.exports = {
  SUPPORTED_LANGUAGES,
  detectEmergencyLanguage,
  detectAndTranslateText,
  processVoiceAudio,
};
