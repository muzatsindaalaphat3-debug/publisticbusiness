const { exec } = require('child_process');
exec('node --test test/core.test.js', (error, stdout, stderr) => {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (error) process.stderr.write('ERROR: ' + error.message);
});