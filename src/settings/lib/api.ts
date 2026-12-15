// Re-export API functions from popup lib
export {
  getConfig,
  updateConfig,
  resetConfig,
  testConnection,
  getHistory,
  clearHistory,
  formatTimestamp,
  truncateText,
  copyToClipboard,
} from '../../popup/lib/api';
