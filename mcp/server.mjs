import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { FetchRequest, JsonRpcProvider, Wallet } from 'ethers';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { openAgentBackup } from './backup.mjs';
import { createPayments } from './payments.mjs';
import { openJournal } from './storage.mjs';

const amount = z.string().regex(/^\d{1,14}(\.\d{1,6})?$/).describe('Test vtUSD, written as a decimal string');
const requestId = z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/).describe('Unique payment ID. Reuse it on every retry.');
const manifest = JSON.parse(await readFile(new URL('../deployments/sepolia-v2.json', import.meta.url), 'utf8'));
const deployment = manifest.config;
const sendEnabled = process.env.VEILGRANT_MCP_SEND === '1';
if (deployment.chain !== 11155111 || !manifest.verified) throw new Error('The published Sepolia configuration is required.');

const server = new McpServer({ name: 'veilgrant', version: '0.1.0' });
const transport = new StdioServerTransport();
let startup;
let provider;
let journal;
let payments;
let shuttingDown = false;

function setting(name) {
  const value = process.env[name];
  if (!value) throw new Error('Set ' + name + ' in the local MCP environment.');
  return value;
}

async function connectPayments() {
  if (shuttingDown) throw new Error('The MCP connection is closing.');
  const profile = await openAgentBackup(setting('VEILGRANT_AGENT_BACKUP'), setting('VEILGRANT_BACKUP_PASSPHRASE'), deployment);
  const request = new FetchRequest(process.env.VEILGRANT_SEPOLIA_RPC || 'https://sepolia.gateway.tenderly.co');
  request.timeout = 25_000;
  provider = new JsonRpcProvider(request, deployment.chain, { batchMaxCount: 1, cacheTimeout: -1 });
  try {
    if (BigInt(await provider.send('eth_chainId', [])) !== BigInt(deployment.chain)) throw new Error('The RPC must be Sepolia.');
    let relay;
    if (sendEnabled) {
      const contents = await readFile(setting('VEILGRANT_RELAY_KEYSTORE'), 'utf8');
      relay = (await Wallet.fromEncryptedJson(contents, setting('VEILGRANT_RELAY_PASSWORD'))).connect(provider);
      const root = resolve(process.env.VEILGRANT_AGENT_STATE_DIR || join(homedir(), '.veilgrant', 'agent'));
      journal = await openJournal(join(root, relay.address.toLowerCase()));
    }
    payments = createPayments({ provider, deployment, profile, relay, journal, sendEnabled });
    return payments;
  } catch (error) {
    await journal?.close();
    journal = null;
    provider.destroy();
    provider = null;
    throw error;
  }
}

function safeMessage(error) {
  if (error.code === 'INSUFFICIENT_FUNDS') return 'The sending wallet needs Sepolia ETH for gas.';
  if (error.code === 'CALL_EXCEPTION') return 'The contract rejected the payment. Check access and the remaining budget.';
  if (['TIMEOUT', 'SERVER_ERROR', 'NETWORK_ERROR'].includes(error.code)) {
    return 'The Sepolia RPC is unavailable. Check payment status before retrying the same request ID.';
  }
  return error.code ? 'Check the local connection settings and the wallet before retrying.' : error.message;
}

function use(action) {
  return async (input) => {
    try {
      const service = await (startup ??= connectPayments().catch((error) => {
        startup = undefined;
        throw error;
      }));
      const value = await action(service, input);
      return { content: [{ type: 'text', text: JSON.stringify(value) }] };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: safeMessage(error) }) }] };
    }
  };
}

server.registerTool('veilgrant_access', {
  description: 'Read the approved recipient, remaining test vtUSD budget, expiry and status of the configured Agent access on Sepolia.',
  annotations: { readOnlyHint: true },
}, use((service) => service.access()));
server.registerTool('veilgrant_preview_payment', {
  description: 'Check a Sepolia payment amount against the Agent’s current budget. The recipient comes from the access backup. This does not sign or send funds.',
  inputSchema: { amount }, annotations: { readOnlyHint: true },
}, use((service, input) => service.preview(input.amount)));
server.registerTool('veilgrant_pay', {
  description: 'Send test vtUSD on Sepolia to the fixed approved recipient. Use only for an authorized payment. Repeat the same request ID and amount after any interruption.',
  inputSchema: { requestId, amount }, annotations: { destructiveHint: true, idempotentHint: true },
}, use((service, input) => service.submit(input)));
server.registerTool('veilgrant_payment_status', {
  description: 'Check the receipt for a previous payment request ID without sending a transaction.',
  inputSchema: { requestId }, annotations: { readOnlyHint: true },
}, use((service, input) => service.paymentStatus(input.requestId)));

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await server.close();
  await startup?.catch(() => {});
  await payments?.idle();
  await journal?.close();
  provider?.destroy();
  process.exit(0);
}

server.server.onclose = () => void shutdown();
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
await server.connect(transport);
