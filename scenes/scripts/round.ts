import { object, setEnabled } from 'threefold/runtime';

export function outcome(result: 'playing' | 'won' | 'lost') {
  setEnabled(object('controls')!, result === 'playing');
  setEnabled(object('won')!, result === 'won');
  setEnabled(object('lost')!, result === 'lost');
}
