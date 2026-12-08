import { groth16 } from 'snarkjs';
import { fileURLToPath } from 'node:url';

const wasm = fileURLToPath(new URL('../proving/exit.wasm', import.meta.url));
const zkey = fileURLToPath(new URL('../proving/exit.zkey', import.meta.url));

export async function prove(input) {
  const { proof, publicSignals } = await groth16.fullProve(input, wasm, zkey, undefined, undefined, { singleThread: true });
  const [a, b, c] = JSON.parse('[' + await groth16.exportSolidityCallData(proof, publicSignals) + ']');
  return { a, b, c };
}
