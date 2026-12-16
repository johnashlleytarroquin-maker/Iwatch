const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Server } = require('socket.io');
const { detectAndTranslateText, processVoiceAudio } = require('./voiceAi');
const {
  supabase,
  JWT_SECRET,
  findUserById,
  findUserByEmail,
  findUserByIdentifier,
  getUserProfileMeta,
  createUser,
  updateUser,
  getUsers,
  getApprovedRespondersWithPushToken,
  getReport,
  getReports,
  getReportMetaMap,
  saveReportMeta,
  createReport,
  updateReport,
  hasActiveReport,
  audit,
  getTimeline,
  getAuditHistory,
  getStats,
  getResponderChatMessages,
  saveResponderChatMessage,
} = require('./db');

const PORT = process.env.PORT || 3000;
const REPORT_TYPES = ['medical', 'fire', 'fight', 'accident', 'harassment', 'other'];
const ACTIVE = ['open', 'acknowledged', 'on_the_way'];
const RESPONDER_STATUSES = ['acknowledged', 'on_the_way', 'resolved'];
const STUDENT_NEEDS_APPROVAL = process.env.STUDENT_APPROVAL === 'true';

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// ---------- helpers ----------
function formatNameParts({ firstName, middleName, lastName, fallbackName }) {
  const cleanFirst = String(firstName || '').trim();
  const cleanMiddle = String(middleName || '').trim();
  const cleanLast = String(lastName || '').trim();
  const middleInitial = cleanMiddle ? `${cleanMiddle[0].toUpperCase()}.` : '';
  const combined = [cleanFirst, middleInitial, cleanLast].filter(Boolean).join(' ');
  return {
    firstName: cleanFirst,
    middleName: cleanMiddle,
    middleInitial,
    lastName: cleanLast,
    fullName: combined || String(fallbackName || '').trim(),
  };
}

const publicUser = (u, meta = {}) => ({
  id: u.id,
  name: u.name,
  username: meta.username || null,
  firstName: meta.firstName || null,
  middleName: meta.middleName || null,
  middleInitial: meta.middleInitial || null,
  lastName: meta.lastName || null,
  email: u.email,
  role: u.role,
  status: u.status,
  idNumber: u.id_number,
  phone: u.phone,
  avatar: u.avatar || null,
  createdAt: u.created_at,
});

async function enrichUser(u) {
  const meta = await getUserProfileMeta(u.id);
  return publicUser(u, meta);
}

const wrap = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch((e) => {
    console.error('[server error]', e);
    res.status(500).json({ error: e.message || 'Server error' });
  });
};

// ---------- auth middleware ----------
async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    const p = jwt.verify(token, JWT_SECRET);
    // Re-read the user every request so a disabled account is cut off immediately
    const u = await findUserById(p.id);
    if (!u || u.status !== 'approved') return res.status(403).json({ error: 'Account is not active' });
    req.user = u;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please sign in again' });
  }
}

const role = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Not allowed for your role' });

// ---------- auth routes ----------
app.get('/api/health', (_req, res) =>
  res.json({
    ok: true,
    database: 'supabase',
    features: ['responder-gc', 'voice-location', 'admin-responder-register'],
  })
);

app.post('/api/auth/register', wrap(async (req, res) => {
  const {
    firstName,
    middleName,
    lastName,
    name,
    username,
    email,
    password,
    phone,
  } = req.body || {};

  const formatted = formatNameParts({
    firstName,
    middleName,
    lastName,
    fallbackName: name,
  });

  if (!formatted.firstName || !formatted.lastName) {
    if (!formatted.fullName) {
      return res.status(400).json({ error: 'First name and last name are required.' });
    }
  }
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  // Clean username
  const cleanUsername = String(username || '').trim().toLowerCase();
  if (!cleanUsername || cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (!/^[a-z0-9_.-]+$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username can only contain letters, numbers, underscores, and periods.' });
  }

  // Check if username is already taken
  const existingUsernameUser = await findUserByIdentifier(cleanUsername);
  if (existingUsernameUser) {
    return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
  }

  // Internal unique email placeholder if email is omitted (satisfies Supabase users.email constraint)
  const internalEmail = email
    ? String(email).trim().toLowerCase()
    : `${cleanUsername}@users.iwatch.local`;

  const existingEmail = await findUserByEmail(internalEmail);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this username already exists.' });
  }

  // Responder registration is disabled; all new registrations are User ('student' role internally)
  const assignedRole = 'student';
  const initialStatus = STUDENT_NEEDS_APPROVAL ? 'pending' : 'approved';

  const newUser = await createUser({
    name: formatted.fullName,
    email: internalEmail,
    password_hash: bcrypt.hashSync(String(password), 10),
    role: assignedRole,
    status: initialStatus,
    id_number: null,
    phone: phone ? String(phone).trim() : null,
  });

  const metaPayload = {
    username: cleanUsername,
    firstName: formatted.firstName || formatted.fullName,
    middleName: formatted.middleName || null,
    middleInitial: formatted.middleInitial || null,
    lastName: formatted.lastName || null,
  };

  // Store username & separated name metadata
  await supabase.from('audit_log').insert({
    actor_id: newUser.id,
    action: 'user_profile_meta',
    target_type: 'username',
    target_id: newUser.id,
    details: JSON.stringify(metaPayload),
  });

  await audit(newUser.id, 'register', 'user', newUser.id, `user registered (@${cleanUsername})`);

  if (initialStatus !== 'approved') {
    io.to('admins').emit('user:pending', { id: newUser.id, name: newUser.name, role: newUser.role });
  }

  const token = initialStatus === 'approved'
    ? jwt.sign({ id: newUser.id }, JWT_SECRET, { expiresIn: '3650d' })
    : undefined;

  res.status(201).json({
    status: initialStatus,
    token,
    user: publicUser(newUser, metaPayload),
    message: initialStatus === 'approved'
      ? 'Account created successfully! Please sign in with your username and password.'
      : 'Account created and awaiting administrator approval.',
  });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { username, email, identifier, password } = req.body || {};
  const loginId = String(username || identifier || email || '').trim();
  if (!loginId || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  const u = await findUserByIdentifier(loginId);
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }

  if (u.status === 'pending') return res.status(403).json({ error: 'Your account is waiting for admin approval' });
  if (u.status === 'rejected') return res.status(403).json({ error: 'Your registration was rejected. Contact the school admin.' });
  if (u.status === 'disabled') return res.status(403).json({ error: 'Your account has been disabled. Contact the school admin.' });

  // Permanent 10-year session (does not expire when user closes app)
  const token = jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '3650d' });
  const enriched = await enrichUser(u);
  res.json({ token, user: enriched });
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  res.json({ user: await enrichUser(req.user) });
}));

app.patch('/api/me', auth, wrap(async (req, res) => {
  const { firstName, middleName, lastName, name, phone, idNumber, avatar } = req.body || {};
  const updates = {};
  const existingMeta = await getUserProfileMeta(req.user.id);
  let nextMeta = { ...existingMeta };

  if (firstName !== undefined || middleName !== undefined || lastName !== undefined) {
    const formatted = formatNameParts({
      firstName: firstName ?? existingMeta.firstName,
      middleName: middleName ?? existingMeta.middleName,
      lastName: lastName ?? existingMeta.lastName,
      fallbackName: name || req.user.name,
    });
    if (formatted.fullName) {
      updates.name = formatted.fullName;
    }
    nextMeta = {
      ...existingMeta,
      firstName: formatted.firstName || existingMeta.firstName || null,
      middleName: formatted.middleName || null,
      middleInitial: formatted.middleInitial || null,
      lastName: formatted.lastName || existingMeta.lastName || null,
    };
    await supabase.from('audit_log').insert({
      actor_id: req.user.id,
      action: 'user_profile_meta',
      target_type: 'username',
      target_id: req.user.id,
      details: JSON.stringify(nextMeta),
    });
  } else if (typeof name === 'string' && name.trim()) {
    updates.name = name.trim();
  }

  if (phone !== undefined) {
    updates.phone = phone ? String(phone).trim() : null;
  }
  if (idNumber !== undefined) {
    updates.id_number = idNumber ? String(idNumber).trim() : null;
  }
  if (avatar !== undefined) {
    updates.avatar = avatar || null;
  }

  let updatedUser = req.user;
  if (Object.keys(updates).length > 0) {
    updatedUser = await updateUser(req.user.id, updates);
    await audit(req.user.id, 'profile_update', 'user', req.user.id, 'updated profile');
  }

  res.json({ user: publicUser(updatedUser, nextMeta) });
}));

// Save / remove Expo push token for emergency mobile alerts
app.post('/api/me/push-token', auth, wrap(async (req, res) => {
  const { pushToken } = req.body || {};
  if (pushToken && typeof pushToken === 'string') {
    await updateUser(req.user.id, { push_token: pushToken.trim() });
  }
  res.json({ ok: true });
}));

app.post('/api/me/remove-push-token', auth, wrap(async (req, res) => {
  await updateUser(req.user.id, { push_token: null });
  res.json({ ok: true });
}));

// Real-time presence inspection endpoint
app.get('/api/presence', auth, (_req, res) => {
  res.json(getPresenceSummary());
});

// Helper: Send Urgent Push Notification to all approved responders' devices
async function sendPushToResponders(report) {
  try {
    const responders = await getApprovedRespondersWithPushToken();
    if (!responders || responders.length === 0) return;

    const typeUpper = report.classifiedByResponder
      ? String(report.type || 'INCIDENT').toUpperCase()
      : 'SOS DISPATCH';
    const studentName = report.studentName || 'User';
    const loc = report.locationText ? ` at ${report.locationText}` : '';
    const detailMsg = report.translatedText || report.note || report.originalText;
    const note = detailMsg ? `\n"${detailMsg}"` : '';

    const messages = responders.map((r) => ({
      to: r.push_token,
      title: `🚨 EMERGENCY: ${typeUpper} ALERT!`,
      body: `${studentName} requested immediate SOS assistance${loc}.${note}`,
      sound: 'emergency_alarm.mp3',
      priority: 'high',
      channelId: 'emergency-alerts',
      data: {
        reportId: report.id,
        type: report.type,
        studentName,
        locationText: report.locationText,
      },
    }));

    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    if (!res.ok) {
      console.warn('[push] Expo push service HTTP', res.status);
    }
  } catch (err) {
    console.error('[push] Failed to send push notification to responders:', err.message);
  }
}

// ---------- reports & campus geofence ----------
const CAMPUS_GEOFENCE = {
  name: 'Surigao del Norte State University - Main Campus',
  lat: 9.78724,
  lng: 125.49437,
  radiusMeters: 150,
};

function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  if (typeof lat1 !== 'number' || typeof lon1 !== 'number') return 0;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

app.get('/api/report-types', (_req, res) => res.json({ types: REPORT_TYPES }));

// Voice SOS: Transcribe audio & automatically detect language + translate
app.post('/api/voice/transcribe', auth, wrap(async (req, res) => {
  const { audioBase64, mimeType, fallbackText, purpose } = req.body || {};
  const result = await processVoiceAudio({ audioBase64, mimeType, fallbackText, purpose });
  res.json(result);
}));

// Automatic Language Detection & Translation for transcribed or manually typed text
app.post('/api/voice/translate', auth, wrap(async (req, res) => {
  const { text } = req.body || {};
  const result = await detectAndTranslateText(text);
  res.json(result);
}));

// Student/User presses SOS (Responders classify final emergency type upon resolution)
app.post('/api/reports', auth, role('student'), wrap(async (req, res) => {
  const {
    type,
    locationText,
    confirmedLocation,
    locationMode,
    lat,
    lng,
    note,
    originalText,
    translatedText,
    detectedLanguage,
    isVoiceReport,
    isOffCampus: clientOffCampus,
  } = req.body || {};

  // Students do not finalize emergency classification; default to 'other' until responder classifies on resolve
  const initialType = REPORT_TYPES.includes(type) ? type : 'other';
  const loc = String(confirmedLocation || locationText || '').trim().slice(0, 200);
  const normalizedMode = locationMode === 'different' ? 'different' : 'current';
  const hasGps = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng);
  if (!loc && !hasGps) return res.status(400).json({ error: 'Please provide the specific emergency location.' });

  const activeReportId = await hasActiveReport(req.user.id);
  if (activeReportId) {
    const existingReport = await getReport(activeReportId);
    return res.status(409).json({ error: 'You already have an active report', report: existingReport });
  }

  let isOffCampus = false;
  let distanceMeters = 0;
  if (hasGps) {
    distanceMeters = calculateDistanceMeters(lat, lng, CAMPUS_GEOFENCE.lat, CAMPUS_GEOFENCE.lng);
    isOffCampus = distanceMeters > CAMPUS_GEOFENCE.radiusMeters;
  }
  if (clientOffCampus) isOffCampus = true;

  const finalLocation = loc || (isOffCampus ? 'Off-Campus Location' : 'Campus Grounds');

  // Preserve original transcription and ensure automatic translation is saved
  let finalOriginal = String(originalText || note || '').trim().slice(0, 800);
  let finalTranslated = String(translatedText || '').trim().slice(0, 800);
  let finalLang = detectedLanguage ? String(detectedLanguage).trim() : null;

  if (finalOriginal && (!finalTranslated || !finalLang)) {
    const translatedRes = await detectAndTranslateText(finalOriginal);
    finalTranslated = finalTranslated || translatedRes.translatedText;
    finalLang = finalLang || translatedRes.detectedLanguage;
  }

  const storedNote = (finalTranslated || finalOriginal || (note ? String(note).trim() : '')).slice(0, 500) || null;

  const created = await createReport({
    studentId: req.user.id,
    type: initialType,
    locationText: finalLocation,
    lat: hasGps ? lat : null,
    lng: hasGps ? lng : null,
    note: storedNote,
  });

  await saveReportMeta(req.user.id, created.id, {
    originalText: finalOriginal || null,
    translatedText: finalTranslated || null,
    detectedLanguage: finalLang || null,
    confirmedLocation: loc || (normalizedMode === 'current' ? 'Current GPS Location' : null),
    locationMode: normalizedMode,
    isVoiceReport: Boolean(isVoiceReport),
    classifiedByResponder: false,
  });

  const report = await getReport(created.id);
  report.isOffCampus = isOffCampus;
  report.distanceToCampus = distanceMeters;

  const auditSummary = finalLang
    ? `SOS (${finalLang}) at ${finalLocation}`
    : `SOS at ${finalLocation}`;
  await audit(req.user.id, 'created', 'report', report.id, auditSummary);

  io.to('staff').emit('report:new', report);
  sendPushToResponders(report);
  res.status(201).json({ report });
}));

// Student's own reports
app.get('/api/reports/mine', auth, role('student'), wrap(async (req, res) => {
  const reports = await getReports({ studentId: req.user.id });
  res.json({ reports });
}));

// Responders / admin: live board (scope=active) or everything (scope=all)
app.get('/api/reports', auth, role('responder', 'admin'), wrap(async (req, res) => {
  const reports = await getReports({ scope: req.query.scope });
  res.json({ reports });
}));

app.get('/api/reports/:id', auth, wrap(async (req, res) => {
  const report = await getReport(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Report not found' });
  if (req.user.role === 'student' && report.studentId !== req.user.id) return res.status(403).json({ error: 'Not your report' });
  const timeline = await getTimeline(report.id);
  res.json({ report, timeline });
}));

// ---------- Responder & Admin Group Chat (GC) & Backup Coordination ----------
const ADMIN_GC_NICKNAME = 'Sir Dela Cruz';

async function getRespondersDirectory(currentUserId) {
  const allResponders = await getUsers({ role: 'responder', status: 'approved' }).catch(() => []);
  const presence = getPresenceSummary();
  const onlineList = presence.onlineResponders || [];
  const onlineAdmins = presence.onlineAdmins || [];
  return {
    totalResponders: allResponders.length,
    otherRespondersCount: allResponders.filter((u) => u.id !== currentUserId).length,
    onlineCount: onlineList.length,
    onlineResponders: onlineList,
    onlineAdmins,
  };
}

// Accessible to approved responders and Admin ("Sir Dela Cruz")
app.get('/api/responder-chat', auth, role('responder', 'admin'), wrap(async (req, res) => {
  const [messages, directory] = await Promise.all([
    getResponderChatMessages(100),
    getRespondersDirectory(req.user.id),
  ]);
  res.json({ messages, ...directory });
}));

// Post a group chat message or backup assistance request to responders and Admin
app.post('/api/responder-chat', auth, role('responder', 'admin'), wrap(async (req, res) => {
  const cleanMsg = String(req.body?.message || '').trim().slice(0, 600);
  const messageType = req.body?.messageType === 'backup_request' ? 'backup_request' : 'text';
  const reportId = req.body?.reportId ? Number(req.body.reportId) : null;
  const urgency = String(req.body?.urgency || 'HIGH').toUpperCase() === 'CRITICAL' ? 'CRITICAL' : 'HIGH';
  let backupLocation = req.body?.backupLocation ? String(req.body.backupLocation).trim().slice(0, 200) : null;

  if (!cleanMsg && messageType !== 'backup_request') {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  let linkedReport = null;
  if (reportId) {
    linkedReport = await getReport(reportId);
    if (linkedReport && !backupLocation) {
      backupLocation =
        linkedReport.confirmedLocation || linkedReport.locationText || 'Reported Emergency Location';
    }
  }

  const finalMessage =
    cleanMsg ||
    (linkedReport
      ? `Requesting immediate responder backup at ${backupLocation || 'scene'} for Case #${linkedReport.id}.`
      : `Requesting immediate responder backup at ${backupLocation || 'campus scene'}.`);

  const senderDisplayName = req.user.role === 'admin' ? ADMIN_GC_NICKNAME : req.user.name;

  const chatMessage = await saveResponderChatMessage({
    senderId: req.user.id,
    senderName: senderDisplayName,
    senderRole: req.user.role,
    message: finalMessage,
    messageType,
    reportId: linkedReport ? linkedReport.id : null,
    backupLocation,
    urgency: messageType === 'backup_request' ? urgency : null,
  });

  // Also attach structured backup request to the active incident so ReportDetail & alerts track it
  if (messageType === 'backup_request' && linkedReport && ACTIVE.includes(linkedReport.status)) {
    const backupReq = {
      id: chatMessage.id || Date.now(),
      requestedById: req.user.id,
      requestedByName: senderDisplayName,
      supportType: 'Backup Assistance',
      urgency,
      location: backupLocation || 'Reported Emergency Location',
      message: finalMessage,
      status: 'pending',
      createdAt: chatMessage.createdAt,
    };
    const metaMap = await getReportMetaMap([linkedReport.id]);
    const prevMeta = metaMap.get(linkedReport.id) || {};
    const prevRequests = Array.isArray(prevMeta.backupRequests) ? prevMeta.backupRequests : [];
    await saveReportMeta(req.user.id, linkedReport.id, {
      ...prevMeta,
      backupRequests: [...prevRequests, backupReq],
    });
    const updatedReport = await getReport(linkedReport.id);
    await audit(req.user.id, 'backup_requested', 'report', linkedReport.id, `GC Backup (${urgency}): ${finalMessage}`);
    io.to('staff').emit('report:update', updatedReport);
    io.to('responders').emit('backup:request', { report: updatedReport, backupRequest: backupReq });
  }

  // Real-time broadcast to authorized staff (responders + admin)
  io.to('staff').emit('gc:message', chatMessage);

  // Send push notification to other approved responders
  try {
    const responders = await getApprovedRespondersWithPushToken();
    const targets = (responders || []).filter((r) => r.id !== req.user.id && r.push_token);
    if (targets.length > 0) {
      const isBackup = messageType === 'backup_request';
      const pushMsgs = targets.map((r) => ({
        to: r.push_token,
        title: isBackup
          ? `BACKUP NEEDED (${urgency}) — ${senderDisplayName}`
          : `Responder Group Chat — ${senderDisplayName}`,
        body: isBackup && backupLocation ? `${backupLocation}: ${finalMessage}` : finalMessage,
        sound: isBackup ? 'emergency_alarm.mp3' : 'default',
        priority: isBackup ? 'high' : 'normal',
        channelId: 'emergency-alerts',
        data: {
          type: isBackup ? 'gc_backup_request' : 'gc_message',
          reportId: linkedReport?.id || null,
          chatMessageId: chatMessage.id,
        },
      }));
      fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(pushMsgs),
      }).catch(() => {});
    }
  } catch {}

  res.status(201).json({ chatMessage });
}));

// Another available responder accepts a backup request and posts confirmation in Responder GC
app.post('/api/reports/:id/backup-respond', auth, role('responder'), wrap(async (req, res) => {
  const current = await getReport(Number(req.params.id));
  if (!current) return res.status(404).json({ error: 'Report not found' });
  if (!ACTIVE.includes(current.status)) {
    return res.status(409).json({ error: `Incident is already ${current.status}` });
  }

  const metaMap = await getReportMetaMap([current.id]);
  const prevMeta = metaMap.get(current.id) || {};
  const prevBackupResponders = Array.isArray(prevMeta.backupResponders) ? prevMeta.backupResponders : [];
  const prevRequests = Array.isArray(prevMeta.backupRequests) ? prevMeta.backupRequests : [];

  const alreadyAdded = prevBackupResponders.some((b) => b.id === req.user.id);
  const nextBackupResponders = alreadyAdded
    ? prevBackupResponders
    : [
        ...prevBackupResponders,
        { id: req.user.id, name: req.user.name, respondedAt: new Date().toISOString() },
      ];

  const nextRequests = prevRequests.map((br) => ({
    ...br,
    status: 'responding',
  }));

  await saveReportMeta(req.user.id, current.id, {
    ...prevMeta,
    backupResponders: nextBackupResponders,
    backupRequests: nextRequests,
  });

  const report = await getReport(current.id);
  await audit(req.user.id, 'backup_accepted', 'report', current.id, `${req.user.name} responding as backup`);

  const loc = current.confirmedLocation || current.locationText || 'emergency scene';
  const confirmChatMsg = await saveResponderChatMessage({
    senderId: req.user.id,
    senderName: req.user.name,
    senderRole: req.user.role,
    message: `I am responding as backup for Case #${current.id} (${loc}). On my way!`,
    messageType: 'text',
    reportId: current.id,
    backupLocation: loc,
  });

  const latestReq = nextRequests[nextRequests.length - 1] || null;
  io.to('staff').emit('gc:message', confirmChatMsg);
  io.to('staff').emit('report:update', report);
  io.to('responders').emit('backup:accepted', {
    report,
    responderId: req.user.id,
    responderName: req.user.name,
    requestedById: latestReq?.requestedById || report.responderId || null,
  });

  res.json({ report, chatMessage: confirmChatMsg });
}));

// Responder updates progress & selects official Emergency Classification upon resolution
app.patch('/api/reports/:id/status', auth, role('responder', 'admin'), wrap(async (req, res) => {
  const { status, type: finalType, note } = req.body || {};
  if (!RESPONDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const current = await getReport(Number(req.params.id));
  if (!current) return res.status(404).json({ error: 'Report not found' });
  if (!ACTIVE.includes(current.status)) return res.status(409).json({ error: `Report is already ${current.status}` });

  const updates = {
    status,
    responder_id: req.user.id,
  };

  let auditDetails = note ? String(note).slice(0, 300) : null;

  if (status === 'resolved') {
    if (!finalType || !REPORT_TYPES.includes(finalType)) {
      return res.status(400).json({
        error: 'Please select the official emergency classification before resolving this incident.',
      });
    }
    updates.type = finalType;
    updates.resolved_at = new Date().toISOString();

    const metaMap = await getReportMetaMap([current.id]);
    const prevMeta = metaMap.get(current.id) || {};
    await saveReportMeta(req.user.id, current.id, {
      ...prevMeta,
      classifiedByResponder: true,
      finalClassification: finalType,
    });

    const classLabel = `Classified as: ${finalType.toUpperCase()}`;
    auditDetails = auditDetails ? `${classLabel} — ${auditDetails}` : classLabel;
  }

  const report = await updateReport(current.id, updates);
  await audit(req.user.id, status, 'report', current.id, auditDetails);

  io.to('staff').to(`user:${report.studentId}`).emit('report:update', report);
  res.json({ report });
}));

// Student confirms or updates their specific emergency location after sending SOS
app.patch('/api/reports/:id/location', auth, role('student'), wrap(async (req, res) => {
  const current = await getReport(Number(req.params.id));
  if (!current || current.studentId !== req.user.id) {
    return res.status(404).json({ error: 'Report not found' });
  }
  if (!ACTIVE.includes(current.status)) {
    return res.status(409).json({ error: `Report is already ${current.status}` });
  }

  const cleanLoc = String(req.body?.locationText || '').trim().slice(0, 200);
  if (!cleanLoc) {
    return res.status(400).json({ error: 'Please select or enter your specific location.' });
  }

  const finalLocation = cleanLoc;
  const metaMap = await getReportMetaMap([current.id]);
  const prevMeta = metaMap.get(current.id) || {};
  await saveReportMeta(req.user.id, current.id, {
    ...prevMeta,
    confirmedLocation: cleanLoc,
  });

  const report = await updateReport(current.id, { location_text: finalLocation });
  await audit(req.user.id, 'location_confirmed', 'report', current.id, `Confirmed location: ${cleanLoc}`);

  io.to('staff').to(`user:${req.user.id}`).emit('report:update', report);

  // Send push notification update to responders so confirmed location reaches them immediately
  try {
    const responders = await getApprovedRespondersWithPushToken();
    if (responders && responders.length > 0) {
      const messages = responders.map((r) => ({
        to: r.push_token,
        title: `📍 Location Confirmed (Case #${report.id})`,
        body: `${report.studentName || 'Student'} confirmed location: ${cleanLoc}`,
        priority: 'high',
        channelId: 'emergency-alerts',
        data: { reportId: report.id, locationText: finalLocation },
      }));
      fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(messages),
      }).catch(() => {});
    }
  } catch {}

  res.json({ report });
}));

// Student cancels (false alarm / resolved themselves)
app.patch('/api/reports/:id/cancel', auth, role('student'), wrap(async (req, res) => {
  const current = await getReport(Number(req.params.id));
  if (!current || current.studentId !== req.user.id) return res.status(404).json({ error: 'Report not found' });
  if (!ACTIVE.includes(current.status)) return res.status(409).json({ error: `Report is already ${current.status}` });

  const report = await updateReport(current.id, { status: 'cancelled' });
  await audit(req.user.id, 'cancelled', 'report', current.id, 'cancelled by student');

  io.to('staff').to(`user:${req.user.id}`).emit('report:update', report);
  res.json({ report });
}));

// ---------- Presence & Active Users Registry ----------
const activeSockets = new Map(); // userId -> { user: { id, name, role, avatar }, sockets: Set<socketId> }

function getPresenceSummary() {
  let activeResponders = 0;
  let activeStudents = 0;
  let activeAdmins = 0;
  const onlineResponders = [];
  const onlineAdmins = [];

  for (const [, data] of activeSockets.entries()) {
    if (data.sockets && data.sockets.size > 0) {
      if (data.user.role === 'responder') {
        activeResponders++;
        onlineResponders.push({ id: data.user.id, name: data.user.name, avatar: data.user.avatar });
      } else if (data.user.role === 'student') {
        activeStudents++;
      } else if (data.user.role === 'admin') {
        activeAdmins++;
        onlineAdmins.push({ id: data.user.id, name: ADMIN_GC_NICKNAME, avatar: data.user.avatar });
      }
    }
  }

  const activeUsers = activeResponders + activeStudents + activeAdmins;
  return {
    activeResponders,
    activeStudents,
    activeAdmins,
    activeUsers,
    onlineResponders,
    onlineAdmins,
    timestamp: new Date().toISOString(),
  };
}

function broadcastPresence() {
  const summary = getPresenceSummary();
  io.emit('presence:update', summary);
}

// ---------- admin ----------
app.get('/api/admin/stats', auth, role('admin'), wrap(async (_req, res) => {
  const stats = await getStats();
  const presence = getPresenceSummary();
  res.json({
    pendingResponders: stats.pendingResponders,
    responders: presence.activeResponders, // Live on-duty responders online right now!
    totalResponders: stats.totalResponders,
    students: presence.activeStudents, // Live active students online right now!
    totalStudents: stats.totalStudents,
    activeUsers: presence.activeUsers, // Live total active users across the campus!
    activeReports: stats.activeReports,
    reportsToday: stats.reportsToday,
    totalReports: stats.totalReports,
  });
}));

app.get('/api/admin/users', auth, role('admin'), wrap(async (req, res) => {
  const { status, role: r, q } = req.query;
  const rows = await getUsers({ status, role: r, q });

  const onlineUserIds = new Set(
    Array.from(activeSockets.keys()).filter((id) => activeSockets.get(id)?.sockets?.size > 0)
  );

  res.json({
    users: rows.map((u) => ({
      ...publicUser(u),
      isOnline: onlineUserIds.has(u.id),
    })),
  });
}));

// Admin registers authorized responder personnel (remains 'pending' until approved)
app.post('/api/admin/responders/register', auth, role('admin'), wrap(async (req, res) => {
  const { username, firstName, middleName, lastName, password } = req.body || {};

  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanFirst = String(firstName || '').trim();
  const cleanMiddle = String(middleName || '').trim();
  const cleanLast = String(lastName || '').trim();
  const rawPassword = String(password || '');

  if (!cleanUsername || cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (!/^[a-z0-9_.-]+$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username can only contain letters, numbers, underscores, hyphens, and periods.' });
  }
  if (!cleanFirst) return res.status(400).json({ error: 'First Name is required.' });
  if (!cleanMiddle) return res.status(400).json({ error: 'Middle Name is required.' });
  if (!cleanLast) return res.status(400).json({ error: 'Last Name is required.' });
  if (!rawPassword || rawPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  const existingUsername = await findUserByIdentifier(cleanUsername);
  if (existingUsername) {
    return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
  }

  const internalEmail = `${cleanUsername}@responders.iwatch.local`;
  const existingEmail = await findUserByEmail(internalEmail);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this username already exists.' });
  }

  const formatted = formatNameParts({
    firstName: cleanFirst,
    middleName: cleanMiddle,
    lastName: cleanLast,
  });

  const newUser = await createUser({
    name: formatted.fullName,
    email: internalEmail,
    password_hash: bcrypt.hashSync(rawPassword, 10),
    role: 'responder',
    status: 'pending',
    id_number: null,
    phone: null,
  });

  const metaPayload = {
    username: cleanUsername,
    firstName: formatted.firstName,
    middleName: formatted.middleName,
    middleInitial: formatted.middleInitial,
    lastName: formatted.lastName,
  };

  await supabase.from('audit_log').insert({
    actor_id: newUser.id,
    action: 'user_profile_meta',
    target_type: 'username',
    target_id: newUser.id,
    details: JSON.stringify(metaPayload),
  });

  await audit(
    req.user.id,
    'responder_registered',
    'user',
    newUser.id,
    `${formatted.fullName} (@${cleanUsername}) — pending approval`
  );

  io.to('admins').emit('user:pending', {
    id: newUser.id,
    name: newUser.name,
    role: newUser.role,
  });

  res.status(201).json({
    user: publicUser(newUser, metaPayload),
    message: 'Responder registered as PENDING. Approve the account in the Approvals tab to grant access.',
  });
}));

// Approve / reject / disable / re-enable an account
app.patch('/api/admin/users/:id', auth, role('admin'), wrap(async (req, res) => {
  const { status } = req.body || {};
  if (!['approved', 'rejected', 'disabled'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const target = await findUserById(Number(req.params.id));
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.role === 'admin') return res.status(403).json({ error: 'Admin accounts cannot be changed here' });

  const updated = await updateUser(target.id, { status });
  const verb = { approved: target.status === 'pending' ? 'approved' : 'enabled', rejected: 'rejected', disabled: 'disabled' }[status];
  const displayRole = target.role === 'student' ? 'user' : target.role;
  await audit(req.user.id, verb, 'user', target.id, `${target.name} (${displayRole})`);
  if (status !== 'approved') io.in(`user:${target.id}`).disconnectSockets(true);
  res.json({ user: publicUser(updated) });
}));

app.post('/api/admin/users/:id/reset-password', auth, role('admin'), wrap(async (req, res) => {
  const { password } = req.body || {};
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const target = await findUserById(Number(req.params.id));
  if (!target || target.role === 'admin') return res.status(404).json({ error: 'User not found' });
  await updateUser(target.id, { password_hash: bcrypt.hashSync(String(password), 10) });
  await audit(req.user.id, 'password_reset', 'user', target.id, target.name);
  res.json({ ok: true });
}));

// Full history: account events + report events
app.get('/api/admin/history', auth, role('admin'), wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const offset = Number(req.query.offset) || 0;
  const type = ['user', 'report'].includes(req.query.type) ? req.query.type : null;
  const history = await getAuditHistory(limit, offset, type);
  res.json({ history });
}));

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatManilaDate(iso) {
  if (!iso) return '—';
  const raw = String(iso).trim();
  const norm = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const hasTz = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(norm);
  const d = new Date(hasTz ? norm : norm + 'Z');
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('month')} ${get('day')}, ${get('year')} – ${get('hour')}:${get('minute')} ${get('dayPeriod')}`;
  } catch {
    return d.toISOString();
  }
}

function cleanLocationForPrint(r) {
  const raw = r.confirmedLocation || r.locationText || '';
  const cleaned = String(raw)
    .replace(/\s*\[SNSU Campus:[^\]]*\]/gi, '')
    .replace(/\s*\[Off-Campus:[^\]]*\]/gi, '')
    .replace(/\s*\(Emergency away from caller GPS\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Campus Location';
}

const PRINT_TYPE_LABELS = {
  medical: 'Medical Emergency',
  fire: 'Fire & Smoke',
  fight: 'Physical Threat',
  accident: 'Accident / Hazard',
  harassment: 'Harassment / Safety',
  other: 'General Emergency',
};

const PRINT_STATUS_LABELS = {
  open: 'Waiting for Responder',
  acknowledged: 'Dispatched & Received',
  on_the_way: 'Responder En Route',
  resolved: 'Resolved',
  cancelled: 'Cancelled',
};

// Printable HTML Incident Report Table for Administrators (Name, Type of Emergency, Location, Status, Date)
app.get('/api/admin/reports/print-view', wrap(async (req, res) => {
  const headerToken = (req.headers.authorization || '').startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;
  const token = headerToken || req.query.token;
  if (!token) return res.status(401).send('Authentication required.');

  let adminUser = null;
  try {
    const p = jwt.verify(String(token), JWT_SECRET);
    adminUser = await findUserById(p.id);
  } catch {
    return res.status(401).send('Invalid or expired session token.');
  }
  if (!adminUser || adminUser.status !== 'approved' || adminUser.role !== 'admin') {
    return res.status(403).send('Administrator access required.');
  }

  const statusFilter = String(req.query.status || 'all').toLowerCase();
  const allReports = await getReports({ scope: 'all' });
  const filtered = allReports.filter((r) => {
    if (statusFilter === 'active') return ACTIVE.includes(r.status);
    if (statusFilter === 'resolved') return r.status === 'resolved';
    if (statusFilter === 'cancelled') return r.status === 'cancelled';
    return true;
  });

  const rowsHtml = filtered.length
    ? filtered
        .map((r) => {
          const typeLabel =
            r.classifiedByResponder === false
              ? 'Pending Classification'
              : PRINT_TYPE_LABELS[r.type] || 'General Emergency';
          const statusLabel = PRINT_STATUS_LABELS[r.status] || r.status;
          const loc = cleanLocationForPrint(r);
          const dateStr = formatManilaDate(r.createdAt);
          return `<tr>
            <td>${escapeHtml(r.studentName || 'Unknown User')}</td>
            <td>${escapeHtml(typeLabel)}</td>
            <td>${escapeHtml(loc)}</td>
            <td><span class="status-pill status-${escapeHtml(r.status)}">${escapeHtml(statusLabel)}</span></td>
            <td>${escapeHtml(dateStr)}</td>
          </tr>`;
        })
        .join('\n')
    : `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:24px;">No incident reports found for this filter.</td></tr>`;

  const generatedAt = formatManilaDate(new Date().toISOString());
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>IWatch Printable Incident Report</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 24px; color: #0e2012; background: #fff; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; padding-bottom: 14px; border-bottom: 2px solid #24652b; flex-wrap: wrap; }
    .brand h1 { margin: 0; font-size: 20px; color: #24652b; }
    .brand p { margin: 4px 0 0; font-size: 12px; color: #506855; }
    .print-btn { background: #24652b; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-size: 14px; font-weight: 700; cursor: pointer; }
    .meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 12px; color: #506855; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { background: #24652b; color: #fff; text-align: left; padding: 10px 12px; font-weight: 700; border: 1px solid #1b4f22; }
    td { padding: 9px 12px; border: 1px solid #dfe8e0; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fbf8; }
    .status-pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #edf6ee; color: #1b4f22; }
    .status-open { background: #fef2f2; color: #b91c1c; }
    .status-cancelled { background: #f1f5f9; color: #475569; }
    @media print {
      .no-print { display: none !important; }
      body { padding: 12px; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div class="brand">
      <h1>IWatch Campus Safety — Incident Reports</h1>
      <p>Surigao del Norte State University (SNSU) • Official Administrative Report</p>
    </div>
    <button class="print-btn no-print" onclick="window.print()">Print / Save PDF</button>
  </div>
  <div class="meta">
    <span><strong>Prepared by:</strong> ${escapeHtml(adminUser.name)} (Administrator)</span>
    <span><strong>Filter:</strong> ${escapeHtml(statusFilter.toUpperCase())} • <strong>Total:</strong> ${filtered.length} incident(s)</span>
    <span><strong>Generated:</strong> ${escapeHtml(generatedAt)}</span>
  </div>
  <table>
    <thead>
      <tr>
        <th>Name</th>
        <th>Type of Emergency</th>
        <th>Location</th>
        <th>Status</th>
        <th>Date</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
}));

// ---------- realtime ----------
io.use(async (socket, next) => {
  try {
    const p = jwt.verify(socket.handshake.auth?.token, JWT_SECRET);
    const u = await findUserById(p.id);
    if (!u || u.status !== 'approved') return next(new Error('inactive'));
    socket.user = u;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  const u = socket.user;
  socket.join(`user:${u.id}`);
  if (u.role !== 'student') socket.join('staff');
  if (u.role === 'responder') socket.join('responders');
  if (u.role === 'admin') socket.join('admins');

  // Track user presence
  if (!activeSockets.has(u.id)) {
    activeSockets.set(u.id, {
      user: { id: u.id, name: u.name, role: u.role, avatar: u.avatar || null },
      sockets: new Set(),
    });
  }
  const entry = activeSockets.get(u.id);
  entry.sockets.add(socket.id);
  entry.user.name = u.name;
  entry.user.role = u.role;
  entry.user.avatar = u.avatar || null;

  // Send immediate presence snapshot to newly connected client
  socket.emit('presence:update', getPresenceSummary());
  // Broadcast live updated presence to all clients
  broadcastPresence();

  socket.on('disconnect', () => {
    const userEntry = activeSockets.get(u.id);
    if (userEntry) {
      userEntry.sockets.delete(socket.id);
      if (userEntry.sockets.size === 0) {
        activeSockets.delete(u.id);
      }
    }
    broadcastPresence();
  });
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log(`School SOS server running on port ${PORT} (connected to Supabase)`));
}
module.exports = { app, server };
