import { Alert, Button, Group, Text } from "@mantine/core";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { toUserFriendlyError, type ErrorContext } from "../../utils/errorMessages";

export function ErrorBanner({
  message,
  onRetry,
  onDismiss,
  title = "Unable to load portal data",
  context = "load"
}: {
  message: unknown;
  onRetry?: () => void;
  onDismiss?: () => void;
  title?: string;
  context?: ErrorContext;
}) {
  const safeMessage = toUserFriendlyError(message, context);

  return (
    <Alert
      color="red"
      variant="light"
      radius="md"
      withCloseButton={Boolean(onDismiss)}
      onClose={onDismiss}
      closeButtonLabel="Dismiss error"
      icon={<AlertTriangle className="h-4 w-4" />}
      title={title}
      role="alert"
    >
      <Group justify="space-between" align="center" gap="sm" wrap="wrap">
        <Text size="xs">{safeMessage}</Text>
        {onRetry && (
          <Button
            type="button"
            size="xs"
            variant="light"
            color="red"
            onClick={onRetry}
            leftSection={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Retry
          </Button>
        )}
      </Group>
    </Alert>
  );
}
