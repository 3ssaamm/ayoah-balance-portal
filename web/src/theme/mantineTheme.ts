import { createTheme, type MantineColorsTuple } from "@mantine/core";

const ayoahGold: MantineColorsTuple = [
  "#FDF9EA",
  "#FAF0CB",
  "#F5E29C",
  "#F0DC82",
  "#E2C15A",
  "#D4AF37",
  "#B89224",
  "#856814",
  "#664F0E",
  "#473607"
];

const linearDark: MantineColorsTuple = [
  "#F7F8F8",
  "#D0D6E0",
  "#8A8F98",
  "#5E626A",
  "#282A30",
  "#1E2025",
  "#151619",
  "#0F1011",
  "#08090A",
  "#050506"
];

export const ayoahMantineTheme = createTheme({
  primaryColor: "ayoahGold",
  primaryShade: { light: 6, dark: 5 },
  defaultRadius: "sm",
  cursorType: "pointer",
  fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontFamilyMonospace: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  headings: {
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontWeight: "500"
  },
  colors: {
    ayoahGold,
    dark: linearDark
  },
  components: {
    Paper: {
      defaultProps: {
        radius: "sm"
      }
    },
    Card: {
      defaultProps: {
        radius: "sm"
      }
    },
    Button: {
      defaultProps: {
        radius: "sm",
        fw: 500
      }
    },
    Badge: {
      defaultProps: {
        radius: "sm",
        fw: 500
      }
    },
    Modal: {
      defaultProps: {
        radius: "md"
      }
    },
    Drawer: {
      defaultProps: {
        padding: "md"
      }
    },
    Select: {
      defaultProps: {
        radius: "sm"
      }
    },
    TextInput: {
      defaultProps: {
        radius: "sm"
      }
    },
    PasswordInput: {
      defaultProps: {
        radius: "sm"
      }
    }
  }
});
