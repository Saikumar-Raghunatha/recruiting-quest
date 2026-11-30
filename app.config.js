// Applies the shared theme tokens to Expo's native branding and splash screens.
const { dark, light } = require('./src/theme/palettes.json');

module.exports = ({ config }) => ({
  ...config,
  primaryColor: light.accent,
  android: {
    ...config.android,
    adaptiveIcon: {
      ...config.android.adaptiveIcon,
      backgroundColor: light.accent,
    },
  },
  plugins: config.plugins.map((plugin) => (
    Array.isArray(plugin) && plugin[0] === 'expo-splash-screen'
      ? [plugin[0], {
          ...plugin[1],
          backgroundColor: light.background,
          dark: { backgroundColor: dark.background },
        }]
      : plugin
  )),
});
