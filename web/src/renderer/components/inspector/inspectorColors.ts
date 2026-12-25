import { panelColors } from '../../lib/theme';

export function inspectorColors(theme: 'dark' | 'light') {
  const { textColor, labelColor } = panelColors(theme);
  return {
    textColor,
    labelColor,
    bgColor: theme === 'dark' ? '#1e2530' : '#f9f9f9',
    inputBg: theme === 'dark' ? '#2f3a47' : '#ffffff',
    inputBorder: theme === 'dark' ? '#3a4a57' : '#d0d0d0',
  };
}
