import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { poseidonContract } from 'circomlibjs';
import { Contract, JsonRpcProvider, ZeroAddress, getAddress, toBeHex } from 'ethers';
import { zKey } from 'snarkjs';
import solc from 'solc';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const readSource = (name) => readFile(new URL(name, root), 'utf8');
const report = JSON.parse(await readSource('deployments/sepolia-v2.json'));
for (const name of ['exit.wasm', 'exit.zkey']) {
  const contents = await readFile(new URL('proving/' + name, root));
  assert.equal(createHash('sha256').update(contents).digest('hex'), report.proof[name], name);
}
const verificationKey = await zKey.exportVerificationKey(fileURLToPath(new URL('proving/exit.zkey', root)));
assert.deepEqual(verificationKey, JSON.parse(await readSource('proving/verification_key.json')));
const verifierSource = 'build/v2/V2Verifier.sol';
const poolSource = 'contracts/RecoverableGrantPool.sol';
const compiled = JSON.parse(solc.compile(JSON.stringify({
  language: 'Solidity',
  sources: {
    'contracts/PrivateGrantPool.sol': { content: await readSource('contracts/PrivateGrantPool.sol') },
    [poolSource]: { content: await readSource(poolSource) },
    // Match the original compiler source name so the metadata hash also matches on-chain.
    [verifierSource]: { content: await readSource('contracts/V2Verifier.sol') },
  },
  settings: {
    evmVersion: 'shanghai', optimizer: { enabled: true, runs: 200 }, viaIR: true,
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
})));
const errors = compiled.errors?.filter(({ severity }) => severity === 'error') ?? [];
assert.equal(errors.length, 0, errors.map(({ formattedMessage }) => formattedMessage).join('\n'));
function artifact(path, name) {
  const contract = compiled.contracts[path][name];
  return { abi: contract.abi, bytecode: '0x' + contract.evm.bytecode.object };
}
const artifacts = {
  pool: artifact(poolSource, 'RecoverableGrantPool'),
  verifier: artifact(verifierSource, 'Groth16Verifier'),
  poseidon: { bytecode: poseidonContract.createCode(3) },
};
const provider = new JsonRpcProvider(process.env.VEILGRANT_VERIFY_RPC ?? 'https://sepolia.gateway.tenderly.co',
  11155111, { batchMaxCount: 1 });
const expected = { 'pay-a-20': [20, false], 'pay-a-30': [30, false], 'pay-b-20': [20, false],
  'recover-revoked-a-50': [50, true], 'recover-expired-c-100': [100, true] };
try {
  assert(report.verified);
  assert.equal(BigInt(await provider.send('eth_chainId', [])), 11155111n);
  const { config } = report;
  const pool = new Contract(config.pool, artifacts.pool.abi, provider);
  const token = new Contract(config.token, ['function balanceOf(address) view returns (uint256)'], provider);
  const receipts = new Map();
  const all = Object.entries(report.transactions);
  for (let offset = 0; offset < all.length; offset += 5) {
    await Promise.all(all.slice(offset, offset + 5).map(async ([name, row]) => {
      const receipt = await provider.getTransactionReceipt(row.hash);
      assert(receipt, name);
      assert.equal(receipt.status, row.status, name);
      assert.equal(receipt.blockNumber, row.block, name);
      assert.equal(receipt.gasUsed, BigInt(row.gas), name);
      receipts.set(name, receipt);
    }));
  }
  assert.equal(receipts.get('deploy-token').contractAddress, config.token);
  for (const kind of ['poseidon', 'verifier', 'pool']) {
    assert.equal(receipts.get('deploy-' + kind).contractAddress, config[kind]);
    const deployment = await provider.getTransaction(receipts.get('deploy-' + kind).hash);
    assert(deployment.data.startsWith(artifacts[kind].bytecode), 'deployment bytecode ' + kind);
  }
  assert.deepEqual(await Promise.all([pool.verifier(), pool.hasher(), pool.token()]), [config.verifier, config.poseidon, config.token]);

  function event(receipt, name) {
    const entries = receipt.logs.filter(({ address }) => getAddress(address) === config.pool);
    const result = entries.map((entry) => pool.interface.parseLog(entry)).find((entry) => entry?.name === name);
    assert(result, name);
    return result.args;
  }

  const excluded = ['a', 'b', 'c'].flatMap((label) => {
    const deposit = receipts.get('deposit-' + label);
    const registration = event(deposit, 'GrantRegistered');
    return [deposit.from, toBeHex(registration.grantCommitment, 32), toBeHex(registration.noteCommitment, 32)];
  });
  const totals = new Map();
  const observedKeys = new Set();
  for (const [name, [amount, recovery]] of Object.entries(expected)) {
    const receipt = receipts.get(name);
    const settled = event(receipt, 'Settled');
    const value = BigInt(amount) * 1_000_000n;
    assert.equal(settled.amount, value);
    assert.equal(settled.recovery, recovery);
    assert.notEqual(settled.recipient, ZeroAddress);
    totals.set(settled.recipient, (totals.get(settled.recipient) ?? 0n) + value);
    if (!recovery) {
      const payment = await provider.getTransaction(receipt.hash);
      assert(excluded.every((item) => !payment.data.toLowerCase().includes(item.slice(2).toLowerCase())));
      assert(excluded.every((item) => item !== payment.from));
      const key = pool.interface.parseTransaction({ data: payment.data }).args[0].keyCommitment;
      assert(!observedKeys.has(key));
      observedKeys.add(key);
      assert(await pool.usedKey(key));
    }
    assert(await pool.spent(settled.nullifier));
  }
  const blockTag = Math.max(...[...receipts.values()].map(({ blockNumber }) => blockNumber));
  for (const [recipient, total] of totals) assert.equal(await token.balanceOf(recipient, { blockTag }), total);
  console.log(`Verified proving artifacts, three deployments, ${receipts.size} Sepolia receipts and five settlements.`);
  console.log('All three checked payment calls omitted the tested funding addresses and original grant and note commitments.');
} finally {
  provider.destroy();
}
process.exit(0);
