/**
 * Compiles contracts/SplyceLock.sol and writes the artifact the Worker embeds.
 *
 *   npm run contract         rewrite contracts/SplyceLock.json
 *   npm run check:contract   fail if the committed artifact does not match the source
 */
import { readFile, writeFile } from 'node:fs/promises';
import { keccak_256 } from '@noble/hashes/sha3.js';
import solc from 'solc';
import { toHex } from '../src/shared/bytes.js';

const SOURCE = new URL('../contracts/SplyceLock.sol', import.meta.url);
const ARTIFACT = new URL('../contracts/SplyceLock.json', import.meta.url);

// metadata is left out so that the bytecode depends on the code alone
const settings = {
  optimizer: { enabled: true, runs: 200 },
  evmVersion: 'paris',
  metadata: { bytecodeHash: 'none', appendCBOR: false },
  outputSelection: {
    '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.methodIdentifiers'] },
  },
};

async function compile() {
  const content = await readFile(SOURCE, 'utf8');
  const output = JSON.parse(
    solc.compile(
      JSON.stringify({ language: 'Solidity', sources: { 'SplyceLock.sol': { content } }, settings }),
    ),
  );
  const problems = output.errors || [];
  if (problems.length) throw new Error(problems.map((problem) => problem.formattedMessage).join('\n'));

  const { abi, evm } = output.contracts['SplyceLock.sol'].SplyceLock;
  const events = abi.filter((entry) => entry.type === 'event');
  const topic = (event) => {
    const signature = `${event.name}(${event.inputs.map((input) => input.type).join()})`;
    return '0x' + toHex(keccak_256(new TextEncoder().encode(signature)));
  };
  return {
    compiler: solc.version(),
    settings: { optimizer: settings.optimizer, evmVersion: settings.evmVersion, metadata: settings.metadata },
    bytecode: '0x' + evm.bytecode.object,
    deployedBytecode: '0x' + evm.deployedBytecode.object,
    selectors: Object.fromEntries(
      Object.entries(evm.methodIdentifiers).map(([name, hex]) => [name.split('(')[0], '0x' + hex]),
    ),
    topics: Object.fromEntries(events.map((event) => [event.name, topic(event)])),
    abi,
  };
}

const artifact = JSON.stringify(await compile(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  if ((await readFile(ARTIFACT, 'utf8')) !== artifact) {
    console.error('contracts/SplyceLock.json does not match the source. Run: npm run contract');
    process.exit(1);
  }
  console.log('The committed artifact matches contracts/SplyceLock.sol.');
} else {
  await writeFile(ARTIFACT, artifact);
  console.log(`contracts/SplyceLock.json written (${(artifact.length / 1024).toFixed(0)} KB)`);
}
