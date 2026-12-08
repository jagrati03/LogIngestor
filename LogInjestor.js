const { createApp } = require('./app');
const { close } = require('./QueryInterface');

const port = Number.parseInt(process.env.PORT || '3000', 10);

function startServer() {
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`Log Ingestor listening on port ${port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received. Shutting down gracefully...`);

    server.close(async (error) => {
      try {
        await close();
      } catch (closeError) {
        console.error('Error closing Elasticsearch client:', closeError);
      }
      if (error) {
        console.error('Error closing HTTP server:', error);
        process.exitCode = 1;
      }
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
