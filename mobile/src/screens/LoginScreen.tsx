import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';
import { DeviceBindingService } from '../services/deviceBindingService';
import { ApiConfig } from '../services/apiConfig';
import { ServerStatusPill } from '../components/ServerStatusPill';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface LoginScreenProps {
  onLoginSuccess: (user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    device_id: string;
    device_model: string;
    token?: string;
    refresh_token?: string;
    hq_name?: string;
    hq_code?: string;
    hq_id?: string;
    assigned_territory?: string;
    assigned_route_batches?: string[];
  }) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');

  const [currentDeviceId, setCurrentDeviceId] = useState('');
  const [currentDeviceModel, setCurrentDeviceModel] = useState('Detecting device hardware...');
  const isClaimingOtpRef = React.useRef(false);

  const [step, setStep] = useState<'credentials' | 'otp_verify'>('credentials');
  const [deviceAuthRequestId, setDeviceAuthRequestId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    DeviceBindingService.getDeviceProfile().then((profile) => {
      if (profile.deviceId) {
        setCurrentDeviceId(profile.deviceId);
        setCurrentDeviceModel(profile.summary);
      }
    });
  }, []);

  const ensureDeviceProfile = async (): Promise<{ deviceId: string; deviceModel: string }> => {
    if (currentDeviceId && currentDeviceId.trim().length > 0) {
      return { deviceId: currentDeviceId, deviceModel: currentDeviceModel };
    }
    const profile = await DeviceBindingService.getDeviceProfile();
    if (profile.deviceId) {
      setCurrentDeviceId(profile.deviceId);
      setCurrentDeviceModel(profile.summary);
      return { deviceId: profile.deviceId, deviceModel: profile.summary };
    }
    return { deviceId: '', deviceModel: currentDeviceModel };
  };

  const buildSessionPayload = (
    data: any,
    deviceId: string,
    deviceModel: string,
    fallbackIdentifier: string,
    fallbackPhone: string,
  ) => {
    if (!data?.user?.id || !data?.access_token) {
      throw new Error('Server returned an incomplete authentication session.');
    }
    return {
      id: data.user.id,
      name: data.user.name || fallbackIdentifier,
      email: data.user.email || fallbackIdentifier,
      phone: data.user.phone || fallbackPhone,
      role: data.user.role || 'MR',
      device_id: deviceId,
      device_model: deviceModel,
      token: data.access_token,
      refresh_token: data.refresh_token,
      hq_name: data.user.hq_name,
      hq_code: data.user.hq_code,
      hq_id: data.user.hq_id,
      assigned_territory: data.user.assigned_territory || data.user.territory,
      assigned_route_batches: data.user.assigned_route_batches || data.user.route_batches,
    };
  };

  // Poll for owner approval from Dashboard if waiting on OTP screen
  useEffect(() => {
    if (step !== 'otp_verify' || !deviceAuthRequestId) return;
    let isCancelled = false;

    const interval = setInterval(async () => {
      if (isClaimingOtpRef.current || isCancelled) return;
      try {
        const { deviceId: activeDeviceId, deviceModel: activeDeviceModel } = await ensureDeviceProfile();
        if (!activeDeviceId) return;

        const baseUrl = await ApiConfig.getBaseUrl();
        const res = await fetch(`${baseUrl}/auth/device-otp/status/${encodeURIComponent(deviceAuthRequestId)}`);
        if (res.ok) {
          const data = await res.json();
          const approved = data && (data.approved || data.status === 'APPROVED');
          if (approved && !isCancelled && !isClaimingOtpRef.current) {
            isClaimingOtpRef.current = true;
            try {
              const claimRes = await fetch(`${baseUrl}/auth/device-otp/claim`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  requestId: deviceAuthRequestId,
                  deviceId: activeDeviceId,
                }),
              });
              if (claimRes.ok && !isCancelled) {
                const claimData = await claimRes.json();
                if (claimData.access_token && claimData.user?.id) {
                  isCancelled = true;
                  clearInterval(interval);
                  await AsyncStorage.removeItem('@ahtri_requires_reauth_otp').catch(() => {});
                  const sessionPayload = buildSessionPayload(
                    claimData,
                    activeDeviceId,
                    activeDeviceModel,
                    identifier.trim(),
                    phone.trim(),
                  );
                  await AsyncStorage.setItem('@ahtri_cached_user_session', JSON.stringify(sessionPayload)).catch(() => {});
                  Alert.alert(
                    'Owner Approved ✓',
                    'Your phone has been approved by the Administrator and bound to your account.',
                  );
                  onLoginSuccess(sessionPayload);
                  return;
                }
              }
            } finally {
              if (!isCancelled) {
                isClaimingOtpRef.current = false;
              }
            }
          }
        }
      } catch {}
    }, 4000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [step, deviceAuthRequestId, currentDeviceId, currentDeviceModel]);

  const handleLogin = async () => {
    const rawId = identifier.trim();
    const cleanPhone = phone.trim();
    const serverIdentifier = cleanPhone || rawId;
    if (!serverIdentifier || !password) {
      Alert.alert('Credentials Required', 'Please enter your login identifier/phone number and password.');
      return;
    }

    setIsSubmitting(true);
    setOtpError('');

    try {
      const { deviceId: activeDeviceId, deviceModel: activeDeviceModel } = await ensureDeviceProfile();
      if (!activeDeviceId) {
        Alert.alert('Device ID Unavailable', 'Could not read device hardware identity. Please restart the app.');
        return;
      }

      const baseUrl = await ApiConfig.getBaseUrl();
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: serverIdentifier,
          phone: cleanPhone || undefined,
          password: password,
          device_id: activeDeviceId,
          device_model: activeDeviceModel,
        }),
      });

      const data = await res.json();

      if (res.ok) {
        if (data.requires_device_otp) {
          let reqId = data.request_id;
          if (!reqId) {
            const reqRes = await fetch(`${baseUrl}/auth/device-otp/request`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                identifier: serverIdentifier,
                password: password,
                deviceId: activeDeviceId,
                deviceModel: activeDeviceModel,
              }),
            });
            const reqData = await reqRes.json().catch(() => ({}));
            if (reqRes.ok && reqData.request_id) {
              reqId = reqData.request_id;
            } else {
              Alert.alert('Authorization Error', reqData?.message || 'Unable to request device authorization.');
              return;
            }
          }
          setDeviceAuthRequestId(reqId);
          setStep('otp_verify');
          return;
        }

        if (data.access_token) {
          await AsyncStorage.removeItem('@ahtri_requires_reauth_otp').catch(() => {});
          const sessionPayload = buildSessionPayload(
            data,
            activeDeviceId,
            activeDeviceModel,
            serverIdentifier,
            cleanPhone,
          );
          await AsyncStorage.setItem('@ahtri_cached_user_session', JSON.stringify(sessionPayload)).catch(() => {});
          onLoginSuccess(sessionPayload);
          return;
        }
      } else {
        Alert.alert('Login Failed', data.message || 'Invalid credentials.');
        return;
      }
    } catch {
      Alert.alert(
        'Connection Failed',
        'Unable to reach server. Please check your internet connection.',
      );
      return;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanOtp = otpCode.trim();
    if (cleanOtp.length !== 6) {
      setOtpError('Please enter the complete 6-digit code.');
      return;
    }

    setIsSubmitting(true);
    setOtpError('');

    try {
      const { deviceId: activeDeviceId, deviceModel: activeDeviceModel } = await ensureDeviceProfile();
      if (!activeDeviceId) {
        setOtpError('Device hardware identity unavailable. Please restart the app.');
        return;
      }

      const baseUrl = await ApiConfig.getBaseUrl();
      const res = await fetch(`${baseUrl}/auth/device-otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: deviceAuthRequestId,
          otp: cleanOtp,
          deviceId: activeDeviceId,
          deviceModel: activeDeviceModel,
        }),
      });

      const data = await res.json();

      if (res.ok && data.access_token) {
        await AsyncStorage.removeItem('@ahtri_requires_reauth_otp').catch(() => {});
        Alert.alert(
          'Phone Authorized ✓',
          'Your phone has been approved by the Administrator and locked to your account.',
        );
        const sessionPayload = buildSessionPayload(
          data,
          activeDeviceId,
          activeDeviceModel,
          identifier.trim(),
          phone.trim(),
        );
        await AsyncStorage.setItem('@ahtri_cached_user_session', JSON.stringify(sessionPayload)).catch(() => {});
        onLoginSuccess(sessionPayload);
      } else {
        setOtpError(data.message || 'Invalid or expired OTP code. Please request the code from Administrator.');
      }
    } catch (err: any) {
      setOtpError('Network error: Unable to verify device online. Please check your internet connection.');
      Alert.alert(
        'Verification Failed',
        'Unable to verify device authorization online. An active internet connection is required to approve this phone.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckOwnerApprovedDirectly = async () => {
    if (!deviceAuthRequestId) {
      Alert.alert('Notice', 'No pending device verification request found. Please log in again.');
      setStep('credentials');
      return;
    }
    if (isClaimingOtpRef.current) return;

    isClaimingOtpRef.current = true;
    setIsSubmitting(true);
    try {
      const { deviceId: activeDeviceId, deviceModel: activeDeviceModel } = await ensureDeviceProfile();
      if (!activeDeviceId) {
        Alert.alert('Device Error', 'Device hardware identity unavailable. Please restart the app.');
        return;
      }

      const baseUrl = await ApiConfig.getBaseUrl();
      const res = await fetch(`${baseUrl}/auth/device-otp/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: deviceAuthRequestId,
          deviceId: activeDeviceId,
        }),
      });

      const data = await res.json();
      if (res.ok && data.access_token) {
        await AsyncStorage.removeItem('@ahtri_requires_reauth_otp').catch(() => {});
        Alert.alert(
          'Owner Approved ✓',
          'Your device has been approved by the Administrator and locked to your account.',
        );
        const sessionPayload = buildSessionPayload(
          data,
          activeDeviceId,
          activeDeviceModel,
          identifier.trim(),
          phone.trim(),
        );
        await AsyncStorage.setItem('@ahtri_cached_user_session', JSON.stringify(sessionPayload)).catch(() => {});
        onLoginSuccess(sessionPayload);
      } else {
        Alert.alert(
          'Approval Pending',
          data.message ||
            'Owner approval has not been granted yet. Please ask the Administrator to approve your device or enter the 6-digit OTP code shown on the Admin Dashboard.',
        );
      }
    } catch {
      Alert.alert(
        'Connection Error',
        'Unable to contact server. Please verify your internet connection and try again.',
      );
    } finally {
      isClaimingOtpRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (step === 'otp_verify') {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.brandContainer}>
          <Image
            source={require('../../assets/logo.png')}
            style={{ width: 76, height: 76, borderRadius: 16, marginBottom: 12, backgroundColor: '#FFFFFF', padding: 4, borderWidth: 1, borderColor: '#EA580C' }}
            resizeMode="contain"
          />
          <Text style={styles.brandTitle}>Device Authorization Required</Text>
          <Text style={styles.brandSubtitle}>Owner-Controlled Security Verification</Text>
        </View>

        <View style={[styles.securityBox, { borderColor: '#FDBA74', backgroundColor: '#FFF7ED' }]}>
          <Text style={[styles.securityTitle, { color: '#C2410C' }]}>
            New / Secondary Phone Detected
          </Text>
          <Text style={[styles.securityText, { color: '#9A3412' }]}>
            A 6-digit activation code has been generated on the Administrator Dashboard.
            Please obtain this code from the Administrator to unlock and bind this phone.
          </Text>
        </View>

        <View style={styles.card}>
          {/* Server Connection Status (Non-editable, Read-Only) */}
          <ServerStatusPill />

          <Text style={styles.cardTitle}>Enter 6-Digit Owner OTP</Text>
          <Text style={styles.cardSubtitle}>
            Representative: <Text style={{ fontWeight: '700', color: '#0F172A' }}>{identifier}</Text>
          </Text>
          <Text style={styles.cardSubtitle}>
            Hardware: <Text style={{ fontWeight: '700', color: '#0F172A' }}>{currentDeviceModel}</Text>
          </Text>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>6-Digit Activation Code</Text>
            <TextInput
              style={styles.otpInput}
              placeholder="0 0 0 0 0 0"
              placeholderTextColor="#94A3B8"
              value={otpCode}
              onChangeText={(text) => {
                setOtpCode(text.replace(/[^0-9]/g, '').slice(0, 6));
                setOtpError('');
              }}
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
            />
          </View>

          {otpError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{otpError}</Text>
            </View>
          ) : null}

          {/* Submit OTP Button */}
          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: '#EA580C', marginTop: 10 }]}
            onPress={handleVerifyOtp}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.loginBtnText}>Verify Code & Authorize Phone</Text>
            )}
          </TouchableOpacity>

          {/* Alternative: Check if owner clicked Approve on Web */}
          <TouchableOpacity
            style={[styles.secondaryBtn, { marginTop: 10 }]}
            onPress={handleCheckOwnerApprovedDirectly}
            disabled={isSubmitting}
          >
            <Text style={styles.secondaryBtnText}>Owner Approved on Dashboard? Re-check</Text>
          </TouchableOpacity>

          {/* Back to Login */}
          <TouchableOpacity
            style={[styles.linkBtn, { marginTop: 14 }]}
            onPress={() => {
              setStep('credentials');
              setOtpCode('');
              setOtpError('');
            }}
          >
            <Text style={styles.linkBtnText}>← Back to Login Credentials</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>

      {/* Brand Header */}
      <View style={styles.brandContainer}>
        <Image
          source={require('../../assets/logo.png')}
          style={{ width: 92, height: 92, borderRadius: 20, marginBottom: 14, backgroundColor: '#FFFFFF', padding: 6, borderWidth: 1, borderColor: '#38BDF8' }}
          resizeMode="contain"
        />
        <Text style={styles.brandTitle}>AHTRI Field Force Automation</Text>
        <Text style={styles.brandSubtitle}>Medical Representative Mobile Gateway</Text>
      </View>

      {/* Login Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Representative Login</Text>
        <Text style={{ fontSize: 11.5, color: '#64748B', marginBottom: 12 }}>
          Sign in using your assigned HQ Code, HQ ID, email, or mobile number.
        </Text>

        {/* Identifier */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Login Identifier (HQ Code / HQ ID / Email)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. SHD, KOT, AMB, or HQ-SHD-001"
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
          />
        </View>

        {/* Phone */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Assigned Phone Number</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. 9876543213"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
        </View>

        {/* Password */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
        </View>

        {/* Login Button */}
        <TouchableOpacity
          style={styles.loginBtn}
          onPress={() => handleLogin()}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.loginBtnText}>Sign In & Access Shift</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 20,
    backgroundColor: '#F4F6FA',
    flexGrow: 1,
    justifyContent: 'center',
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#0F8B5A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  brandSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  securityBox: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  securityTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E40AF',
    marginBottom: 4,
  },
  securityText: {
    fontSize: 11,
    color: '#1E3A8A',
    lineHeight: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 6,
  },
  cardSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 4,
  },
  inputGroup: {
    marginTop: 12,
    marginBottom: 4,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  otpInput: {
    backgroundColor: '#FFFBEB',
    borderWidth: 2,
    borderColor: '#F59E0B',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 24,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 8,
    textAlign: 'center',
  },
  deviceInfoBox: {
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    padding: 10,
    marginTop: 14,
    marginBottom: 16,
    borderLeftWidth: 3,
    borderLeftColor: '#0F8B5A',
  },
  deviceInfoLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  deviceInfoValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
    marginTop: 2,
  },
  deviceInfoSub: {
    fontSize: 10,
    color: '#94A3B8',
    fontFamily: 'monospace',
    marginTop: 1,
  },
  loginBtn: {
    backgroundColor: '#1A3C6E',
    minHeight: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  loginBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    minHeight: 46,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: '#334155',
    fontSize: 13,
    fontWeight: '600',
  },
  linkBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  linkBtnText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
  errorBanner: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 6,
    padding: 8,
    marginTop: 10,
  },
  errorBannerText: {
    color: '#B91C1C',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  ownerHintCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginTop: 14,
  },
  ownerHintTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  ownerHintText: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 16,
  },
  quickPresetsRow: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  presetsTitle: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 8,
  },
  presetButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  presetBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 6,
    borderRadius: 4,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetBtnText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#334155',
  },
  simCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  simTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  simText: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 10,
    lineHeight: 15,
  },
  simToggleBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  simActive: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  simInactive: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  simToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
  },
  serverConfigTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  serverStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#0F8B5A',
  },
  serverConfigTopBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E293B',
  },
});
