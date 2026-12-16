import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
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
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { useReports } from '../useReports';
import { useResponsive, useKeyboard } from '../responsive';
import { Avatar, Badge, Btn, Card, Chip, Empty, FadeSlideView, Field, Header, TabBar } from '../ui';
import { ACTIVE, C, SHADOWS, fmtTime, timeAgo } from '../theme';
import AlertModal from '../components/AlertModal';
import ReportDetail from '../components/ReportDetail';
import ReportList, { sortActive } from '../components/ReportList';

export default function AdminHome() {
  const { user, logout, socket } = useAuth();
  const { keyboardVisible } = useKeyboard();
  const { reports, loading, reload, patch, alertReport, dismissAlert } = useReports();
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
            <Ionicons name="log-out-outline" size={16} color={C.sub} style={{ marginRight: 4 }} />
            <Text style={{ color: C.sub, fontWeight: '700', fontSize: 13 }}>Sign out</Text>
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
          {tab === 'history' && <History />}
        </FadeSlideView>
      </View>

      {!keyboardVisible ? (
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { key: 'overview', label: 'Overview', badge: stats?.activeReports || 0 },
            { key: 'approvals', label: 'Approvals', badge: stats?.pendingResponders || 0 },
            { key: 'accounts', label: 'Accounts' },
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
    { label: 'Active Now', value: stats?.activeReports ?? 0, color: C.red, bg: C.redBg, icon: 'warning-outline' },
    { label: 'Active Responders', value: stats?.responders ?? 0, color: C.forest, bg: C.forestBg, icon: 'shield-checkmark' },
    { label: 'Active Users', value: stats?.activeUsers ?? 0, color: C.goldDark, bg: C.goldBg, icon: 'pulse' },
    { label: 'Reports Today', value: stats?.reportsToday ?? 0, color: C.forest, bg: C.forestBg, icon: 'today-outline' },
    { label: 'Pending Approval', value: stats?.pendingResponders ?? 0, color: C.goldDark, bg: C.goldBg, icon: 'hourglass-outline' },
    { label: 'Enrolled Total', value: (stats?.totalStudents || 0) + (stats?.totalResponders || 0), color: C.sub, bg: C.cardSubtle, icon: 'people-outline' },
  ];

  return (
    <View style={{ marginBottom: 10 }}>
      <View style={s.statsGrid}>
        {tiles.map((t) => (
          <View key={t.label} style={[s.statCol, { width: colWidth }]}>
            <View style={s.statCard}>
              <View style={[s.statIconCircle, { backgroundColor: t.bg }]}>
                <Ionicons name={t.icon} size={18} color={t.color} />
              </View>
              <Text style={[s.statNumber, { color: t.color }]}>
                {stats ? t.value : '–'}
              </Text>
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
        <Ionicons name="chevron-forward" size={18} color={C.forest} />
      </TouchableOpacity>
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
        <Btn
          title="+ REGISTER RESPONDER PERSONNEL"
          onPress={onOpenRegister}
          color={C.forest}
          icon={<Ionicons name="person-add" size={17} color="#fff" />}
          style={{ marginBottom: 14 }}
        />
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
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Avatar uri={u.avatar} name={u.name} size="sm" style={{ marginRight: 10 }} />
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <Text style={s.userName} numberOfLines={1}>{u.name}</Text>
              <Text style={s.userEmail} numberOfLines={1}>{formatHandle(u)}</Text>
            </View>
            <Badge text="PENDING" color={C.amberDark} bg={C.amberBg} size="sm" />
          </View>

          <View style={s.metaRow}>
            <Ionicons name="shield-outline" size={14} color={C.sub} style={{ marginRight: 4 }} />
            <Text style={[s.metaText, { flex: 1 }]}>
              Role: {u.role.toUpperCase()} • Awaiting Official Responder Approval
            </Text>
          </View>
          <Text style={s.timeAgoText}>Registered {timeAgo(u.createdAt)}</Text>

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
      <View style={{ padding: 16, paddingBottom: 6 }}>
        <View style={s.searchBar}>
          <Ionicons name="search" size={18} color={C.muted} style={{ marginRight: 8 }} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search by name, email or ID number"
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

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
          <Chip label="All Accounts" selected={role === ''} onPress={() => setRole('')} />
          <Chip label="Students" selected={role === 'student'} onPress={() => setRole('student')} />
          <Chip label="Responders" selected={role === 'responder'} onPress={() => setRole('responder')} />
        </View>
        {onOpenRegister ? (
          <Btn
            title="+ Register Responder Personnel"
            onPress={onOpenRegister}
            small
            outline
            color={C.forest}
            icon={<Ionicons name="person-add-outline" size={15} color={C.forest} />}
            style={{ marginTop: 4, marginBottom: 4 }}
          />
        ) : null}
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => String(u.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.blue} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={C.blue} style={{ marginTop: 40 }} />
          ) : (
            <Empty icon="people-outline" text="No accounts match filter criteria." />
          )
        }
        renderItem={({ item: u }) => (
          <Card style={s.accountCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
              <Avatar uri={u.avatar} name={u.name} size="sm" style={{ marginRight: 10 }} />
              <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Text style={[s.userName, { flexShrink: 1 }]} numberOfLines={1}>{u.name}</Text>
                  {u.isOnline && (
                    <View style={s.onlinePill}>
                      <View style={s.onlineDotSmall} />
                      <Text style={s.onlinePillText}>ONLINE</Text>
                    </View>
                  )}
                </View>
                <Text style={s.userEmail} numberOfLines={1}>
                  {u.role.toUpperCase()} • {formatHandle(u)}
                </Text>
              </View>
              <Badge text={u.status.toUpperCase()} color={STATUS_COLOR[u.status] || C.gray} />
            </View>

            <View style={s.metaRow}>
              <Ionicons name="information-circle-outline" size={14} color={C.sub} style={{ marginRight: 4 }} />
              <Text style={[s.metaText, { flex: 1 }]}>
                {u.idNumber ? `ID: ${u.idNumber}` : 'No ID'}
                {u.phone ? ` • ${u.phone}` : ''} • Joined {fmtTime(u.createdAt)}
              </Text>
            </View>

            {u.role !== 'admin' && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: C.borderLight, paddingTop: 10 }}>
                {u.status === 'approved' && (
                  <>
                    <Btn title="Disable" small outline color={C.red} onPress={() => confirmDisable(u)} />
                    <Btn title="Reset Password" small outline color={C.blue} onPress={() => setResetFor(u)} />
                  </>
                )}
                {u.status === 'disabled' && (
                  <Btn title="Re-enable Account" small color={C.green} onPress={() => setStatus(u, 'approved')} />
                )}
                {u.status === 'pending' && (
                  <>
                    <Btn title="Approve" small color={C.green} onPress={() => setStatus(u, 'approved')} />
                    <Btn title="Reject" small outline color={C.red} onPress={() => setStatus(u, 'rejected')} />
                  </>
                )}
                {u.status === 'rejected' && (
                  <Btn title="Approve Anyway" small color={C.green} onPress={() => setStatus(u, 'approved')} />
                )}
              </View>
            )}
          </Card>
        )}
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

// ----------------------------------------------------------------- History
const REPORT_VERB = {
  created: 'sent SOS alert',
  acknowledged: 'acknowledged incident',
  on_the_way: 'is on the way to',
  resolved: 'resolved & closed',
  cancelled: 'cancelled alert for',
};

const USER_TEXT = {
  register: (who) => `${who} registered new account`,
  responder_registered: (who, d) => `${who} registered responder ${d}`,
  approved: (who, d) => `${who} approved ${d}`,
  enabled: (who, d) => `${who} re-enabled ${d}`,
  rejected: (who, d) => `${who} rejected ${d}`,
  disabled: (who, d) => `${who} disabled ${d}`,
  password_reset: (who, d) => `${who} reset password for ${d}`,
  seed_admin: () => 'System seed: default admin initialized',
};

function describe(h) {
  const who = h.actorName || 'System';
  if (h.targetType === 'report') {
    const verb = REPORT_VERB[h.action] || h.action;
    return `${who} ${verb} Case #${h.targetId}`;
  }
  const fn = USER_TEXT[h.action];
  return fn ? fn(who, h.details) : `${who}: ${h.action}`;
}

function History() {
  const [type, setType] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { history } = await api.get(`/api/admin/history?limit=200${type ? `&type=${type}` : ''}`);
      setRows(history);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 16, paddingBottom: 6 }}>
        <Chip label="All Logs" selected={type === ''} onPress={() => setType('')} />
        <Chip label="User Accounts" selected={type === 'user'} onPress={() => setType('user')} />
        <Chip label="Incidents" selected={type === 'report'} onPress={() => setType('report')} />
      </View>
      <FlatList
        data={rows}
        keyExtractor={(h) => String(h.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.blue} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={C.blue} style={{ marginTop: 40 }} />
          ) : (
            <Empty icon="time-outline" text="No audit history recorded." />
          )
        }
        renderItem={({ item: h }) => (
          <View style={s.historyRow}>
            <View style={s.historyDot} />
            <View style={{ flex: 1 }}>
              <Text style={s.historyDesc}>{describe(h)}</Text>
              {h.targetType === 'report' && h.details ? (
                <Text style={s.historyDetails}>{h.details}</Text>
              ) : null}
              <Text style={s.historyTime}>{fmtTime(h.createdAt)}</Text>
            </View>
          </View>
        )}
      />
    </View>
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
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: C.cardSubtle,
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
  statIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  statNumber: {
    fontSize: 22,
    fontWeight: '900',
  },
  statLabel: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },

  // Approvals & accounts
  approvalCard: {
    marginBottom: 10,
    padding: 14,
  },
  accountCard: {
    marginBottom: 10,
    padding: 14,
  },
  userAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.blueBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  avatarLetter: {
    fontSize: 16,
    fontWeight: '800',
    color: C.blue,
  },
  userName: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  userEmail: {
    fontSize: 12,
    color: C.sub,
    marginTop: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  metaText: {
    fontSize: 12,
    color: C.sub,
  },
  timeAgoText: {
    fontSize: 11,
    color: C.muted,
    marginTop: 4,
  },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    marginBottom: 8,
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

  // Audit Log
  historyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  historyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.blue,
    marginTop: 6,
    marginRight: 12,
  },
  historyDesc: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    lineHeight: 18,
  },
  historyDetails: {
    fontSize: 12,
    color: C.sub,
    backgroundColor: C.bg,
    borderRadius: 6,
    padding: 6,
    marginTop: 4,
  },
  historyTime: {
    fontSize: 11,
    color: C.muted,
    marginTop: 3,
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
});
