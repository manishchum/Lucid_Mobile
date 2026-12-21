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
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { safeHaptics } from "../../utils/haptics";
import { useAuth } from "../../contex/AuthContext";
import { useNetworkStatus } from "../../hooks/network/useNetworkStatus";
import NoInternetModal from "../../components/networkModal/NetworkModal";
import { formatDisplayPhone } from "../../utils/countries";

export default function OTPScreen() {
  const { width } = useWindowDimensions();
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
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} bounces={false}>
        <View style={styles.content}>
          <Text style={styles.title}>OTP Verification</Text>
          <Text style={styles.subtitle}>
            Enter the 6-digit code sent to
          </Text>
          <View style={styles.phonePill}>
            <MaterialCommunityIcons
              name="cellphone-check"
              size={18}
              color="#2563EB"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.phoneHighlight}>{displayPhone}</Text>
            <TouchableOpacity
              onPress={() => setOtpStep(false)}
              disabled={isLoading}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.editPhoneBtn}
              accessibilityRole="button"
              accessibilityLabel="Change phone number"
            >
              <Text style={styles.editPhoneText}>Edit</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => !isInvalidated && !isLoading && inputRef.current?.focus()}
            style={styles.otpRow}
            activeOpacity={1}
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
          />

          {error ? (
            <View style={styles.errorContainer}>
              <MaterialCommunityIcons
                name="alert-circle"
                size={20}
                color="#EF4444"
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
              <TouchableOpacity onPress={handleResend}>
                <Text style={styles.resendLink}>Resend OTP</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => setOtpStep(false)}
              style={{ marginTop: 18 }}
              disabled={isLoading}
            >
              <Text style={styles.changeNumberLink}>Change phone number</Text>
            </TouchableOpacity>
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
  scrollContent: { paddingHorizontal: 24, paddingTop: 60 },
  content: { marginTop: 20, alignItems: "center" },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: "#1E293B",
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 16,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 24,
    marginBottom: 10,
  },
  phonePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    marginBottom: 24,
  },
  phoneHighlight: { color: "#1E293B", fontWeight: "700", fontSize: 15 },
  editPhoneBtn: {
    marginLeft: 10,
    paddingLeft: 10,
    borderLeftWidth: 1,
    borderLeftColor: "#BFDBFE",
  },
  editPhoneText: {
    color: "#2563EB",
    fontWeight: "700",
    fontSize: 13,
  },
  attemptsBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    marginBottom: 28,
  },
  attemptsBadgeNormal: { backgroundColor: "#EFF6FF" },
  attemptsBadgeWarning: { backgroundColor: "#FEF3C7" },
  attemptsBadgeError: { backgroundColor: "#FEE2E2" },
  attemptsText: { fontSize: 13, fontWeight: "600", marginLeft: 6 },
  attemptsTextNormal: { color: "#2563EB" },
  attemptsTextWarning: { color: "#D97706" },
  attemptsTextError: { color: "#DC2626" },
  otpRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    width: "100%",
    marginBottom: 24,
  },
  otpBox: {
    height: 60,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    borderWidth: 2,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  otpBoxActive: { borderColor: "#94A3B8" },
  otpBoxFocused: { borderColor: "#2563EB", backgroundColor: "#FFFFFF" },
  otpBoxError: { borderColor: "#EF4444", backgroundColor: "#FFF1F2" },
  otpText: { fontSize: 24, fontWeight: "700", color: "#1E293B" },
  hiddenInput: { position: "absolute", opacity: 0, width: 1 },
  errorContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
  },
  errorText: {
    color: "#EF4444",
    fontSize: 14,
    marginLeft: 6,
    fontWeight: "500",
  },
  statusIndicator: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    backgroundColor: "#EFF6FF",
    borderRadius: 12,
    marginTop: 15,
    width: "100%",
  },
  statusText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2563EB",
    marginLeft: 8,
  },
  resendContainer: { marginTop: 30, alignItems: "center" },
  resendText: { color: "#64748B", fontSize: 14 },
  timerText: { color: "#1E293B", fontWeight: "600" },
  resendLink: { color: "#2563EB", fontWeight: "700", fontSize: 14 },
  changeNumberLink: { color: "#64748B", fontWeight: "600", fontSize: 13 },
  devHint: {
    marginTop: 40,
    padding: 10,
    backgroundColor: "#F1F5F9",
    borderRadius: 8,
  },
  devHintText: { color: "#64748B", fontSize: 12, fontWeight: "600" },
});
