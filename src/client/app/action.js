import { toast } from '../dom.js';
import { emit, S } from '../store.js';

const DECLINED = 4001; // EIP-1193: the person refused in their wallet

/**
 * Runs something the visitor asked for: shows it as in progress, allows one at a time, and turns failures into a
 * message.
 *
 * @param {string} label what the button says meanwhile
 * @param {() => Promise<void>} task
 */
export async function act(label, task) {
  if (S.busy) return;
  S.busy = label;
  emit('card');
  try {
    await task();
  } catch (error) {
    const declined = error.code === DECLINED;
    toast(
      declined
        ? 'You declined in your wallet. Nothing was sent.'
        : error.message || 'Something failed. Try again.',
    );
    if (error.status === 409 && !S.ring) S.quote = null;
  }
  S.busy = '';
  emit('card');
  emit('quote');
  emit('refresh');
}
