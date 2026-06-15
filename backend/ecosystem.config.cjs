module.exports = {
  apps: [{
    name: 'pebble-backend',
    script: 'server.js',
    cwd: './backend',
    instances: 1,
    exec_mode: 'fork',
    watch: false,
    env_file: './backend/.env',
    env: {
      NODE_ENV: 'production',
      PORT: 8007,
      DB_HOST: '127.0.0.1',
      UPSTASH_REDIS_URL: 'redis://127.0.0.1:6387'
    }
  }]
};
