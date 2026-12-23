import React, { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import {
  buildAccountDeletionMailtoUrl,
  DELETION_REASONS,
  DeletionRequestUserInfo,
  OTHER_DELETION_REASON,
  SUPPORT_EMAIL,
  validateDeletionForm,
} from "../../utils/accountDeletionMailto";

interface AccountDeletionModalProps {
  visible: boolean;
  user: DeletionRequestUserInfo;
  onClose: () => void;
}

export default function AccountDeletionModal({
  visible,
  user,
  onClose,
}: AccountDeletionModalProps) {
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reset form state whenever the modal is opened or closed
  useEffect(() => {
    if (!visible) {
      setSelectedReason(null);
      setDetails("");
      setSubmitting(false);
    }
  }, [visible]);

  const isOtherSelected = selectedReason === OTHER_DELETION_REASON;
  const canSubmit = validateDeletionForm(selectedReason, details) && !submitting;

  const showMailFallbackAlert = () => {
    Alert.alert(
      "No Email App Found",
      `Please send your account deletion request to ${SUPPORT_EMAIL} from your email client.`,
      [
        {
          text: "Copy Email",
          onPress: () => {
            Clipboard.setStringAsync(SUPPORT_EMAIL).catch(() => {});
          },
        },
        { text: "OK", style: "cancel" },
      ]
    );
  };

  const handleSubmit = async () => {
    if (!selectedReason || !validateDeletionForm(selectedReason, details)) {
      return;
    }
    setSubmitting(true);
    try {
      const mailtoUrl = buildAccountDeletionMailtoUrl({
        reason: selectedReason,
        details,
        user,
      });
      const canOpen = await Linking.canOpenURL(mailtoUrl);
      if (!canOpen) {
        showMailFallbackAlert();
        return;
      }
      await Linking.openURL(mailtoUrl);
      onClose();
    } catch (err) {
      console.error("[AccountDeletionModal] Failed to open mailto:", err);
      showMailFallbackAlert();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.keyboardWrapper}
          >
            <TouchableWithoutFeedback>
              <View style={styles.card}>
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.scrollContent}
                >
                  <View style={styles.iconCircle}>
                    <MaterialCommunityIcons
                      name="account-remove-outline"
                      size={28}
                      color="#EF4444"
                    />
                  </View>

                  <Text style={styles.title}>Request Account Deletion</Text>
                  <Text style={styles.message}>
                    This will open an email to our support team with your request. Your account and app access will continue working normally until support contacts you.
                  </Text>

                  <Text style={styles.fieldLabel}>Reason for leaving</Text>
                  <View style={styles.reasonsList}>
                    {DELETION_REASONS.map((reason) => {
                      const selected = selectedReason === reason;
                      return (
                        <TouchableOpacity
                          key={reason}
                          style={[
                            styles.reasonOption,
                            selected && styles.reasonOptionSelected,
                          ]}
                          onPress={() => setSelectedReason(reason)}
                          activeOpacity={0.75}
                        >
                          <MaterialCommunityIcons
                            name={selected ? "radiobox-marked" : "radiobox-blank"}
                            size={20}
                            color={selected ? "#4F46E5" : "#94A3B8"}
                            style={{ marginRight: 10 }}
                          />
                          <Text
                            style={[
                              styles.reasonText,
                              selected && styles.reasonTextSelected,
                            ]}
                          >
                            {reason}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.fieldLabel}>
                    {isOtherSelected
                      ? "Please tell us why *"
                      : "Additional details (optional)"}
                  </Text>
                  <TextInput
                    style={styles.textArea}
                    value={details}
                    onChangeText={setDetails}
                    placeholder={
                      isOtherSelected
                        ? "Write your reason here..."
                        : "Share any extra context for support..."
                    }
                    placeholderTextColor="#94A3B8"
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                    maxLength={500}
                  />

                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={[styles.button, styles.cancelButton]}
                      onPress={onClose}
                      activeOpacity={0.8}
                      disabled={submitting}
                    >
                      <Text style={styles.cancelButtonText}>Cancel</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.button,
                        styles.submitButton,
                        !canSubmit && styles.submitButtonDisabled,
                      ]}
                      onPress={handleSubmit}
                      activeOpacity={0.85}
                      disabled={!canSubmit}
                    >
                      <MaterialCommunityIcons
                        name="email-outline"
                        size={18}
                        color="#FFFFFF"
                        style={{ marginRight: 6 }}
                      />
                      <Text style={styles.submitButtonText}>
                        {submitting ? "Opening..." : "Continue to Email"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </KeyboardAvoidingView>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  keyboardWrapper: {
    width: "100%",
    maxWidth: 380,
    maxHeight: "88%",
  },
  card: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 22,
    elevation: 8,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
  },
  scrollContent: {
    alignItems: "center",
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 8,
    textAlign: "center",
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    color: "#64748B",
    textAlign: "center",
    marginBottom: 18,
  },
  fieldLabel: {
    alignSelf: "flex-start",
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
    marginBottom: 8,
  },
  reasonsList: {
    width: "100%",
    gap: 8,
    marginBottom: 16,
  },
  reasonOption: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  reasonOptionSelected: {
    borderColor: "#4F46E5",
    backgroundColor: "#EEF2FF",
  },
  reasonText: {
    flex: 1,
    fontSize: 14,
    color: "#334155",
    fontWeight: "500",
  },
  reasonTextSelected: {
    color: "#1E1B4B",
    fontWeight: "600",
  },
  textArea: {
    width: "100%",
    minHeight: 82,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
    marginBottom: 20,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  button: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
  },
  cancelButton: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#475569",
  },
  submitButton: {
    flex: 1.4,
    backgroundColor: "#EF4444",
  },
  submitButtonDisabled: {
    backgroundColor: "#FCA5A5",
  },
  submitButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
});
