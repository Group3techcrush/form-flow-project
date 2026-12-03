export function createVersionController({ config }) {
  const body = Object.freeze({
    version: config.release.version,
    commit: config.release.commit,
    buildTime: config.release.buildTime,
    environment: config.env,
  });
  return {
    version(req, res) {
      res.set('Cache-Control', 'no-store');
      res.json(body);
    },
  };
}
