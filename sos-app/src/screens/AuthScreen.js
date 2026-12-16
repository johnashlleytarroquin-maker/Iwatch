import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { Btn, Field, TOP } from '../ui';
import { C, SHADOWS } from '../theme';
import { smoothLayout, useResponsive } from '../responsive';

export default function AuthScreen() {
  const { login } = useAuth();
  const { padH, topInset, isSmallPhone } = useResponsive();
  const [mode, setMode] = useState('login'); // 'login' | 'register'

  // Sign In inputs (Username & Password only)
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Create Account inputs (User role only, separated names, no email/OTP/Student ID)
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  // Input refs for keyboard navigation & auto-scrolling
  const scrollViewRef = useRef(null);
  const loginUsernameRef = useRef(null);
  const loginPasswordRef = useRef(null);
  const firstNameRef = useRef(null);
  const middleNameRef = useRef(null);
  const lastNameRef = useRef(null);
  const usernameRef = useRef(null);
  const phoneRef = useRef(null);
  const passwordRef = useRef(null);

  // Soft keyboard height & visibility tracking
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setKeyboardVisible(true);
        setKeyboardHeight(e.endCoordinates?.height || 280);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardVisible(false);
        setKeyboardHeight(0);
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const scrollToInput = (yOffset) => {
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({ y: yOffset, animated: true });
    }, 100);
  };

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  const submit = async () => {
    setBusy(true);
    setNotice('');

    try {
      if (mode === 'login') {
        const cleanLogin = loginUsername.trim();
        if (!cleanLogin) {
          Alert.alert('Required', 'Please enter your username.');
          setBusy(false);
          return;
        }
        if (!loginPassword) {
          Alert.alert('Required', 'Please enter your password.');
          setBusy(false);
          return;
        }
        await login(cleanLogin, loginPassword);
      } else {
        const cleanFirst = firstName.trim();
        const cleanMiddle = middleName.trim();
        const cleanLast = lastName.trim();
        const cleanUsername = username.trim().toLowerCase();
        const cleanPhone = phone.trim();

        if (!cleanFirst) {
          Alert.alert('First Name Required', 'Please enter your first name.');
          setBusy(false);
          return;
        }
        if (!cleanLast) {
          Alert.alert('Last Name Required', 'Please enter your last name.');
          setBusy(false);
          return;
        }
        if (cleanUsername.length < 3) {
          Alert.alert('Invalid Username', 'Username must be at least 3 characters long.');
          setBusy(false);
          return;
        }
        if (cleanPhone.length < 10) {
          Alert.alert('Phone Required', 'Please enter a valid 10 or 11 digit phone number.');
          setBusy(false);
          return;
        }
        if (password.length < 8) {
          Alert.alert('Password Too Short', 'Password must be at least 8 characters long.');
          setBusy(false);
          return;
        }

        const res = await api.post('/api/auth/register', {
          firstName: cleanFirst,
          middleName: cleanMiddle,
          lastName: cleanLast,
          username: cleanUsername,
          phone: cleanPhone,
          password,
        });

        setFirstName('');
        setMiddleName('');
        setLastName('');
        setUsername('');
        setPhone('');
        setPassword('');

        setLoginUsername(cleanUsername);
        setLoginPassword('');
        setMode('login');
        setNotice(res.message || 'Account created! Please sign in with your username and password.');
        Alert.alert(
          'Account Created',
          'Your User account is ready. Please sign in using your username and password.'
        );
      }
    } catch (e) {
      Alert.alert(mode === 'login' ? 'Authentication Failed' : 'Registration Failed', e.message);
    } finally {
      setBusy(false);
    }
  };

  const ready =
    mode === 'login'
      ? Boolean(loginUsername.trim() && loginPassword)
      : Boolean(
          firstName.trim() &&
            lastName.trim() &&
            username.trim().length >= 3 &&
            phone.trim().length >= 10 &&
            password.length >= 8
        );

  const dynamicPaddingBottom = keyboardVisible ? Math.max(keyboardHeight + 80, 360) : 48;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={{
          paddingHorizontal: isSmallPhone ? 16 : padH,
          paddingTop: topInset + (keyboardVisible ? 4 : 12),
          paddingBottom: dynamicPaddingBottom,
          width: '100%',
          maxWidth: 480,
          alignSelf: 'center',
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {/* Brand Shield & Title */}
        {!keyboardVisible ? (
          <View style={s.hero}>
            <View style={s.shieldBadge}>
              <MaterialCommunityIcons name="hospital-box" size={40} color={C.gold} />
            </View>
            <Text style={s.brandTitle}>Iwatch</Text>
            <Text style={s.brandSubtitle}>Campus Emergency Response App</Text>
          </View>
        ) : (
          <View style={s.heroCompact}>
            <View style={s.shieldBadgeCompact}>
              <MaterialCommunityIcons name="hospital-box" size={18} color={C.gold} />
            </View>
            <View style={{ marginLeft: 10 }}>
              <Text style={s.brandTitleCompact}>Iwatch</Text>
              <Text style={s.brandSubtitleCompact}>Campus Emergency Network</Text>
            </View>
          </View>
        )}

        {/* Notice Banner */}
        {notice ? (
          <View style={s.noticeBanner}>
            <Ionicons name="checkmark-circle" size={18} color="#15803D" style={{ marginRight: 8 }} />
            <Text style={s.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {/* Mode Selector Tabs */}
        <View style={s.segmentedContainer}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              smoothLayout();
              setMode('login');
              setNotice('');
            }}
            style={[s.segmentedTab, mode === 'login' && s.segmentedTabActive]}
          >
            <Text style={[s.segmentedText, mode === 'login' && s.segmentedTextActive]}>
              Sign In
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              smoothLayout();
              setMode('register');
              setNotice('');
            }}
            style={[s.segmentedTab, mode === 'register' && s.segmentedTabActive]}
          >
            <Text style={[s.segmentedText, mode === 'register' && s.segmentedTextActive]}>
              Create Account
            </Text>
          </TouchableOpacity>
        </View>

        {/* Form Card */}
        <View style={s.card}>
          {mode === 'login' ? (
            /* ---------- Sign In Form (Username & Password Only) ---------- */
            <>
              <Field
                ref={loginUsernameRef}
                label="Username"
                value={loginUsername}
                onChangeText={setLoginUsername}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Enter your username"
                returnKeyType="next"
                onFocus={() => scrollToInput(40)}
                onSubmitEditing={() => loginPasswordRef.current?.focus()}
              />

              <Field
                ref={loginPasswordRef}
                label="Password"
                value={loginPassword}
                onChangeText={setLoginPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Enter your password"
                returnKeyType={ready ? 'done' : 'default'}
                onFocus={() => scrollToInput(110)}
                onSubmitEditing={() => {
                  if (ready) submit();
                }}
              />
            </>
          ) : (
            /* ---------- Create Account Form (User Role Only) ---------- */
            <>
              <Text style={s.sectionLabel}>ACCOUNT TYPE</Text>
              <View style={s.userRoleBanner}>
                <View style={s.userRoleIconBox}>
                  <Ionicons name="person" size={20} color={C.forest} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.userRoleTitle}>User</Text>
                  <Text style={s.userRoleDesc}>Instant SOS alerts &amp; campus safety updates</Text>
                </View>
                <Ionicons name="checkmark-circle" size={20} color={C.forest} />
              </View>

              <Field
                ref={firstNameRef}
                label="First Name"
                value={firstName}
                onChangeText={setFirstName}
                placeholder="Enter your first name"
                returnKeyType="next"
                onFocus={() => scrollToInput(50)}
                onSubmitEditing={() => middleNameRef.current?.focus()}
              />

              <Field
                ref={middleNameRef}
                label="Middle Name (Optional)"
                value={middleName}
                onChangeText={setMiddleName}
                placeholder="Enter your middle name"
                helper="Your middle initial will be displayed in your profile."
                returnKeyType="next"
                onFocus={() => scrollToInput(120)}
                onSubmitEditing={() => lastNameRef.current?.focus()}
              />

              <Field
                ref={lastNameRef}
                label="Last Name"
                value={lastName}
                onChangeText={setLastName}
                placeholder="Enter your last name"
                returnKeyType="next"
                onFocus={() => scrollToInput(200)}
                onSubmitEditing={() => usernameRef.current?.focus()}
              />

              <Field
                ref={usernameRef}
                label="Username"
                value={username}
                onChangeText={(t) => setUsername(t.replace(/[^a-zA-Z0-9_.-]/g, ''))}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Choose a username"
                returnKeyType="next"
                onFocus={() => scrollToInput(270)}
                onSubmitEditing={() => phoneRef.current?.focus()}
              />

              <Field
                ref={phoneRef}
                label="Phone Number"
                value={phone}
                onChangeText={(t) => setPhone(t.replace(/[^0-9]/g, '').slice(0, 11))}
                placeholder="09XXXXXXXXX"
                keyboardType="phone-pad"
                maxLength={11}
                returnKeyType="next"
                onFocus={() => scrollToInput(340)}
                onSubmitEditing={() => passwordRef.current?.focus()}
              />

              <Field
                ref={passwordRef}
                label="Password (At least 8 characters)"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="At least 8 characters"
                returnKeyType={ready ? 'done' : 'default'}
                onFocus={scrollToBottom}
                onSubmitEditing={() => {
                  if (ready) submit();
                }}
              />
            </>
          )}

          <Btn
            title={mode === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT'}
            onPress={submit}
            loading={busy}
            disabled={!ready}
            color={C.forest}
            icon={
              <Ionicons
                name={mode === 'login' ? 'log-in-outline' : 'person-add-outline'}
                size={18}
                color="#fff"
              />
            }
            style={{ marginTop: 8 }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  hero: {
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 8,
  },
  heroCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.sm,
  },
  shieldBadgeCompact: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.forest,
    borderWidth: 1.5,
    borderColor: C.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitleCompact: {
    fontSize: 18,
    fontWeight: '900',
    color: C.forest,
    letterSpacing: 0.5,
  },
  brandSubtitleCompact: {
    fontSize: 11,
    color: C.sub,
    fontWeight: '600',
  },
  shieldBadge: {
    width: 76,
    height: 76,
    borderRadius: 24,
    backgroundColor: C.forest,
    borderWidth: 3,
    borderColor: C.gold,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.md,
  },
  brandTitle: {
    fontSize: 26,
    fontWeight: '900',
    marginTop: 12,
    color: C.forest,
    letterSpacing: 1,
  },
  brandSubtitle: {
    fontSize: 13,
    color: C.sub,
    fontWeight: '600',
    marginTop: 4,
  },

  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: C.cardSubtle,
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  segmentedTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 10,
  },
  segmentedTabActive: {
    backgroundColor: '#fff',
    ...SHADOWS.sm,
  },
  segmentedText: {
    fontSize: 14,
    fontWeight: '700',
    color: C.sub,
  },
  segmentedTextActive: {
    color: C.forest,
  },

  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.greenBg,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: C.greenBorder,
  },
  noticeText: {
    flex: 1,
    color: '#15803D',
    fontWeight: '600',
    fontSize: 13,
  },

  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: C.borderLight,
    ...SHADOWS.md,
  },

  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: C.sub,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  userRoleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.greenBg,
    borderWidth: 1.5,
    borderColor: C.forest,
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  userRoleIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: C.greenBorder,
  },
  userRoleTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.forest,
  },
  userRoleDesc: {
    fontSize: 12,
    color: C.sub,
    marginTop: 1,
  },
});
