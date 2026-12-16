import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Badge, Card, Chip, Empty, TypeIcon } from '../ui';
import { ACTIVE, C, SHADOWS, STATUS, fmtTime, reportClassificationInfo, timeAgo } from '../theme';
import { useResponsive } from '../responsive';

const STAGES = [
  { key: 'open', label: 'Reported' },
  { key: 'acknowledged', label: 'Received' },
  { key: 'on_the_way', label: 'En Route' },
  { key: 'resolved', label: 'Resolved' },
];

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'cancelled', label: 'Cancelled' },
];

function getStageIndex(status) {
  switch (status) {
    case 'open':
      return 0;
    case 'acknowledged':
      return 1;
    case 'on_the_way':
      return 2;
    case 'resolved':
      return 3;
    default:
      return -1;
  }
}

export default function TransactionSummary({
  reports = [],
  loading = false,
  onRefresh,
  onSelectReport,
  isStudent = false,
  headerTitle = 'Transaction Summary',
  headerSubtitle = 'Complete details and status of every emergency report',
}) {
  const { padH, isSmallPhone } = useResponsive();
  const [filter, setFilter] = useState('all');

  const counts = useMemo(() => {
    const active = reports.filter((r) => ACTIVE.includes(r.status)).length;
    const resolved = reports.filter((r) => r.status === 'resolved').length;
    const cancelled = reports.filter((r) => r.status === 'cancelled').length;
    return {
      total: reports.length,
      active,
      resolved,
      cancelled,
    };
  }, [reports]);

  const filteredReports = useMemo(() => {
    const sorted = [...reports].sort((a, b) => {
      const da = new Date(a.createdAt || 0).getTime();
      const db = new Date(b.createdAt || 0).getTime();
      return db - da;
    });
    if (filter === 'active') return sorted.filter((r) => ACTIVE.includes(r.status));
    if (filter === 'resolved') return sorted.filter((r) => r.status === 'resolved');
    if (filter === 'cancelled') return sorted.filter((r) => r.status === 'cancelled');
    return sorted;
  }, [reports, filter]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={[s.container, { paddingHorizontal: padH, width: '100%', maxWidth: 680, alignSelf: 'center' }]}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={C.forest} />
        ) : undefined
      }
    >
      {/* Page Title Banner */}
      <View style={s.pageHeaderRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.pageTitle}>{headerTitle}</Text>
          <Text style={s.pageSub}>{headerSubtitle}</Text>
        </View>
        {onRefresh ? (
          <TouchableOpacity onPress={onRefresh} style={s.refreshBtn} activeOpacity={0.75}>
            <Ionicons name="refresh" size={18} color={C.forest} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Summary KPI Totals */}
      <View style={[s.kpiGrid, isSmallPhone && { flexWrap: 'wrap' }]}>
        <View style={[s.kpiCard, isSmallPhone && s.kpiCardHalf]}>
          <Text style={s.kpiValue}>{counts.total}</Text>
          <Text style={s.kpiLabel} numberOfLines={1}>TOTAL</Text>
        </View>
        <View style={[s.kpiCard, isSmallPhone && s.kpiCardHalf, counts.active > 0 && s.kpiCardActive]}>
          <Text style={[s.kpiValue, counts.active > 0 && { color: C.red }]}>{counts.active}</Text>
          <Text style={[s.kpiLabel, counts.active > 0 && { color: C.red }]} numberOfLines={1}>ACTIVE</Text>
        </View>
        <View style={[s.kpiCard, isSmallPhone && s.kpiCardHalf]}>
          <Text style={[s.kpiValue, { color: C.forest }]}>{counts.resolved}</Text>
          <Text style={[s.kpiLabel]} numberOfLines={1}>RESOLVED</Text>
        </View>
        <View style={[s.kpiCard, isSmallPhone && s.kpiCardHalf]}>
          <Text style={[s.kpiValue, { color: C.sub }]}>{counts.cancelled}</Text>
          <Text style={s.kpiLabel} numberOfLines={1}>CANCELLED</Text>
        </View>
      </View>

      {/* Status Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.filterRow}
      >
        {FILTERS.map((f) => (
          <Chip
            key={f.key}
            label={f.label}
            selected={filter === f.key}
            onPress={() => setFilter(f.key)}
            color={C.forest}
          />
        ))}
      </ScrollView>

      {loading ? (
        <View style={s.loadingBox}>
          <ActivityIndicator size="large" color={C.forest} />
          <Text style={s.loadingText}>Loading transaction records...</Text>
        </View>
      ) : filteredReports.length === 0 ? (
        <Empty
          icon="document-text-outline"
          text="No Emergency Transactions"
          subtext={
            filter === 'all'
              ? 'Submitted SOS emergency reports will appear here with full details and live status.'
              : `No ${filter} transactions found.`
          }
        />
      ) : (
        filteredReports.map((r) => {
          const t = reportClassificationInfo(r);
          const st = STATUS[r.status] || STATUS.open;
          const stageIdx = getStageIndex(r.status);
          const isCancelled = r.status === 'cancelled';
          const hasGps = r.lat != null && r.lng != null;
          const translatedMsg = r.translatedText || r.note;
          const originalMsg = r.originalText;

          return (
            <Card
              key={r.id}
              onPress={onSelectReport ? () => onSelectReport(r) : undefined}
              style={[
                s.txCard,
                ACTIVE.includes(r.status) && { borderColor: st.color, borderWidth: 1.5 },
              ]}
            >
              {/* Card Header: Classification, Case ID, Timestamp & Status Badge */}
              <View style={s.txHeader}>
                <View style={[s.typeIconBox, { backgroundColor: t.bg }]}>
                  <TypeIcon typeKey={t.isPending ? 'other' : r.type} size={22} color={t.color} />
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={s.txTitle}>{t.label}</Text>
                  <Text style={s.txMeta}>
                    Case #{r.id} • {fmtTime(r.createdAt)} ({timeAgo(r.createdAt)})
                  </Text>
                </View>
                <Badge text={st.short} color={st.color} bg={st.bg} size="sm" />
              </View>

              {/* 4-Stage Status Progression Bar */}
              {isCancelled ? (
                <View style={s.cancelledBar}>
                  <Ionicons name="close-circle" size={14} color="#64748B" style={{ marginRight: 6 }} />
                  <Text style={s.cancelledText}>Transaction Cancelled by User</Text>
                </View>
              ) : (
                <View style={s.stepperContainer}>
                  {STAGES.map((stage, i) => {
                    const done = i <= stageIdx;
                    const current = i === stageIdx;
                    return (
                      <View key={stage.key} style={s.stepItem}>
                        <View style={s.stepDotRow}>
                          {i > 0 ? (
                            <View style={[s.stepLine, done && { backgroundColor: st.color }]} />
                          ) : (
                            <View style={s.stepLineSpacer} />
                          )}
                          <View
                            style={[
                              s.stepDot,
                              done && { backgroundColor: st.color, borderColor: st.color },
                              current && s.stepDotCurrent,
                            ]}
                          >
                            {done ? <Ionicons name="checkmark" size={9} color="#fff" /> : null}
                          </View>
                          {i < STAGES.length - 1 ? (
                            <View
                              style={[
                                s.stepLine,
                                i < stageIdx && { backgroundColor: st.color },
                              ]}
                            />
                          ) : (
                            <View style={s.stepLineSpacer} />
                          )}
                        </View>
                        <Text
                          style={[
                            s.stepLabel,
                            done && { color: C.text, fontWeight: '800' },
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                        >
                          {stage.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Detailed Breakdown Table */}
              <View style={s.detailsBox}>
                {/* Location & GPS */}
                <View style={s.detailRow}>
                  <Ionicons name="location-sharp" size={15} color={C.red} style={s.detailIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.detailLabel}>LOCATION &amp; GEOFENCE</Text>
                    <Text style={s.detailValue}>
                      {r.locationText || (hasGps ? 'GPS Coordinates Shared' : 'No location entered')}
                    </Text>
                    {hasGps ? (
                      <Text style={s.detailSub}>
                        GPS: {Number(r.lat).toFixed(5)}, {Number(r.lng).toFixed(5)}
                        {r.isOffCampus ? ' • Off-Campus (911 Fallback)' : ' • SNSU Campus Verified'}
                      </Text>
                    ) : null}
                  </View>
                </View>

                {/* Student / Reporter Info (for Responder/Admin views) */}
                {!isStudent ? (
                  <View style={s.detailRow}>
                    <Avatar
                      uri={r.studentAvatar}
                      name={r.studentName}
                      size="sm"
                      style={s.miniAvatar}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={s.detailLabel}>REPORTED BY</Text>
                      <Text style={s.detailValue}>
                        {r.studentName || 'Unknown'}
                        {r.studentIdNumber ? ` (${r.studentIdNumber})` : ''}
                      </Text>
                      {r.studentPhone ? (
                        <TouchableOpacity
                          onPress={() => Linking.openURL(`tel:${r.studentPhone}`)}
                          activeOpacity={0.7}
                        >
                          <Text style={s.phoneLink}>Contact: {r.studentPhone}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* Assigned Responder */}
                <View style={s.detailRow}>
                  <Ionicons
                    name="shield-checkmark"
                    size={15}
                    color={r.responderName ? C.forest : C.muted}
                    style={s.detailIcon}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.detailLabel}>ASSIGNED RESPONDER</Text>
                    <Text style={s.detailValue}>
                      {r.responderName || 'Awaiting responder assignment'}
                    </Text>
                  </View>
                </View>

                {/* Emergency Classification */}
                <View style={s.detailRow}>
                  <Ionicons
                    name="pricetag-outline"
                    size={15}
                    color={t.isPending ? C.amberDark : C.forest}
                    style={s.detailIcon}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.detailLabel}>EMERGENCY CLASSIFICATION</Text>
                    <Text style={s.detailValue}>
                      {t.isPending ? 'Pending Responder Classification' : t.label}
                    </Text>
                  </View>
                </View>

                {/* Translated Report & Original Voice Transcription */}
                {(translatedMsg || originalMsg) ? (
                  <View style={s.detailRow}>
                    <Ionicons
                      name={r.isVoiceReport ? 'mic-outline' : 'chatbox-ellipses-outline'}
                      size={15}
                      color={C.sub}
                      style={s.detailIcon}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={s.detailLabel}>
                        {r.detectedLanguage
                          ? `TRANSLATED REPORT (${r.detectedLanguage.toUpperCase()})`
                          : 'INCIDENT DESCRIPTION'}
                      </Text>
                      <Text style={s.detailValue}>{translatedMsg || originalMsg}</Text>
                      {originalMsg &&
                      (!translatedMsg ||
                        originalMsg.trim().toLowerCase() !== translatedMsg.trim().toLowerCase()) ? (
                        <Text style={s.detailSub}>Original: &ldquo;{originalMsg}&rdquo;</Text>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* Status Description & Last Updated */}
                <View style={[s.detailRow, { marginBottom: 0 }]}>
                  <Ionicons name="time-outline" size={15} color={st.color} style={s.detailIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.detailLabel}>STATUS DETAILS</Text>
                    <Text style={[s.detailValue, { color: st.color }]}>{st.label}</Text>
                    {r.updatedAt ? (
                      <Text style={s.detailSub}>Last updated: {fmtTime(r.updatedAt)}</Text>
                    ) : null}
                  </View>
                </View>
              </View>

              {onSelectReport ? (
                <View style={s.cardFooter}>
                  <Text style={s.footerActionText}>Tap to view full audit timeline</Text>
                  <Ionicons name="chevron-forward" size={14} color={C.forest} />
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: {
    padding: 18,
    paddingBottom: 36,
  },
  pageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pageTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: C.text,
  },
  pageSub: {
    fontSize: 12,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },

  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  kpiCardHalf: {
    flex: 0,
    width: '48%',
  },
  kpiCardActive: {
    backgroundColor: C.redBg,
    borderColor: C.redBorder,
  },
  kpiValue: {
    fontSize: 19,
    fontWeight: '900',
    color: C.text,
  },
  kpiLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.5,
    marginTop: 2,
  },

  filterRow: {
    paddingBottom: 6,
  },
  loadingBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    color: C.sub,
    fontSize: 13,
    fontWeight: '600',
  },

  txCard: {
    padding: 14,
    borderRadius: 18,
    marginBottom: 12,
  },
  txHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  typeIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  txTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  txMeta: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '600',
    marginTop: 2,
  },

  cancelledBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  cancelledText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },

  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    paddingVertical: 6,
    backgroundColor: C.bg,
    borderRadius: 10,
  },
  stepItem: {
    flex: 1,
    alignItems: 'center',
  },
  stepDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: C.border,
  },
  stepLineSpacer: {
    flex: 1,
  },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: C.borderDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotCurrent: {
    transform: [{ scale: 1.1 }],
  },
  stepLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: C.muted,
    marginTop: 4,
    textAlign: 'center',
  },

  detailsBox: {
    backgroundColor: C.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  detailIcon: {
    marginRight: 9,
    marginTop: 2,
  },
  miniAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    marginRight: 8,
    marginTop: 2,
  },
  detailLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.6,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
    marginTop: 1,
  },
  detailSub: {
    fontSize: 11,
    color: C.sub,
    marginTop: 1,
  },
  phoneLink: {
    fontSize: 12,
    fontWeight: '700',
    color: C.forest,
    marginTop: 2,
    textDecorationLine: 'underline',
  },

  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingTop: 9,
    marginTop: 10,
  },
  footerActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.forest,
  },
});
