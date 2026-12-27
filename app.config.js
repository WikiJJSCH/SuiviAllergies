module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    baseUrl: process.env.WEB_BASE_PATH || process.env.GITHUB_PAGES_BASE_PATH || '',
  },
});
