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

const obsidianDark: MantineColorsTuple = [
  "#F3F4F6",
  "#C9CFD8",
  "#8B94A3",
  "#646E7D",
  "#2B333E",
  "#212832",
  "#171C24",
  "#13171D",
  "#0E1116",
  "#090B0E"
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
    fontWeight: "600"
  },
  colors: {
    ayoahGold,
    dark: obsidianDark
  },
  components: {
    Paper: {
      defaultProps: {
        radius: "md"
      }
    },
    Card: {
      defaultProps: {
        radius: "md"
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
