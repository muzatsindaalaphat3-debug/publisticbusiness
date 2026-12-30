const http = require('http');
const BASE = 'http://localhost:3000';

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const options = {
      hostname: url.hostname || 'localhost',
      port: url.port || 3000,
      path: url.pathname || path,
      method,
      headers: { 'Content-Type': 'application/json' }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch (e) { resolve({ status: res.statusCode, body: { raw: data.substring(0, 200) } }); }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function runTests() {
  console.log('=== Testing Publistic Business APIs ===\n');

  // Test 1: Health check
  try {
    const r = await request('GET', '/api/health', null);
    console.log(`✅ GET /api/health => ${r.status}`);
  } catch (e) {
    console.log(`❌ GET /api/health => Error: ${e.message}`);
  }

  // Test 2: Register
  try {
    const r = await request('POST', '/api/auth/register', {
      email: 'demo@publistic.rw',
      password: 'demo123',
      name: 'Demo User'
    });
    console.log(`✅ POST /api/auth/register => ${r.status}`, r.body.success ? r.body.message : (r.body.error || ''));
  } catch (e) {
    console.log(`❌ POST /api/auth/register => Error: ${e.message}`);
  }

  // Test 3: Login
  try {
    const r = await request('POST', '/api/auth/login', {
      email: 'demo@publistic.rw',
      password: 'demo123'
    });
    console.log(`✅ POST /api/auth/login => ${r.status}`, r.body.success ? 'Logged in' : (r.body.error || ''));
  } catch (e) {
    console.log(`❌ POST /api/auth/login => Error: ${e.message}`);
  }

  console.log('\n=== API Tests Complete ===');
}

runTests().catch(console.error);