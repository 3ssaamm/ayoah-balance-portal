import { Alert, Button, Group, Text } from "@mantine/core";
import { AlertTriangle, RefreshCw } from "lucide-react";

export function ErrorBanner({
  message,
  onRetry
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Alert
      color="red"
      variant="light"
      radius="md"
      icon={<AlertTriangle className="h-4 w-4" />}
      title="Unable to load portal data"
      role="alert"
    >
      <Group justify="space-between" align="center" gap="sm" wrap="wrap">
        <Text size="xs">{message}</Text>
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
