import React from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EMERGENCY_CONTACTS } from '../config';
import { C, SHADOWS } from '../theme';

function dialEmergencyNumber(contact) {
  const digits = String(contact?.phone || '').replace(/[^\d+]/g, '');
  if (!digits) return;
  Linking.openURL(`tel:${digits}`).catch(() => {
    Alert.alert('Unable to Open Dialer', `Please dial ${contact.name} directly at ${contact.phone}.`);
  });
}

export default function EmergencyContactsSection({
  title = 'EMERGENCY CONTACTS',
  subtitle = 'Direct dial hotlines for immediate police, fire, and hospital response',
  style,
}) {
  return (
    <View style={[s.wrapper, style]}>
      <View style={s.sectionHead}>
        <View style={s.headIconCircle}>
          <Ionicons name="call" size={16} color={C.forest} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.sectionTitle}>{title}</Text>
          {subtitle ? <Text style={s.sectionSub}>{subtitle}</Text> : null}
        </View>
      </View>

      <View style={s.listBox}>
        {EMERGENCY_CONTACTS.map((contact, idx) => (
          <View
            key={contact.id}
            style={[s.contactCard, idx === EMERGENCY_CONTACTS.length - 1 && { marginBottom: 0 }]}
          >
            <View
              style={[
                s.agencyIconBox,
                { backgroundColor: contact.bg, borderColor: contact.border },
              ]}
            >
              <Ionicons name={contact.icon} size={20} color={contact.accent} />
            </View>

            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              <Text style={s.categoryLabel} numberOfLines={1}>
                {contact.category.toUpperCase()}
              </Text>
              <Text style={s.contactName} numberOfLines={2}>
                {contact.name}
              </Text>
              <View style={s.phoneRow}>
                <Ionicons name="call-outline" size={12} color={C.sub} style={{ marginRight: 4 }} />
                <Text style={s.contactPhone}>{contact.phone}</Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => dialEmergencyNumber(contact)}
              style={s.callBtn}
            >
              <Ionicons name="call" size={14} color="#0E2012" style={{ marginRight: 5 }} />
              <Text style={s.callBtnText}>CALL</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrapper: {
    marginTop: 14,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  headIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: C.forestBg,
    borderWidth: 1,
    borderColor: C.forestBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    flexShrink: 0,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: C.sub,
    letterSpacing: 0.7,
  },
  sectionSub: {
    fontSize: 11.5,
    color: C.muted,
    fontWeight: '600',
    marginTop: 1,
  },
  listBox: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: C.borderLight,
    marginBottom: 9,
  },
  agencyIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
    flexShrink: 0,
  },
  categoryLabel: {
    fontSize: 9.5,
    fontWeight: '900',
    color: C.muted,
    letterSpacing: 0.5,
  },
  contactName: {
    fontSize: 14,
    fontWeight: '800',
    color: C.text,
    marginTop: 1,
    lineHeight: 18,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  contactPhone: {
    fontSize: 12.5,
    fontWeight: '700',
    color: C.forest,
    letterSpacing: 0.3,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.gold,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 11,
    flexShrink: 0,
    ...SHADOWS.sm,
  },
  callBtnText: {
    color: '#0E2012',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.5,
  },
});
