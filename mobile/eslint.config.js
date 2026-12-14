// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  { ignores: ["dist/*", "dist-android/*", "android/*", "ios/*"] },
  {
    rules: {
      // React Native <Text> shows quotes and apostrophes as written; this rule is for HTML.
      "react/no-unescaped-entities": "off",
      // These come from the React Compiler rule set. The app doesn't use the compiler, and the
      // patterns they flag here (latest-value refs, lazily created players, loading flags set at
      // the start of an effect) are deliberate. Reported as warnings so new cases get a look.
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/use-memo": "warn",
    },
  },
  { files: ["test/**", "jest.setup.js"], rules: { "@typescript-eslint/no-require-imports": "off" } },
]);
