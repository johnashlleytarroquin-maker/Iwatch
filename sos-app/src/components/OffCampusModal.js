import React from 'react';
import {
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Btn } from '../ui';
import { C, SHADOWS } from '../theme';
import { CAMPUS_CONFIG } from '../config';
import { useResponsive } from '../responsive';

/**
 * Intelligent 911 Fallback Modal.
 * Appears when a student triggers SOS from outside the SNSU campus boundary.
 */
export default function OffCampusModal({
  visible,
  distanceFormatted = 'several kilometers',
  onProceedRecord,
  onDismiss,
}) {
  const { modalMaxWidth, modalMaxHeight, padH } = useResponsive();
  const call911 = () => {
    Linking.openURL(`tel:${CAMPUS_CONFIG.emergencyHotline}`).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={s.overlay}>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: padH,
            paddingVertical: 24,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={[s.card, { maxWidth: modalMaxWidth, maxHeight: modalMaxHeight }]}>
            {/* Header Icon */}
            <View style={s.iconCircle}>
              <Ionicons name="location-outline" size={38} color="#DC2626" />
            </View>

            {/* Title */}
            <Text style={s.title}>OUTSIDE CAMPUS BOUNDARY</Text>
            <Text style={s.subTitle}>Surigao del Norte State University (Main Campus)</Text>

            {/* Distance Badge */}
            <View style={s.distanceBadge}>
              <Ionicons name="navigate" size={14} color="#B45309" style={{ marginRight: 6, flexShrink: 0 }} />
              <Text style={s.distanceText}>
                You are approximately {distanceFormatted} from campus grounds
              </Text>
            </View>

            {/* Action Buttons */}
            <Btn
              title="CALL 911 EMERGENCY NOW"
              onPress={call911}
              color="#DC2626"
              style={{ width: '100%', paddingVertical: 15, marginTop: 14, marginBottom: 10, ...SHADOWS.md }}
              textStyle={{ fontWeight: '900', fontSize: 15 }}
              icon={<Ionicons name="call" size={20} color="#fff" />}
            />

            {onProceedRecord ? (
              <Btn
                title="Submit Incident Record Only (Off-Campus)"
                onPress={onProceedRecord}
                color={C.blue}
                outline
                style={{ width: '100%', marginBottom: 10 }}
                textStyle={{ fontWeight: '700', fontSize: 13 }}
              />
            ) : null}

            <TouchableOpacity onPress={onDismiss} style={s.dismissBtn}>
              <Text style={s.dismissText}>Dismiss &amp; Return</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    ...SHADOWS.lg,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
    color: '#111827',
    textAlign: 'center',
    letterSpacing: 0.4,
  },
  subTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: C.green,
    textAlign: 'center',
    marginTop: 4,
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    maxWidth: '100%',
  },
  distanceText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    textAlign: 'center',
  },
  infoBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 14,
    marginVertical: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    width: '100%',
  },
  infoText: {
    fontSize: 13,
    color: '#4B5563',
    lineHeight: 18,
    textAlign: 'center',
  },
  bold: {
    fontWeight: '800',
    color: '#111827',
  },
  dismissBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  dismissText: {
    fontSize: 14,
    fontWeight: '700',
    color: C.sub,
  },
});
