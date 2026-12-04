import { useEffect } from "react";
import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";

const preview: Preview = {
  parameters: {
    controls: { expanded: true },
    layout: "fullscreen",
  },
  // Every story can be checked in both themes from the toolbar.
  globalTypes: {
    theme: {
      description: "Interface theme",
      defaultValue: "classic",
      toolbar: {
        title: "Theme",
        items: [
          { value: "classic", title: "Luxe Classic" },
          { value: "quiet", title: "Luxe Quiet" },
        ],
        dynamicTitle: true,
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme = context.globals.theme === "quiet" ? "quiet" : "classic";
      useEffect(() => {
        if (theme === "quiet") document.documentElement.dataset.luxeTheme = "quiet";
        else delete document.documentElement.dataset.luxeTheme;
      }, [theme]);
      return (
        <div className="luxe-story-canvas">
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
