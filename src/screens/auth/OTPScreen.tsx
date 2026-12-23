import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  useWindowDimensions,
  ActivityIndicator,
  BackHandler,
  StatusBar,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { safeHaptics } from "../../utils/haptics";
import { useAuth } from "../../contex/AuthContext";
import { useNetworkStatus } from "../../hooks/network/useNetworkStatus";
import NoInternetModal from "../../components/networkModal/NetworkModal";
import { formatDisplayPhone } from "../../utils/countries";

export default function OTPScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { phoneNumber, selectedCountry, setOtpStep, verifyOTP, sendOTP } =
    useAuth();

  const displayPhone =
    formatDisplayPhone(phoneNumber, selectedCountry) ||
    (phoneNumber
      ? `${selectedCountry?.dialCode || ""} ${phoneNumber}`.trim()
      : "your mobile number");

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [timer, setTimer] = useState(30);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [isInvalidated, setIsInvalidated] = useState(false);
  const [showNoInternet, setShowNoInternet] = useState(false);

  const isOnline = useNetworkStatus();
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Focus input on mount
  useEffect(() => {
    setTimeout(() => {
      inputRef.current?.focus();
    }, 500);
  }, []);

  // Allow hardware back button to return to phone input step
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setOtpStep(false);
      return true;
    });
    return () => sub.remove();
  }, [setOtpStep]);

  // Timer Logic — ref-tracked to prevent double-fire on re-mount
  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const handleVerify = async (otpValue?: string) => {
    const code = otpValue ?? otp;
    if (code.length !== 6 || isInvalidated || isLoading) return;

    if (isOnline === false) {
      setShowNoInternet(true);
      return;
    }

    setIsLoading(true);
    setError("");

    const result = await verifyOTP(code, phoneNumber, selectedCountry);

    if (!result.success) {
      safeHaptics.errorNotification();
      setError(result.message || "Invalid OTP code. Please try again.");
      setOtp("");
      inputRef.current?.focus();

      if (result.remainingAttempts !== undefined) {
        setRemainingAttempts(result.remainingAttempts);
      } else if (remainingAttempts !== null && remainingAttempts > 0) {
        setRemainingAttempts((prev) => (prev !== null ? prev - 1 : 4));
      } else {
        setRemainingAttempts(4);
      }

      if (
        result.isInvalidated ||
        (result.remainingAttempts !== undefined && result.remainingAttempts <= 0)
      ) {
        setIsInvalidated(true);
        setRemainingAttempts(0);
      }
    } else {
      safeHaptics.successNotification();
    }
    // Note: If success, the AuthContext handles navigation via state change
    setIsLoading(false);
  };

  const handleOtpChange = (txt: string) => {
    if (isInvalidated || isLoading) return;
    const cleanTxt = txt.replace(/[^0-9]/g, "");
    setOtp(cleanTxt);
    if (cleanTxt.length === 6) {
      handleVerify(cleanTxt);
    }
  };

  const handleChangePhone = () => {
    if (isLoading) return;
    safeHaptics.selection();
    setOtpStep(false);
  };

  const handleResend = async () => {
    if (timer > 0) return;
    if (isOnline === false) {
      setShowNoInternet(true);
      return;
    }
    setError("");
    setRemainingAttempts(null);
    setIsInvalidated(false);
    setOtp("");
    const res = await sendOTP(phoneNumber, selectedCountry);
    if (res.success) {
      setTimer(res.retryAfter ?? 30);
    } else {
      if (res.retryAfter) {
        setTimer(res.retryAfter);
      }
      setError(res.message || "Failed to resend OTP. Please try again.");
    }
  };

  const renderOtpBoxes = () => {
    return Array(6)
      .fill(0)
      .map((_, i) => {
        const char = otp[i] || "";
        const isFocused = otp.length === i;
        return (
          <View
            key={i}
            style={[
              styles.otpBox,
              { width: (width - 80) / 6 },
              char && styles.otpBoxActive,
              isFocused && styles.otpBoxFocused,
              (error || isInvalidated) && styles.otpBoxError,
            ]}
          >
            <Text style={styles.otpText}>{char}</Text>
          </View>
        );
      });
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.container, { paddingTop: insets.top }]}
    >
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        bounces={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topBar}>
          <TouchableOpacity
            onPress={() => !isLoading && setOtpStep(false)}
            disabled={isLoading}
            style={styles.backButton}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Back to sign in"
          >
            <MaterialCommunityIcons
              name={Platform.OS === "ios" ? "chevron-left" : "arrow-left"}
              size={Platform.OS === "ios" ? 28 : 24}
              color="#0F172A"
            />
          </TouchableOpacity>
        </View>

        <View style={styles.content}>
          <Text style={styles.title}>Enter verification code</Text>
          <Text style={styles.subtitle}>
            We sent a 6-digit code to{" "}
            <Text style={styles.phoneInline}>{displayPhone}</Text>
          </Text>

          <TouchableOpacity
            onPress={handleChangePhone}
            disabled={isLoading}
            style={styles.changePhoneButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Change phone number"
          >
            <MaterialCommunityIcons
              name="pencil-outline"
              size={15}
              color="#2563EB"
              style={{ marginRight: 5 }}
            />
            <Text style={styles.changePhoneText}>Change phone number</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => !isInvalidated && !isLoading && inputRef.current?.focus()}
            style={styles.otpRow}
            activeOpacity={1}
            accessibilityRole="button"
            accessibilityLabel="Enter 6-digit verification code"
          >
            {renderOtpBoxes()}
          </TouchableOpacity>

          <TextInput
            ref={inputRef}
            value={otp}
            onChangeText={handleOtpChange}
            maxLength={6}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            style={styles.hiddenInput}
            editable={!isInvalidated && !isLoading}
            accessibilityLabel="6-digit verification code"
          />

          {error ? (
            <View style={styles.errorContainer}>
              <MaterialCommunityIcons
                name="alert-circle"
                size={18}
                color="#DC2626"
              />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {isLoading ? (
            <View style={styles.statusIndicator}>
              <ActivityIndicator size="small" color="#2563EB" />
              <Text style={styles.statusText}>Verifying code...</Text>
            </View>
          ) : null}

          <View style={styles.resendContainer}>
            {timer > 0 ? (
              <Text style={styles.resendText}>
                Resend code in <Text style={styles.timerText}>{timer}s</Text>
              </Text>
            ) : (
              <TouchableOpacity
                onPress={handleResend}
                style={styles.resendButton}
                accessibilityRole="button"
                accessibilityLabel="Resend verification code"
              >
                <Text style={styles.resendLink}>Resend code</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </ScrollView>

      <NoInternetModal
        visible={showNoInternet}
        onDismiss={() => setShowNoInternet(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF" },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 32 },
  topBar: {
    height: 52,
    justifyContent: "center",
    marginTop: 8,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  content: { marginTop: 24 },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: "#64748B",
    lineHeight: 23,
    marginBottom: 10,
  },
  phoneInline: {
    color: "#0F172A",
    fontWeight: "700",
  },
  changePhoneButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "#EFF6FF",
    marginBottom: 24,
  },
  changePhoneText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#2563EB",
  },
  otpRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    width: "100%",
    marginBottom: 24,
  },
  otpBox: {
    height: 58,
    borderRadius: 14,
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  otpBoxActive: { borderColor: "#94A3B8", backgroundColor: "#FFFFFF" },
  otpBoxFocused: { borderColor: "#2563EB", backgroundColor: "#FFFFFF" },
  otpBoxError: { borderColor: "#EF4444", backgroundColor: "#FFF1F2" },
  otpText: { fontSize: 24, fontWeight: "700", color: "#0F172A" },
  hiddenInput: { position: "absolute", opacity: 0, width: 1 },
  errorContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  errorText: {
    color: "#DC2626",
    fontSize: 14,
    marginLeft: 8,
    fontWeight: "500",
    flex: 1,
  },
  statusIndicator: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    backgroundColor: "#EFF6FF",
    borderRadius: 14,
    marginTop: 8,
    width: "100%",
  },
  statusText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2563EB",
    marginLeft: 10,
  },
  resendContainer: { marginTop: 12, alignItems: "flex-start" },
  resendText: { color: "#64748B", fontSize: 14, paddingVertical: 10 },
  timerText: { color: "#0F172A", fontWeight: "700" },
  resendButton: { minHeight: 44, justifyContent: "center" },
  resendLink: { color: "#2563EB", fontWeight: "700", fontSize: 15 },
});
