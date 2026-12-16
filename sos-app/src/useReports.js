import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { api } from './api';
import { useAuth } from './auth';
import {
  presentEmergencyNotification,
  presentGcNotification,
  playEmergencyAlarmSound,
  stopEmergencyAlarmSound,
  triggerResponderVibration,
  stopResponderVibration,
} from './services/notifications';

// Shared live report list for responders and admins.
// Loads everything once, then keeps it fresh through the realtime socket.
export function useReports() {
  const { socket, user } = useAuth();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [alertReport, setAlertReport] = useState(null);
  const [backupAlert, setBackupAlert] = useState(null);
  const [gcUnread, setGcUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const { reports: list } = await api.get('/api/reports?scope=all');
      setReports(list);
    } catch {
      // keep whatever we already have; the next refresh will retry
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNew = (r) => {
      setReports((prev) => [r, ...prev.filter((x) => x.id !== r.id)]);
      setAlertReport(r);

      // Trigger high-urgency vibration, siren alarm sound, and local notification ONLY on responder users
      if (user?.role === 'responder') {
        triggerResponderVibration(user);
        playEmergencyAlarmSound(user);
        presentEmergencyNotification(r, user);
      }
    };
    const onUpdate = (r) => {
      setReports((prev) => prev.map((x) => (x.id === r.id ? r : x)));
      setAlertReport((curr) => (curr && curr.id === r.id ? r : curr));
    };
    const onBackupRequest = (payload) => {
      const r = payload?.report;
      const br = payload?.backupRequest;
      if (!r || !br) return;
      setReports((prev) => prev.map((x) => (x.id === r.id ? r : x)));
      if (br.requestedById === user?.id) return; // Don't alert the officer who requested backup
      setBackupAlert({ report: r, backupRequest: br });
      if (user?.role === 'responder') {
        triggerResponderVibration(user);
        playEmergencyAlarmSound(user);
      }
    };
    const onBackupAccepted = (payload) => {
      const r = payload?.report;
      if (r) {
        setReports((prev) => prev.map((x) => (x.id === r.id ? r : x)));
      }
      if (
        payload?.responderId &&
        payload.responderId !== user?.id &&
        (!payload.requestedById || payload.requestedById === user?.id)
      ) {
        Alert.alert(
          'Backup Confirmed',
          `${payload.responderName || 'Another responder'} accepted the backup request and is responding to Case #${r?.id || ''}.`
        );
      }
    };

    const onGcMessage = (msg) => {
      if (!msg || msg.senderId === user?.id) return;
      setGcUnread((c) => c + 1);
      if (user?.role === 'responder' || user?.role === 'admin') {
        presentGcNotification(msg, user);
      }
    };

    socket.on('report:new', onNew);
    socket.on('report:update', onUpdate);
    socket.on('backup:request', onBackupRequest);
    socket.on('backup:accepted', onBackupAccepted);
    socket.on('gc:message', onGcMessage);
    socket.on('connect', load);
    return () => {
      socket.off('report:new', onNew);
      socket.off('report:update', onUpdate);
      socket.off('backup:request', onBackupRequest);
      socket.off('backup:accepted', onBackupAccepted);
      socket.off('gc:message', onGcMessage);
      socket.off('connect', load);
    };
  }, [socket, load, user]);

  const patch = useCallback(
    (r) => setReports((prev) => prev.map((x) => (x.id === r.id ? r : x))),
    []
  );

  const dismissAlert = useCallback(() => {
    stopEmergencyAlarmSound();
    stopResponderVibration();
    setAlertReport(null);
  }, []);

  const dismissBackupAlert = useCallback(() => {
    stopEmergencyAlarmSound();
    stopResponderVibration();
    setBackupAlert(null);
  }, []);

  const clearGcUnread = useCallback(() => setGcUnread(0), []);

  return {
    reports,
    loading,
    reload: load,
    patch,
    alertReport,
    dismissAlert,
    backupAlert,
    dismissBackupAlert,
    gcUnread,
    clearGcUnread,
  };
}
