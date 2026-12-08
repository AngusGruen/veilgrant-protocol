import { readFile } from 'node:fs/promises';
import { getAddress, getBytes } from 'ethers';
import { decode } from '../client/core.mjs';

export async function openAgentBackup(path, password, deployment) {
  const bytes = await readFile(path);
  if (bytes.length > 32768) throw new Error('Choose a Veilgrant agent backup.');
  let profile;
  try {
    const wrapper = JSON.parse(bytes.toString('utf8'));
    const salt = getBytes(wrapper.salt);
    const iv = getBytes(wrapper.iv);
    if (wrapper.version !== 2 || salt.length !== 16 || iv.length !== 12) throw new Error();
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 300000, hash: 'SHA-256' }, material,
      { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, getBytes(wrapper.body));
    profile = decode(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error('Could not open the agent backup. Check the file and passphrase.');
  }
  if (profile.role !== 'agent' || profile.execution !== 'mcp' || !profile.agentSeed || !profile.grant?.relay) {
    throw new Error('Choose an agent backup created with the Local MCP option.');
  }
  if (profile.grant.chain !== deployment.chain || getAddress(profile.grant.pool) !== getAddress(deployment.pool)) {
    throw new Error('This backup is for a different network or payment contract.');
  }
  return profile;
}
