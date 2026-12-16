import Constants from 'expo-constants';

// Live cloud backend on Render (accessible from anywhere: 4G/5G cellular data or Wi-Fi):
const CLOUD_API_URL = 'https://iwatch-api-qj2e.onrender.com';

// In local Expo Go development, hostUri points to your computer.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0];

export const API_URL =
  process.env.EXPO_PUBLIC_API_URL || (devHost ? `http://${devHost}:3000` : CLOUD_API_URL);

// Off-campus national emergency hotline:
export const EMERGENCY_NUMBER = '911';

// Official Local Emergency Contacts (Direct Dial)
export const EMERGENCY_CONTACTS = [
  {
    id: 'police-1',
    name: 'Surigao City Police Station 1',
    category: 'Police Dispatch',
    phone: '09985398568',
    icon: 'shield-checkmark',
    accent: '#1D4ED8',
    bg: '#EFF6FF',
    border: '#BFDBFE',
  },
  {
    id: 'police-2',
    name: 'Surigao City Police Station 2',
    category: 'Police Dispatch',
    phone: '09985987328',
    icon: 'shield',
    accent: '#1E40AF',
    bg: '#EEF2FF',
    border: '#C7D2FE',
  },
  {
    id: 'bfp',
    name: 'Bureau of Fire Protection',
    category: 'Fire & Rescue',
    phone: '09317218790',
    icon: 'flame',
    accent: '#C2410C',
    bg: '#FFF7ED',
    border: '#FED7AA',
  },
  {
    id: 'caraga-hospital',
    name: 'Caraga Hospital',
    category: 'Medical Emergency',
    phone: '09467453022',
    icon: 'medkit',
    accent: '#15803D',
    bg: '#F0FDF4',
    border: '#BBF7D0',
  },
];

// Surigao del Norte State University (SNSU) Main Campus Geofence Configuration
export const CAMPUS_CONFIG = {
  name: 'Surigao del Norte State University - Main Campus',
  shortName: 'SNSU Main Campus',
  address: 'Narciso Street, Surigao City, Surigao del Norte',
  latitude: 9.78724,
  longitude: 125.49437,
  radiusMeters: 150, // 150-meter radius boundary
  emergencyHotline: '911',
};
