import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Ionicons, MaterialCommunityIcons, Feather } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { CAMPUS_CONFIG, EMERGENCY_NUMBER } from '../config';
import { Avatar, Badge, Btn, Card, FadeSlideView, Field, Header, TabBar, TOP, TypeIcon } from '../ui';
import { ACTIVE, C, SHADOWS, STATUS, TYPES, cleanLocationLabel, fmtTime, reportClassificationInfo, timeAgo, typeInfo } from '../theme';
import { fetchLiveWeather, generateHazardAnalysis, getAiSafetyAdvice } from '../services/weatherAi';
import { checkCampusGeofence } from '../services/geofence';
import { smoothLayout, useKeyboard, useResponsive } from '../responsive';
import OffCampusModal from '../components/OffCampusModal';
import EmergencyContactsSection from '../components/EmergencyContactsSection';
import TransactionSummary from '../components/TransactionSummary';
import ReportDetail from '../components/ReportDetail';

// Lightweight mono speech preset (~4x smaller & faster upload than HIGH_QUALITY stereo music preset)
const VOICE_SOS_RECORDING = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: {
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    sampleRate: 16000,
  },
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    sampleRate: 16000,
    audioQuality: 32,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 32000,
  },
};

export default function StudentHome() {
  const { user, logout, socket, updateUser } = useAuth();
  const { isSmallPhone, isCompactHeight, padH, topInset, sosOuterDiameter } = useResponsive();
  const { keyboardVisible } = useKeyboard();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('sos'); // 'sos' | 'weather' | 'campus' | 'summary'
  const [composing, setComposing] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [confirmLocReport, setConfirmLocReport] = useState(null);
  const [voiceDraft, setVoiceDraft] = useState({
    originalText: '',
    translatedText: '',
    detectedLanguage: null,
    isVoiceReport: false,
    manualMode: false,
    voiceNotice: '',
  });
  const [transcribingSos, setTranscribingSos] = useState(false);

  const audioRecorder = useAudioRecorder(VOICE_SOS_RECORDING);
  const recorderState = useAudioRecorderState(audioRecorder, 250);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // Campus Geofence & Boundary States
  const [userCoords, setUserCoords] = useState(null);

  // AI Weather & Hazard States
  const [weather, setWeather] = useState(null);
  const [hazardAnalysis, setHazardAnalysis] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [presence, setPresence] = useState({ activeResponders: 0, activeUsers: 1 });

  const load = useCallback(async () => {
    try {
      const { reports: list } = await api.get('/api/reports/mine');
      setReports(list);
    } catch {
      // keep existing reports
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWeather = useCallback(async () => {
    setWeatherLoading(true);
    try {
      let lat = CAMPUS_CONFIG.latitude;
      let lng = CAMPUS_CONFIG.longitude;
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status === 'granted') {
        try {
          const pos = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
          ]);
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
          setUserCoords({ lat, lng });
        } catch {
          // fallback to default campus coordinates
          setUserCoords({ lat: CAMPUS_CONFIG.latitude, lng: CAMPUS_CONFIG.longitude });
        }
      } else {
        setUserCoords({ lat: CAMPUS_CONFIG.latitude, lng: CAMPUS_CONFIG.longitude });
      }
      const data = await fetchLiveWeather(lat, lng);
      setWeather(data);
      setHazardAnalysis(generateHazardAnalysis(data));
    } catch {
      // ignore
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    api.get('/api/health').catch(() => {}); // pre-warm Render server early
    load();
    loadWeather();
    const t = setInterval(load, 20000);
    const tw = setInterval(loadWeather, 300000); // 5 min weather refresh
    return () => {
      clearInterval(t);
      clearInterval(tw);
    };
  }, [load, loadWeather]);

  // Live status updates from responders & presence
  useEffect(() => {
    if (!socket) return undefined;
    const onUpdate = (r) => setReports((prev) => prev.map((x) => (x.id === r.id ? r : x)));
    const onPresence = (data) => {
      if (data) setPresence(data);
    };
    socket.on('report:update', onUpdate);
    socket.on('presence:update', onPresence);
    socket.on('connect', load);
    return () => {
      socket.off('report:update', onUpdate);
      socket.off('presence:update', onPresence);
      socket.off('connect', load);
    };
  }, [socket, load]);

  const active = reports.find((r) => ACTIVE.includes(r.status));
  const selectedReport = reports.find((r) => r.id === selectedReportId) || null;
  const firstName = user?.firstName || user?.name?.trim()?.split(/\s+/)[0] || 'User';
  const geofence = checkCampusGeofence(userCoords);
  const isRecordingSos = Boolean(recorderState?.isRecording);

  // Dynamic concentric SOS circle dimensions (adapts to compact phones & landscape)
  const ring3Size = sosOuterDiameter;
  const ring2Size = Math.round(ring3Size * 0.85);
  const ring1Size = Math.round(ring3Size * 0.71);
  const mainBtnSize = Math.round(ring3Size * 0.58);

  // Pulsing radar wave animation while SOS circle is recording voice
  useEffect(() => {
    if (!isRecordingSos) {
      pulseAnim.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.13,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isRecordingSos, pulseAnim]);

  const resetDraft = () =>
    setVoiceDraft({
      originalText: '',
      translatedText: '',
      detectedLanguage: null,
      isVoiceReport: false,
      manualMode: false,
      voiceNotice: '',
    });

  const onSent = (report) => {
    setReports((prev) => [report, ...prev.filter((x) => x.id !== report.id)]);
    setComposing(false);
    resetDraft();
    if (report?.isVoiceReport && !report?.confirmedLocation) {
      setTimeout(() => setConfirmLocReport(report), 220);
    }
  };

  const openManualCompose = (note = '', voiceNotice = '') => {
    setVoiceDraft({
      originalText: note,
      translatedText: note,
      detectedLanguage: note ? 'English' : null,
      isVoiceReport: false,
      manualMode: true,
      voiceNotice,
    });
    setComposing(true);
  };

  const handleQuickTrigger = (_typeKey = null, note = '') => {
    openManualCompose(note);
  };

  const startSosVoiceRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm?.granted) {
        Alert.alert(
          'Microphone Permission Needed',
          'Opening manual SOS reporting so your emergency alert is not delayed.'
        );
        openManualCompose('');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync(VOICE_SOS_RECORDING);
      audioRecorder.record();
      // Refresh GPS silently in background while user speaks
      loadWeather();
    } catch (err) {
      console.warn('[voice] Could not start recording:', err.message);
      openManualCompose('', 'Microphone could not start. Please type your emergency below.');
    }
  };

  const stopSosRecordingAndProceed = async () => {
    const recordedMs = recorderState?.durationMillis || 0;
    setTranscribingSos(true);
    try {
      await audioRecorder.stop();
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => {});

      const uri = audioRecorder.uri || audioRecorder.getStatus?.()?.url || recorderState?.url;
      if (!uri) throw new Error('No audio recording file was captured.');

      if (recordedMs > 0 && recordedMs < 400) {
        setVoiceDraft({
          originalText: '',
          translatedText: '',
          detectedLanguage: null,
          isVoiceReport: true,
          manualMode: true,
          voiceNotice: 'Recording was too short. Tap Re-record to speak clearly, or type below.',
        });
        setComposing(true);
        return;
      }

      const lowerUri = String(uri).toLowerCase();
      const mimeType = lowerUri.endsWith('.webm')
        ? 'audio/webm'
        : lowerUri.endsWith('.3gp')
          ? 'audio/3gpp'
          : lowerUri.endsWith('.wav')
            ? 'audio/wav'
            : 'audio/mp4';

      const audioBase64 = await audioUriToBase64(uri);
      const res = await api.post('/api/voice/transcribe', {
        audioBase64,
        mimeType,
      });

      if (res.sttConfigured && res.originalText) {
        setVoiceDraft({
          originalText: res.originalText,
          translatedText: res.translatedText || res.originalText,
          detectedLanguage: res.detectedLanguage || 'English',
          isVoiceReport: true,
          manualMode: false,
          voiceNotice: '',
        });
      } else {
        setVoiceDraft({
          originalText: '',
          translatedText: '',
          detectedLanguage: null,
          isVoiceReport: true,
          manualMode: true,
          voiceNotice: res.noSpeech
            ? 'No speech was heard clearly. Tap Re-record and speak closer to the mic, or type below.'
            : res.message || 'Could not transcribe voice clearly. Tap Re-record or type below.',
        });
      }
      setComposing(true);
    } catch (err) {
      openManualCompose(
        '',
        err?.message || 'Voice transcription could not complete. Tap Re-record or type below.'
      );
    } finally {
      setTranscribingSos(false);
    }
  };

  const cancelSosRecording = async () => {
    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    } catch {}
  };

  const switchRecordingToManual = async () => {
    await cancelSosRecording();
    openManualCompose('');
  };

  const handleSosCirclePress = () => {
    if (transcribingSos) return;
    if (isRecordingSos) {
      stopSosRecordingAndProceed();
    } else {
      startSosVoiceRecording();
    }
  };

  const recSeconds = Math.floor((recorderState?.durationMillis || 0) / 1000);
  const recTimer = `${Math.floor(recSeconds / 60)}:${String(recSeconds % 60).padStart(2, '0')}`;

  const cancelAlert = () =>
    Alert.alert(
      'Cancel this SOS alert?',
      'Only cancel if this was submitted by mistake or you have reached safety.',
      [
        { text: 'Keep Alert Active', style: 'cancel' },
        {
          text: 'Yes, Cancel Alert',
          style: 'destructive',
          onPress: async () => {
            try {
              const { report } = await api.patch(`/api/reports/${active.id}/cancel`);
              setReports((prev) => prev.map((x) => (x.id === report.id ? report : x)));
            } catch (e) {
              Alert.alert('Could not cancel', e.message);
            }
          },
        },
      ]
    );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Top Header with Student Greeting and Profile Shortcut */}
      <View style={[s.topHeader, { paddingTop: topInset, paddingHorizontal: padH }]}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setProfileOpen(true)}
          style={s.profileHeaderBtn}
        >
          <View style={{ position: 'relative' }}>
            <Avatar uri={user?.avatar} name={user?.name} size={isSmallPhone ? 'sm' : 'md'} color={C.forest} />
            <View style={s.onlineDot} />
          </View>
          <View style={{ marginLeft: 10, flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
              <Text style={[s.greetingName, isSmallPhone && { fontSize: 16 }, { flexShrink: 1 }]} numberOfLines={1}>
                Hello, {firstName}
              </Text>
              <View style={s.studentBadge}>
                <Text style={s.studentBadgeText}>USER</Text>
              </View>
            </View>
            <Text style={s.greetingSub} numberOfLines={1}>
              {user?.username ? `@${user.username}` : 'Tap to edit profile'}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={s.headerActions}>
          <TouchableOpacity
            onPress={() => setProfileOpen(true)}
            style={s.profileCircleBtn}
            activeOpacity={0.75}
          >
            <Ionicons name="person" size={17} color={C.forest} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Main Content Area Switched by Bottom Tabs */}
      <View style={{ flex: 1 }}>
        <FadeSlideView key={tab} style={{ flex: 1 }}>
          {tab === 'sos' ? (
            <ScrollView
              contentContainerStyle={[
                s.sosDashboardScroll,
                active && {
                  justifyContent: 'flex-start',
                  alignItems: 'stretch',
                },
                {
                  paddingHorizontal: padH,
                  paddingTop: active ? 14 : 18,
                  paddingBottom: 28,
                  width: '100%',
                  maxWidth: 640,
                  alignSelf: 'center',
                },
              ]}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl refreshing={false} onRefresh={load} tintColor={C.forest} />
              }
            >
            {loading ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={C.blue} />
                <Text style={{ color: C.sub, marginTop: 12, fontSize: 13 }}>Connecting to Dispatch...</Text>
              </View>
            ) : active ? (
              <ActiveIncidentCard
                report={active}
                onCancel={cancelAlert}
                onConfirmLocation={() => setConfirmLocReport(active)}
              />
            ) : (
              <View style={s.sosHeroContainer}>
                <Animated.View
                  style={[
                    s.sosOuterRing3,
                    {
                      width: ring3Size,
                      height: ring3Size,
                      borderRadius: ring3Size / 2,
                    },
                    isRecordingSos && {
                      transform: [{ scale: pulseAnim }],
                      backgroundColor: 'rgba(220, 38, 38, 0.14)',
                    },
                  ]}
                >
                  <View
                    style={[
                      s.sosOuterRing2,
                      {
                        width: ring2Size,
                        height: ring2Size,
                        borderRadius: ring2Size / 2,
                      },
                      isRecordingSos && { backgroundColor: 'rgba(220, 38, 38, 0.22)' },
                    ]}
                  >
                    <View
                      style={[
                        s.sosOuterRing1,
                        {
                          width: ring1Size,
                          height: ring1Size,
                          borderRadius: ring1Size / 2,
                        },
                        isRecordingSos && { backgroundColor: 'rgba(220, 38, 38, 0.34)' },
                      ]}
                    >
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={handleSosCirclePress}
                        disabled={transcribingSos}
                        style={[
                          s.sosMainBtn,
                          {
                            width: mainBtnSize,
                            height: mainBtnSize,
                            borderRadius: mainBtnSize / 2,
                          },
                          isRecordingSos && { borderColor: '#FCA5A5', backgroundColor: '#B91C1C' },
                        ]}
                      >
                        {transcribingSos ? (
                          <View style={s.sosProcessingWrap}>
                            <View style={s.sosSpinnerBox}>
                              <ActivityIndicator size="large" color="#FFFFFF" />
                            </View>
                            <Text
                              style={[s.sosProcessingText, isCompactHeight && { fontSize: 12.5 }]}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                            >
                              PROCESSING
                            </Text>
                            <Text
                              style={s.sosSubText}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.8}
                            >
                              TRANSLATING...
                            </Text>
                          </View>
                        ) : isRecordingSos ? (
                          <>
                            <Ionicons name="mic" size={isCompactHeight ? 30 : 38} color="#FFF1F2" />
                            <Text style={[s.sosRecTimerText, isCompactHeight && { fontSize: 19 }]}>{recTimer}</Text>
                            <Text style={s.sosSubText}>TAP TO SEND</Text>
                          </>
                        ) : (
                          <>
                            <MaterialCommunityIcons name="broadcast" size={isCompactHeight ? 28 : 36} color="#FFF1F2" />
                            <Text style={[s.sosMainText, isCompactHeight && { fontSize: 32 }]}>SOS</Text>
                            <Text style={s.sosSubText}>TAP &amp; SPEAK</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                </Animated.View>

                {transcribingSos ? (
                  <Text style={s.sosNotice}>
                    Transcribing your voice and translating automatically...
                  </Text>
                ) : isRecordingSos ? (
                  <View style={{ alignItems: 'center' }}>
                    <Text style={[s.sosNotice, { color: C.red, fontWeight: '700' }]}>
                      Listening (Cebuano, Surigaonon, Tagalog, or English)... Tap circle when done.
                    </Text>
                    <View style={s.recControlRow}>
                      <TouchableOpacity onPress={cancelSosRecording} style={s.recSecondaryBtn}>
                        <Ionicons name="close-circle-outline" size={16} color={C.sub} style={{ marginRight: 4 }} />
                        <Text style={s.recSecondaryText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={switchRecordingToManual} style={s.recSecondaryBtn}>
                        <Ionicons name="create-outline" size={16} color={C.forest} style={{ marginRight: 4 }} />
                        <Text style={[s.recSecondaryText, { color: C.forest }]}>Type Manually</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View style={{ alignItems: 'center' }}>
                    <Text style={s.sosNotice}>
                      Tap SOS and speak to report your emergency with automatic GPS lock &amp; translation.
                    </Text>
                    <TouchableOpacity onPress={() => openManualCompose('')} style={s.manualSosLink}>
                      <Text style={s.manualSosLinkText}>Can&apos;t speak? Report manually</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        ) : tab === 'weather' ? (
          <WeatherAdvisorView
            weather={weather}
            analysis={hazardAnalysis}
            loading={weatherLoading}
            onRefresh={loadWeather}
            onTriggerSos={(typeKey, note) => handleQuickTrigger(typeKey, note)}
          />
        ) : tab === 'campus' ? (
          <DirectCampusView
            presence={presence}
            geofence={geofence}
            loading={weatherLoading}
            onRefresh={loadWeather}
          />
        ) : (
            <TransactionSummary
              reports={reports}
              loading={loading}
              onRefresh={load}
              onSelectReport={(r) => setSelectedReportId(r.id)}
              isStudent={true}
              headerTitle="Incident History & Summary"
              headerSubtitle="One-page summary of all emergency details & status"
            />
          )}
        </FadeSlideView>
      </View>

      {/* Bottom Tab Navigation */}
      {!keyboardVisible ? (
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { key: 'sos', label: 'SOS', badge: active ? 1 : 0 },
            { key: 'weather', label: 'AI Weather' },
            { key: 'campus', label: 'Direct Campus' },
            { key: 'summary', label: 'History' },
          ]}
        />
      ) : null}

      {/* Compose Incident Modal */}
      <ComposeModal
        visible={composing}
        draft={voiceDraft}
        initialCoords={userCoords}
        onReRecord={() => {
          setComposing(false);
          setTimeout(() => startSosVoiceRecording(), 220);
        }}
        onClose={() => {
          setComposing(false);
          resetDraft();
        }}
        onSent={onSent}
      />

      {/* Post-SOS Specific Location Confirmation Modal */}
      <LocationConfirmModal
        report={confirmLocReport}
        onConfirmed={(updated) => {
          setReports((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          setConfirmLocReport(null);
        }}
        onClose={() => setConfirmLocReport(null)}
      />

      {/* Student Profile Dashboard Modal */}
      <StudentProfileModal
        visible={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onUpdated={updateUser}
        onLogout={logout}
      />

      {/* Read-Only Transaction Timeline Detail Modal */}
      <ReportDetail
        report={selectedReport}
        onClose={() => setSelectedReportId(null)}
        onChanged={(updated) =>
          setReports((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
        }
        readOnly={true}
        showStudent={false}
      />
    </View>
  );
}

// Separate Page: Direct Campus & Emergency Contacts
function DirectCampusView({ presence, geofence, loading, onRefresh }) {
  const { padH } = useResponsive();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: padH, paddingBottom: 40, width: '100%', maxWidth: 680, alignSelf: 'center' }}
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.forest} />
      }
    >
      <View style={s.pageSubHeaderRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.pageSubHeaderTitle}>DIRECT CAMPUS &amp; CONTACTS</Text>
          <Text style={s.pageSubHeaderDesc}>
            SNSU Main Campus status &amp; direct emergency hotlines
          </Text>
        </View>
        <TouchableOpacity onPress={onRefresh} style={s.refreshHeaderBtn} activeOpacity={0.75}>
          {loading ? (
            <ActivityIndicator size="small" color={C.forest} />
          ) : (
            <Ionicons name="refresh" size={18} color={C.forest} />
          )}
        </TouchableOpacity>
      </View>

      {/* Campus Security Network Status Bar */}
      <View style={[s.statusBar, { alignSelf: 'stretch', justifyContent: 'flex-start', paddingVertical: 10 }]}>
        <View
          style={[
            s.statusPulse,
            { backgroundColor: presence.activeResponders > 0 ? C.green : C.amber },
          ]}
        />
        <Text style={s.statusText}>
          {presence.activeResponders > 0
            ? `${presence.activeResponders} RESPONDER${presence.activeResponders > 1 ? 'S' : ''} ON DUTY • REAL-TIME DISPATCH ACTIVE`
            : 'CAMPUS DISPATCH STANDBY'}
        </Text>
      </View>

      {/* Campus Geofence Boundary Status Card */}
      <View style={s.campusBoundaryCard}>
        <View
          style={[
            s.boundaryIconCircle,
            { backgroundColor: geofence.isInsideCampus ? '#DCFCE7' : '#FEF3C7' },
          ]}
        >
          <Ionicons
            name={geofence.isInsideCampus ? 'shield-checkmark' : 'warning'}
            size={20}
            color={geofence.isInsideCampus ? C.green : '#B45309'}
          />
        </View>
        <View style={{ marginLeft: 12, flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={s.boundaryTitleText}>
              {geofence.isInsideCampus
                ? 'SNSU MAIN CAMPUS ACTIVE'
                : 'OUTSIDE CAMPUS BOUNDARY'}
            </Text>
            <View
              style={[
                s.liveDot,
                { backgroundColor: geofence.isInsideCampus ? C.green : C.amber },
              ]}
            />
          </View>
          <Text style={s.boundarySubText}>
            {geofence.isInsideCampus
              ? `Inside ${CAMPUS_CONFIG.radiusMeters}m Safe Zone • Campus Responders Ready`
              : `~${geofence.distanceFormatted} from SNSU • Emergency Hotlines Ready`}
          </Text>
          <Text style={s.campusAddressText}>{CAMPUS_CONFIG.address}</Text>
        </View>
      </View>

      {/* Local Emergency Contacts (Direct Dial) */}
      <EmergencyContactsSection />
    </ScrollView>
  );
}

// Separate Page: AI Weather Safety & Hazard Forecast Center
function WeatherAdvisorView({ weather, analysis, loading, onRefresh, onTriggerSos }) {
  const { padH, width } = useResponsive();
  const isTwoColSensor = width < 430;
  const [activeAdvice, setActiveAdvice] = useState(null);
  const [selectedTopic, setSelectedTopic] = useState('faint');

  useEffect(() => {
    if (weather) {
      setActiveAdvice(getAiSafetyAdvice(selectedTopic, weather));
    }
  }, [weather, selectedTopic]);

  const handleTopic = (topicKey, query) => {
    setSelectedTopic(topicKey);
    if (weather) {
      setActiveAdvice(getAiSafetyAdvice(query, weather));
    }
  };

  if (!weather || !analysis) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <ActivityIndicator size="large" color={C.forest} />
        <Text style={{ color: C.sub, marginTop: 12, fontSize: 13, fontWeight: '600' }}>
          {loading ? 'Analyzing campus weather & hazards...' : 'Tap refresh to load AI Weather Advisor'}
        </Text>
        {!loading ? (
          <Btn title="Reload Weather Telemetry" onPress={onRefresh} color={C.forest} small style={{ marginTop: 14 }} />
        ) : null}
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: padH, paddingBottom: 44, width: '100%', maxWidth: 680, alignSelf: 'center' }}
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.forest} />
      }
    >
      {/* Page Header */}
      <View style={s.pageSubHeaderRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.pageSubHeaderTitle}>AI WEATHER &amp; HAZARD ADVISOR</Text>
          <Text style={s.pageSubHeaderDesc}>Predictive Campus Emergency Intelligence</Text>
        </View>
        <TouchableOpacity onPress={onRefresh} style={s.refreshHeaderBtn} activeOpacity={0.75}>
          {loading ? (
            <ActivityIndicator size="small" color={C.forest} />
          ) : (
            <Ionicons name="refresh" size={18} color={C.forest} />
          )}
        </TouchableOpacity>
      </View>
          {/* Live Weather HUD Banner */}
          <View style={[s.weatherHudCard, { borderColor: weather.color }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, marginRight: 8 }}>
                <View style={[s.weatherHudIcon, { backgroundColor: weather.bg }]}>
                  <Ionicons name={weather.icon} size={32} color={weather.color} />
                </View>
                <View style={{ marginLeft: 10, flex: 1, minWidth: 0 }}>
                  <Text style={s.hudTempText}>{weather.temp}°C</Text>
                  <Text style={s.hudConditionText} numberOfLines={1} ellipsizeMode="tail">{weather.label}</Text>
                  <Text style={s.hudFeelsText}>Apparent Temp: {weather.feelsLike}°C</Text>
                </View>
              </View>

              <View style={[s.hudRiskBadge, { backgroundColor: analysis.riskBg, borderColor: analysis.riskColor }]}>
                <MaterialCommunityIcons name="shield-alert" size={16} color={analysis.riskColor} />
                <Text style={[s.hudRiskText, { color: analysis.riskColor }]}>{analysis.riskLevel}</Text>
                <Text style={s.hudRiskSub}>THREAT</Text>
              </View>
            </View>

            {/* Micro Sensor Grid */}
            <View style={[s.sensorGrid, isTwoColSensor && { flexWrap: 'wrap', rowGap: 12 }]}>
              <View style={[s.sensorTile, isTwoColSensor && s.sensorTileHalf]}>
                <Ionicons name="water-outline" size={16} color={C.blue} />
                <Text style={s.sensorVal}>{weather.humidity}%</Text>
                <Text style={s.sensorLabel}>Humidity</Text>
              </View>
              <View style={[s.sensorTile, isTwoColSensor && s.sensorTileHalf]}>
                <Ionicons name="speedometer-outline" size={16} color={C.amber} />
                <Text style={s.sensorVal}>{weather.windSpeed} km/h</Text>
                <Text style={s.sensorLabel}>Wind Speed</Text>
              </View>
              <View style={[s.sensorTile, isTwoColSensor && s.sensorTileHalf]}>
                <Ionicons name="rainy-outline" size={16} color={C.teal} />
                <Text style={s.sensorVal}>{weather.precipitation} mm</Text>
                <Text style={s.sensorLabel}>Precipitation</Text>
              </View>
              <View style={[s.sensorTile, isTwoColSensor && s.sensorTileHalf]}>
                <Ionicons name="time-outline" size={16} color={C.sub} />
                <Text style={s.sensorVal}>{weather.updatedAt}</Text>
                <Text style={s.sensorLabel}>Updated</Text>
              </View>
            </View>
          </View>

          {/* AI Threat Summary */}
          <View style={[s.threatBanner, { backgroundColor: analysis.riskBg, borderColor: analysis.riskColor }]}>
            <Ionicons name="alert-circle" size={20} color={analysis.riskColor} style={{ marginRight: 8, marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={[s.threatTitle, { color: analysis.riskColor }]}>AI CAMPUS RISK ADVISORY</Text>
              <Text style={s.threatDesc}>{analysis.bannerSummary}</Text>
            </View>
          </View>

          {/* Section: Predicted Emergencies to Watch For */}
          <Text style={s.sectionTitle}>PREDICTED EMERGENCIES TO WATCH FOR</Text>
          <Text style={s.sectionSub}>Generated by analyzing current weather against campus incident history</Text>

          <View style={{ gap: 10, marginTop: 10 }}>
            {analysis.predictedEmergencies.map((em, idx) => (
              <View key={idx} style={[s.hazardCard, { borderLeftColor: em.color }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={s.hazardCardTitle}>{em.title}</Text>
                  <View style={[s.probBadge, { backgroundColor: em.bg }]}>
                    <Text style={[s.probText, { color: em.color }]}>{em.probability} Risk</Text>
                  </View>
                </View>

                <Text style={s.hazardDesc}>{em.desc}</Text>

                <View style={s.warningSignBox}>
                  <Text style={s.warningSignLabel}>⚠️ WARNING SIGNS IN CLASSMATES:</Text>
                  <Text style={s.warningSignText}>{em.warningSign}</Text>
                </View>

                {onTriggerSos && em.type && em.type !== 'other' ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => onTriggerSos(em.type, `Weather hazard alert: ${em.title}`)}
                    style={s.reportHazardBtn}
                  >
                    <Ionicons name="warning" size={14} color={C.redDark} style={{ marginRight: 6 }} />
                    <Text style={s.reportHazardBtnText}>Report this incident via SOS</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>

          {/* Section: What Users Should Prepare */}
          <Text style={[s.sectionTitle, { marginTop: 24 }]}>WHAT USERS SHOULD PREPARE</Text>
          <Text style={s.sectionSub}>Recommended safety protocols for classes and outdoor campus traversal</Text>

          <View style={{ gap: 8, marginTop: 10 }}>
            {analysis.preparations.map((prep, i) => (
              <View key={i} style={s.prepCard}>
                <View style={s.prepIconCircle}>
                  <Ionicons name={prep.icon || 'shield-checkmark-outline'} size={20} color={C.blue} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={s.prepStepTitle}>{prep.step}</Text>
                    <Badge
                      text={prep.priority}
                      color={prep.priority === 'CRITICAL' ? C.red : prep.priority === 'HIGH' ? C.amber : C.green}
                      size="sm"
                    />
                  </View>
                  <Text style={s.prepDetail}>{prep.detail}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* Recommended Gear Checklist */}
          {analysis.gearChecklist.length > 0 && (
            <View style={s.gearCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                <Ionicons name="briefcase-outline" size={18} color={C.indigo} style={{ marginRight: 6 }} />
                <Text style={s.gearTitle}>CAMPUS GEAR SAFETY CHECKLIST</Text>
              </View>
              {analysis.gearChecklist.map((item, i) => (
                <View key={i} style={s.gearItemRow}>
                  <Ionicons name="checkbox" size={16} color={C.green} style={{ marginRight: 8 }} />
                  <Text style={s.gearItemText}>{item}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Interactive AI Safety Assistant Section */}
          <Text style={[s.sectionTitle, { marginTop: 24 }]}>ASK AI CAMPUS SAFETY ASSISTANT</Text>
          <Text style={s.sectionSub}>Instant first-response protocols for weather-related accidents</Text>

          <View style={s.qaTopicRow}>
            {[
              { key: 'faint', label: '🔥 Heatstroke / Faint', query: 'faint' },
              { key: 'lightning', label: '⚡ Lightning / Storm', query: 'lightning' },
              { key: 'flood', label: '🌊 Flood / Trap', query: 'flood' },
              { key: 'slip', label: '⚠️ Slip / Fall', query: 'slip' },
            ].map((tp) => (
              <TouchableOpacity
                key={tp.key}
                onPress={() => handleTopic(tp.key, tp.query)}
                style={[s.qaTopicChip, selectedTopic === tp.key && s.qaTopicChipActive]}
              >
                <Text style={[s.qaTopicText, selectedTopic === tp.key && s.qaTopicTextActive]}>
                  {tp.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {activeAdvice && (
            <View style={s.adviceCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                <Ionicons name="medical" size={18} color={C.blue} style={{ marginRight: 6 }} />
                <Text style={s.adviceTitle}>{activeAdvice.title}</Text>
              </View>
              {activeAdvice.steps.map((st, i) => (
                <View key={i} style={s.adviceStepRow}>
                  <View style={s.stepNumberBadge}>
                    <Text style={s.stepNumberText}>{i + 1}</Text>
                  </View>
                  <Text style={s.adviceStepText}>{st}</Text>
                </View>
              ))}
            </View>
          )}
    </ScrollView>
  );
}

// Helper: derive separated name parts if legacy account only stored combined `name`
function deriveNameParts(user) {
  if (user?.firstName || user?.lastName) {
    return {
      firstName: user.firstName || '',
      middleName: user.middleName || user.middleInitial?.replace(/\.$/, '') || '',
      lastName: user.lastName || '',
    };
  }
  const parts = String(user?.name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], middleName: '', lastName: '' };
  if (parts.length === 2) return { firstName: parts[0], middleName: '', lastName: parts[1] };
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' ').replace(/\.$/, ''),
    lastName: parts[parts.length - 1],
  };
}

// User Profile Dashboard Modal
function StudentProfileModal({ visible, user, onClose, onUpdated, onLogout }) {
  const initialParts = deriveNameParts(user);
  const [firstName, setFirstName] = useState(initialParts.firstName);
  const [middleName, setMiddleName] = useState(initialParts.middleName);
  const [lastName, setLastName] = useState(initialParts.lastName);
  const [phone, setPhone] = useState(user?.phone || '');
  const [avatar, setAvatar] = useState(user?.avatar || null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && user) {
      const parts = deriveNameParts(user);
      setFirstName(parts.firstName);
      setMiddleName(parts.middleName);
      setLastName(parts.lastName);
      setPhone(user.phone || '');
      setAvatar(user.avatar || null);
    }
  }, [visible, user]);

  const middleInitial = middleName.trim()
    ? `${middleName.trim()[0].toUpperCase()}.`
    : user?.middleInitial || '';
  const displayFullName =
    [firstName.trim(), middleInitial, lastName.trim()].filter(Boolean).join(' ') ||
    user?.name ||
    'User';

  const pickFromGallery = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Allow photo library access in your settings to upload a profile picture.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
        base64: true,
      });

      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const base64Data = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        setAvatar(base64Data);
      }
    } catch (e) {
      Alert.alert('Image Selection Failed', e.message);
    }
  };

  const takePhotoWithCamera = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Allow camera access in your settings to take a profile picture.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
        base64: true,
      });

      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const base64Data = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        setAvatar(base64Data);
      }
    } catch (e) {
      Alert.alert('Camera Capture Failed', e.message);
    }
  };

  const chooseAvatarOption = () => {
    Alert.alert(
      'Profile Picture',
      'Select how you want to update your photo:',
      [
        { text: 'Choose from Gallery', onPress: pickFromGallery },
        { text: 'Take a Photo', onPress: takePhotoWithCamera },
        avatar ? { text: 'Remove Photo', style: 'destructive', onPress: () => setAvatar(null) } : null,
        { text: 'Cancel', style: 'cancel' },
      ].filter(Boolean)
    );
  };

  const saveProfile = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      Alert.alert('Validation Error', 'First name and last name are required.');
      return;
    }
    setSaving(true);
    try {
      const { user: updated } = await api.patch('/api/me', {
        firstName: firstName.trim(),
        middleName: middleName.trim(),
        lastName: lastName.trim(),
        name: displayFullName,
        phone: phone.trim(),
        avatar,
      });
      onUpdated(updated);
      Alert.alert('Profile Saved', 'Your profile details have been successfully updated.');
      onClose();
    } catch (e) {
      Alert.alert('Save Failed', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: C.bg }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Profile Header */}
        <View style={s.modalHeader}>
          <TouchableOpacity onPress={onClose} style={s.closeModalBtn}>
            <Ionicons name="close" size={22} color={C.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.modalTitle}>USER PROFILE</Text>
            <Text style={s.modalSub}>Campus Safety Account Information</Text>
          </View>
          <TouchableOpacity onPress={saveProfile} disabled={saving} style={s.saveHeaderBtn}>
            {saving ? (
              <ActivityIndicator size="small" color={C.blue} />
            ) : (
              <Text style={s.saveHeaderText}>Save</Text>
            )}
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={{ padding: 20, paddingBottom: 50 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Avatar Hero Banner */}
          <View style={s.avatarCard}>
            <View style={s.avatarContainer}>
              <Avatar uri={avatar} name={displayFullName} size="xl" color={C.indigo} />
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={chooseAvatarOption}
                style={s.cameraBadge}
              >
                <Ionicons name="camera" size={18} color="#0E2012" />
              </TouchableOpacity>
            </View>

            <Text style={s.profileDisplayName}>{displayFullName}</Text>

            <TouchableOpacity
              activeOpacity={0.7}
              onPress={chooseAvatarOption}
              style={s.uploadPhotoBtn}
            >
              <Ionicons name="image-outline" size={16} color={C.indigo} style={{ marginRight: 6 }} />
              <Text style={s.uploadPhotoText}>
                {avatar ? 'Change Profile Picture' : 'Upload Profile Picture'}
              </Text>
            </TouchableOpacity>

            <View style={s.verifiedRow}>
              <Ionicons name="shield-checkmark" size={16} color={C.green} style={{ marginRight: 5 }} />
              <Text style={s.verifiedText}>Verified Campus User Account</Text>
            </View>
          </View>

          {/* Profile Form */}
          <Text style={s.profileSectionTitle}>PERSONAL INFORMATION</Text>

          <Field
            label="First Name"
            value={firstName}
            onChangeText={setFirstName}
            placeholder="First Name"
          />

          <Field
            label="Middle Name (Optional)"
            value={middleName}
            onChangeText={setMiddleName}
            placeholder="Middle Name"
            helper={
              middleInitial
                ? `Middle initial displayed in profile: ${middleInitial}`
                : 'Optional — middle initial appears in your profile name.'
            }
          />

          <Field
            label="Last Name"
            value={lastName}
            onChangeText={setLastName}
            placeholder="Last Name"
          />

          <Field
            label="Emergency Contact Phone"
            value={phone}
            onChangeText={setPhone}
            placeholder="e.g. 0917-123-4567"
            keyboardType="phone-pad"
            helper="Responders will dial this number when you transmit an emergency SOS."
          />

          {/* Account Details Card */}
          <Text style={[s.profileSectionTitle, { marginTop: 10 }]}>ACCOUNT DETAILS</Text>
          <View style={s.infoCard}>
            <View style={s.infoRow}>
              <Ionicons name="person-circle-outline" size={18} color={C.sub} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={s.infoLabel}>USERNAME</Text>
                <Text style={s.infoValue}>
                  {user?.username ? `@${user.username}` : firstName.toLowerCase() || 'user'}
                </Text>
              </View>
              <Badge text="ACTIVE" color={C.green} bg={C.greenBg} size="sm" />
            </View>
            <View style={[s.infoRow, { marginTop: 12, borderTopWidth: 1, borderTopColor: C.borderLight, paddingTop: 10 }]}>
              <Ionicons name="time-outline" size={18} color={C.sub} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={s.infoLabel}>MEMBER SINCE</Text>
                <Text style={s.infoValue}>{fmtTime(user?.createdAt) || 'Recent'}</Text>
              </View>
            </View>
          </View>

          {/* Action Buttons */}
          <Btn
            title="SAVE PROFILE CHANGES"
            onPress={saveProfile}
            color={C.indigo}
            loading={saving}
            icon={<Ionicons name="checkmark-circle-outline" size={18} color="#fff" />}
            style={{ marginTop: 22, ...SHADOWS.md }}
          />

          <Btn
            title="Sign Out Iwatch"
            onPress={() => {
              onClose();
              onLogout();
            }}
            outline
            color={C.red}
            icon={<Ionicons name="log-out-outline" size={18} color={C.red} />}
            style={{ marginTop: 12 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Helper: read local recorded audio URI into base64 string for upload
async function audioUriToBase64(uri) {
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio file.'));
    reader.readAsDataURL(blob);
  });
}

// Active Incident Display Card
function ActiveIncidentCard({ report, onCancel, onConfirmLocation }) {
  const { isCompactHeight } = useResponsive();
  const st = STATUS[report.status] || STATUS.open;
  const t = reportClassificationInfo(report);
  const translatedMsg = report.translatedText || report.note;
  const pulseDot = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseDot, { toValue: 0.3, duration: 650, useNativeDriver: true }),
        Animated.timing(pulseDot, { toValue: 1, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseDot]);

  return (
    <FadeSlideView style={s.activeContainer}>
      <View style={[s.activeHeader, { backgroundColor: st.color }]}>
        <View style={s.activePulseBadge}>
          <Animated.View style={[s.activeBlinkDot, { opacity: pulseDot }]} />
          <Text style={s.activeStatusTitle}>{st.label.toUpperCase()}</Text>
        </View>
        <Text style={s.activeTimer}>Sent {timeAgo(report.createdAt)}</Text>
      </View>

      <View style={[s.activeBody, isCompactHeight && { padding: 14 }]}>
        <View style={s.activeCategoryRow}>
          <View style={[s.activeIconCircle, { backgroundColor: t.bg }]}>
            <TypeIcon typeKey={t.isPending ? 'other' : report.type} size={30} color={t.color} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.activeCategoryTitle}>{t.label}</Text>
            <Text style={s.activeReportId}>
              Incident Case #{report.id}
              {t.isPending ? ' • Pending Classification' : ''}
            </Text>
          </View>
        </View>

        {report.responderName ? (
          <View style={s.responderBox}>
            <Ionicons name="shield-checkmark" size={24} color={C.blue} style={{ marginRight: 10 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.responderLabel}>ASSIGNED RESPONDER</Text>
              <Text style={s.responderName}>{report.responderName}</Text>
              <Text style={s.responderSub}>Responder is on duty and handling your report</Text>
            </View>
          </View>
        ) : (
          <View style={s.waitingBox}>
            <ActivityIndicator size="small" color={C.amber} style={{ marginRight: 10 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.waitingTitle}>Alerting Nearby Responders</Text>
              <Text style={s.waitingSub}>Campus security officers have been paged</Text>
            </View>
          </View>
        )}

        {/* Location Information */}
        <View style={s.activeLocRow}>
          <Ionicons name="location" size={20} color={C.red} style={{ marginRight: 8, marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={s.activeLocTitle}>DISPATCH LOCATION</Text>
              {onConfirmLocation ? (
                <TouchableOpacity onPress={onConfirmLocation} activeOpacity={0.75}>
                  <Text style={s.confirmLocLink}>
                    {report.confirmedLocation ? 'Update Location' : 'Confirm Location'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={s.activeLocText}>{cleanLocationLabel(report)}</Text>
          </View>
        </View>

        {(translatedMsg || report.originalText) ? (
          <View style={s.noteBox}>
            <Text style={s.noteTitle}>
              {report.detectedLanguage
                ? `TRANSLATED REPORT (${report.detectedLanguage.toUpperCase()})`
                : 'EMERGENCY DESCRIPTION'}
            </Text>
            <Text style={s.noteContent}>{translatedMsg || report.originalText}</Text>
            {report.originalText &&
            (!translatedMsg ||
              report.originalText.trim().toLowerCase() !== translatedMsg.trim().toLowerCase()) ? (
              <Text style={[s.noteContent, { fontSize: 12, color: C.sub, fontStyle: 'italic', marginTop: 4 }]}>
                Original: &ldquo;{report.originalText}&rdquo;
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Safety Advisory Banner */}
        <View style={s.advisoryBox}>
          <Ionicons name="information-circle" size={20} color={C.blue} style={{ marginRight: 8 }} />
          <Text style={s.advisoryText}>
            Stay where you are if safe to do so. Keep your phone with you and screen unlocked.
          </Text>
        </View>

        {/* Cancel button */}
        <Btn
          title="CANCEL ALERT (MISTAKE / I AM SAFE)"
          onPress={onCancel}
          outline
          color={C.sub}
          small
          style={{ marginTop: 12 }}
        />
      </View>
    </FadeSlideView>
  );
}

// Clean SOS Report Submission & Voice Location Verification Modal (after SOS Circle voice recording)
function ComposeModal({ visible, draft, initialCoords, onReRecord, onClose, onSent }) {
  const { padH, topInset, modalBottomInset } = useResponsive();
  const [originalText, setOriginalText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState(null);
  const [isVoiceReport, setIsVoiceReport] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');
  const [editingText, setEditingText] = useState(false);
  const [translating, setTranslating] = useState(false);

  const [coords, setCoords] = useState(initialCoords || null);
  const [gps, setGps] = useState(initialCoords ? 'ok' : 'idle'); // idle | loading | ok | denied | failed
  const [emergencyLocation, setEmergencyLocation] = useState('');
  const [locationOriginalText, setLocationOriginalText] = useState('');
  const [locationLanguage, setLocationLanguage] = useState(null);
  const [locVoiceError, setLocVoiceError] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [offCampusModalOpen, setOffCampusModalOpen] = useState(false);

  const scrollViewRef = useRef(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setKeyboardVisible(true);
        setKeyboardHeight(e.endCoordinates?.height || 280);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardVisible(false);
        setKeyboardHeight(0);
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const getGps = useCallback(async () => {
    setGps((prev) => (prev === 'ok' ? 'ok' : 'loading'));
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (!initialCoords) setGps('denied');
        return;
      }
      const pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
      ]);
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy });
      setGps('ok');
    } catch {
      if (!initialCoords) setGps('failed');
    }
  }, [initialCoords]);

  useEffect(() => {
    if (visible) {
      setOriginalText(draft?.originalText || '');
      setTranslatedText(draft?.translatedText || '');
      setDetectedLanguage(draft?.detectedLanguage || null);
      setIsVoiceReport(Boolean(draft?.isVoiceReport));
      setVoiceNotice(draft?.voiceNotice || '');
      setEditingText(Boolean(draft?.manualMode) || !draft?.originalText);
      setTranslating(false);
      setCoords(initialCoords || null);
      setGps(initialCoords ? 'ok' : 'loading');
      setEmergencyLocation('');
      setLocationOriginalText('');
      setLocationLanguage(null);
      setLocVoiceError(false);
      setLocBusy(false);
      setOffCampusModalOpen(false);
      getGps();
    }
  }, [visible, draft, initialCoords, getGps]);

  const translateTextNow = async (textToTranslate = originalText) => {
    const clean = String(textToTranslate || '').trim();
    if (!clean) return null;
    setTranslating(true);
    try {
      const res = await api.post('/api/voice/translate', { text: clean });
      if (res.detectedLanguage) setDetectedLanguage(res.detectedLanguage);
      setTranslatedText(res.translatedText || clean);
      setVoiceNotice('');
      setEditingText(false);
      return res;
    } catch {
      setTranslatedText(clean);
      setEditingText(false);
      return null;
    } finally {
      setTranslating(false);
    }
  };

  const handleToggleEdit = async () => {
    smoothLayout();
    if (editingText) {
      const clean = originalText.trim();
      if (clean && !translatedText.trim()) {
        await translateTextNow(clean);
        return;
      }
      setEditingText(false);
    } else {
      setEditingText(true);
    }
  };

  const geofence = checkCampusGeofence(coords);

  const send = async (forceOffCampus = false) => {
    const cleanEmergencyLoc = emergencyLocation.trim();
    if (!cleanEmergencyLoc && !locVoiceError) {
      Alert.alert(
        'Voice Location Needed',
        'Please send a short voice message describing your current location above.'
      );
      return;
    }

    if (coords && !geofence.isInsideCampus && !forceOffCampus) {
      setOffCampusModalOpen(true);
      return;
    }

    setSending(true);
    try {
      let finalOriginal = originalText.trim();
      let finalTranslated = translatedText.trim();
      let finalLang = detectedLanguage;

      if (finalOriginal && (!finalTranslated || !finalLang)) {
        const res = await translateTextNow(finalOriginal);
        if (res) {
          finalTranslated = res.translatedText || finalOriginal;
          finalLang = res.detectedLanguage || finalLang;
        }
      }

      const finalLat = coords?.lat;
      const finalLng = coords?.lng;
      const { report } = await api.post('/api/reports', {
        locationText: cleanEmergencyLoc,
        confirmedLocation: cleanEmergencyLoc || 'Current GPS Location',
        locationMode: 'current',
        lat: finalLat,
        lng: finalLng,
        note: (finalTranslated || finalOriginal).trim(),
        originalText: finalOriginal,
        translatedText: finalTranslated || finalOriginal,
        detectedLanguage: finalLang,
        isVoiceReport,
        isOffCampus: !geofence.isInsideCampus,
        distanceToCampus: geofence.distanceMeters,
      });
      setOffCampusModalOpen(false);
      onSent(report);
    } catch (e) {
      if (e.status === 409 && e.data?.report) onSent(e.data.report);
      else Alert.alert('Submission Failed', e.message);
    } finally {
      setSending(false);
    }
  };

  const canSend =
    !sending &&
    !translating &&
    !locBusy &&
    (Boolean(emergencyLocation.trim()) || (locVoiceError && Boolean(coords)));

  const gpsBadge = {
    loading: { text: 'Locking GPS coordinates...', color: C.amber, icon: 'navigate-circle-outline' },
    ok: {
      text: `GPS coordinates locked ${coords?.acc ? `(${Math.round(coords.acc)}m)` : ''}`,
      color: C.green,
      icon: 'checkmark-circle',
    },
    denied: { text: 'GPS permission denied — allow location for accuracy', color: C.red, icon: 'warning' },
    failed: { text: 'GPS signal weak — tap Retry', color: C.amber, icon: 'warning' },
    idle: { text: 'Requesting GPS lock...', color: C.sub, icon: 'navigate-outline' },
  }[gps];

  const hasSeparateOriginal =
    Boolean(originalText.trim()) &&
    Boolean(translatedText.trim()) &&
    originalText.trim().toLowerCase() !== translatedText.trim().toLowerCase();

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: C.bg }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[s.modalHeader, { paddingTop: topInset, paddingHorizontal: padH }]}>
          <TouchableOpacity onPress={onClose} style={s.closeModalBtn}>
            <Ionicons name="close" size={24} color={C.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.modalTitle}>SOS REPORT SUMMARY</Text>
            <Text style={s.modalSub}>Review &amp; transmit emergency alert</Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={{
            padding: padH,
            paddingBottom: keyboardVisible ? Math.max(keyboardHeight + 80, 320) : modalBottomInset + 24,
            width: '100%',
            maxWidth: 640,
            alignSelf: 'center',
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* Clean Voice Transcription & Translation Card */}
          <View style={s.translationResultCard}>
            <View style={s.voiceSummaryTopRow}>
              <View style={s.detectedLangBadge}>
                <Ionicons
                  name={isVoiceReport ? 'mic' : 'language'}
                  size={13}
                  color={C.forest}
                  style={{ marginRight: 5 }}
                />
                <Text style={s.detectedLangText}>
                  {detectedLanguage ? `${detectedLanguage} • Auto-Translated` : 'Emergency Details'}
                </Text>
              </View>

              <View style={s.voiceQuickActions}>
                {onReRecord ? (
                  <TouchableOpacity onPress={onReRecord} style={s.voiceActionPill}>
                    <Ionicons name="mic-outline" size={14} color={C.red} style={{ marginRight: 3 }} />
                    <Text style={[s.voiceActionText, { color: C.red }]}>Re-record</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={handleToggleEdit}
                  disabled={translating}
                  style={s.voiceActionPill}
                >
                  <Ionicons name="create-outline" size={14} color={C.forest} style={{ marginRight: 3 }} />
                  <Text style={s.voiceActionText}>
                    {translating ? 'Translating...' : editingText ? 'Done' : 'Edit'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {voiceNotice ? (
              <View style={s.voiceNoticeBanner}>
                <Ionicons name="alert-circle-outline" size={16} color="#B45309" style={{ marginRight: 6 }} />
                <Text style={s.voiceNoticeText}>{voiceNotice}</Text>
              </View>
            ) : null}

            {editingText ? (
              <>
                <Field
                  label="Emergency Description (Cebuano, Surigaonon, Tagalog, or English)"
                  value={originalText}
                  onChangeText={(val) => {
                    setOriginalText(val);
                    if (translatedText) setTranslatedText('');
                  }}
                  placeholder="Type or use keyboard mic to describe the emergency..."
                  multiline
                  maxLength={600}
                  style={{ minHeight: 72, textAlignVertical: 'top' }}
                />

                {originalText.trim() ? (
                  <Btn
                    title={translating ? 'Translating...' : 'Translate & Save'}
                    onPress={() => translateTextNow(originalText)}
                    outline
                    color={C.forest}
                    small
                    loading={translating}
                    icon={<Ionicons name="sparkles-outline" size={15} color={C.forest} />}
                  />
                ) : null}
              </>
            ) : (
              <View>
                <Text style={s.cleanTranslatedLabel}>
                  {translatedText && detectedLanguage ? 'TRANSLATED REPORT' : 'EMERGENCY DESCRIPTION'}
                </Text>
                <Text style={s.cleanTranslatedBody}>
                  {translatedText || originalText || 'No verbal description provided.'}
                </Text>

                {hasSeparateOriginal ? (
                  <View style={s.cleanOriginalWrap}>
                    <Text style={s.cleanOriginalLabel}>
                      ORIGINAL ({(detectedLanguage || 'VOICE').toUpperCase()})
                    </Text>
                    <Text style={s.cleanOriginalBody}>&ldquo;{originalText}&rdquo;</Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>

          {/* Current Location Verification & Emergency Site Confirmation */}
          <Text style={[s.inputStepTitle, { marginTop: 14 }]}>VERIFY CURRENT LOCATION</Text>
          <View style={s.gpsBox}>
            <Ionicons name={gpsBadge.icon} size={20} color={gpsBadge.color} style={{ marginRight: 8 }} />
            <Text style={[s.gpsStatusText, { color: gpsBadge.color }]}>{gpsBadge.text}</Text>
            {gps !== 'loading' && gps !== 'ok' ? (
              <TouchableOpacity onPress={getGps} style={s.retryGpsBtn}>
                <Text style={s.retryGpsText}>Retry</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {coords ? (
            <View
              style={[
                s.geofencePill,
                {
                  backgroundColor: geofence.isInsideCampus ? '#DCFCE7' : '#FEF3C7',
                  borderColor: geofence.isInsideCampus ? '#86EFAC' : '#FDE68A',
                },
              ]}
            >
              <Ionicons
                name={geofence.isInsideCampus ? 'shield-checkmark' : 'warning'}
                size={14}
                color={geofence.isInsideCampus ? C.green : '#B45309'}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  s.geofencePillText,
                  { color: geofence.isInsideCampus ? C.green : '#92400E' },
                ]}
              >
                {geofence.isInsideCampus
                  ? `Current Location Verified: SNSU Campus (Within ${CAMPUS_CONFIG.radiusMeters}m)`
                  : `Current Location: Outside campus (~${geofence.distanceFormatted} away • 911 Ready)`}
              </Text>
            </View>
          ) : null}

          {/* Location Input (Voice Message or Manual Typing) */}
          <VoiceLocationRecorder
            locationText={emergencyLocation}
            originalText={locationOriginalText}
            detectedLanguage={locationLanguage}
            onBusyChange={setLocBusy}
            onChangeLocationText={(val) => {
              setEmergencyLocation(val);
              setLocationOriginalText('');
              setLocationLanguage(null);
            }}
            onTranscribed={({ locationText: locTxt, originalText: origTxt, detectedLanguage: lang }) => {
              smoothLayout();
              setEmergencyLocation(locTxt || '');
              setLocationOriginalText(origTxt || '');
              setLocationLanguage(lang || null);
              setLocVoiceError(false);
            }}
            onFallbackAllowed={() => setLocVoiceError(true)}
          />

          {/* Anti-Prank Ordinance Warning Banner */}
          <View style={s.antiPrankBanner}>
            <Ionicons name="warning-outline" size={20} color="#DC2626" style={{ marginRight: 8, marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.antiPrankText}>
                Fake, prank, and test emergency reports are strictly prohibited under the Anti-Prank Call Ordinance of Surigao del Norte and may result in legal sanctions.
              </Text>
            </View>
          </View>

          {/* Submit Button */}
          <Btn
            title="TRANSMIT EMERGENCY SOS"
            onPress={() => send(false)}
            color={C.red}
            disabled={!canSend}
            loading={sending}
            icon={<Ionicons name="warning" size={20} color="#fff" />}
            style={{ paddingVertical: 16, marginTop: 12, ...SHADOWS.glow(C.red) }}
          />
          {!emergencyLocation.trim() && !locVoiceError ? (
            <Text style={s.voiceLocRequiredHint}>
              Speak or type your location above to transmit SOS.
            </Text>
          ) : null}
        </ScrollView>

        {/* Intelligent 911 Fallback Modal when triggered outside campus */}
        <OffCampusModal
          visible={offCampusModalOpen}
          distanceFormatted={geofence.distanceFormatted}
          onProceedRecord={() => send(true)}
          onDismiss={() => setOffCampusModalOpen(false)}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Reusable Location Recorder & Typed Input Component (voice or manual typing)
function VoiceLocationRecorder({
  locationText,
  originalText,
  detectedLanguage,
  onChangeLocationText,
  onTranscribed,
  onBusyChange,
  onFallbackAllowed,
}) {
  const locRecorder = useAudioRecorder(VOICE_SOS_RECORDING);
  const locRecState = useAudioRecorderState(locRecorder, 250);
  const [transcribing, setTranscribing] = useState(false);
  const [notice, setNotice] = useState('');
  const pulse = useRef(new Animated.Value(1)).current;

  const isRecording = Boolean(locRecState?.isRecording);
  const recSeconds = Math.floor((locRecState?.durationMillis || 0) / 1000);
  const recTimer = `${Math.floor(recSeconds / 60)}:${String(recSeconds % 60).padStart(2, '0')}`;

  useEffect(() => {
    if (onBusyChange) onBusyChange(isRecording || transcribing);
  }, [isRecording, transcribing, onBusyChange]);

  useEffect(() => {
    if (!isRecording) {
      pulse.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 550, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 550, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isRecording, pulse]);

  const startVoiceLocation = async () => {
    setNotice('');
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm?.granted) {
        setNotice('Microphone permission is needed to speak your location.');
        if (onFallbackAllowed) onFallbackAllowed();
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await locRecorder.prepareToRecordAsync(VOICE_SOS_RECORDING);
      locRecorder.record();
    } catch {
      setNotice('Could not start microphone. Please tap again or proceed with GPS.');
      if (onFallbackAllowed) onFallbackAllowed();
    }
  };

  const cancelVoiceLocation = async () => {
    try {
      await locRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    } catch {}
  };

  const stopAndTranscribeLocation = async () => {
    const recordedMs = locRecState?.durationMillis || 0;
    setTranscribing(true);
    setNotice('');
    try {
      await locRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      const uri = locRecorder.uri || locRecorder.getStatus?.()?.url || locRecState?.url;
      if (!uri || (recordedMs > 0 && recordedMs < 400)) {
        setNotice('Recording was too short. Please tap the mic and speak your location clearly.');
        return;
      }

      const lowerUri = String(uri).toLowerCase();
      const mimeType = lowerUri.endsWith('.webm')
        ? 'audio/webm'
        : lowerUri.endsWith('.3gp')
          ? 'audio/3gpp'
          : lowerUri.endsWith('.wav')
            ? 'audio/wav'
            : 'audio/mp4';

      const audioBase64 = await audioUriToBase64(uri);
      const res = await api.post('/api/voice/transcribe', {
        audioBase64,
        mimeType,
        purpose: 'location',
      });

      const transcribed = (res.translatedText || res.originalText || '').trim();
      if (res.sttConfigured && transcribed) {
        onTranscribed({
          locationText: transcribed,
          originalText: res.originalText || transcribed,
          detectedLanguage: res.detectedLanguage || 'English',
        });
      } else {
        setNotice(
          res.noSpeech
            ? 'No speech heard clearly. Tap the mic and describe your location closer to the phone.'
            : res.message || 'Could not transcribe location right now. Please tap to try again.'
        );
        if (onFallbackAllowed) onFallbackAllowed();
      }
    } catch (e) {
      setNotice(e?.message || 'Voice transcription failed. Please tap to try again.');
      if (onFallbackAllowed) onFallbackAllowed();
    } finally {
      setTranscribing(false);
    }
  };

  const hasSeparateOriginal =
    Boolean(originalText?.trim()) &&
    Boolean(locationText?.trim()) &&
    originalText.trim().toLowerCase() !== locationText.trim().toLowerCase();

  return (
    <View style={s.emergencySiteCard}>
      <View style={s.voiceLocHeaderRow}>
        <View style={s.voiceLocBadge}>
          <Ionicons name="location" size={12} color={C.forest} style={{ marginRight: 4 }} />
          <Text style={s.voiceLocBadgeText}>EMERGENCY LOCATION</Text>
        </View>
        {locationText ? (
          <TouchableOpacity
            onPress={startVoiceLocation}
            disabled={transcribing || isRecording}
            style={s.voiceActionPill}
          >
            <Ionicons name="refresh" size={13} color={C.red} style={{ marginRight: 3 }} />
            <Text style={[s.voiceActionText, { color: C.red }]}>Re-record</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <Text style={s.emergencySiteQuestion}>Send a voice message or type your location.</Text>

      {notice ? (
        <View style={s.voiceNoticeBanner}>
          <Ionicons name="alert-circle-outline" size={16} color="#B45309" style={{ marginRight: 6 }} />
          <Text style={s.voiceNoticeText}>{notice}</Text>
        </View>
      ) : null}

      {transcribing ? (
        <View style={s.voiceLocLoadingBox}>
          <ActivityIndicator size="small" color={C.forest} style={{ marginRight: 10 }} />
          <Text style={s.voiceLocLoadingText}>Transcribing your voice location...</Text>
        </View>
      ) : isRecording ? (
        <Animated.View style={[s.voiceLocRecBox, { transform: [{ scale: pulse }] }]}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={stopAndTranscribeLocation}
            style={s.voiceLocRecMainBtn}
          >
            <View style={s.voiceLocRecIconCircle}>
              <Ionicons name="stop" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.voiceLocRecTitle}>Recording Location • {recTimer}</Text>
              <Text style={s.voiceLocRecSub}>Tap here when done speaking to transcribe</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={cancelVoiceLocation} style={s.voiceLocCancelPill}>
            <Text style={s.voiceLocCancelText}>Cancel</Text>
          </TouchableOpacity>
        </Animated.View>
      ) : locationText && detectedLanguage ? (
        <View style={s.voiceLocResultCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
            <Ionicons name="checkmark-circle" size={16} color={C.green} style={{ marginRight: 6 }} />
            <Text style={s.voiceLocResultLabel}>
              TRANSCRIBED LOCATION ({detectedLanguage.toUpperCase()})
            </Text>
          </View>
          <Text style={s.voiceLocResultText}>{locationText}</Text>
          {hasSeparateOriginal ? (
            <Text style={s.voiceLocOrigQuote}>Spoken: &ldquo;{originalText}&rdquo;</Text>
          ) : null}
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={0.84}
          onPress={startVoiceLocation}
          style={s.voiceLocTriggerBtn}
        >
          <View style={s.voiceLocTriggerIcon}>
            <Ionicons name="mic" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.voiceLocTriggerTitle}>TAP TO SPEAK YOUR LOCATION</Text>
            <Text style={s.voiceLocTriggerSub}>
              Speak in Surigaonon, Cebuano, Tagalog, or English
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.forest} />
        </TouchableOpacity>
      )}

      {/* Manual Typed Location Input (for users who cannot speak or want to edit) */}
      <View style={s.typeLocWrap}>
        <Text style={s.typeLocLabel}>OR TYPE YOUR LOCATION</Text>
        <View style={s.typeLocInputBox}>
          <Ionicons name="create-outline" size={17} color={C.sub} style={{ marginRight: 8 }} />
          <TextInput
            value={locationText}
            onChangeText={(val) => {
              if (onChangeLocationText) onChangeLocationText(val);
            }}
            placeholder="Building, floor, room, or nearby landmark..."
            placeholderTextColor={C.muted}
            style={s.typeLocInput}
            maxLength={160}
          />
          {locationText ? (
            <TouchableOpacity
              onPress={() => onChangeLocationText && onChangeLocationText('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{ marginLeft: 6 }}
            >
              <Ionicons name="close-circle" size={18} color={C.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

// Post-SOS Voice Location Update Modal (accessible from ActiveIncidentCard "Update Location")
function LocationConfirmModal({ report, onConfirmed, onClose }) {
  const { modalMaxWidth, modalMaxHeight, height } = useResponsive();
  const [locText, setLocText] = useState('');
  const [locOrig, setLocOrig] = useState('');
  const [locLang, setLocLang] = useState(null);
  const [locBusy, setLocBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (report) {
      setLocText(report.confirmedLocation || '');
      setLocOrig('');
      setLocLang(null);
      setLocBusy(false);
      setSaving(false);
    }
  }, [report?.id]);

  if (!report) return null;

  const submitLocation = async () => {
    const clean = locText.trim();
    if (!clean) {
      Alert.alert('Record Voice Location', 'Please record a voice message describing your location first.');
      return;
    }
    setSaving(true);
    try {
      const { report: updated } = await api.patch(`/api/reports/${report.id}/location`, {
        locationText: clean,
      });
      onConfirmed(updated);
    } catch (e) {
      Alert.alert('Could not update location', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={Boolean(report)} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={s.locConfirmOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[s.locConfirmCard, { maxWidth: modalMaxWidth, maxHeight: modalMaxHeight, width: '100%', alignSelf: 'center' }]}>
          <View style={s.locConfirmIconBadge}>
            <Ionicons name="mic" size={24} color={C.forest} />
          </View>
          <Text style={s.locConfirmTitle}>Update Your Location by Voice</Text>
          <Text style={s.locConfirmSub}>
            Send a voice message describing your location so responders can reach you faster.
          </Text>

          <ScrollView style={{ maxHeight: Math.round(height * 0.45) }} showsVerticalScrollIndicator={false}>
            <VoiceLocationRecorder
              locationText={locText}
              originalText={locOrig}
              detectedLanguage={locLang}
              onBusyChange={setLocBusy}
              onChangeLocationText={(val) => {
                setLocText(val);
                setLocOrig('');
                setLocLang(null);
              }}
              onTranscribed={({ locationText: t, originalText: o, detectedLanguage: l }) => {
                smoothLayout();
                setLocText(t || '');
                setLocOrig(o || '');
                setLocLang(l || null);
              }}
            />
          </ScrollView>

          <Btn
            title="CONFIRM & REPORT LOCATION"
            onPress={submitLocation}
            color={C.forest}
            loading={saving}
            disabled={!locText.trim() || saving || locBusy}
            icon={<Ionicons name="navigate" size={18} color="#fff" />}
            style={{ marginTop: 10 }}
          />
          <Btn
            title="Close"
            onPress={onClose}
            outline
            color={C.sub}
            small
            style={{ marginTop: 8 }}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  topHeader: {
    paddingTop: TOP,
    paddingBottom: 14,
    paddingHorizontal: 18,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profileHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: C.green,
    borderWidth: 2,
    borderColor: '#fff',
  },
  greetingName: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
    marginRight: 6,
  },
  studentBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  studentBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#15803D',
    letterSpacing: 0.5,
  },
  greetingSub: {
    fontSize: 12,
    fontWeight: '600',
    color: C.sub,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  weatherHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.cardSubtle,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
  },
  weatherHeaderTemp: {
    fontSize: 12,
    fontWeight: '800',
    color: C.text,
  },
  profileCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },

  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.greenBg,
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: C.greenBorder,
    marginBottom: 14,
    alignSelf: 'center',
  },
  statusPulse: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.green,
    marginRight: 8,
  },
  statusText: {
    color: C.greenDark,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  // AI Weather Hazard Widget
  weatherCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    marginBottom: 14,
    ...SHADOWS.sm,
  },
  weatherCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weatherIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weatherTempText: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
  },
  weatherFeelsText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.sub,
  },
  weatherLabelText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.sub,
    marginTop: 1,
  },
  riskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  riskBadgeText: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  hazardSummaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  hazardSummaryText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  weatherCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingTop: 8,
    marginTop: 10,
  },
  weatherCardActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.blue,
  },

  sosHeroContainer: {
    alignItems: 'center',
    marginVertical: 10,
  },
  sosOuterRing3: {
    width: 270,
    height: 270,
    borderRadius: 135,
    backgroundColor: 'rgba(220, 38, 38, 0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosOuterRing2: {
    width: 225,
    height: 225,
    borderRadius: 112,
    backgroundColor: 'rgba(220, 38, 38, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosOuterRing1: {
    width: 185,
    height: 185,
    borderRadius: 92,
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosMainBtn: {
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: C.red,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderWidth: 5,
    borderColor: '#FECDD3',
    ...SHADOWS.glow(C.red),
  },
  sosProcessingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  sosSpinnerBox: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  sosProcessingText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  sosMainText: {
    color: '#fff',
    fontSize: 38,
    fontWeight: '900',
    letterSpacing: 1,
  },
  sosSubText: {
    color: '#FFE4E6',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
    marginTop: 2,
  },
  sosNotice: {
    color: C.sub,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 24,
    lineHeight: 17,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 22,
    marginBottom: 12,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.8,
  },
  badgePill: {
    backgroundColor: C.cardSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  badgePillText: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '700',
  },
  typeGrid: {
    gap: 8,
  },
  typeTile: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
    borderLeftWidth: 4,
    ...SHADOWS.sm,
  },
  typeIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  typeTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  typeDesc: {
    fontSize: 12,
    color: C.sub,
    marginTop: 1,
  },
  arrowCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  hotlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: C.forestBorder,
    marginTop: 20,
    ...SHADOWS.sm,
  },
  hotlineIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1.5,
    borderColor: C.gold,
  },
  hotlineTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: C.forest,
  },
  hotlineDesc: {
    fontSize: 12,
    color: C.sub,
    marginTop: 2,
  },
  hotlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.gold,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    ...SHADOWS.sm,
  },
  hotlineBtnText: {
    color: '#0E2012',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.5,
  },

  historyCard: {
    marginBottom: 8,
    padding: 12,
  },
  historyIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  historyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  historyTime: {
    fontSize: 12,
    color: C.sub,
    marginTop: 2,
  },

  activeContainer: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    overflow: 'hidden',
    marginBottom: 16,
    ...SHADOWS.md,
  },
  activeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  activePulseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeBlinkDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#fff',
    marginRight: 8,
  },
  activeStatusTitle: {
    color: '#fff',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.8,
  },
  activeTimer: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 12,
    fontWeight: '600',
  },
  activeBody: {
    padding: 18,
  },
  activeCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  activeIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  activeCategoryTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: C.text,
  },
  activeReportId: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },

  responderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.blueBg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: C.blueBorder,
    marginBottom: 14,
  },
  responderLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.blue,
    letterSpacing: 0.5,
  },
  responderName: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    marginTop: 1,
  },
  responderSub: {
    fontSize: 12,
    color: C.sub,
  },

  waitingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.amberBg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: C.amberBorder,
    marginBottom: 14,
  },
  waitingTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: C.amberDark,
  },
  waitingSub: {
    fontSize: 12,
    color: C.amber,
  },

  activeLocRow: {
    flexDirection: 'row',
    backgroundColor: C.bg,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  activeLocTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.5,
  },
  activeLocText: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  coordsText: {
    fontSize: 11,
    color: C.muted,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 2,
  },

  noteBox: {
    backgroundColor: C.cardSubtle,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  noteTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: C.sub,
  },
  noteContent: {
    fontSize: 13,
    color: C.text,
    marginTop: 2,
  },

  advisoryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.blueBg,
    borderRadius: 10,
    padding: 10,
    marginBottom: 4,
  },
  advisoryText: {
    flex: 1,
    fontSize: 12,
    color: C.blueDark,
    lineHeight: 16,
  },

  // Modal styles
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: TOP,
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  closeModalBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.cardSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.blueBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveHeaderBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: C.blueBg,
  },
  saveHeaderText: {
    color: C.blue,
    fontSize: 14,
    fontWeight: '800',
  },
  modalTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: C.text,
    letterSpacing: 0.5,
  },
  modalSub: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '600',
  },
  inputStepTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  modalTypeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalTypeCard: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: C.border,
    borderRadius: 12,
    padding: 10,
  },
  modalTypeIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  modalTypeLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    flex: 1,
  },

  gpsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 14,
  },
  gpsStatusText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  retryGpsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: C.cardSubtle,
  },
  retryGpsText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.blue,
  },
  modalHelpText: {
    textAlign: 'center',
    fontSize: 12,
    color: C.sub,
    marginTop: 8,
  },

  // Weather Safety Center Modal Styles
  weatherHudCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1.5,
    marginBottom: 14,
    ...SHADOWS.md,
  },
  weatherHudIcon: {
    width: 50,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  hudTempText: {
    fontSize: 28,
    fontWeight: '900',
    color: C.text,
  },
  hudConditionText: {
    fontSize: 14,
    fontWeight: '800',
    color: C.textSecondary,
    marginTop: 1,
  },
  hudFeelsText: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
  },
  hudRiskBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    minWidth: 72,
    flexShrink: 0,
  },
  hudRiskText: {
    fontSize: 13,
    fontWeight: '900',
    marginTop: 3,
  },
  hudRiskSub: {
    fontSize: 9,
    fontWeight: '800',
    color: C.sub,
  },
  sensorGrid: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingTop: 14,
    marginTop: 14,
  },
  sensorTile: {
    flex: 1,
    alignItems: 'center',
  },
  sensorTileHalf: {
    flex: 0,
    width: '50%',
  },
  sensorVal: {
    fontSize: 13,
    fontWeight: '800',
    color: C.text,
    marginTop: 4,
  },
  sensorLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: C.sub,
    marginTop: 1,
  },
  threatBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    marginBottom: 18,
  },
  threatTitle: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  threatDesc: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
    lineHeight: 18,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: C.text,
    letterSpacing: 0.8,
  },
  sectionSub: {
    fontSize: 12,
    color: C.sub,
    marginTop: 2,
    marginBottom: 4,
  },
  hazardCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    borderLeftWidth: 4,
    ...SHADOWS.sm,
  },
  hazardCardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    flex: 1,
  },
  probBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  probText: {
    fontSize: 11,
    fontWeight: '800',
  },
  hazardDesc: {
    fontSize: 13,
    color: C.textSecondary,
    marginTop: 6,
    lineHeight: 18,
  },
  warningSignBox: {
    backgroundColor: C.bg,
    borderRadius: 8,
    padding: 8,
    marginTop: 10,
  },
  warningSignLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.amberDark,
  },
  warningSignText: {
    fontSize: 12,
    color: C.textSecondary,
    marginTop: 2,
  },
  reportHazardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF1F2',
    borderRadius: 8,
    paddingVertical: 7,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  reportHazardBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.redDark,
  },
  prepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
  },
  prepIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: C.blueBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  prepStepTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: C.text,
    flexShrink: 1,
    marginRight: 6,
  },
  prepDetail: {
    fontSize: 12,
    color: C.sub,
    marginTop: 2,
    lineHeight: 16,
  },
  gearCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: C.indigoBorder,
    marginTop: 12,
    ...SHADOWS.sm,
  },
  gearTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: C.indigo,
    letterSpacing: 0.6,
  },
  gearItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  gearItemText: {
    fontSize: 13,
    color: C.text,
    fontWeight: '600',
  },
  qaTopicRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
    marginBottom: 12,
  },
  qaTopicChip: {
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: C.border,
  },
  qaTopicChipActive: {
    backgroundColor: C.blue,
    borderColor: C.blue,
  },
  qaTopicText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textSecondary,
  },
  qaTopicTextActive: {
    color: '#fff',
  },
  adviceCard: {
    backgroundColor: C.blueBg,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.blueBorder,
  },
  adviceTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: C.blueDark,
  },
  adviceStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginVertical: 5,
  },
  stepNumberBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.blue,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 1,
  },
  stepNumberText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },
  adviceStepText: {
    flex: 1,
    fontSize: 13,
    color: C.text,
    lineHeight: 18,
    fontWeight: '600',
  },

  // Profile Dashboard Styles
  avatarCard: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 20,
    ...SHADOWS.sm,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 10,
  },
  profileDisplayName: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
    marginBottom: 10,
    textAlign: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.gold,
    borderWidth: 2.5,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.sm,
  },
  uploadPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.indigoBg,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.indigoBorder,
    marginBottom: 12,
  },
  uploadPhotoText: {
    color: C.indigo,
    fontSize: 13,
    fontWeight: '700',
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.greenBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  verifiedText: {
    color: C.greenDark,
    fontSize: 11,
    fontWeight: '700',
  },
  profileSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  infoCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 12,
    ...SHADOWS.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.5,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    marginTop: 1,
  },
  campusBoundaryCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: C.borderLight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...SHADOWS.sm,
  },
  boundaryIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  boundaryTitleText: {
    fontSize: 11,
    fontWeight: '900',
    color: C.text,
    letterSpacing: 0.5,
  },
  boundarySubText: {
    fontSize: 11,
    color: C.sub,
    marginTop: 1,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 6,
  },
  geofencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
    marginBottom: 10,
  },
  geofencePillText: {
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },
  sosDashboardScroll: {
    flexGrow: 1,
    padding: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pageSubHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pageSubHeaderTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: C.text,
    letterSpacing: 0.4,
  },
  pageSubHeaderDesc: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },
  campusAddressText: {
    fontSize: 11,
    color: C.muted,
    fontWeight: '600',
    marginTop: 4,
  },
  campusGuideCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  campusGuideTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: C.forest,
    letterSpacing: 0.6,
  },
  campusGuideText: {
    fontSize: 12,
    color: C.textSecondary,
    lineHeight: 18,
    marginTop: 4,
  },
  voiceCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 12,
    ...SHADOWS.sm,
  },
  micBtnIdle: {
    backgroundColor: C.forest,
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.md,
  },
  micBtnRecording: {
    backgroundColor: C.red,
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...SHADOWS.glow(C.red),
  },
  recordingDot: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FECDD3',
  },
  micBtnTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '900',
    marginTop: 8,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  micBtnSub: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
    textAlign: 'center',
  },
  manualToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 12,
    paddingBottom: 2,
  },
  manualToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.forest,
    textDecorationLine: 'underline',
  },
  voiceHintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  voiceHintText: {
    flex: 1,
    fontSize: 12,
    color: C.forestDark,
    fontWeight: '600',
    lineHeight: 17,
  },
  translationResultCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 10,
    ...SHADOWS.sm,
  },
  detectedLangBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginBottom: 10,
  },
  detectedLangText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.forest,
  },
  translatedPreviewBox: {
    backgroundColor: C.bg,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: C.forestBorder,
  },
  translatedPreviewLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.forest,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  translatedPreviewText: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    lineHeight: 19,
  },
  sosRecTimerText: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1,
    marginTop: 4,
  },
  recControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 14,
  },
  recSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    ...SHADOWS.sm,
  },
  recSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.sub,
  },
  manualSosLink: {
    marginTop: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  manualSosLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.forest,
    textDecorationLine: 'underline',
  },
  voiceSummaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    flexWrap: 'wrap',
    gap: 8,
  },
  voiceQuickActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  voiceActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  voiceActionText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.forest,
  },
  cleanTranslatedLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.forest,
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  cleanTranslatedBody: {
    fontSize: 17,
    fontWeight: '800',
    color: C.text,
    lineHeight: 24,
  },
  cleanOriginalWrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
  },
  cleanOriginalLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.muted,
    letterSpacing: 0.5,
    marginBottom: 3,
  },
  cleanOriginalBody: {
    fontSize: 13.5,
    color: C.sub,
    fontStyle: 'italic',
    lineHeight: 19,
  },
  voiceNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  voiceNoticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 16,
  },
  antiPrankBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
    marginBottom: 6,
  },
  antiPrankText: {
    fontSize: 11,
    color: '#991B1B',
    lineHeight: 16,
    fontWeight: '600',
  },
  confirmLocLink: {
    fontSize: 11,
    fontWeight: '800',
    color: C.blue,
    textDecorationLine: 'underline',
  },
  locConfirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  locConfirmCard: {
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 20,
    ...SHADOWS.lg,
  },
  locConfirmIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 10,
  },
  locConfirmTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
    textAlign: 'center',
  },
  locConfirmSub: {
    fontSize: 12.5,
    color: C.sub,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 14,
  },
  locConfirmLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  locChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  locChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  locChipActive: {
    backgroundColor: C.forest,
    borderColor: C.forest,
  },
  locChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.forest,
  },
  locChipTextActive: {
    color: '#fff',
  },
  emergencySiteCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    marginTop: 10,
    ...SHADOWS.sm,
  },
  emergencySiteQuestion: {
    fontSize: 15,
    fontWeight: '900',
    color: C.text,
    marginTop: 6,
    marginBottom: 10,
  },
  typeLocWrap: {
    marginTop: 12,
  },
  typeLocLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: C.sub,
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  typeLocInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderWidth: 1.5,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  typeLocInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: C.text,
    paddingVertical: 8,
  },
  emergencySiteHint: {
    fontSize: 12,
    color: C.sub,
    lineHeight: 17,
    marginTop: 3,
    marginBottom: 12,
  },
  voiceLocHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  voiceLocBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  voiceLocBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: C.forest,
    letterSpacing: 0.5,
  },
  voiceLocTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderWidth: 1.5,
    borderColor: C.forest,
    borderRadius: 14,
    padding: 12,
  },
  voiceLocTriggerIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  voiceLocTriggerTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: C.forest,
  },
  voiceLocTriggerSub: {
    fontSize: 11.5,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },
  voiceLocRecBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: C.red,
    borderRadius: 14,
    padding: 10,
  },
  voiceLocRecMainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  voiceLocRecIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.red,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  voiceLocRecTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: C.redDark,
  },
  voiceLocRecSub: {
    fontSize: 11.5,
    color: '#991B1B',
    fontWeight: '600',
    marginTop: 1,
  },
  voiceLocCancelPill: {
    alignSelf: 'flex-end',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  voiceLocCancelText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.sub,
  },
  voiceLocLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.cardSubtle,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  voiceLocLoadingText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.forest,
  },
  voiceLocResultCard: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderRadius: 12,
    padding: 12,
  },
  voiceLocResultLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: C.green,
    letterSpacing: 0.5,
  },
  voiceLocResultText: {
    fontSize: 16,
    fontWeight: '800',
    color: C.text,
    lineHeight: 22,
  },
  voiceLocOrigQuote: {
    fontSize: 12,
    color: C.sub,
    fontStyle: 'italic',
    marginTop: 4,
  },
  voiceLocRequiredHint: {
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '700',
    color: C.sub,
    marginTop: 8,
  },
});
