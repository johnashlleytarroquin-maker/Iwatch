import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar, Btn } from '../ui';
import { ACTIVE, C, SHADOWS, fmtTime } from '../theme';
import { smoothLayout, useKeyboard, useResponsive } from '../responsive';

export default function ResponderGroupChat({
  activeReports = [],
  prefillReport = null,
  onClearPrefill,
  onReportUpdated,
  onOpenReport,
}) {
  const { user, socket } = useAuth();
  const { isSmallPhone, padH } = useResponsive();
  const { keyboardVisible, keyboardHeight } = useKeyboard();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [onlineResponders, setOnlineResponders] = useState([]);
  const [onlineAdmins, setOnlineAdmins] = useState([]);
  const [totalResponders, setTotalResponders] = useState(0);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [backupMode, setBackupMode] = useState(false);
  const [urgency, setUrgency] = useState('CRITICAL');
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [backupLocation, setBackupLocation] = useState('');
  const [acceptingReportId, setAcceptingReportId] = useState(null);
  const [androidNeedsFallbackPad, setAndroidNeedsFallbackPad] = useState(false);

  const baseHeightRef = useRef(0);
  const scrollRef = useRef(null);

  const loadMessages = useCallback(async () => {
    try {
      const data = await api.get('/api/responder-chat');
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setOnlineResponders(Array.isArray(data.onlineResponders) ? data.onlineResponders : []);
      setOnlineAdmins(Array.isArray(data.onlineAdmins) ? data.onlineAdmins : []);
      setTotalResponders(data.totalResponders || 0);
    } catch {
      // keep existing messages
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Apply prefilled report when responder taps "Request Backup in Group Chat" from ReportDetail
  useEffect(() => {
    if (prefillReport) {
      setBackupMode(true);
      setSelectedReportId(prefillReport.id);
      setBackupLocation(
        prefillReport.confirmedLocation ||
          prefillReport.locationText ||
          'Reported Emergency Location'
      );
      setUrgency('CRITICAL');
      if (onClearPrefill) onClearPrefill();
    }
  }, [prefillReport, onClearPrefill]);

  // Real-time Group Chat & Responder Presence listeners
  useEffect(() => {
    if (!socket) return undefined;

    const onGcMessage = (msg) => {
      if (!msg?.id) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    };

    const onPresence = (data) => {
      if (Array.isArray(data?.onlineResponders)) {
        setOnlineResponders(data.onlineResponders);
      }
      if (Array.isArray(data?.onlineAdmins)) {
        setOnlineAdmins(data.onlineAdmins);
      }
    };

    socket.on('gc:message', onGcMessage);
    socket.on('presence:update', onPresence);
    socket.on('connect', loadMessages);
    return () => {
      socket.off('gc:message', onGcMessage);
      socket.off('presence:update', onPresence);
      socket.off('connect', loadMessages);
    };
  }, [socket, loadMessages]);

  useEffect(() => {
    if (!loading && messages.length > 0) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 120);
    }
  }, [loading, messages.length]);

  useEffect(() => {
    if (keyboardVisible) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 140);
    } else {
      setAndroidNeedsFallbackPad(false);
    }
  }, [keyboardVisible]);

  const handleContainerLayout = (e) => {
    const h = e?.nativeEvent?.layout?.height || 0;
    if (!keyboardVisible) {
      if (h > baseHeightRef.current) baseHeightRef.current = h;
      return;
    }
    if (Platform.OS === 'android' && baseHeightRef.current > 0) {
      // If MainActivity IME insets already shrunk container, delta is large -> no extra JS pad needed.
      const shrunk = baseHeightRef.current - h;
      setAndroidNeedsFallbackPad(shrunk < Math.min(keyboardHeight * 0.35, 80));
    }
  };

  // Accessible to authorized responders and Admin ("Sir Dela Cruz")
  const isStaff = user?.role === 'responder' || user?.role === 'admin';
  if (!isStaff) {
    return (
      <View style={s.restrictedBox}>
        <Ionicons name="lock-closed" size={34} color={C.red} />
        <Text style={s.restrictedTitle}>Authorized Responders &amp; Admin Only</Text>
        <Text style={s.restrictedSub}>
          This group chat channel is restricted to verified responders and the administrator.
        </Text>
      </View>
    );
  }
  const isAdminUser = user?.role === 'admin';
  const totalOnlineStaff = onlineResponders.length + onlineAdmins.length;

  const pickActiveReport = (r) => {
    if (!r) {
      setSelectedReportId(null);
      return;
    }
    setSelectedReportId(r.id);
    setBackupLocation(r.confirmedLocation || r.locationText || '');
  };

  const sendMessage = async () => {
    const clean = text.trim();
    if (!clean && !backupMode) return;
    setSending(true);
    try {
      const payload = {
        message: clean,
        messageType: backupMode ? 'backup_request' : 'text',
        reportId: backupMode ? selectedReportId : null,
        backupLocation: backupMode ? backupLocation.trim() || null : null,
        urgency: backupMode ? urgency : null,
      };
      const res = await api.post('/api/responder-chat', payload);
      if (res?.chatMessage) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.chatMessage.id) ? prev : [...prev, res.chatMessage]
        );
      }
      setText('');
      if (backupMode) {
        setBackupMode(false);
        setSelectedReportId(null);
        setBackupLocation('');
      }
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      Alert.alert('Message Not Sent', e.message);
    } finally {
      setSending(false);
    }
  };

  const acceptBackupFromChat = async (reportId) => {
    if (!reportId || acceptingReportId) return;
    setAcceptingReportId(reportId);
    try {
      const { report: updated } = await api.post(`/api/reports/${reportId}/backup-respond`, {});
      if (updated && onReportUpdated) onReportUpdated(updated);
      Alert.alert(
        'Backup Confirmed',
        `Your response for Case #${reportId} has been shared in the Responder Group Chat.`
      );
    } catch (e) {
      Alert.alert('Could Not Confirm Backup', e.message);
    } finally {
      setAcceptingReportId(null);
    }
  };

  return (
    <KeyboardAvoidingView
      onLayout={handleContainerLayout}
      style={[
        { flex: 1, backgroundColor: C.bg },
        Platform.OS === 'android' && keyboardVisible && androidNeedsFallbackPad
          ? { paddingBottom: keyboardHeight }
          : null,
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Authorized Responder Channel Status Bar */}
      <View style={[s.channelBar, { paddingHorizontal: padH }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <View style={s.channelLockBadge}>
            <Ionicons name="shield-checkmark" size={14} color={C.forest} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.channelTitle} numberOfLines={1}>
              Responder Group Chat (GC)
            </Text>
            <Text style={s.channelSub} numberOfLines={1}>
              {totalOnlineStaff} Online • {totalResponders} Responder(s) + Admin
              {isAdminUser ? ' • You: Sir Dela Cruz' : ''}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            smoothLayout();
            setBackupMode((prev) => !prev);
            if (!backupMode && activeReports.length > 0 && !selectedReportId) {
              pickActiveReport(activeReports[0]);
            }
          }}
          style={[s.backupToggleBtn, backupMode && s.backupToggleBtnActive]}
        >
          <Ionicons
            name="megaphone"
            size={14}
            color={backupMode ? '#fff' : C.red}
            style={{ marginRight: 4 }}
          />
          <Text style={[s.backupToggleText, backupMode && { color: '#fff' }]}>
            {backupMode ? 'Cancel Backup' : isSmallPhone ? 'Backup' : 'Request Backup'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Message Feed */}
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={[s.chatScroll, { paddingHorizontal: padH }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={loadMessages} tintColor={C.forest} />
        }
      >
        {loading ? (
          <View style={s.emptyWrap}>
            <ActivityIndicator size="large" color={C.forest} />
            <Text style={s.emptySub}>Loading responder group chat...</Text>
          </View>
        ) : messages.length === 0 ? (
          <View style={s.emptyWrap}>
            <View style={s.emptyIconCircle}>
              <Ionicons name="chatbubbles-outline" size={34} color={C.forest} />
            </View>
            <Text style={s.emptyTitle}>Responder Group Chat</Text>
            <Text style={s.emptySub}>
              Coordinate with fellow authorized responders or send a Backup Request when handling an emergency.
            </Text>
          </View>
        ) : (
          messages.map((m) => {
            const isMine = m.senderId === user?.id;
            const isBackup = m.messageType === 'backup_request';
            const isAdminMsg = m.senderRole === 'admin' || m.senderName === 'Sir Dela Cruz';
            const displayName = isAdminMsg ? 'Sir Dela Cruz' : m.senderName;
            const linkedActive = activeReports.find((r) => r.id === m.reportId && ACTIVE.includes(r.status));
            const alreadyJoined = linkedActive?.backupResponders?.some((b) => b.id === user?.id);

            return (
              <View key={m.id} style={[s.msgRow, isMine ? s.msgRowMine : s.msgRowOther]}>
                {!isMine ? (
                  <Avatar
                    uri={m.senderAvatar}
                    name={displayName}
                    size="sm"
                    color={isBackup ? C.red : isAdminMsg ? C.goldDark : C.forest}
                    style={{ marginRight: 8, marginTop: 2 }}
                  />
                ) : null}

                <View
                  style={[
                    s.bubble,
                    isBackup
                      ? s.bubbleBackup
                      : isMine
                        ? s.bubbleMine
                        : s.bubbleOther,
                  ]}
                >
                  {/* Sender Name & Timestamp */}
                  <View style={s.bubbleMetaRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 5 }}>
                      <Text
                        style={[
                          s.senderName,
                          isBackup ? { color: '#991B1B' } : isMine ? { color: '#DCFCE7' } : { color: C.forest },
                        ]}
                        numberOfLines={1}
                      >
                        {isMine ? `${displayName} (You)` : displayName}
                      </Text>
                      {isAdminMsg ? (
                        <View style={[s.adminRolePill, isMine && s.adminRolePillMine]}>
                          <Text style={[s.adminRolePillText, isMine && { color: '#0E2012' }]}>ADMIN</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        s.timestampText,
                        isBackup ? { color: '#B91C1C' } : isMine ? { color: '#BBF7D0' } : { color: C.muted },
                      ]}
                    >
                      {fmtTime(m.createdAt)}
                    </Text>
                  </View>

                  {isBackup ? (
                    <View style={s.backupPill}>
                      <Ionicons name="warning" size={12} color="#fff" style={{ marginRight: 4 }} />
                      <Text style={s.backupPillText}>
                        BACKUP REQUEST ({m.urgency || 'HIGH'})
                        {m.reportId ? ` • CASE #${m.reportId}` : ''}
                      </Text>
                    </View>
                  ) : null}

                  {isBackup && m.backupLocation ? (
                    <View style={s.backupLocLine}>
                      <Ionicons name="location" size={13} color="#DC2626" style={{ marginRight: 4 }} />
                      <Text style={s.backupLocText}>{m.backupLocation}</Text>
                    </View>
                  ) : null}

                  <Text
                    style={[
                      s.messageBody,
                      isBackup ? { color: '#7F1D1D', fontWeight: '700' } : isMine && { color: '#fff' },
                    ]}
                  >
                    {m.message}
                  </Text>

                  {/* Backup Coordination Actions inside the GC bubble */}
                  {isBackup && m.reportId ? (
                    <View style={s.backupActionsRow}>
                      {!isMine && !isAdminUser && linkedActive && !alreadyJoined ? (
                        <Btn
                          title="I'M RESPONDING (BACKUP)"
                          onPress={() => acceptBackupFromChat(m.reportId)}
                          color={C.red}
                          small
                          loading={acceptingReportId === m.reportId}
                          icon={<Ionicons name="shield-checkmark" size={14} color="#fff" />}
                          style={{ marginTop: 8 }}
                        />
                      ) : alreadyJoined ? (
                        <View style={s.joinedBadge}>
                          <Ionicons name="checkmark-circle" size={14} color={C.green} style={{ marginRight: 4 }} />
                          <Text style={s.joinedText}>You are responding as backup</Text>
                        </View>
                      ) : null}

                      {onOpenReport ? (
                        <TouchableOpacity
                          onPress={() => onOpenReport(m.reportId)}
                          style={s.viewCaseBtn}
                        >
                          <Text style={s.viewCaseText}>Open Case #{m.reportId}</Text>
                          <Ionicons name="chevron-forward" size={13} color={C.forest} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Structured Backup Request Drawer (when Request Backup is active) */}
      {backupMode ? (
        <View style={[s.backupDrawer, { paddingHorizontal: padH }]}>
          <View style={s.backupDrawerHeader}>
            <Text style={s.backupDrawerTitle}>SEND BACKUP REQUEST TO ALL RESPONDERS</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['HIGH', 'CRITICAL'].map((lvl) => (
                <TouchableOpacity
                  key={lvl}
                  onPress={() => setUrgency(lvl)}
                  style={[s.urgencyChip, urgency === lvl && s.urgencyChipActive]}
                >
                  <Text style={[s.urgencyText, urgency === lvl && { color: '#fff' }]}>{lvl}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {activeReports.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.caseChipRow}
            >
              {activeReports.map((r) => {
                const on = selectedReportId === r.id;
                return (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => pickActiveReport(r)}
                    style={[s.caseChip, on && s.caseChipActive]}
                  >
                    <Text style={[s.caseChipText, on && { color: '#fff' }]}>
                      Case #{r.id}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => pickActiveReport(null)}
                style={[s.caseChip, selectedReportId === null && s.caseChipActive]}
              >
                <Text style={[s.caseChipText, selectedReportId === null && { color: '#fff' }]}>
                  General Location
                </Text>
              </TouchableOpacity>
            </ScrollView>
          ) : null}

          <TextInput
            value={backupLocation}
            onChangeText={setBackupLocation}
            placeholder="Emergency location (e.g. Science Building, 2nd Floor)"
            placeholderTextColor={C.muted}
            style={s.backupLocInput}
            maxLength={200}
          />
        </View>
      ) : null}

      {/* Message Input Bar */}
      <View style={[s.composerBar, { paddingHorizontal: padH }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={
            backupMode
              ? 'Describe backup needed (optional or add details)...'
              : 'Message authorized responders...'
          }
          placeholderTextColor={C.muted}
          style={s.input}
          multiline
          maxLength={600}
        />
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={sendMessage}
          disabled={sending || (!text.trim() && !backupMode)}
          style={[
            s.sendBtn,
            backupMode && { backgroundColor: C.red },
            (sending || (!text.trim() && !backupMode)) && { opacity: 0.45 },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name={backupMode ? 'megaphone' : 'send'} size={18} color="#fff" />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  restrictedBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  restrictedTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: C.text,
    marginTop: 10,
  },
  restrictedSub: {
    fontSize: 13,
    color: C.sub,
    textAlign: 'center',
    marginTop: 4,
  },
  channelBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    paddingVertical: 10,
    gap: 8,
  },
  channelLockBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: C.forestBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    flexShrink: 0,
  },
  channelTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: C.text,
  },
  channelSub: {
    fontSize: 11,
    fontWeight: '600',
    color: C.forest,
  },
  backupToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1.2,
    borderColor: '#FCA5A5',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexShrink: 0,
  },
  backupToggleBtnActive: {
    backgroundColor: C.red,
    borderColor: C.red,
  },
  backupToggleText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: C.red,
  },
  chatScroll: {
    paddingVertical: 14,
    paddingBottom: 20,
    flexGrow: 1,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: C.forestBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: C.text,
  },
  emptySub: {
    fontSize: 12.5,
    color: C.sub,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  msgRow: {
    flexDirection: 'row',
    marginBottom: 12,
    alignItems: 'flex-start',
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 16,
    padding: 12,
  },
  bubbleMine: {
    backgroundColor: C.forest,
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.border,
    borderBottomLeftRadius: 4,
    ...SHADOWS.sm,
  },
  bubbleBackup: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    ...SHADOWS.sm,
  },
  bubbleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 4,
  },
  senderName: {
    fontSize: 11.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  adminRolePill: {
    backgroundColor: C.goldBg,
    borderWidth: 1,
    borderColor: C.gold,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  adminRolePillMine: {
    backgroundColor: C.gold,
    borderColor: '#fff',
  },
  adminRolePillText: {
    fontSize: 9,
    fontWeight: '900',
    color: C.goldDark,
    letterSpacing: 0.4,
  },
  timestampText: {
    fontSize: 10,
    fontWeight: '600',
    flexShrink: 0,
  },
  backupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: C.red,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginBottom: 6,
  },
  backupPillText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#fff',
    letterSpacing: 0.4,
  },
  backupLocLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  backupLocText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: '#991B1B',
  },
  messageBody: {
    fontSize: 14,
    color: C.text,
    lineHeight: 20,
  },
  backupActionsRow: {
    marginTop: 6,
  },
  joinedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  joinedText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: C.green,
  },
  viewCaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 4,
  },
  viewCaseText: {
    fontSize: 12,
    fontWeight: '800',
    color: C.forest,
    marginRight: 2,
  },
  backupDrawer: {
    backgroundColor: '#FFF5F5',
    borderTopWidth: 1,
    borderTopColor: '#FCA5A5',
    paddingTop: 10,
    paddingBottom: 8,
  },
  backupDrawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  backupDrawerTitle: {
    fontSize: 10,
    fontWeight: '900',
    color: '#991B1B',
    letterSpacing: 0.5,
  },
  urgencyChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  urgencyChipActive: {
    backgroundColor: C.red,
    borderColor: C.red,
  },
  urgencyText: {
    fontSize: 10,
    fontWeight: '900',
    color: C.red,
  },
  caseChipRow: {
    gap: 6,
    paddingBottom: 8,
  },
  caseChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.border,
  },
  caseChipActive: {
    backgroundColor: C.forest,
    borderColor: C.forest,
  },
  caseChipText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: C.text,
  },
  backupLocInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: C.text,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingVertical: 8,
    gap: 8,
  },
  input: {
    flex: 1,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxHeight: 90,
    minHeight: 40,
    fontSize: 14,
    color: C.text,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
