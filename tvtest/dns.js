// every name -> one public address, redirected to this machine inside the device
const d = require('dgram').createSocket('udp4');
d.on('message', (m, r) => { let i = 12; while (m[i]) i += m[i] + 1; const type = m.readUInt16BE(i + 1), q = m.subarray(12, i + 5);
  const h = Buffer.from([m[0], m[1], 0x81, 0x80, 0, 1, 0, type === 1 ? 1 : 0, 0, 0, 0, 0]);
  const a = type === 1 ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 1, 0, 0, 4, 93, 184, 215, 14]) : Buffer.alloc(0);
  d.send(Buffer.concat([h, q, a]), r.port, r.address); });
d.on('error', e => { console.log('dns: ' + e.message); process.exit(1); });
d.bind(53, '127.0.0.1', () => console.log('dns up'));
