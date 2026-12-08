import { open } from 'node:fs/promises';
import { Wallet } from 'ethers';

const path = process.argv[2];
const password = process.env.VEILGRANT_RELAY_PASSWORD;
if (!path || !password || password.length < 12) {
  console.error('Set VEILGRANT_RELAY_PASSWORD (12+ characters), then run npm run mcp:relay -- /private/path/relay.json');
  process.exitCode = 1;
} else {
  const relay = Wallet.createRandom();
  const encrypted = await relay.encrypt(password);
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(encrypted);
    await file.sync();
  } finally {
    await file.close();
  }
  console.log(relay.address);
}
