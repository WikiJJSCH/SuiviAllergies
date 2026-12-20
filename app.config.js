module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    baseUrl: process.env.GITHUB_PAGES_BASE_PATH || '',
  },
});
