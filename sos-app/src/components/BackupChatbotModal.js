import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { Btn } from '../ui';
import { C, SHADOWS, TOP } from '../theme';

const QUICK_PROMPTS = [
  'Need general backup responders now',
  'Request security backup at scene',
  'Need medical assistance & first aid',
  'Need fire & rescue support',
];

export default function BackupChatbotModal({ visible, report, onClose, onBackupDispatched }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [dispatchingId, setDispatchingId] = useState(null);
  const [dispatchedMsgIds, setDispatchedMsgIds] = useState({});
  const [responderInfo, setResponderInfo] = useState(null);
  const scrollRef = useRef(null);

  const emergencyLoc =
    report?.confirmedLocation || report?.locationText || 'Reported Emergency Location';

  useEffect(() => {
    if (visible && report) {
      setMessages([
        {
          id: 'welcome',
          role: 'bot',
          text: `Backup Assistant ready for Case #${report.id} at ${emergencyLoc}. Describe what assistance you need or tap a quick request below to notify available responders.`,
          suggestedBackup: null,
        },
      ]);
      setInput('');
      setSendingChat(false);
      setDispatchingId(null);
      setDispatchedMsgIds({});
      setResponderInfo(null);
    }
  }, [visible, report?.id, emergencyLoc]);

  const sendMessage = async (textOverride = null) => {
    const clean = String(textOverride !== null ? textOverride : input).trim();
    if (!clean || sendingChat || !report) return;

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: clean };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (textOverride === null) setInput('');
    setSendingChat(true);

    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await api.post(`/api/reports/${report.id}/backup-chat`, {
        message: clean,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
      });
      if (res.availableResponders) {
        setResponderInfo(res.availableResponders);
      }
      const botMsg = {
        id: `b-${Date.now()}`,
        role: 'bot',
        text: res.reply || 'Ready to notify available campus responders.',
        suggestedBackup: res.readyToSendBackup ? res.suggestedBackup : null,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'bot',
          text: `Connection issue (${e.message}), but you can still send an immediate backup alert directly below.`,
          suggestedBackup: {
            supportType: 'General Backup',
            urgency: 'HIGH',
            location: emergencyLoc,
            message: clean.slice(0, 180),
          },
        },
      ]);
    } finally {
      setSendingChat(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const dispatchBackup = async (msgId, suggestion) => {
    if (!report || dispatchingId) return;
    setDispatchingId(msgId);
    try {
      const res = await api.post(`/api/reports/${report.id}/backup-request`, {
        supportType: suggestion.supportType || 'General Backup',
        urgency: suggestion.urgency || 'HIGH',
        location: suggestion.location || emergencyLoc,
        message: suggestion.message || 'Additional responder backup requested.',
      });
      setDispatchedMsgIds((prev) => ({ ...prev, [msgId]: true }));
      if (res.report && onBackupDispatched) {
        onBackupDispatched(res.report);
      }
      const countText =
        res.notifiedResponders > 0
          ? `${res.notifiedResponders} responder(s)`
          : 'available campus responders';
      setMessages((prev) => [
        ...prev,
        {
          id: `sent-${Date.now()}`,
          role: 'bot',
          text: `Backup alert sent to ${countText} for ${suggestion.location || emergencyLoc}. You will be notified live when a responder accepts.`,
          suggestedBackup: null,
        },
      ]);
    } catch (e) {
      Alert.alert('Backup Request Failed', e.message);
    } finally {
      setDispatchingId(null);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  if (!report) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: C.bg }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Top Bar */}
        <View style={s.header}>
          <View style={s.botAvatar}>
            <Ionicons name="chatbubbles" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.headerTitle}>Backup Assistance Chatbot</Text>
            <Text style={s.headerSub} numberOfLines={1}>
              Case #{report.id} • {emergencyLoc}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Ionicons name="close" size={20} color={C.text} />
          </TouchableOpacity>
        </View>

        {/* Availability Strip */}
        <View style={s.infoStrip}>
          <Ionicons name="radio-outline" size={14} color={C.forest} style={{ marginRight: 6 }} />
          <Text style={s.infoStripText} numberOfLines={1}>
            {responderInfo
              ? `${responderInfo.onlineCount} other responder(s) online • ${responderInfo.totalOtherResponders} total registered`
              : 'Connected to IWatch Responder Dispatch Network'}
          </Text>
        </View>

        {/* Chat History */}
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={s.chatList}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map((m) => {
            const isUser = m.role === 'user';
            const alreadySent = Boolean(dispatchedMsgIds[m.id]);
            return (
              <View key={m.id} style={[s.msgWrap, isUser ? s.msgWrapUser : s.msgWrapBot]}>
                <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleBot]}>
                  {!isUser ? (
                    <Text style={s.botLabel}>IWATCH DISPATCH BOT</Text>
                  ) : null}
                  <Text style={[s.msgText, isUser && { color: '#fff' }]}>{m.text}</Text>

                  {m.suggestedBackup ? (
                    <View style={s.actionCard}>
                      <View style={s.actionHeader}>
                        <Text style={s.actionBadgeText}>
                          {m.suggestedBackup.urgency} • {m.suggestedBackup.supportType.toUpperCase()}
                        </Text>
                      </View>
                      <Text style={s.actionLocText}>
                        Location: {m.suggestedBackup.location}
                      </Text>
                      <Btn
                        title={alreadySent ? 'BACKUP ALERT SENT' : 'SEND BACKUP ALERT NOW'}
                        onPress={() => dispatchBackup(m.id, m.suggestedBackup)}
                        color={alreadySent ? C.green : C.red}
                        disabled={alreadySent || Boolean(dispatchingId)}
                        loading={dispatchingId === m.id}
                        small
                        icon={
                          <Ionicons
                            name={alreadySent ? 'checkmark-circle' : 'megaphone'}
                            size={15}
                            color="#fff"
                          />
                        }
                        style={{ marginTop: 8 }}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}

          {sendingChat ? (
            <View style={[s.msgWrap, s.msgWrapBot]}>
              <View style={[s.bubble, s.bubbleBot, { flexDirection: 'row', alignItems: 'center' }]}>
                <ActivityIndicator size="small" color={C.forest} style={{ marginRight: 8 }} />
                <Text style={{ fontSize: 12, color: C.sub, fontWeight: '600' }}>
                  Checking responder availability...
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {/* Quick Prompts */}
        <View style={s.quickWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickRow}>
            {QUICK_PROMPTS.map((q) => (
              <TouchableOpacity
                key={q}
                activeOpacity={0.75}
                onPress={() => sendMessage(q)}
                disabled={sendingChat}
                style={s.quickChip}
              >
                <Ionicons name="flash-outline" size={12} color={C.forest} style={{ marginRight: 4 }} />
                <Text style={s.quickChipText}>{q}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Input Composer */}
        <View style={s.inputBar}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask for backup (e.g. Need 2 responders at Library)..."
            placeholderTextColor={C.muted}
            style={s.textInput}
            multiline
            maxLength={300}
          />
          <TouchableOpacity
            onPress={() => sendMessage(null)}
            disabled={!input.trim() || sendingChat}
            style={[s.sendBtn, (!input.trim() || sendingChat) && { opacity: 0.45 }]}
          >
            <Ionicons name="send" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: {
    paddingTop: TOP,
    paddingBottom: 12,
    paddingHorizontal: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  botAvatar: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: C.text,
  },
  headerSub: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.cardSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderBottomWidth: 1,
    borderBottomColor: C.forestBorder,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  infoStripText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: C.forest,
  },
  chatList: {
    padding: 16,
    paddingBottom: 20,
  },
  msgWrap: {
    marginBottom: 12,
    flexDirection: 'row',
  },
  msgWrapUser: {
    justifyContent: 'flex-end',
  },
  msgWrapBot: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 16,
    padding: 12,
  },
  bubbleUser: {
    backgroundColor: C.forest,
    borderBottomRightRadius: 4,
  },
  bubbleBot: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.border,
    borderBottomLeftRadius: 4,
    ...SHADOWS.sm,
  },
  botLabel: {
    fontSize: 9.5,
    fontWeight: '900',
    color: C.forest,
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  msgText: {
    fontSize: 13.5,
    color: C.text,
    lineHeight: 19,
    fontWeight: '500',
  },
  actionCard: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
  },
  actionHeader: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEE2E2',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 4,
  },
  actionBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#B91C1C',
    letterSpacing: 0.4,
  },
  actionLocText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textSecondary,
  },
  quickWrap: {
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingVertical: 8,
  },
  quickRow: {
    paddingHorizontal: 12,
    gap: 8,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  quickChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: C.forest,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    borderTopWidth: 1,
    borderTopColor: C.border,
    gap: 8,
  },
  textInput: {
    flex: 1,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxHeight: 90,
    fontSize: 13.5,
    color: C.text,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
