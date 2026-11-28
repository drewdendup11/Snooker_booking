const fs = require('node:fs');
const path = require('node:path');

function getDatabaseConfig() {
  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cue_club'
  };

  if (process.env.DB_SSL_CA) {
    const certificatePath = path.resolve(process.env.DB_SSL_CA);
    config.ssl = {
      ca: fs.readFileSync(certificatePath),
      rejectUnauthorized: true
    };
  }

  return config;
}

module.exports = getDatabaseConfig;
