import app from './app.js';

const port = Number(process.env.PORT || 3001);
const server = app.listen(port, () => {
  console.log(`Siliguri Maps API listening on http://localhost:${port}`);
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Set PORT to another value.`
    : `API failed to start: ${error.message}`);
  process.exitCode = 1;
});
