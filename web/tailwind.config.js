import colors from "tailwindcss/colors";

/** @type {import("tailwindcss").Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // The one accent color of the UI.
      colors: { accent: colors.indigo },
    },
  },
};
