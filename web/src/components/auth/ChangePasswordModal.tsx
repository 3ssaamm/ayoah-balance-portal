import React, { useEffect, useState } from "react";
import { Alert, Button, Group, Modal, PasswordInput, Stack, Text } from "@mantine/core";
import { CheckCircle2, KeyRound } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { toUserFriendlyError } from "../../utils/errorMessages";

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const { user, changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setErrorMsg(null);
      setSuccessMsg(null);
      setSubmitting(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!currentPassword) {
      setErrorMsg("Enter your current password.");
      return;
    }
    if (newPassword.length < 10) {
      setErrorMsg("New password must be at least 10 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg("New password must differ from your current password.");
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMsg("Password updated. Your session remains active with the new credentials.");
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err, "password"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      opened={open}
      onClose={onClose}
      centered
      size="md"
      closeButtonProps={{ "aria-label": "Close password modal" }}
      title={
        <div>
          <Group gap={6} c="#D4AF37">
            <KeyRound className="h-3.5 w-3.5" />
            <Text size="10px" fw={600} tt="uppercase" style={{ letterSpacing: "0.06em" }}>
              Account Security
            </Text>
          </Group>
          <Text size="md" fw={700} c="var(--ink-primary)">
            Update Portal Password
          </Text>
        </div>
      }
      styles={{
        content: { backgroundColor: "var(--surface-card)" },
        header: { backgroundColor: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }
      }}
    >
      <Stack gap="md" pt="xs">
        <Text size="xs" c="dimmed">
          Signed in as <strong className="text-[var(--ink-primary)]">{user?.email}</strong>
        </Text>

        {errorMsg && (
          <Alert color="red" variant="light" radius="sm" role="alert">
            <Text size="xs">{errorMsg}</Text>
          </Alert>
        )}

        {successMsg && (
          <Alert color="teal" variant="light" radius="sm" icon={<CheckCircle2 className="h-4 w-4" />} role="status">
            <Text size="xs">{successMsg}</Text>
          </Alert>
        )}

        <form onSubmit={handleSubmit}>
          <Stack gap="sm">
            <PasswordInput
              id="cp-current"
              label="Current Password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.currentTarget.value)}
              placeholder="••••••••••••"
            />
            <PasswordInput
              id="cp-new"
              label="New Password (min 10 chars)"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.currentTarget.value)}
              placeholder="At least 10 characters"
            />
            <PasswordInput
              id="cp-confirm"
              label="Confirm New Password"
              required
              minLength={10}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.currentTarget.value)}
              placeholder="Re-enter new password"
            />
            <Group justify="flex-end" pt="xs">
              <Button type="button" variant="default" size="xs" onClick={onClose}>
                {successMsg ? "Done" : "Cancel"}
              </Button>
              <Button type="submit" size="xs" color="ayoahGold" c="#171C24" loading={submitting}>
                Update Password
              </Button>
            </Group>
          </Stack>
        </form>
      </Stack>
    </Modal>
  );
}
