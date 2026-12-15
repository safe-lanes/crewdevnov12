// PM2 process file for the vessel server (used by install-service.bat).
// cwd is this folder, so .env, migrations\ and the sync log folder (.private\sync-logs) are found.
module.exports = {
  apps: [
    {
      name: "SAIL-CREWING-SHIP",
      script: "dist/index.js",
      cwd: __dirname,
      // The app's settings come from .env (Node 22 reads it). Values set in "env" below win over .env.
      node_args: "--env-file=.env",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      env: {
        NODE_ENV: "production",
        // Sync refuses to run unless the Node process is on UTC.
        TZ: "UTC",
      },
      max_memory_restart: "1G",
      // A stop waits up to SYNC_SHUTDOWN_WAIT_MS (10 s) for a running sync, then 10 s more: allow longer than that.
      kill_timeout: 40000,
      restart_delay: 5000,
      max_restarts: 20,
      time: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      error_file: "logs/pm2-error.log",
      out_file: "logs/pm2-out.log",
      merge_logs: true,
    },
  ],
};
