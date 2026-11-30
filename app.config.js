// Applies the shared theme tokens to Expo's native branding and splash screens.
const { colorsByScheme: { dark } } = require('./src/theme/index.ts');

module.exports = ({ config }) => ({
  ...config,
  userInterfaceStyle: 'automatic',
  primaryColor: dark.surface,
  android: {
    ...config.android,
    adaptiveIcon: {
      ...config.android.adaptiveIcon,
      backgroundColor: dark.surface,
    },
  },
  plugins: config.plugins.map((plugin) => (
    Array.isArray(plugin) && plugin[0] === 'expo-splash-screen'
      ? [plugin[0], {
          ...plugin[1],
          backgroundColor: dark.background,
        }]
      : plugin
  )),
});
