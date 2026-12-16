// Responder Backup Assistance AI Chatbot Service
// Uses Gemini Flash-Lite with fast timeout and deterministic emergency dispatch fallback

const FAST_MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const main = parts.find((p) => !p?.thought && typeof p?.text === 'string') || parts[parts.length - 1];
  return typeof main?.text === 'string' ? main.text : '';
}

function safeJson(raw) {
  const cleaned = String(raw || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

function inferSupportType(msg) {
  const s = String(msg || '').toLowerCase();
  if (/(medic|injur|bleed|faint|clinic|ambulance|first aid|nurse|doctor|unconscious)/.test(s)) return 'Medical';
  if (/(fire|smoke|burn|extinguisher|flame)/.test(s)) return 'Fire & Rescue';
  if (/(fight|weapon|gun|knife|threat|crowd|riot|security|guard|violence|harass)/.test(s)) return 'Security';
  return 'General Backup';
}

function inferUrgency(msg) {
  const s = String(msg || '').toLowerCase();
  if (/(critical|urgent|asap|immediate|now|weapon|fire|unconscious|bleeding|danger)/.test(s)) return 'CRITICAL';
  return 'HIGH';
}

function isBackupIntent(msg) {
  const s = String(msg || '').toLowerCase();
  return /(backup|back up|assist|reinforce|help|more responder|send.*team|send.*unit|need.*officer|request|dispatch|support)/.test(s);
}

/**
 * Process a responder's message in the Backup Assistance Chatbot.
 */
async function askBackupChatbot({ message, history = [], report, responderName, availableCount, onlineNames = [] }) {
  const cleanMsg = String(message || '').trim();
  const loc = report?.confirmedLocation || report?.locationText || 'the reported emergency location';
  const defaultSupport = inferSupportType(`${cleanMsg} ${report?.type || ''} ${report?.translatedText || ''}`);
  const defaultUrgency = inferUrgency(cleanMsg);
  const backupDetected = isBackupIntent(cleanMsg);

  // Fast Gemini response when GEMINI_API_KEY is available
  if (process.env.GEMINI_API_KEY && cleanMsg) {
    const contextLines = [
      'You are the IWatch Emergency Dispatch Assistant Chatbot helping an active campus first responder at Surigao del Norte State University.',
      `Current Officer: ${responderName || 'Responder'}`,
      `Incident Case #${report?.id}: Status=${report?.status}, Type=${report?.type}, Location=${loc}`,
      `Incident Details: ${report?.translatedText || report?.note || report?.originalText || 'Emergency dispatch'}`,
      `Other Approved Responders: ${availableCount} (${onlineNames.length > 0 ? `Currently online: ${onlineNames.join(', ')}` : 'Will be notified via high-priority push alert & socket'})`,
      'Recent conversation:',
      ...history.slice(-4).map((h) => `${h.role === 'user' ? 'Officer' : 'Bot'}: ${h.text}`),
      `Officer latest message: """${cleanMsg}"""`,
      '',
      'Respond concisely (1-3 sentences, practical tactical or dispatch tone).',
      'Set readyToSendBackup=true if the officer is asking for backup, extra responders, reinforcement, medical/fire/security support, or help at the scene.',
      'Return ONLY raw JSON with keys:',
      '- reply (string)',
      '- readyToSendBackup (boolean)',
      '- supportType (one of: "Security", "Medical", "Fire & Rescue", "General Backup")',
      '- urgency (one of: "HIGH", "CRITICAL")',
      '- dispatchSummary (short 1-line summary of what backup is needed, max 140 chars)',
    ].join('\n');

    for (const modelName of FAST_MODELS) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: contextLines }] }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json',
                thinkingConfig: { thinkingLevel: 'minimal' },
              },
            }),
          }
        );
        clearTimeout(timer);

        if (resp.ok) {
          const data = await resp.json();
          const raw = extractText(data);
          const parsed = safeJson(raw);
          if (parsed?.reply) {
            const ready = Boolean(parsed.readyToSendBackup) || backupDetected;
            return {
              reply: String(parsed.reply).trim(),
              readyToSendBackup: ready,
              suggestedBackup: ready
                ? {
                    supportType: parsed.supportType || defaultSupport,
                    urgency: parsed.urgency === 'CRITICAL' ? 'CRITICAL' : defaultUrgency,
                    location: loc,
                    message: String(parsed.dispatchSummary || cleanMsg).trim().slice(0, 180),
                  }
                : null,
            };
          }
        }
      } catch (err) {
        console.warn(`[backupBot] ${modelName} fallback:`, err.message);
      }
    }
  }

  // Deterministic Dispatch Fallback
  if (backupDetected) {
    return {
      reply:
        availableCount > 0
          ? `Ready to alert ${availableCount} available responder(s) for ${defaultSupport} assistance at ${loc}. Tap "Send Backup Alert" below to dispatch them immediately.`
          : `Prepared a ${defaultSupport} backup alert for ${loc}. Tap "Send Backup Alert" below to broadcast an emergency backup notification to all campus responders.`,
      readyToSendBackup: true,
      suggestedBackup: {
        supportType: defaultSupport,
        urgency: defaultUrgency,
        location: loc,
        message: cleanMsg.slice(0, 180),
      },
    };
  }

  return {
    reply: `I can help coordinate backup for Case #${report?.id || ''} at ${loc} (${availableCount} other responder(s) registered). Tell me what kind of assistance you need (e.g., "Need medical backup" or "Send 2 security officers") or tap a quick button below.`,
    readyToSendBackup: false,
    suggestedBackup: null,
  };
}

module.exports = { askBackupChatbot };
