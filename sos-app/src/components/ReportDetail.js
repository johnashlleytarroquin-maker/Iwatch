import React, { useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar, Badge, Btn, Card, Header, TypeIcon } from '../ui';
import { ACTIVE, C, SHADOWS, STATUS, TYPES, fmtTime, reportClassificationInfo } from '../theme';
import { useResponsive } from '../responsive';

const ORDER = ['open', 'acknowledged', 'on_the_way'];

export default function ReportDetail({
  report,
  onClose,
  onChanged,
  onRequestBackupInChat,
  readOnly = false,
  showStudent = true,
}) {
  const { user } = useAuth();
  const { padH, modalMaxWidth, modalMaxHeight, modalBottomInset, height } = useResponsive();
  const [busy, setBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [resolveModalOpen, setResolveModalOpen] = useState(false);
  const [selectedClassification, setSelectedClassification] = useState(null);

  useEffect(() => {
    if (!report) return;
    setResolveModalOpen(false);
    setSelectedClassification(report.classifiedByResponder ? report.type : null);
  }, [report?.id, report?.status]);

  if (!report) return null;
  const t = reportClassificationInfo(report);
  const st = STATUS[report.status] || STATUS.open;
  const active = ACTIVE.includes(report.status);
  const idx = ORDER.indexOf(report.status);

  const setStatus = async (status, extraPayload = {}) => {
    setBusy(true);
    try {
      const { report: updated } = await api.patch(`/api/reports/${report.id}/status`, {
        status,
        ...extraPayload,
      });
      setResolveModalOpen(false);
      onChanged(updated);
    } catch (e) {
      Alert.alert('Status Update Failed', e.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmResolve = () => {
    setSelectedClassification(report.classifiedByResponder ? report.type : null);
    setResolveModalOpen(true);
  };

  const submitResolveWithClassification = () => {
    if (!selectedClassification) {
      Alert.alert(
        'Classification Required',
        'Please select the official emergency classification based on the actual incident before resolving.'
      );
      return;
    }
    setStatus('resolved', {
      type: selectedClassification,
    });
  };

  const respondAsBackup = async () => {
    setBackupBusy(true);
    try {
      const { report: updated } = await api.post(`/api/reports/${report.id}/backup-respond`, {});
      onChanged(updated);
      Alert.alert('Backup Confirmed', 'You are now registered as a responding backup officer.');
    } catch (e) {
      Alert.alert('Could Not Join Backup', e.message);
    } finally {
      setBackupBusy(false);
    }
  };

  const backupRequests = Array.isArray(report.backupRequests) ? report.backupRequests : [];
  const backupResponders = Array.isArray(report.backupResponders) ? report.backupResponders : [];
  const latestBackup = backupRequests[backupRequests.length - 1] || null;
  const alreadyBackup = backupResponders.some((b) => b.id === user?.id);
  const isBackupRequester = latestBackup?.requestedById === user?.id;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <Header
          title={t.label}
          subtitle={`Case #${report.id} • ${fmtTime(report.createdAt)}`}
          right={
            <TouchableOpacity
              onPress={onClose}
              style={s.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={20} color={C.text} />
            </TouchableOpacity>
          }
        />

        <ScrollView contentContainerStyle={{ padding: padH, paddingBottom: modalBottomInset + 32, width: '100%', maxWidth: 680, alignSelf: 'center' }}>
          {/* Status Progression Bar */}
          <View style={s.statusBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[s.statusIconCircle, { backgroundColor: st.bg }]}>
                <Ionicons name={st.icon || 'alert-circle'} size={24} color={st.color} />
              </View>
              <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                <Text style={s.statusBannerLabel}>INCIDENT STATUS</Text>
                <Text style={[s.statusBannerTitle, { color: st.color }]} numberOfLines={2}>
                  {st.label.toUpperCase()}
                </Text>
              </View>
              <Badge text={st.short} color={st.color} bg={st.bg} />
            </View>
          </View>

          {/* Confirmed Location (shown only when student confirmed a specific location; no GPS coordinates/map) */}
          {(() => {
            const locText = String(report.locationText || '').trim();
            const confirmedLoc =
              report.confirmedLocation ||
              (locText && !locText.startsWith('[') && locText !== 'GPS Coordinates' ? locText : '');
            if (!confirmedLoc) return null;
            return (
              <>
                <Text style={s.sectionHeader}>CONFIRMED LOCATION</Text>
                <Card style={s.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={s.cardIcon}>
                      <Ionicons name="location" size={20} color={C.red} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.locTitle}>
                        {report.locationMode === 'different'
                          ? 'EMERGENCY SITE (DIFFERENT FROM CALLER GPS)'
                          : 'CONFIRMED EMERGENCY LOCATION'}
                      </Text>
                      <Text style={s.locText}>{confirmedLoc}</Text>
                    </View>
                  </View>
                </Card>
              </>
            );
          })()}

          {/* Student Profile Section */}
          {showStudent ? (
            <>
              <Text style={s.sectionHeader}>REPORTED BY (STUDENT)</Text>
              <Card style={s.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Avatar
                    uri={report.studentAvatar}
                    name={report.studentName}
                    size="md"
                    color={C.indigo}
                    style={{ marginRight: 12 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.studentName}>{report.studentName}</Text>
                    <Text style={s.studentMeta}>
                      {report.studentIdNumber ? `ID: ${report.studentIdNumber}` : 'Student'}
                    </Text>
                  </View>
                </View>
                {report.studentPhone ? (
                  <Btn
                    title={`Call ${report.studentPhone}`}
                    onPress={() => Linking.openURL(`tel:${report.studentPhone}`)}
                    color={C.green}
                    small
                    icon={<Ionicons name="call" size={16} color="#fff" />}
                    style={{ marginTop: 12 }}
                  />
                ) : null}
              </Card>
            </>
          ) : null}

          {/* Emergency Classification Status */}
          <Text style={s.sectionHeader}>OFFICIAL EMERGENCY CLASSIFICATION</Text>
          <Card style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[s.cardIcon, { backgroundColor: t.bg }]}>
                <TypeIcon typeKey={t.isPending ? 'other' : report.type} size={20} color={t.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.locText}>
                  {t.isPending ? 'Pending Responder Classification' : t.label}
                </Text>
                <Text style={s.noGpsText}>
                  {t.isPending
                    ? 'Only responding personnel assign the final classification once resolved.'
                    : 'Officially classified by campus responder'}
                </Text>
              </View>
            </View>
          </Card>

          {/* Voice Transcription & Automatic Translation */}
          {(report.translatedText || report.originalText || report.note) ? (
            <>
              <Text style={s.sectionHeader}>VOICE REPORT &amp; TRANSLATION</Text>
              <Card style={s.card}>
                {report.detectedLanguage ? (
                  <View style={s.langBadgeRow}>
                    <Ionicons name="language" size={14} color={C.forest} style={{ marginRight: 5 }} />
                    <Text style={s.langBadgeText}>Detected Language: {report.detectedLanguage}</Text>
                  </View>
                ) : null}

                <Text style={s.locTitle}>TRANSLATED REPORT (RESPONDER VIEW)</Text>
                <Text style={s.noteText}>
                  {report.translatedText || report.note || report.originalText}
                </Text>

                {report.originalText ? (
                  <View style={s.originalBox}>
                    <Text style={s.locTitle}>ORIGINAL TRANSCRIPTION (PRESERVED)</Text>
                    <Text style={s.originalBoxText}>&ldquo;{report.originalText}&rdquo;</Text>
                  </View>
                ) : null}
              </Card>
            </>
          ) : null}

          {/* Assigned Responder */}
          {report.responderName ? (
            <>
              <Text style={s.sectionHeader}>ASSIGNED RESPONDER</Text>
              <Card style={s.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="shield-checkmark" size={22} color={C.blue} style={{ marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.responderNameText}>{report.responderName}</Text>
                    <Text style={s.responderSubText}>Campus Safety Officer</Text>
                  </View>
                </View>
              </Card>
            </>
          ) : null}

          {/* Backup Assistance Status */}
          {(backupRequests.length > 0 || backupResponders.length > 0) ? (
            <>
              <Text style={s.sectionHeader}>BACKUP ASSISTANCE</Text>
              <Card style={[s.card, { borderColor: '#FCA5A5', borderWidth: 1 }]}>
                {latestBackup ? (
                  <View style={{ marginBottom: backupResponders.length > 0 ? 10 : 0 }}>
                    <Text style={s.backupAlertTitle}>
                      {latestBackup.urgency} • {latestBackup.supportType} Requested
                    </Text>
                    <Text style={s.backupAlertMeta}>
                      Requested by {latestBackup.requestedByName} • {latestBackup.location}
                    </Text>
                    {latestBackup.message ? (
                      <Text style={s.backupAlertMsg}>&ldquo;{latestBackup.message}&rdquo;</Text>
                    ) : null}
                  </View>
                ) : null}

                {backupResponders.length > 0 ? (
                  <View style={s.backupTeamWrap}>
                    <Text style={s.locTitle}>RESPONDING BACKUP TEAM ({backupResponders.length})</Text>
                    {backupResponders.map((b) => (
                      <View key={b.id} style={s.backupMemberRow}>
                        <Ionicons name="checkmark-circle" size={15} color={C.green} style={{ marginRight: 6 }} />
                        <Text style={s.backupMemberText}>{b.name} (En Route / Assisting)</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={s.noGpsText}>Waiting for additional responders to accept...</Text>
                )}

                {!readOnly && active && !alreadyBackup && !isBackupRequester ? (
                  <Btn
                    title="RESPOND AS BACKUP"
                    onPress={respondAsBackup}
                    color={C.blue}
                    loading={backupBusy}
                    small
                    icon={<Ionicons name="people" size={15} color="#fff" />}
                    style={{ marginTop: 10 }}
                  />
                ) : null}
              </Card>
            </>
          ) : null}

          {/* Action Deck for Active Incidents */}
          {!readOnly && active && (
            <View style={s.actionDeck}>
              <Text style={s.sectionHeader}>DISPATCH ACTIONS</Text>
              {idx < 1 && (
                <Btn
                  title="I RECEIVED & ACKNOWLEDGED THIS"
                  onPress={() => setStatus('acknowledged')}
                  color={C.amber}
                  loading={busy}
                  icon={<Ionicons name="eye" size={18} color="#0E2012" />}
                  style={{ marginBottom: 10 }}
                />
              )}
              {idx < 2 && (
                <Btn
                  title="I AM ON THE WAY TO LOCATION"
                  onPress={() => setStatus('on_the_way')}
                  color={C.blue}
                  loading={busy}
                  icon={<Ionicons name="navigate" size={18} color="#fff" />}
                  style={{ marginBottom: 10 }}
                />
              )}
              {onRequestBackupInChat ? (
                <Btn
                  title="REQUEST BACKUP IN RESPONDER GC"
                  onPress={() => onRequestBackupInChat(report)}
                  outline
                  color={C.red}
                  icon={<Ionicons name="chatbubbles-outline" size={18} color={C.red} />}
                  style={{ marginBottom: 10, backgroundColor: '#FEF2F2' }}
                />
              ) : null}
              <Btn
                title="MARK INCIDENT AS RESOLVED"
                onPress={confirmResolve}
                color={C.green}
                loading={busy}
                icon={<Ionicons name="checkmark-done" size={18} color="#fff" />}
              />
            </View>
          )}
        </ScrollView>

        {/* Step 7: Responder Final Emergency Classification Modal upon Resolution */}
        <Modal
          visible={resolveModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setResolveModalOpen(false)}
        >
          <View style={s.resolveOverlay}>
            <View style={[s.resolveCard, { maxWidth: modalMaxWidth, maxHeight: modalMaxHeight, width: '100%', alignSelf: 'center' }]}>
              <Text style={s.resolveTitle}>Select Final Classification</Text>
              <Text style={s.resolveSub}>
                Choose the official emergency category based on the actual incident to save and close this record.
              </Text>

              <ScrollView style={{ maxHeight: Math.round(height * 0.42) }} showsVerticalScrollIndicator={false}>
                <View style={s.classGrid}>
                  {TYPES.map((item) => {
                    const on = selectedClassification === item.key;
                    return (
                      <TouchableOpacity
                        key={item.key}
                        activeOpacity={0.8}
                        onPress={() => setSelectedClassification(item.key)}
                        style={[
                          s.classOption,
                          on && { borderColor: item.color, backgroundColor: item.bg },
                        ]}
                      >
                        <TypeIcon typeKey={item.key} size={18} color={item.color} style={{ marginRight: 8 }} />
                        <Text
                          style={[s.classOptionLabel, on && { color: item.color, fontWeight: '800' }]}
                        >
                          {item.label}
                        </Text>
                        {on ? <Ionicons name="checkmark-circle" size={18} color={item.color} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              <Btn
                title="CONFIRM & RESOLVE INCIDENT"
                onPress={submitResolveWithClassification}
                color={C.green}
                loading={busy}
                disabled={!selectedClassification}
                icon={<Ionicons name="checkmark-done" size={18} color="#fff" />}
              />

              <Btn
                title="Cancel"
                onPress={() => setResolveModalOpen(false)}
                outline
                color={C.sub}
                small
                style={{ marginTop: 8 }}
              />
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.cardSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.8,
    marginTop: 18,
    marginBottom: 8,
  },
  statusBanner: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  statusIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  statusBannerLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.5,
  },
  statusBannerTitle: {
    fontSize: 16,
    fontWeight: '900',
    marginTop: 1,
  },
  card: {
    padding: 14,
    borderRadius: 16,
  },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: C.cardSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.5,
  },
  locText: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  noGpsText: {
    color: C.sub,
    fontSize: 12,
    marginTop: 4,
  },
  studentName: {
    fontSize: 16,
    fontWeight: '800',
    color: C.text,
  },
  studentMeta: {
    fontSize: 13,
    color: C.sub,
    marginTop: 2,
  },
  noteText: {
    fontSize: 14,
    color: C.text,
    lineHeight: 20,
  },
  responderNameText: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  responderSubText: {
    fontSize: 12,
    color: C.sub,
  },
  actionDeck: {
    marginTop: 6,
  },
  langBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 10,
  },
  langBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.forest,
  },
  originalBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
  },
  originalBoxText: {
    fontSize: 13,
    color: C.sub,
    fontStyle: 'italic',
    marginTop: 3,
    lineHeight: 19,
  },
  resolveOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  resolveCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    ...SHADOWS.lg,
  },
  resolveTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
  },
  resolveSub: {
    fontSize: 12,
    color: C.sub,
    marginTop: 4,
    marginBottom: 14,
    lineHeight: 17,
  },
  classGrid: {
    gap: 8,
    marginBottom: 14,
  },
  classOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.border,
    backgroundColor: '#fff',
  },
  classOptionLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  backupAlertTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#B91C1C',
  },
  backupAlertMeta: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },
  backupAlertMsg: {
    fontSize: 13,
    color: C.text,
    fontStyle: 'italic',
    marginTop: 5,
  },
  backupTeamWrap: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
  },
  backupMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  backupMemberText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
  },
});
