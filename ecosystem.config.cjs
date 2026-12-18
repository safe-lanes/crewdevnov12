module.exports = {
  apps: [
    {
      name: "sail-crewing-api",
      script: "dist/server/index.js",
      // Run from this folder so .env, migrations and logs are found wherever `pm2 start` is typed.
      cwd: __dirname,
      // The server does not load .env itself (the dotenv import is off), so Node must.
      // Needs Node 20.6 or newer. Values in "env" below win over .env.
      node_args: "--env-file=.env",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      env: {
        NODE_ENV: "production",
        PORT: 4000,
      },
      max_memory_restart: "512M",
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      error_file: "logs/pm2-error.log",
      out_file: "logs/pm2-out.log",
      merge_logs: true,
      restart_delay: 3000,
      kill_timeout: 11000,
      max_restarts: 10,
    },
  ],
};
