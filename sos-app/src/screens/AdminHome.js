import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { api, getToken } from '../api';
import { API_URL } from '../config';
import { useAuth } from '../auth';
import { useReports } from '../useReports';
import { useResponsive, useKeyboard } from '../responsive';
import { Avatar, Badge, Btn, Card, Chip, Empty, FadeSlideView, Field, Header, TabBar } from '../ui';
import {
  ACTIVE,
  C,
  SHADOWS,
  STATUS,
  cleanLocationLabel,
  fmtTime,
  reportClassificationInfo,
  roleDisplay,
  timeAgo,
} from '../theme';
import AlertModal from '../components/AlertModal';
import EmergencyContactsSection from '../components/EmergencyContactsSection';
import ResponderGroupChat from '../components/ResponderGroupChat';
import ReportDetail from '../components/ReportDetail';
import ReportList, { sortActive } from '../components/ReportList';

export default function AdminHome() {
  const { user, logout, socket } = useAuth();
  const { keyboardVisible } = useKeyboard();
  const { reports, loading, reload, patch, alertReport, dismissAlert, gcUnread, clearGcUnread } = useReports();
  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [approvalsRefreshKey, setApprovalsRefreshKey] = useState(0);

  const loadStats = useCallback(async () => {
    try {
      setStats(await api.get('/api/admin/stats'));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadStats();
    const t = setInterval(loadStats, 30000);
    return () => clearInterval(t);
  }, [loadStats]);

  useEffect(() => {
    if (!socket) return undefined;
    socket.on('user:pending', loadStats);
    socket.on('report:new', loadStats);
    socket.on('report:update', loadStats);
    socket.on('presence:update', (data) => {
      if (data) {
        setStats((prev) => ({
          ...prev,
          responders: data.activeResponders,
          students: data.activeStudents,
          activeUsers: data.activeUsers,
        }));
      }
    });
    return () => {
      socket.off('user:pending', loadStats);
      socket.off('report:new', loadStats);
      socket.off('report:update', loadStats);
      socket.off('presence:update');
    };
  }, [socket, loadStats]);

  useEffect(() => {
    if (tab === 'gc' && gcUnread > 0) {
      clearGcUnread();
    }
  }, [tab, gcUnread, clearGcUnread]);

  const active = sortActive(reports.filter((r) => ACTIVE.includes(r.status)));
  const selected = reports.find((r) => r.id === selectedId) || null;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Header
        title="Admin Console"
        subtitle={`${user.name} • System Administrator`}
        right={
          <TouchableOpacity
            onPress={logout}
            style={s.signOutBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="log-out-outline" size={16} color={C.redDark} style={{ marginRight: 5 }} />
            <Text style={{ color: C.redDark, fontWeight: '800', fontSize: 12.5 }}>Sign out</Text>
          </TouchableOpacity>
        }
      />

      <View style={{ flex: 1 }}>
        <FadeSlideView key={tab} style={{ flex: 1 }}>
          {tab === 'overview' && (
            <ReportList
              data={active}
              loading={loading}
              onRefresh={() => {
                reload();
                loadStats();
              }}
              onPress={(r) => setSelectedId(r.id)}
              empty="No active campus emergencies at this time."
              header={<Overview stats={stats} onOpenRegister={() => setRegisterModalOpen(true)} />}
            />
          )}
          {tab === 'approvals' && (
            <Approvals
              onChanged={loadStats}
              onOpenRegister={() => setRegisterModalOpen(true)}
              refreshTrigger={approvalsRefreshKey}
            />
          )}
          {tab === 'accounts' && <Accounts onChanged={loadStats} onOpenRegister={() => setRegisterModalOpen(true)} />}
          {tab === 'gc' && (
            <ResponderGroupChat
              activeReports={active}
              onReportUpdated={patch}
              onOpenReport={(rid) => setSelectedId(rid)}
            />
          )}
          {tab === 'history' && <History reports={reports} onRefreshReports={reload} />}
        </FadeSlideView>
      </View>

      {!keyboardVisible ? (
        <TabBar
          active={tab}
          onChange={(nextTab) => {
            setTab(nextTab);
            if (nextTab === 'gc') clearGcUnread();
          }}
          tabs={[
            { key: 'overview', label: 'Overview', badge: stats?.activeReports || 0 },
            { key: 'approvals', label: 'Approvals', badge: stats?.pendingResponders || 0 },
            { key: 'accounts', label: 'Accounts' },
            { key: 'gc', label: 'Group Chat', badge: gcUnread },
            { key: 'history', label: 'Audit Log' },
          ]}
        />
      ) : null}

      <ReportDetail report={selected} onClose={() => setSelectedId(null)} onChanged={patch} />
      <AlertModal
        report={alertReport}
        onDismiss={dismissAlert}
        onView={() => {
          setSelectedId(alertReport.id);
          setTab('overview');
          dismissAlert();
        }}
      />

      <RegisterResponderModal
        visible={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        onRegistered={() => {
          setRegisterModalOpen(false);
          loadStats();
          setApprovalsRefreshKey((k) => k + 1);
          setTab('approvals');
        }}
      />
    </View>
  );
}

function formatHandle(u) {
  if (u?.username) return `@${u.username}`;
  const em = String(u?.email || '');
  if (em.endsWith('@responders.iwatch.local') || em.endsWith('@users.iwatch.local')) {
    return `@${em.split('@')[0]}`;
  }
  return em;
}

// ---------------------------------------------------------------- Overview
function Overview({ stats, onOpenRegister }) {
  const { width } = useResponsive();
  const colWidth = width < 400 ? '50%' : '33.33%';
  const tiles = [
    { label: 'Active Dispatches', value: stats?.activeReports ?? 0, color: C.red, bg: C.redBg, icon: 'warning-outline' },
    { label: 'Online Responders', value: stats?.responders ?? 0, color: C.forest, bg: C.forestBg, icon: 'shield-checkmark' },
    { label: 'Active Users', value: stats?.activeUsers ?? 0, color: C.goldDark, bg: C.goldBg, icon: 'pulse' },
    { label: 'Reports Today', value: stats?.reportsToday ?? 0, color: C.forest, bg: C.forestBg, icon: 'today-outline' },
    { label: 'Pending Approval', value: stats?.pendingResponders ?? 0, color: C.goldDark, bg: C.goldBg, icon: 'hourglass-outline' },
    { label: 'Registered Accounts', value: (stats?.totalStudents || 0) + (stats?.totalResponders || 0), color: C.sub, bg: C.cardSubtle, icon: 'people-outline' },
  ];

  return (
    <View style={{ marginBottom: 10 }}>
      <View style={s.overviewHeroBanner}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.overviewHeroEyebrow}>SYSTEM OPERATIONS</Text>
          <Text style={s.overviewHeroTitle}>Campus Safety Command</Text>
          <Text style={s.overviewHeroSub}>
            Monitor live dispatches, approve personnel, and manage user accounts.
          </Text>
        </View>
        <View style={s.overviewHeroIcon}>
          <MaterialCommunityIcons name="shield-account" size={26} color={C.gold} />
        </View>
      </View>

      <View style={s.statsGrid}>
        {tiles.map((t) => (
          <View key={t.label} style={[s.statCol, { width: colWidth }]}>
            <View style={s.statCard}>
              <View style={s.statTopRow}>
                <View style={[s.statIconCircle, { backgroundColor: t.bg }]}>
                  <Ionicons name={t.icon} size={17} color={t.color} />
                </View>
                <Text style={[s.statNumber, { color: t.color }]}>
                  {stats ? t.value : '–'}
                </Text>
              </View>
              <Text style={s.statLabel} numberOfLines={1}>{t.label}</Text>
            </View>
          </View>
        ))}
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onOpenRegister}
        style={s.registerBannerBtn}
      >
        <View style={s.registerBannerIcon}>
          <Ionicons name="person-add" size={18} color="#fff" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.registerBannerTitle}>Register Authorized Responder</Text>
          <Text style={s.registerBannerSub} numberOfLines={1}>
            Create responder account (pending until approved)
          </Text>
        </View>
        <View style={s.registerArrowPill}>
          <Ionicons name="arrow-forward" size={15} color={C.forest} />
        </View>
      </TouchableOpacity>
      <EmergencyContactsSection
        title="EMERGENCY CONTACTS"
        subtitle="Direct dial local police, fire protection, and hospital hotlines"
        style={{ marginTop: 16, marginBottom: 6 }}
      />
      <Text style={s.sectionHeader}>LIVE EMERGENCY DISPATCHES</Text>
    </View>
  );
}

// --------------------------------------------------------------- Approvals
function Approvals({ onChanged, onOpenRegister, refreshTrigger = 0 }) {
  const { socket } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { users: list } = await api.get('/api/admin/users?status=pending');
      setUsers(list);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  useEffect(() => {
    if (!socket) return undefined;
    socket.on('user:pending', load);
    return () => socket.off('user:pending', load);
  }, [socket, load]);

  const act = async (u, status) => {
    try {
      await api.patch(`/api/admin/users/${u.id}`, { status });
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      onChanged();
    } catch (e) {
      Alert.alert('Action Failed', e.message);
    }
  };

  const confirmReject = (u) =>
    Alert.alert('Reject Registration?', `${u.name} will not be granted access to the responder portal.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => act(u, 'rejected') },
    ]);

  return (
    <FlatList
      data={users}
      keyExtractor={(u) => String(u.id)}
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.blue} />}
      ListHeaderComponent={
        <View style={{ marginBottom: 14 }}>
          <View style={s.tabIntroCard}>
            <View style={{ flex: 1 }}>
              <Text style={s.tabIntroTitle}>Pending Responder Approvals</Text>
              <Text style={s.tabIntroSub}>
                Review and approve authorized personnel before granting Responder Dashboard access.
              </Text>
            </View>
          </View>
          <Btn
            title="+ REGISTER RESPONDER PERSONNEL"
            onPress={onOpenRegister}
            color={C.forest}
            icon={<Ionicons name="person-add" size={17} color="#fff" />}
          />
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <ActivityIndicator size="large" color={C.blue} style={{ marginTop: 40 }} />
        ) : (
          <Empty icon="checkmark-done-circle-outline" text="All registrations reviewed." subtext="No pending responder approvals. Tap above to register new responder personnel." />
        )
      }
      renderItem={({ item: u }) => (
        <Card style={s.approvalCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
            <Avatar uri={u.avatar} name={u.name} size="md" style={{ marginRight: 10 }} />
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <Text style={s.userName} numberOfLines={1}>{u.name}</Text>
              <Text style={s.userEmail} numberOfLines={1}>
                {roleDisplay(u.role, true)} • {formatHandle(u)}
              </Text>
            </View>
            <Badge text="PENDING" color={C.amberDark} bg={C.amberBg} size="sm" />
          </View>

          <View style={s.accountMetaBox}>
            <View style={s.metaRow}>
              <Ionicons name="shield-outline" size={14} color={C.forest} style={{ marginRight: 6 }} />
              <Text style={[s.metaText, { flex: 1 }]}>
                Awaiting Official Responder Verification
              </Text>
            </View>
            {fmtTime(u.createdAt) ? (
              <View style={[s.metaRow, { marginTop: 4 }]}>
                <Ionicons name="calendar-outline" size={13} color={C.muted} style={{ marginRight: 6 }} />
                <Text style={s.timeAgoText}>Registered {fmtTime(u.createdAt)}</Text>
              </View>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', marginTop: 12, gap: 8 }}>
            <Btn
              title="Approve Responder"
              color={C.green}
              small
              icon={<Ionicons name="checkmark" size={16} color="#fff" />}
              onPress={() => act(u, 'approved')}
              style={{ flex: 1 }}
            />
            <Btn
              title="Reject"
              color={C.red}
              outline
              small
              icon={<Ionicons name="close" size={16} color={C.red} />}
              onPress={() => confirmReject(u)}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
      )}
    />
  );
}

// ---------------------------------------------------------------- Accounts
const STATUS_COLOR = { approved: C.green, pending: C.amber, rejected: C.red, disabled: C.gray };

function Accounts({ onChanged, onOpenRegister }) {
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [resetFor, setResetFor] = useState(null);
  const [pw, setPw] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = [];
      if (role) params.push(`role=${role}`);
      if (q.trim()) params.push(`q=${encodeURIComponent(q.trim())}`);
      const { users: list } = await api.get(`/api/admin/users${params.length ? '?' + params.join('&') : ''}`);
      setUsers(list);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [role, q]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  const setStatus = async (u, status) => {
    try {
      const { user: updated } = await api.patch(`/api/admin/users/${u.id}`, { status });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      onChanged();
    } catch (e) {
      Alert.alert('Status Update Failed', e.message);
    }
  };

  const confirmDisable = (u) =>
    Alert.alert('Disable Account?', `${u.name} will be immediately signed out and restricted from accessing the system.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disable', style: 'destructive', onPress: () => setStatus(u, 'disabled') },
    ]);

  const savePassword = async () => {
    setSaving(true);
    try {
      await api.post(`/api/admin/users/${resetFor.id}/reset-password`, { password: pw });
      Alert.alert('Password Reset Complete', `New credentials set for ${resetFor.name}.`);
      setResetFor(null);
      setPw('');
    } catch (e) {
      Alert.alert('Could Not Reset Password', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={s.filterPanel}>
        <View style={s.searchBar}>
          <Ionicons name="search" size={18} color={C.muted} style={{ marginRight: 8 }} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search by name, username, or phone"
            placeholderTextColor={C.muted}
            autoCapitalize="none"
            style={s.searchInput}
          />
          {q ? (
            <TouchableOpacity onPress={() => setQ('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color={C.sub} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 }}>
          <Chip label="All Accounts" selected={role === ''} onPress={() => setRole('')} color={C.forest} />
          <Chip label="Users" selected={role === 'student'} onPress={() => setRole('student')} color={C.forest} />
          <Chip label="Responders" selected={role === 'responder'} onPress={() => setRole('responder')} color={C.forest} />
        </View>
        {onOpenRegister ? (
          <Btn
            title="+ Register Responder Personnel"
            onPress={onOpenRegister}
            small
            color={C.forest}
            icon={<Ionicons name="person-add-outline" size={15} color="#fff" />}
            style={{ marginTop: 2 }}
          />
        ) : null}
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => String(u.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.blue} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={C.blue} style={{ marginTop: 40 }} />
          ) : (
            <Empty icon="people-outline" text="No accounts match filter criteria." />
          )
        }
        renderItem={({ item: u }) => {
          const roleText = roleDisplay(u.role, true);
          const joinedStr = fmtTime(u.createdAt);
          return (
            <Card style={s.accountCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Avatar uri={u.avatar} name={u.name} size="md" style={{ marginRight: 10 }} />
                <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={[s.userName, { flexShrink: 1 }]} numberOfLines={1}>{u.name}</Text>
                    {u.isOnline && (
                      <View style={s.onlinePill}>
                        <View style={s.onlineDotSmall} />
                        <Text style={s.onlinePillText}>ONLINE</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3, gap: 6 }}>
                    <View
                      style={[
                        s.roleTag,
                        u.role === 'responder'
                          ? { backgroundColor: '#DBEAFE', borderColor: '#BFDBFE' }
                          : { backgroundColor: C.forestBg, borderColor: C.forestBorder },
                      ]}
                    >
                      <Text
                        style={[
                          s.roleTagText,
                          u.role === 'responder' ? { color: '#1D4ED8' } : { color: C.forest },
                        ]}
                      >
                        {roleText}
                      </Text>
                    </View>
                    <Text style={[s.userEmail, { marginTop: 0, flexShrink: 1 }]} numberOfLines={1}>
                      {formatHandle(u)}
                    </Text>
                  </View>
                </View>
                <Badge text={u.status.toUpperCase()} color={STATUS_COLOR[u.status] || C.gray} size="sm" />
              </View>

              <View style={s.accountMetaBox}>
                {u.phone ? (
                  <View style={s.metaRow}>
                    <Ionicons name="call-outline" size={13} color={C.sub} style={{ marginRight: 6 }} />
                    <Text style={s.metaText}>{u.phone}</Text>
                  </View>
                ) : null}
                <View style={[s.metaRow, u.phone ? { marginTop: 4 } : { marginTop: 0 }]}>
                  <Ionicons name="calendar-outline" size={13} color={C.muted} style={{ marginRight: 6 }} />
                  <Text style={s.metaText}>
                    Joined {joinedStr || 'Recently'}
                  </Text>
                </View>
              </View>

              {u.role !== 'admin' && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  {u.status === 'approved' && (
                    <>
                      <Btn title="Disable" small outline color={C.red} onPress={() => confirmDisable(u)} style={{ flex: 1 }} />
                      <Btn title="Reset Password" small outline color={C.forest} onPress={() => setResetFor(u)} style={{ flex: 1 }} />
                    </>
                  )}
                  {u.status === 'disabled' && (
                    <Btn title="Re-enable Account" small color={C.green} onPress={() => setStatus(u, 'approved')} style={{ flex: 1 }} />
                  )}
                  {u.status === 'pending' && (
                    <>
                      <Btn title="Approve" small color={C.green} onPress={() => setStatus(u, 'approved')} style={{ flex: 1 }} />
                      <Btn title="Reject" small outline color={C.red} onPress={() => setStatus(u, 'rejected')} style={{ flex: 1 }} />
                    </>
                  )}
                  {u.status === 'rejected' && (
                    <Btn title="Approve Anyway" small color={C.green} onPress={() => setStatus(u, 'approved')} style={{ flex: 1 }} />
                  )}
                </View>
              )}
            </Card>
          );
        }}
      />

      {/* Password Reset Modal */}
      <Modal visible={!!resetFor} transparent animationType="fade" onRequestClose={() => setResetFor(null)}>
        <KeyboardAvoidingView
          style={s.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[s.resetCard, { maxWidth: 440, width: '100%', alignSelf: 'center' }]}>
            <Text style={s.resetTitle}>Reset Password</Text>
            <Text style={s.resetSub}>Setting new password for {resetFor?.name}</Text>
            <Field
              label="New Password (min. 6 characters)"
              value={pw}
              onChangeText={setPw}
              autoCapitalize="none"
              secureTextEntry
              placeholder="••••••••"
            />
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <Btn
                title="Cancel"
                outline
                color={C.sub}
                small
                onPress={() => {
                  setResetFor(null);
                  setPw('');
                }}
                style={{ flex: 1, marginRight: 8 }}
              />
              <Btn
                title="Save Password"
                small
                loading={saving}
                disabled={pw.length < 6}
                onPress={savePassword}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// ----------------------------------------------------------------- History (Audit Log)
const REPORT_VERB = {
  created: 'triggered SOS alert',
  acknowledged: 'acknowledged incident',
  on_the_way: 'is en route to',
  resolved: 'resolved & closed',
  cancelled: 'cancelled alert for',
  location_confirmed: 'confirmed emergency location for',
  backup_requested: 'requested backup assistance for',
  backup_accepted: 'responded as backup for',
};

const USER_TEXT = {
  register: (who) => `${who} registered a new account`,
  responder_registered: (who, d) => `${who} registered responder ${d}`,
  approved: (who, d) => `${who} approved ${d}`,
  enabled: (who, d) => `${who} re-enabled ${d}`,
  rejected: (who, d) => `${who} rejected ${d}`,
  disabled: (who, d) => `${who} disabled ${d}`,
  password_reset: (who, d) => `${who} reset password for ${d}`,
  profile_update: (who) => `${who} updated profile information`,
  seed_admin: () => 'System initialized default administrator account',
};

function sanitizeLogText(txt) {
  return String(txt || '')
    .replace(/\(student\)/gi, '(user)')
    .replace(/\[SNSU Campus:[^\]]*\]/gi, '')
    .replace(/\[Off-Campus:[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatAuditEvent(h) {
  const who = h.actorName || 'System';

  if (h.targetType === 'responder_gc') {
    let payload = {};
    try {
      payload = JSON.parse(h.details || '{}');
    } catch {}
    const poster = h.actorRole === 'admin' ? 'Sir Dela Cruz' : who;
    const isBackup = h.action === 'gc_backup_request';
    return {
      title: isBackup
        ? `${poster} sent a Backup Request in Group Chat`
        : `${poster} posted in Responder Group Chat`,
      detail: payload.message || (payload.backupLocation ? `Location: ${payload.backupLocation}` : ''),
      category: 'GROUP CHAT',
      icon: isBackup ? 'megaphone' : 'chatbubbles',
      color: isBackup ? C.red : C.forest,
      bg: isBackup ? C.redBg : C.forestBg,
    };
  }

  if (h.targetType === 'report') {
    const verb = REPORT_VERB[h.action] || h.action;
    const isUrgent = h.action === 'created' || h.action === 'backup_requested';
    const isDone = h.action === 'resolved';
    return {
      title: `${who} ${verb} Case #${h.targetId}`,
      detail: sanitizeLogText(h.details),
      category: 'INCIDENT',
      icon: isDone ? 'checkmark-circle' : isUrgent ? 'warning' : 'shield-checkmark',
      color: isDone ? C.green : isUrgent ? C.red : '#2563EB',
      bg: isDone ? C.greenBg : isUrgent ? C.redBg : '#EFF6FF',
    };
  }

  const fn = USER_TEXT[h.action];
  const title = fn ? fn(who, sanitizeLogText(h.details)) : `${who}: ${sanitizeLogText(h.action)}`;
  const isDanger = h.action === 'rejected' || h.action === 'disabled';
  return {
    title,
    detail: '',
    category: 'ACCOUNT',
    icon: isDanger ? 'close-circle' : 'person-circle',
    color: isDanger ? C.red : C.forest,
    bg: isDanger ? C.redBg : C.forestBg,
  };
}

function History({ reports = [], onRefreshReports }) {
  const [type, setType] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [printOpen, setPrintOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const apiType = type === 'user' || type === 'report' ? type : '';
      const { history } = await api.get(`/api/admin/history?limit=200${apiType ? `&type=${apiType}` : ''}`);
      const cleaned = (history || []).filter((h) => {
        if (h.targetType === 'username' || h.targetType === 'report_meta') return false;
        if (h.action === 'user_profile_meta' || h.action === 'report_meta_update') return false;
        if (type === 'user') return h.targetType === 'user';
        if (type === 'report') return h.targetType === 'report';
        if (type === 'responder_gc') return h.targetType === 'responder_gc';
        return true;
      });
      setRows(cleaned);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    setRows([]);
    setLoading(true);
    load();
  }, [load]);

  return (
    <View style={{ flex: 1 }}>
      {/* Printable Incident Reports Banner */}
      <View style={s.printBannerWrap}>
        <View style={s.printBannerCard}>
          <View style={s.printBannerIcon}>
            <Ionicons name="print" size={18} color="#fff" />
          </View>
          <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
            <Text style={s.printBannerTitle}>Printable Incident Reports</Text>
            <Text style={s.printBannerSub} numberOfLines={2}>
              Generate &amp; print formatted incident report table
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              if (onRefreshReports) onRefreshReports();
              setPrintOpen(true);
            }}
            style={s.printBannerBtn}
          >
            <Ionicons name="document-text-outline" size={14} color="#fff" style={{ marginRight: 5 }} />
            <Text style={s.printBannerBtnText}>Generate</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={s.auditFilterBar}>
        <Chip label="All Logs" selected={type === ''} onPress={() => setType('')} color={C.forest} />
        <Chip label="Users" selected={type === 'user'} onPress={() => setType('user')} color={C.forest} />
        <Chip label="Incidents" selected={type === 'report'} onPress={() => setType('report')} color={C.forest} />
        <Chip label="Group Chat" selected={type === 'responder_gc'} onPress={() => setType('responder_gc')} color={C.forest} />
      </View>
      <FlatList
        data={rows}
        keyExtractor={(h) => String(h.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.blue} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={C.blue} style={{ marginTop: 40 }} />
          ) : (
            <Empty icon="time-outline" text="No audit history recorded." />
          )
        }
        renderItem={({ item: h }) => {
          const ev = formatAuditEvent(h);
          const ts = fmtTime(h.createdAt);
          return (
            <Card style={s.historyCard}>
              <View style={s.historyRowInner}>
                <View style={[s.historyIconCircle, { backgroundColor: ev.bg }]}>
                  <Ionicons name={ev.icon} size={18} color={ev.color} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.historyTopRow}>
                    <View style={[s.historyCatPill, { backgroundColor: ev.bg }]}>
                      <Text style={[s.historyCatText, { color: ev.color }]}>{ev.category}</Text>
                    </View>
                    {ts ? <Text style={s.historyTime}>{ts}</Text> : null}
                  </View>
                  <Text style={s.historyDesc}>{ev.title}</Text>
                  {ev.detail ? (
                    <Text style={s.historyDetails}>{ev.detail}</Text>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        }}
      />

      <PrintableIncidentReportModal
        visible={printOpen}
        reports={reports}
        onClose={() => setPrintOpen(false)}
      />
    </View>
  );
}

// ----------------------------------------- Printable Incident Report Modal
function PrintableIncidentReportModal({ visible, reports = [], onClose }) {
  const { padH, topInset, modalBottomInset } = useResponsive();
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered = reports.filter((r) => {
    if (statusFilter === 'active') return ACTIVE.includes(r.status);
    if (statusFilter === 'resolved') return r.status === 'resolved';
    if (statusFilter === 'cancelled') return r.status === 'cancelled';
    return true;
  });

  const formatEmergencyType = (r) => {
    const info = reportClassificationInfo(r);
    return info.isPending ? 'Pending Classification' : info.label;
  };

  const formatStatus = (r) => STATUS[r.status]?.label || r.status;

  const openPrintView = async () => {
    const token = getToken();
    if (!token) {
      Alert.alert('Session Required', 'Please sign in again to generate a printable report.');
      return;
    }
    const url = `${API_URL}/api/admin/reports/print-view?token=${encodeURIComponent(token)}&status=${statusFilter}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to Open Print View', 'Please check your browser or network connection.');
    }
  };

  const shareTextReport = async () => {
    const lines = [
      'IWATCH INCIDENT REPORT SUMMARY',
      `Filter: ${statusFilter.toUpperCase()} | Total: ${filtered.length}`,
      `Generated: ${fmtTime(new Date())}`,
      '----------------------------------------',
      ...filtered.map((r, idx) => {
        const name = r.studentName || 'Unknown User';
        const type = formatEmergencyType(r);
        const loc = cleanLocationLabel(r, 'Campus Location');
        const st = formatStatus(r);
        const dt = fmtTime(r.createdAt) || '—';
        return `${idx + 1}. Name: ${name} | Type of Emergency: ${type} | Location: ${loc} | Status: ${st} | Date: ${dt}`;
      }),
    ];
    try {
      await Share.share({
        title: 'IWatch Incident Report',
        message: lines.join('\n'),
      });
    } catch {}
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[s.regHeader, { paddingTop: topInset, paddingHorizontal: padH }]}>
          <TouchableOpacity onPress={onClose} style={s.regCloseBtn}>
            <Ionicons name="close" size={22} color={C.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={s.regHeaderTitle}>PRINTABLE INCIDENT REPORT</Text>
            <Text style={s.regHeaderSub}>
              Official report table ({filtered.length} incident{filtered.length === 1 ? '' : 's'})
            </Text>
          </View>
        </View>

        <View style={[s.auditFilterBar, { paddingTop: 10 }]}>
          <Chip label="All" selected={statusFilter === 'all'} onPress={() => setStatusFilter('all')} color={C.forest} />
          <Chip label="Active" selected={statusFilter === 'active'} onPress={() => setStatusFilter('active')} color={C.forest} />
          <Chip label="Resolved" selected={statusFilter === 'resolved'} onPress={() => setStatusFilter('resolved')} color={C.forest} />
          <Chip label="Cancelled" selected={statusFilter === 'cancelled'} onPress={() => setStatusFilter('cancelled')} color={C.forest} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: padH, paddingBottom: 20 }}
        >
          <View style={s.tableSheet}>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={{ minWidth: 680 }}>
                <View style={s.tableHeaderRow}>
                  <Text style={[s.tableTh, { width: 130 }]}>Name</Text>
                  <Text style={[s.tableTh, { width: 145 }]}>Type of Emergency</Text>
                  <Text style={[s.tableTh, { width: 140 }]}>Location</Text>
                  <Text style={[s.tableTh, { width: 125 }]}>Status</Text>
                  <Text style={[s.tableTh, { width: 150 }]}>Date</Text>
                </View>

                {filtered.length === 0 ? (
                  <View style={s.tableEmptyRow}>
                    <Text style={s.tableEmptyText}>No incident reports match this filter.</Text>
                  </View>
                ) : (
                  filtered.map((r, idx) => {
                    const st = STATUS[r.status] || { label: r.status, color: C.sub };
                    return (
                      <View
                        key={r.id}
                        style={[s.tableDataRow, idx % 2 === 1 && s.tableDataRowAlt]}
                      >
                        <Text style={[s.tableTd, s.tableTdBold, { width: 130 }]}>
                          {r.studentName || 'Unknown User'}
                        </Text>
                        <Text style={[s.tableTd, { width: 145 }]}>
                          {formatEmergencyType(r)}
                        </Text>
                        <Text style={[s.tableTd, { width: 140 }]}>
                          {cleanLocationLabel(r, 'Campus Location')}
                        </Text>
                        <Text style={[s.tableTd, { width: 125, color: st.color, fontWeight: '800' }]}>
                          {st.label}
                        </Text>
                        <Text style={[s.tableTd, { width: 150 }]}>
                          {fmtTime(r.createdAt) || '—'}
                        </Text>
                      </View>
                    );
                  })
                )}
              </View>
            </ScrollView>
          </View>
        </ScrollView>

        <View style={[s.printFooterBar, { paddingHorizontal: padH, paddingBottom: Math.max(18, modalBottomInset + 10) }]}>
          <Btn
            title="Print / Save PDF"
            onPress={openPrintView}
            color={C.forest}
            icon={<Ionicons name="print" size={18} color="#fff" />}
            style={{ flex: 1 }}
          />
          <Btn
            title="Share"
            onPress={shareTextReport}
            outline
            color={C.forest}
            icon={<Ionicons name="share-outline" size={17} color={C.forest} />}
            style={{ paddingHorizontal: 16 }}
          />
        </View>
      </View>
    </Modal>
  );
}

// ----------------------------------------- Register Authorized Responder Modal
function RegisterResponderModal({ visible, onClose, onRegistered }) {
  const { padH, topInset, modalBottomInset } = useResponsive();
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const firstRef = useRef(null);
  const middleRef = useRef(null);
  const lastRef = useRef(null);
  const passRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setUsername('');
      setFirstName('');
      setMiddleName('');
      setLastName('');
      setPassword('');
      setSaving(false);
    }
  }, [visible]);

  const submit = async () => {
    const cleanUser = username.trim().toLowerCase();
    const cleanFirst = firstName.trim();
    const cleanMiddle = middleName.trim();
    const cleanLast = lastName.trim();

    if (cleanUser.length < 3) {
      Alert.alert('Username Required', 'Username must be at least 3 characters.');
      return;
    }
    if (!cleanFirst) {
      Alert.alert('First Name Required', 'Please enter the responder’s first name.');
      return;
    }
    if (!cleanMiddle) {
      Alert.alert('Middle Name Required', 'Please enter the responder’s middle name.');
      return;
    }
    if (!cleanLast) {
      Alert.alert('Last Name Required', 'Please enter the responder’s last name.');
      return;
    }
    if (password.length < 8) {
      Alert.alert('Password Too Short', 'Password must be at least 8 characters long.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.post('/api/admin/responders/register', {
        username: cleanUser,
        firstName: cleanFirst,
        middleName: cleanMiddle,
        lastName: cleanLast,
        password,
      });
      Alert.alert(
        'Responder Registered (Pending)',
        res.message || 'Account created as PENDING. Review and approve it in the Approvals tab to grant Responder Dashboard access.'
      );
      onRegistered(res.user);
    } catch (e) {
      if (e.status === 404) {
        Alert.alert(
          'Server Updating',
          'The responder registration endpoint is not live on the cloud server yet. Please wait 1–2 minutes for Render to finish deploying (or click "Manual Deploy → Deploy latest commit" on Render Dashboard) and try again.'
        );
      } else {
        Alert.alert('Registration Failed', e.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const formReady =
    username.trim().length >= 3 &&
    firstName.trim().length > 0 &&
    middleName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    password.length >= 8;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: C.bg }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[s.regHeader, { paddingTop: topInset, paddingHorizontal: padH }]}>
          <TouchableOpacity onPress={onClose} style={s.regCloseBtn}>
            <Ionicons name="close" size={22} color={C.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.regHeaderTitle}>REGISTER RESPONDER</Text>
            <Text style={s.regHeaderSub}>Authorized Campus Safety Personnel</Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView
          contentContainerStyle={{
            padding: padH,
            paddingBottom: modalBottomInset + 32,
            width: '100%',
            maxWidth: 520,
            alignSelf: 'center',
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.pendingNoticeCard}>
            <Ionicons name="time-outline" size={18} color="#B45309" style={{ marginRight: 8, marginTop: 1 }} />
            <Text style={s.pendingNoticeText}>
              Registered responder accounts remain PENDING until reviewed and approved by the Admin. Only admin-approved accounts can log in to the Responder Dashboard.
            </Text>
          </View>

          <View style={s.regFormCard}>
            <Field
              label="Username *"
              value={username}
              onChangeText={(t) => setUsername(t.replace(/[^a-zA-Z0-9_.-]/g, ''))}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="e.g. officer.juan"
              returnKeyType="next"
              onSubmitEditing={() => firstRef.current?.focus()}
            />
            <Field
              ref={firstRef}
              label="First Name *"
              value={firstName}
              onChangeText={setFirstName}
              placeholder="Enter first name"
              returnKeyType="next"
              onSubmitEditing={() => middleRef.current?.focus()}
            />
            <Field
              ref={middleRef}
              label="Middle Name *"
              value={middleName}
              onChangeText={setMiddleName}
              placeholder="Enter middle name"
              returnKeyType="next"
              onSubmitEditing={() => lastRef.current?.focus()}
            />
            <Field
              ref={lastRef}
              label="Last Name *"
              value={lastName}
              onChangeText={setLastName}
              placeholder="Enter last name"
              returnKeyType="next"
              onSubmitEditing={() => passRef.current?.focus()}
            />
            <Field
              ref={passRef}
              label="Password (Min. 8 characters) *"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="At least 8 characters"
              returnKeyType="done"
              onSubmitEditing={() => formReady && submit()}
            />

            <Btn
              title="REGISTER RESPONDER (PENDING REVIEW)"
              onPress={submit}
              color={C.forest}
              loading={saving}
              disabled={!formReady || saving}
              icon={<Ionicons name="person-add" size={18} color="#fff" />}
              style={{ marginTop: 6 }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  overviewHeroBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forest,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    gap: 12,
    ...SHADOWS.md,
  },
  overviewHeroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: C.goldLight,
    letterSpacing: 1,
  },
  overviewHeroTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#fff',
    marginTop: 2,
  },
  overviewHeroSub: {
    fontSize: 12,
    color: '#DCFCE7',
    marginTop: 3,
    lineHeight: 16,
  },
  overviewHeroIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIntroCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 12,
    ...SHADOWS.sm,
  },
  tabIntroTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: C.text,
  },
  tabIntroSub: {
    fontSize: 12,
    color: C.sub,
    marginTop: 2,
    lineHeight: 17,
  },
  filterPanel: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  auditFilterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.8,
    marginTop: 18,
    marginBottom: 8,
  },

  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  statCol: {
    width: '33.33%',
    padding: 4,
  },
  statCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  statTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  statIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statNumber: {
    fontSize: 22,
    fontWeight: '900',
  },
  statLabel: {
    fontSize: 11.5,
    color: C.sub,
    fontWeight: '700',
  },

  // Approvals & accounts
  approvalCard: {
    marginBottom: 12,
    padding: 14,
    borderRadius: 16,
  },
  accountCard: {
    marginBottom: 12,
    padding: 14,
    borderRadius: 16,
  },
  accountMetaBox: {
    backgroundColor: C.bg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: C.borderLight,
  },
  roleTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  roleTagText: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  userName: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  userEmail: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaText: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
  },
  timeAgoText: {
    fontSize: 11.5,
    color: C.sub,
    fontWeight: '600',
  },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderWidth: 1.5,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: C.text,
    paddingVertical: 8,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    padding: 24,
  },
  resetCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    ...SHADOWS.lg,
  },
  resetTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
  },
  resetSub: {
    fontSize: 13,
    color: C.sub,
    marginBottom: 14,
    marginTop: 2,
  },

  // Audit Log Cards
  historyCard: {
    marginBottom: 10,
    padding: 13,
    borderRadius: 14,
  },
  historyRowInner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  historyIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
    flexShrink: 0,
  },
  historyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
  },
  historyCatPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  historyCatText: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  historyDesc: {
    fontSize: 13.5,
    fontWeight: '700',
    color: C.text,
    lineHeight: 19,
  },
  historyDetails: {
    fontSize: 12,
    color: C.sub,
    backgroundColor: C.bg,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    marginTop: 6,
    borderWidth: 1,
    borderColor: C.borderLight,
  },
  historyTime: {
    fontSize: 11,
    fontWeight: '600',
    color: C.muted,
  },
  registerArrowPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.forestBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.greenBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 6,
  },
  onlineDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.green,
    marginRight: 4,
  },
  onlinePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: C.green,
  },
  registerBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: C.forestBorder,
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
    ...SHADOWS.sm,
  },
  registerBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  registerBannerTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: C.text,
  },
  registerBannerSub: {
    fontSize: 11.5,
    color: C.sub,
    marginTop: 1,
  },
  regHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  regCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.cardSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regHeaderTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: C.text,
    letterSpacing: 0.5,
  },
  regHeaderSub: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '600',
  },
  pendingNoticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  pendingNoticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 17,
  },
  regFormCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.md,
  },
  printBannerWrap: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  printBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forestBg,
    borderWidth: 1.2,
    borderColor: C.forestBorder,
    borderRadius: 14,
    padding: 11,
  },
  printBannerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    flexShrink: 0,
  },
  printBannerTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: C.text,
  },
  printBannerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: C.sub,
    marginTop: 1,
  },
  printBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.forest,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    flexShrink: 0,
  },
  printBannerBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  tableSheet: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    overflow: 'hidden',
    ...SHADOWS.sm,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: C.forest,
    borderBottomWidth: 1,
    borderBottomColor: C.forestDark,
  },
  tableTh: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '900',
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  tableDataRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
    backgroundColor: '#fff',
  },
  tableDataRowAlt: {
    backgroundColor: '#F8FBF8',
  },
  tableTd: {
    fontSize: 12,
    color: C.textSecondary,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  tableTdBold: {
    fontWeight: '800',
    color: C.text,
  },
  tableEmptyRow: {
    padding: 24,
    alignItems: 'center',
  },
  tableEmptyText: {
    fontSize: 13,
    color: C.muted,
    fontWeight: '600',
  },
  printFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
});
