import {
  buildAccountDeletionMailtoUrl,
  DELETION_REASONS,
  OTHER_DELETION_REASON,
  SUPPORT_EMAIL,
  validateDeletionForm,
} from "../accountDeletionMailto";

describe("accountDeletionMailto", () => {
  describe("validateDeletionForm", () => {
    it("returns false when no reason is selected", () => {
      expect(validateDeletionForm(null, "")).toBe(false);
    });

    it("returns true for a preset non-Other reason even with empty details", () => {
      expect(validateDeletionForm(DELETION_REASONS[0], "")).toBe(true);
    });

    it("returns false when Other is selected and details are empty or whitespace", () => {
      expect(validateDeletionForm(OTHER_DELETION_REASON, "")).toBe(false);
      expect(validateDeletionForm(OTHER_DELETION_REASON, "   \n  ")).toBe(false);
    });

    it("returns true when Other is selected and details are provided", () => {
      expect(validateDeletionForm(OTHER_DELETION_REASON, "Moving to another team")).toBe(true);
    });
  });

  describe("buildAccountDeletionMailtoUrl", () => {
    it("builds a mailto URL with encoded subject and body fields", () => {
      const url = buildAccountDeletionMailtoUrl({
        reason: "Privacy or data concerns",
        details: "Please remove my data & history?",
        user: {
          userId: "u-123",
          name: "Jane & Doe",
          email: "jane@example.com",
          phone: "+15551234567",
          company: "Acme Corp",
        },
      });

      expect(url.startsWith(`mailto:${SUPPORT_EMAIL}?subject=`)).toBe(true);
      expect(url).toContain("Account%20Deletion%20Request%20-%20Jane%20%26%20Doe");

      const bodyParam = decodeURIComponent(url.split("&body=")[1]);
      expect(bodyParam).toContain("User ID: u-123");
      expect(bodyParam).toContain("Name: Jane & Doe");
      expect(bodyParam).toContain("Email: jane@example.com");
      expect(bodyParam).toContain("Phone: +15551234567");
      expect(bodyParam).toContain("Company: Acme Corp");
      expect(bodyParam).toContain("Reason: Privacy or data concerns");
      expect(bodyParam).toContain("Additional Details: Please remove my data & history?");
    });

    it("falls back to em-dash when optional user fields or details are missing", () => {
      const url = buildAccountDeletionMailtoUrl({
        reason: DELETION_REASONS[0],
        details: "   ",
        user: {},
      });

      const bodyParam = decodeURIComponent(url.split("&body=")[1]);
      expect(bodyParam).not.toContain("undefined");
      expect(bodyParam).toContain("User ID: —");
      expect(bodyParam).toContain("Name: —");
      expect(bodyParam).toContain("Email: —");
      expect(bodyParam).toContain("Phone: —");
      expect(bodyParam).toContain("Company: —");
      expect(bodyParam).toContain("Additional Details: —");
    });
  });
});
